import { randomBytes } from 'node:crypto';
import path from 'node:path';

import * as vscode from 'vscode';

import { parseSlash } from '../shared/commands';
import { contentSecurityPolicy } from '../shared/csp';
import type { HostMessage, QueueOperation, GoalOperation, WebviewMessage } from '../shared/protocol';
import type { ComposerAttachment, MentionCandidate, TranscriptItem } from '../shared/types';
import type { FailureAction } from '../shared/errors';
import { translator } from '../shared/i18n';
import type { PanelPage } from '../shared/panels';
import type { ChangesView } from '../shared/changesView';
import { changedFile } from '../core/changesView';
import { DraftBook, type DraftStorage } from '../core/drafts';
import { locateFile } from '../core/paths';
import { planTerminalText } from '../core/terminalText';
import type { AccountService } from './account';
import type { AlranActions } from './actions';
import { attachmentsFromUris, fileAttachment, findMentions, mentionAttachment, relativeLabel } from './context';
import { openChangeDiff, openPermissionPreview, openToolDiff } from './diff';
import type { PanelHost } from './panels';
import type { AlranRuntime } from './runtime';
import type { SlashRouter } from './slash';
import { buildStartView, currentBranch, type EarlierSession } from './startView';
import { undoAllChanges, undoBlock, undoChange, undoSince } from './undo';

const ITEM_FLUSH_MS = 33;

interface ChatSurface {
  readonly webview: vscode.Webview;
  ready: boolean;
  /** The page this surface shows; the sidebar and each editor tab have their own. */
  page: PanelPage | 'chat';
  /** Set when the webview is disposed; stops late posts after an await. */
  disposed: boolean;
}

/** Connects the chat webviews (sidebar and editor tabs) to the Session state. */
export class ChatHub implements vscode.WebviewViewProvider, vscode.Disposable {
  static readonly viewId = 'alran.chat';

  private readonly surfaces = new Set<ChatSurface>();
  private readonly disposables: vscode.Disposable[] = [];
  private readonly pendingItems = new Map<string, TranscriptItem>();
  private flushTimer: NodeJS.Timeout | undefined;
  private sidebar: vscode.WebviewView | undefined;
  private readonly panels = new Set<vscode.WebviewPanel>();
  private queuedOutbound: HostMessage[] = [];
  actions!: AlranActions;
  router!: SlashRouter;
  private accountListener: vscode.Disposable | undefined;
  private accountService: AccountService | undefined;
  pluginMentions: () => readonly MentionCandidate[] = () => [];
  private panelHost: PanelHost | undefined;
  private lastBadges = '';

  private drafts: DraftBook | undefined;
  /** The Session the start screen last offered to resume. */
  private offered: EarlierSession | undefined;

  /** Set once by activation; without it drafts stay in the view that typed them. */
  keepDrafts(storage: DraftStorage): void {
    this.drafts = new DraftBook(storage);
  }

  constructor(private readonly runtime: AlranRuntime) {
    this.disposables.push(
      runtime.onDidChangeConnection((connection) => this.broadcast({ type: 'connection', connection })),
      runtime.onDidChangeTabs(({ tabs, activeId }) =>
        this.broadcast({ type: 'tabs', tabs, ...(activeId ? { activeId } : {}) }),
      ),
      runtime.onDidChangeMeta((meta) => {
        if (meta.id === runtime.manager.activeId) this.broadcast({ type: 'meta', meta });
      }),
      runtime.onDidChangeItems(({ sessionId, items }) => {
        if (sessionId !== runtime.manager.activeId) return;
        for (const item of items) this.pendingItems.set(item.id, item);
        this.flushTimer ??= setTimeout(() => this.flushItems(), ITEM_FLUSH_MS);
      }),
      runtime.onDidChangeFiles(() => this.sendChangesSoon()),
      runtime.onDidReplaceSession((sessionId) => {
        if (!sessionId || sessionId === runtime.manager.activeId) this.sendSnapshot();
      }),
      vscode.window.onDidChangeActiveTextEditor(() => this.sendActiveFile()),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration('alran')) {
          this.broadcast({ type: 'preferences', preferences: runtime.preferences() });
        }
      }),
    );
  }

  /** The pages next to the chat. Set once, before the first webview loads. */
  set pages(host: PanelHost) {
    this.panelHost = host;
    this.disposables.push(
      host.onDidChange((page) => {
        for (const surface of this.surfaces) if (surface.ready && surface.page === page) void this.sendPanel(surface, page);
        this.sendBadges();
      }),
      this.runtime.onDidChangeTabs(() => this.sendBadges()),
      this.runtime.onDidChangeFiles(() => this.sendBadges()),
      this.runtime.onDidChangeMeta(() => this.sendBadges()),
    );
  }

  private sendBadges(): void {
    if (!this.panelHost) return;
    const badges = this.panelHost.badges();
    const key = `${String(badges.changes)}/${String(badges.agents)}/${String(badges.sessions ?? '')}`;
    if (key === this.lastBadges) return;
    this.lastBadges = key;
    this.broadcast({ type: 'badges', badges });
  }

  private async sendPanel(surface: ChatSurface, page: PanelPage): Promise<void> {
    if (page === 'changes') {
      this.post(surface, { type: 'changes', view: this.changesView() });
      return;
    }
    if (!this.panelHost) return;
    const view = await this.panelHost.build(page);
    // The person may have moved on while the page was loading.
    if (surface.page === page) this.post(surface, { type: 'panel', view });
  }

  private changesTimer: NodeJS.Timeout | undefined;

  /** The chat shows what changed after a turn, so every view hears of it, a little collected. */
  private sendChangesSoon(): void {
    this.changesTimer ??= setTimeout(() => {
      this.changesTimer = undefined;
      this.broadcast({ type: 'changes', view: this.changesView() });
    }, 250);
  }

  private changesView(): ChangesView {
    const session = this.runtime.manager.active;
    const root = session?.meta.cwd;
    const branch = currentBranch(root);
    return {
      ...(branch ? { branch } : {}),
      files: (session?.changes.list() ?? []).map((change) => changedFile(change, root)),
      turns: session?.changes.restorableTurns() ?? [],
    };
  }

  private async runChange(message: Extract<WebviewMessage, { type: 'change' }>): Promise<void> {
    const session = this.runtime.manager.active;
    if (!session) return;
    if (message.op === 'restore') {
      if (message.turn) await undoSince(session, message.turn);
    } else if (message.op === 'undoAll') await undoAllChanges(session);
    else if (message.op === 'keepAll') {
      const t = translator(vscode.env.language);
      const confirm = t('changes.confirmClear');
      const question = t('changes.askClearAll');
      if ((await vscode.window.showWarningMessage(question, { modal: true }, confirm)) !== confirm) return;
      session.changes.keepAll();
      session.changesTouched();
    }
    const change = message.path ? session.changes.get(message.path) : undefined;
    // Only files the session changed: the view cannot name any other path.
    if (!change) return;
    if (message.op === 'keep') {
      session.changes.keep(change.path, message.block);
      session.changesTouched();
    } else if (message.op === 'undo') {
      if (message.block) await undoBlock(session, change.path, message.block);
      else await undoChange(this.actions.documents, session, change);
    } else if (message.op === 'diff') await openChangeDiff(this.actions.documents, session, change.path);
    else if (message.op === 'open') await vscode.window.showTextDocument(vscode.Uri.file(change.path), { preview: true });
  }

  /** Shows a page (the account, the capabilities...) in the visible chat, opening the side bar if needed. */
  async showPage(page: PanelPage | 'chat'): Promise<void> {
    await this.focus();
    this.deliver({ type: 'showPage', page });
  }

  set account(service: AccountService) {
    this.accountService = service;
    this.accountListener?.dispose();
    this.accountListener = service.onDidChange(() => this.broadcast({ type: 'account', account: service.view }));
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.sidebar = view;
    view.webview.options = this.webviewOptions();
    const surface = this.attach(view.webview, 'sidebar');
    view.onDidDispose(() => {
      surface.disposed = true;
      this.surfaces.delete(surface);
      if (this.sidebar === view) this.sidebar = undefined;
    });
  }

  openInEditor(): void {
    this.adoptPanel(
      vscode.window.createWebviewPanel('alran.chatPanel', 'Alran Code', vscode.ViewColumn.Beside, {
        ...this.webviewOptions(),
        retainContextWhenHidden: true,
        enableFindWidget: true,
      }),
    );
  }

  /** A chat tab, new or one the editor brings back after a window reload. */
  adoptPanel(panel: vscode.WebviewPanel): void {
    panel.webview.options = this.webviewOptions();
    panel.iconPath = vscode.Uri.joinPath(this.runtime.extensionUri, 'media', 'icon.png');
    const surface = this.attach(panel.webview, 'panel');
    this.panels.add(panel);
    panel.onDidDispose(() => {
      surface.disposed = true;
      this.surfaces.delete(surface);
      this.panels.delete(panel);
    });
  }

  private webviewOptions(): vscode.WebviewOptions {
    return {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.runtime.extensionUri, 'dist', 'webview')],
    };
  }

  private attach(webview: vscode.Webview, kind: 'sidebar' | 'panel'): ChatSurface {
    const surface: ChatSurface = { webview, ready: false, page: 'chat', disposed: false };
    this.surfaces.add(surface);
    webview.html = this.renderHtml(webview, kind);
    webview.onDidReceiveMessage((message: WebviewMessage) => {
      void this.handle(surface, message);
    });
    return surface;
  }

  private renderHtml(webview: vscode.Webview, kind: 'sidebar' | 'panel'): string {
    const nonce = randomBytes(16).toString('base64');
    const asset = (file: string) =>
      webview.asWebviewUri(vscode.Uri.joinPath(this.runtime.extensionUri, 'dist', 'webview', file));
    const csp = contentSecurityPolicy(webview.cspSource, nonce);
    return `<!DOCTYPE html>
<html lang="${/^[\w-]+$/u.test(vscode.env.language) ? vscode.env.language : 'en'}">
<head>
<meta charset="UTF-8" />
<meta http-equiv="Content-Security-Policy" content="${csp}" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<link rel="stylesheet" href="${asset('main.css').toString()}" />
<title>Alran Code</title>
</head>
<body data-surface="${kind}">
<div id="app"></div>
<script nonce="${nonce}" src="${asset('main.js').toString()}"></script>
</body>
</html>`;
  }

  private post(surface: ChatSurface, message: HostMessage): void {
    // A post to a disposed webview rejects; callers that hold a surface
    // across an await (panel loads, mention searches, file pickers) can out
    //live it, so check liveness and swallow the race regardless.
    if (surface.disposed) return;
    void Promise.resolve(surface.webview.postMessage(message)).catch(() => undefined);
  }

  private broadcast(message: HostMessage): void {
    for (const surface of this.surfaces) if (surface.ready) this.post(surface, message);
  }

  private flushItems(): void {
    this.flushTimer = undefined;
    const sessionId = this.runtime.manager.activeId;
    if (sessionId && this.pendingItems.size > 0) {
      this.broadcast({ type: 'items', sessionId, items: [...this.pendingItems.values()] });
    }
    this.pendingItems.clear();
  }

  private sendSnapshot(): void {
    this.pendingItems.clear();
    this.broadcast({ type: 'snapshot', snapshot: this.runtime.manager.active?.snapshot ?? null });
    this.sendChangesSoon();
  }

  private activeFileLabel(): string | undefined {
    const editor = vscode.window.activeTextEditor;
    return editor?.document.uri.scheme === 'file' ? relativeLabel(editor.document.uri) : undefined;
  }

  private sendActiveFile(): void {
    const label = this.activeFileLabel();
    this.broadcast({ type: 'activeFile', ...(label ? { label } : {}) });
  }

  addAttachments(attachments: readonly ComposerAttachment[]): void {
    this.deliver({ type: 'addAttachments', attachments });
  }

  /** `menu` opens the slash or @ menu for the draft, as if it had been typed. */
  setDraft(text: string, send?: boolean, menu?: boolean): void {
    this.deliver({ type: 'setDraft', text, ...(send ? { send: true } : {}), ...(menu ? { menu: true } : {}) });
  }

  /** Delivers now, or as soon as a webview finishes loading after a focus request. */
  private deliver(message: HostMessage): void {
    if ([...this.surfaces].some((surface) => surface.ready)) this.broadcast(message);
    else this.queuedOutbound.push(message);
  }

  /** Brings a chat forward: a visible chat editor tab if there is one, else the side bar. */
  async focus(): Promise<void> {
    const panel = [...this.panels].find((candidate) => candidate.visible);
    if (panel) panel.reveal(panel.viewColumn, false);
    else if (this.sidebar) this.sidebar.show(true);
    else {
      // No chat surface exists yet: reveal the Alran activity-bar view, which opens the
      // sidebar and resolves its webview. The ready handshake then delivers focusComposer.
      await vscode.commands.executeCommand('workbench.view.extension.alran');
    }
    this.deliver({ type: 'focusComposer' });
  }

  get isVisible(): boolean {
    return this.sidebar?.visible === true || [...this.panels].some((panel) => panel.visible);
  }

  setBadge(count: number): void {
    if (!this.sidebar) return;
    this.sidebar.badge = count > 0 ? { value: count, tooltip: `${String(count)} waiting for you` } : undefined;
  }

  /** Test hook: every webview that finished its handshake. */
  get readySurfaceCount(): number {
    return [...this.surfaces].filter((surface) => surface.ready).length;
  }

  private async handleReady(surface: ChatSurface): Promise<void> {
    surface.ready = true;
    const { manager } = this.runtime;
    this.post(surface, { type: 'preferences', preferences: this.runtime.preferences() });
    if (this.drafts) this.post(surface, { type: 'drafts', drafts: this.drafts.all() });
    this.post(surface, { type: 'connection', connection: manager.connection });
    this.post(surface, {
      type: 'tabs',
      tabs: manager.tabs,
      ...(manager.activeId ? { activeId: manager.activeId } : {}),
    });
    this.post(surface, { type: 'snapshot', snapshot: manager.active?.snapshot ?? null });
    const label = this.activeFileLabel();
    this.post(surface, { type: 'activeFile', ...(label ? { label } : {}) });
    if (this.accountService) this.post(surface, { type: 'account', account: this.accountService.view });
    if (this.panelHost) this.post(surface, { type: 'badges', badges: this.panelHost.badges() });
    for (const message of this.queuedOutbound.splice(0)) this.post(surface, message);
    if (this.runtime.configuration.get('autoConnect', true)) {
      // Startup failures are shown by the connection card in the webview.
      await this.runtime.startFirstSession();
      // The earlier sessions are only known once the agent runs.
      await this.sendStart(surface);
    }
  }

  private async sendStart(surface: ChatSurface): Promise<void> {
    const { view, last } = await buildStartView(this.runtime);
    this.offered = last;
    this.post(surface, { type: 'start', view });
  }

  private async handle(surface: ChatSurface, message: WebviewMessage): Promise<void> {
    try {
      await this.dispatch(surface, message);
    } catch (error) {
      await this.actions.reportError(error);
    }
  }

  private async dispatch(surface: ChatSurface, message: WebviewMessage): Promise<void> {
    const { actions } = this;
    const session = this.runtime.manager.active;
    switch (message.type) {
      case 'draft':
        this.drafts?.set(message.key, message.draft);
        for (const other of this.surfaces) {
          if (other !== surface && other.ready) this.post(other, { type: 'draft', key: message.key, draft: message.draft });
        }
        return;
      case 'startNeeded':
        await this.sendStart(surface);
        return;
      case 'resume': {
        const offered = this.offered;
        if (offered?.id === message.id) await actions.openSession(offered.id, offered.cwd, offered.title);
        return;
      }
      case 'editor':
        await vscode.commands.executeCommand(
          message.view === 'open-folder' ? 'workbench.action.files.openFolder' : 'workbench.view.scm',
        );
        return;
      case 'ready':
        await this.handleReady(surface);
        break;
      case 'send':
        await this.handleSend(message);
        break;
      case 'cancel':
        await actions.cancel();
        break;
      case 'retry':
        await actions.retry();
        break;
      case 'newSession':
        await actions.newSession();
        break;
      case 'activateTab':
        this.runtime.manager.setActive(message.id);
        break;
      case 'closeTab':
        await actions.closeTab(message.id);
        break;
      case 'setMode':
        await session?.setMode(message.modeId);
        break;
      case 'setConfig':
        await actions.setConfig(message.configId, message.value);
        break;
      case 'cycleMode':
        await actions.cycleMode();
        break;
      case 'cyclePermission':
        await actions.cyclePermission();
        break;
      case 'permission':
        session?.answerPermission(message.id, message.optionId);
        break;
      case 'question':
        session?.answerQuestion(message.id, message.action, message.content);
        break;
      case 'mentionQuery':
        this.post(surface, {
          type: 'mentions',
          requestId: message.requestId,
          candidates: [
            ...this.pluginMentions().filter((plugin) =>
              plugin.label.toLowerCase().includes(message.query.toLowerCase()),
            ),
            ...(await findMentions(message.query)),
          ],
        });
        break;
      case 'attachMention': {
        const attachment = await mentionAttachment(message.kind, message.value);
        if (attachment) this.post(surface, { type: 'addAttachments', attachments: [attachment] });
        break;
      }
      case 'pickAttachment': {
        const uris = await vscode.window.showOpenDialog({ canSelectMany: true, openLabel: 'Attach' });
        if (uris) this.post(surface, { type: 'addAttachments', attachments: await attachmentsFromUris(uris) });
        break;
      }
      case 'openFile':
        await this.openFile(message.path, message.line);
        break;
      case 'openToolDiff': {
        const tool = session?.model.findTool(message.toolId);
        if (session && tool) await openToolDiff(actions.documents, session, tool);
        break;
      }
      case 'previewPermissionDiff': {
        const item = session?.model.find(message.id);
        if (item?.kind === 'permission' && !(await openPermissionPreview(actions.documents, item, session?.meta.cwd))) {
          void vscode.window.showInformationMessage('No file preview is available for this request.');
        }
        break;
      }
      case 'openPlan':
        await actions.openPlan(message.id);
        break;
      case 'copy':
        await vscode.env.clipboard.writeText(message.text);
        void vscode.window.setStatusBarMessage('Copied', 1_500);
        break;
      case 'insertAtCursor':
        await this.insertAtCursor(message.text);
        break;
      case 'applyToNewFile':
        await vscode.window.showTextDocument(
          await vscode.workspace.openTextDocument({
            content: message.text,
            ...(message.language ? { language: message.language } : {}),
          }),
        );
        break;
      case 'runInTerminal':
        await this.pasteIntoTerminal(message.text);
        break;
      case 'queue':
        await this.applyQueue(message.operation);
        break;
      case 'goal':
        await this.applyGoal(message.operation);
        break;
      case 'stopDelegation':
        await session?.stopDelegation();
        break;
      case 'openSubagent':
        await actions.openSession(message.sessionId, session?.meta.cwd ?? this.runtime.defaultCwd());
        break;
      case 'signIn':
        if (message.method === 'options') await this.accountService?.signInOptions();
        else if (message.method === 'api-key') await this.accountService?.signInWithApiKey();
        else if (message.method === 'provider') await vscode.commands.executeCommand('alran.providerAdd');
        else await actions.login();
        break;
      case 'failureAction':
        await this.runFailureAction(message.action);
        break;
      case 'page':
        surface.page = message.page;
        if (message.page !== 'chat') await this.sendPanel(surface, message.page);
        break;
      case 'panelRow':
        await this.panelHost?.run(message.rowId, message.actionId);
        break;
      case 'change':
        await this.runChange(message);
        break;
      case 'panelToolbar':
        await this.panelHost?.runToolbar(message.actionId);
        break;
      case 'command':
        // The transcript renders model output, so the webview only reaches our own commands.
        if (message.command.startsWith('alran.')) {
          await vscode.commands.executeCommand(message.command, ...(message.args ?? []));
        }
        break;
    }
  }

  private async runFailureAction(action: FailureAction): Promise<void> {
    const { actions } = this;
    switch (action) {
      case 'retry':
        await actions.retry();
        break;
      case 'sign-in':
        await actions.login();
        break;
      case 'add-credits':
        await this.accountService?.openBilling();
        break;
      case 'add-provider-key':
        await this.accountService?.openProviderKeys();
        break;
      case 'show-usage':
        await this.showPage('account');
        await this.accountService?.refresh({ usage: true });
        break;
      case 'switch-model':
        await actions.pickModel();
        break;
      case 'use-werk':
        await actions.useWerk();
        break;
      case 'provider-settings':
        await this.showPage('capabilities');
        break;
      case 'compact':
        await actions.agentCommand('compact');
        break;
      case 'new-session':
        await actions.newSession();
        break;
      case 'show-logs':
        this.runtime.output.show();
        break;
    }
  }

  private async handleSend(message: Extract<WebviewMessage, { type: 'send' }>): Promise<void> {
    const slash = parseSlash(message.text);
    if (slash && message.attachments.length === 0 && (await this.router.dispatch(slash))) return;
    const session = await this.runtime.ensureSession();
    const attachments = [...message.attachments];
    const editor = vscode.window.activeTextEditor;
    if (
      message.includeActiveFile &&
      !slash &&
      editor?.document.uri.scheme === 'file' &&
      !attachments.some((item) => item.kind === 'file' && item.path === editor.document.uri.fsPath)
    ) {
      attachments.push(fileAttachment(editor.document.uri));
    }
    void this.actions.guarded(() =>
      session.submit(
        { text: message.text, attachments },
        message.alternate ? { alternate: true } : {},
      ),
    );
  }

  private async applyQueue(operation: QueueOperation): Promise<void> {
    const session = this.runtime.manager.active;
    if (!session) return;
    switch (operation.op) {
      case 'delete':
        await session.deleteQueued(operation.id);
        break;
      case 'edit':
        await session.editQueued(operation.id, operation.text);
        break;
      case 'steer':
        await session.sendQueuedNow(operation.id);
        break;
      case 'clear':
        await session.clearQueue();
        break;
    }
  }

  private async applyGoal(operation: GoalOperation): Promise<void> {
    const session = this.runtime.manager.active;
    if (!session) return;
    switch (operation.op) {
      case 'create':
        await session.goalCreate(operation.objective, operation.tokenBudget);
        break;
      case 'pause':
        await session.goalPatch({ status: 'paused' });
        break;
      case 'resume':
        await session.goalPatch({ status: 'active' });
        break;
      case 'edit':
        await session.goalPatch({ objective: operation.objective });
        break;
      case 'budget':
        await session.goalPatch({ tokenBudget: operation.tokenBudget });
        break;
      case 'clear':
        await session.goalClear();
        break;
    }
  }

  /**
   * Types a one-line command into Alran's own terminal, without Enter. Not the active terminal, which
   * may be an SSH session to a production host. A command with a line break or control character
   * would run as soon as it is typed, so it goes to the clipboard for the user to paste.
   */
  private async pasteIntoTerminal(text: string): Promise<void> {
    const plan = planTerminalText(text);
    if (plan.kind === 'paste') {
      // An empty block (e.g. ```` ```\n```` from model output) must not wipe
      // the clipboard with '' and then claim it copied a multi-line command.
      if (plan.text.trim() === '') return;
      await vscode.env.clipboard.writeText(plan.text);
      void vscode.window.showInformationMessage(
        'This command has more than one line, so it was copied instead of typed. Paste it into a terminal once you have read it.',
      );
      return;
    }
    const terminal =
      vscode.window.terminals.find((candidate) => candidate.name === 'Alran') ??
      vscode.window.createTerminal('Alran');
    terminal.show();
    // Left unexecuted on purpose: the user presses Enter after reading it.
    terminal.sendText(plan.text, false);
  }

  private async openFile(filePath: string, line?: number): Promise<void> {
    const cwd = this.runtime.manager.active?.meta.cwd ?? this.runtime.defaultCwd();
    const roots = [
      cwd,
      ...(vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri.fsPath),
      this.runtime.dataDir(),
    ];
    const located = await locateFile(filePath, cwd, roots);
    if (!located.inside) {
      // The transcript shows model output, whose link text can say anything: name the real path.
      const choice = await vscode.window.showWarningMessage(
        'Open a file outside this workspace?',
        { modal: true, detail: located.path },
        'Open',
      );
      if (choice !== 'Open') return;
    }
    const uri = vscode.Uri.file(located.path);
    const editor = await vscode.window.showTextDocument(uri, { preview: true });
    if (line !== undefined) {
      const position = new vscode.Position(Math.max(0, line - 1), 0);
      editor.selection = new vscode.Selection(position, position);
      editor.revealRange(new vscode.Range(position, position), vscode.TextEditorRevealType.InCenter);
    }
  }

  private async insertAtCursor(text: string): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      void vscode.window.showInformationMessage('Open a file to insert this code.');
      return;
    }
    await editor.insertSnippet(new vscode.SnippetString().appendText(text));
  }

  dispose(): void {
    clearTimeout(this.flushTimer);
    this.accountListener?.dispose();
    for (const disposable of this.disposables) disposable.dispose();
  }
}
