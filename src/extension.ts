import * as vscode from 'vscode';

import { isInterestingPath } from './core/changes';
import type { AttentionEvent } from './core/session';
import { rateStatus } from './shared/rate';
import type { ConnectionState, SessionMeta } from './shared/types';
import { AlranCliNotFoundError } from './acp/binary';
import { formatMicroUsd } from './core/account';
import {
  AccountService,
  enableTestHooks,
  registerAuthenticationProvider,
  type OttiliAuthenticationProvider,
} from './host/account';
import { AlranActions } from './host/actions';
import { ChatHub } from './host/chatHub';
import { l } from './host/l10n';
import { ChangeMarks } from './host/marks';
import { registerChatParticipant, type AlranChatParticipant } from './host/chatParticipant';
import { ContextKeys, readContextKeys } from './host/context-keys';
import { registerCommands } from './host/commands';
import { AlranCodeActions } from './host/context';
import { VirtualDocuments } from './host/diff';
import { PanelHost } from './host/panels';
import { AlranRuntime } from './host/runtime';
import { SlashRouter } from './host/slash';
import { StoreBrowser } from './host/store';
import { AccountTree, AgentsTree, CapabilitiesTree, ChangesTree, compareVersions, SessionsTree } from './host/trees';

/** The first CLI with the account commands (`alran auth`, `models`, `usage`, `billing`). */
const MIN_CLI_VERSION = '0.9.0';

/** Settings read when the agent process starts. */
const AGENT_SETTINGS = [
  'alran.executablePath',
  'alran.nodePath',
  'alran.env',
  'alran.lane',
  'alran.systemPrompt',
  'alran.systemPromptFile',
  'alran.appendSystemPrompt',
  'alran.appendSystemPromptFile',
  'alran.outputStyle',
  'alran.outputStyleCustom',
  'alran.rateLimit',
  'alran.rateLimitInterval',
  'alran.mcpServers',
];

export interface AlranExtensionApi {
  readonly runtime: AlranRuntime;
  readonly hub: ChatHub;
  readonly actions: AlranActions;
  readonly account: AccountService;
  /** The pages next to the chat (sessions, changes, agents, capabilities, account). */
  readonly panels: PanelHost;
  /** The Plugin Store and Skill Library. */
  readonly store: StoreBrowser;
  /** The Ottili account in the editor's Accounts menu. */
  readonly authProvider: OttiliAuthenticationProvider;
  /** What the status bar shows, for tests: it has no API to read an item back. */
  readonly statusBar: { rateText(): string | undefined };
  /** `@alran` in the editor's Chat view, where the editor has one. */
  readonly chatParticipant?: AlranChatParticipant;
  readonly trees: {
    readonly sessions: SessionsTree;
    readonly changes: ChangesTree;
    readonly agents: AgentsTree;
    readonly capabilities: CapabilitiesTree;
    readonly account: AccountTree;
  };
}

export function activate(context: vscode.ExtensionContext): AlranExtensionApi {
  enableTestHooks(context.extensionMode === vscode.ExtensionMode.Test);
  const runtime = new AlranRuntime(context);
  const documents = new VirtualDocuments();
  const hub = new ChatHub(runtime);
  hub.keepDrafts(context.workspaceState);
  const account = new AccountService(runtime);
  const actions = new AlranActions(runtime, documents, account, {
    focusChat: () => hub.focus(),
    addAttachments: (attachments) => hub.addAttachments(attachments),
    setDraft: (text, send) => hub.setDraft(text, send),
  });
  const sessions = new SessionsTree(runtime);
  const changes = new ChangesTree(runtime);
  const agents = new AgentsTree(runtime);
  const capabilities = new CapabilitiesTree(runtime);
  const store = new StoreBrowser(runtime, actions, documents);
  const accountTree = new AccountTree(runtime, account);
  const statusBar = new StatusBar(runtime, account);
  const panels = new PanelHost(runtime, account, {
    sessions,
    changes,
    agents,
    capabilities,
    account: accountTree,
  });
  account.onCredentialsChanged = () => actions.afterAccountChange();
  const marks = new ChangeMarks(runtime);
  const chat = registerChatParticipant(runtime, context.extensionUri);
  const auth = registerAuthenticationProvider(account);
  hub.actions = actions;
  hub.account = account;
  hub.pages = panels;
  hub.router = new SlashRouter(actions, {
    focusCapabilities: () => hub.showPage('capabilities'),
    focusAgents: () => hub.showPage('agents'),
    focusChanges: () => hub.showPage('changes'),
  }, store);
  hub.pluginMentions = () => capabilities.pluginMentions();

  context.subscriptions.push(
    runtime,
    documents,
    hub,
    account,
    actions,
    sessions,
    changes,
    agents,
    capabilities,
    store,
    accountTree,
    panels,
    marks,
    auth.disposable,
    chat.disposable,
    vscode.window.registerTerminalProfileProvider('alran.terminalProfile', {
      provideTerminalProfile: async () => new vscode.TerminalProfile(await runtime.terminalOptions([])),
    }),
    vscode.window.registerWebviewPanelSerializer('alran.chatPanel', {
      deserializeWebviewPanel: async (panel) => hub.adoptPanel(panel),
    }),
    vscode.window.registerWebviewViewProvider(ChatHub.viewId, hub, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    // The pages next to the chat live in the chat webview. Changes, Sessions, Sub-Agents and
    // Capabilities open through commands in the palette (see commands.ts). The account is not in
    // the palette on purpose — it is declared and hidden with `when: false`; "Show Credit and
    // Spending" is its entry; links and the status bar call this.
    vscode.commands.registerCommand('alran.account.focus', () => hub.showPage('account')),
    vscode.languages.registerCodeActionsProvider({ scheme: 'file' }, new AlranCodeActions(), {
      providedCodeActionKinds: AlranCodeActions.kinds,
    }),
    ...registerCommands({ runtime, actions, hub, account, sessions, changes, agents, capabilities, store }),
    statusBar,
    new AttentionNotifier(runtime, hub),
    createChangeWatcher(runtime),
    registerContextKeys(runtime, account),
    warnAboutOldCli(runtime, actions),
    ...checkCliInstalled(context, runtime, actions),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (!AGENT_SETTINGS.some((key) => event.affectsConfiguration(key))) return;
      if (runtime.manager.connection.state === 'disconnected') return;
      const reload = 'Reload Agent';
      void vscode.window
        .showInformationMessage('Reload the Alran agent to apply this setting.', reload)
        .then((choice) => {
          if (choice === reload) void actions.guarded(() => actions.restartAgent());
        });
    }),
  );

  // One CLI call at a time at startup: a fresh data directory is migrated by the first one.
  void account
    .refresh()
    .finally(() => capabilities.loadPlugins())
    // The agent and the first Session start with the editor, not when the chat view is first
    // opened: the model picker is there and the first message goes out at once.
    .finally(() => (runtime.configuration.get('autoConnect', true) ? runtime.startFirstSession() : undefined))
    .catch(() => undefined);
  return {
    runtime,
    hub,
    actions,
    account,
    panels,
    store,
    statusBar,
    authProvider: auth.provider,
    ...(chat.participant ? { chatParticipant: chat.participant } : {}),
    trees: { sessions, changes, agents, capabilities, account: accountTree },
  };
}

/** Text from the CLI or the account service is shown as text: its links and formatting do not run. */
function escapeMarkdown(text: string): string {
  return text.replace(/[\\`*_{}[\]()#+\-.!|<>~]/gu, '\\$&');
}

export function deactivate(): void {
  // The runtime is disposed through the extension's subscriptions.
}

/** Model, permission, and context usage of the active Session, at a glance. */
class StatusBar implements vscode.Disposable {
  /** The speed of the answer being written, left of the rest (a higher priority sits further left). */
  private readonly rate = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 101);
  private readonly main = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  private readonly model = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 99);
  private readonly permission = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 98);
  private readonly context = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 97);
  private readonly disposables: vscode.Disposable[];
  private rateShown = false;

  constructor(
    private readonly runtime: AlranRuntime,
    private readonly account: AccountService,
  ) {
    this.main.command = 'alran.openChat';
    this.main.name = 'Alran Code';
    this.rate.name = 'Alran Code: Output speed';
    this.rate.command = 'alran.openChat';
    this.model.name = 'Alran Code: Model';
    this.permission.name = 'Alran Code: Permission Mode';
    this.context.name = 'Alran Code: Context';
    this.model.command = 'alran.pickModel';
    this.permission.command = 'alran.pickPermissionMode';
    this.context.command = 'alran.context';
    this.disposables = [
      runtime.onDidChangeConnection(() => this.render()),
      runtime.onDidChangeMeta(() => this.render()),
      runtime.onDidChangeTabs(() => this.render()),
      account.onDidChange(() => this.render()),
    ];
    this.render();
    this.main.show();
  }

  /** The speed item's text while it is shown, otherwise undefined. */
  rateText(): string | undefined {
    return this.rateShown ? this.rate.text : undefined;
  }

  private tooltip(connection: ConnectionState, meta: SessionMeta | undefined): vscode.MarkdownString {
    const lines: string[] = ['**Alran Code**'];
    if (meta?.status === 'awaiting-input') lines.push(`$(bell-dot) ${l('Alran is waiting for your answer')} — [${l('Show')}](command:alran.openChat)`);
    else if (meta?.status === 'running' || meta?.status === 'background') lines.push(`$(loading~spin) ${l('Alran is working')}`);
    const { status, credits } = this.account.snapshot;
    if (connection.state === 'connected' && connection.version) lines.push(escapeMarkdown(`CLI ${connection.version}`));
    if (connection.state === 'auth-required') lines.push(`${l('Not signed in')} — [${l('Sign in')}](command:alran.login)`);
    if (connection.state === 'missing-binary') lines.push(`${l('CLI not found')} — [${l('Install')}](command:alran.installCli)`);
    if (connection.state === 'error') lines.push(`${l('The agent stopped')} — [${l('Show logs')}](command:alran.showLogs)`);
    if (status?.signedIn) {
      lines.push(escapeMarkdown(`${l('Signed in as {name}', { name: status.name ?? 'Ottili' })}${status.companyId ? ` · ${status.companyId}` : ''}`));
      if (credits?.available_microcents !== undefined) {
        lines.push(`${l('Credit: {credit} available', { credit: formatMicroUsd(credits.available_microcents) })} — [${l('Add credit')}](command:alran.openBilling)`);
      }
    } else if (status && connection.state !== 'auth-required') {
      lines.push(`${l('Ottili account: not signed in')} — [${l('Sign in')}](command:alran.login)`);
    }
    lines.push(`[${l('Open chat')}](command:alran.openChat) · [${l('Account')}](command:alran.account.focus) · [${l('Logs')}](command:alran.showLogs)`);
    const markdown = new vscode.MarkdownString(lines.join('\n\n'), true);
    markdown.isTrusted = {
      enabledCommands: ['alran.login', 'alran.installCli', 'alran.showLogs', 'alran.openBilling', 'alran.openChat', 'alran.account.focus'],
    };
    return markdown;
  }

  private render(): void {
    const { manager } = this.runtime;
    const meta = manager.active?.meta;
    this.main.text = this.mainText(manager.connection, meta);
    this.main.tooltip = this.tooltip(manager.connection, meta);
    // Red when the agent is gone, yellow when it waits for you: noticeable without opening the chat.
    this.main.backgroundColor =
      manager.connection.state === 'error' || manager.connection.state === 'missing-binary'
        ? new vscode.ThemeColor('statusBarItem.errorBackground')
        : meta?.status === 'awaiting-input'
          ? new vscode.ThemeColor('statusBarItem.warningBackground')
          : undefined;
    const rate = rateStatus(meta?.outputRate);
    if (rate) {
      this.rate.text = rate.text;
      this.rate.tooltip = rate.tooltip;
      this.rate.show();
    } else {
      this.rate.hide();
    }
    this.rateShown = rate !== undefined;
    const model = meta?.config.find((option) => option.id === 'model');
    const permission = meta?.config.find((option) => option.id === 'permissionMode');
    this.renderOption(this.model, '$(hubot)', model);
    this.renderOption(this.permission, '$(shield)', permission);
    if (permission?.currentValue === 'bypassPermissions') {
      this.permission.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
      this.permission.tooltip = l('Full Access: Alran runs commands and writes files without asking. Click to change.');
    } else {
      this.permission.backgroundColor = undefined;
    }
    if (meta?.usage && meta.usage.size > 0) {
      const percent = Math.round((meta.usage.used / meta.usage.size) * 100);
      this.context.text = `${String(percent)}%`;
      const counts = `${meta.usage.used.toLocaleString()} / ${meta.usage.size.toLocaleString()} context tokens`;
      this.context.tooltip =
        percent >= 80
          ? `${counts}. The conversation is nearly full: run /compact to make room. Click for details.`
          : `${counts}. Click for details.`;
      this.context.backgroundColor = percent >= 80 ? new vscode.ThemeColor('statusBarItem.warningBackground') : undefined;
      this.context.show();
    } else {
      this.context.hide();
    }
  }

  private renderOption(
    item: vscode.StatusBarItem,
    icon: string,
    option: SessionMeta['config'][number] | undefined,
  ): void {
    const current = option?.options.find((choice) => choice.value === option.currentValue);
    if (!option || !current) {
      item.hide();
      return;
    }
    item.text = `${icon} ${current.name}`;
    item.tooltip = `${option.name}: ${current.name}. ${option.description ? `${option.description} ` : ''}${l('Click to change.')}`;
    item.show();
  }

  private mainText(connection: ConnectionState, meta: SessionMeta | undefined): string {
    if (connection.state === 'connecting') return '$(loading~spin) Alran';
    if (connection.state === 'auth-required') return `$(account) ${l('Alran: Sign in')}`;
    if (connection.state === 'missing-binary' || connection.state === 'error') return '$(warning) Alran';
    if (meta?.status === 'running' || meta?.status === 'background') return '$(loading~spin) Alran';
    if (meta?.status === 'awaiting-input') return `$(bell-dot) ${l('Alran: waiting for you')}`;
    return '$(sparkle) Alran';
  }

  dispose(): void {
    for (const disposable of this.disposables) disposable.dispose();
    this.rate.dispose();
    this.main.dispose();
    this.model.dispose();
    this.permission.dispose();
    this.context.dispose();
  }
}

/** Mirrors the TUI's `notifications` settings, with a badge for pending decisions. */
class AttentionNotifier implements vscode.Disposable {
  private readonly disposables: vscode.Disposable[];

  constructor(
    private readonly runtime: AlranRuntime,
    private readonly hub: ChatHub,
  ) {
    this.disposables = [
      runtime.onDidRequestAttention((event) => this.handle(event)),
      runtime.onDidChangeMeta(() => this.updateBadge()),
      runtime.onDidChangeTabs(() => this.updateBadge()),
    ];
  }

  private updateBadge(): void {
    const waiting = [...this.runtime.manager.sessions.values()].reduce(
      (sum, session) => sum + session.pendingInteractionCount,
      0,
    );
    this.hub.setBadge(waiting);
  }

  private shouldNotify(kind: AttentionEvent['kind']): boolean {
    const config = this.runtime.configuration;
    const when = config.get<'unfocused' | 'always' | 'never'>('notifications.when', 'unfocused');
    if (when === 'never') return false;
    const events = config.get<string[]>('notifications.events', [
      'turn-complete',
      'turn-failed',
      'permission-required',
      'question-required',
    ]);
    const names: Record<AttentionEvent['kind'], string> = {
      'turn-complete': 'turn-complete',
      'turn-failed': 'turn-failed',
      permission: 'permission-required',
      question: 'question-required',
    };
    if (!events.includes(names[kind])) return false;
    return when === 'always' || !vscode.window.state.focused || !this.hub.isVisible;
  }

  private handle(event: AttentionEvent): void {
    if (!this.shouldNotify(event.kind)) return;
    const session = this.runtime.manager.sessions.get(event.sessionId);
    // The Session was closed while its turn was in flight; there is nothing to show or answer.
    if (!session) return;
    const show = () => {
      this.runtime.manager.setActive(event.sessionId);
      void this.hub.focus();
    };
    if (event.kind === 'permission') {
      const item = event.itemId ? session?.model.find(event.itemId) : undefined;
      const options = item?.kind === 'permission' ? item.options : [];
      const buttons = options.map((option) => option.name);
      const open = l('Show');
      void vscode.window
        .showWarningMessage(l('Alran needs permission: {title}', { title: event.title }), ...buttons, open)
        .then((choice) => {
          if (choice === open) show();
          const option = options.find((candidate) => candidate.name === choice);
          if (option && event.itemId) session?.answerPermission(event.itemId, option.id);
        });
    } else if (event.kind === 'question') {
      void vscode.window.showInformationMessage(l('Alran asks: {title}', { title: event.title }), l('Answer')).then((choice) => {
        if (choice) show();
      });
    } else if (event.kind === 'turn-failed') {
      void vscode.window
        .showErrorMessage(l('Alran failed: {title}', { title: event.detail ?? event.title }), l('Show'))
        .then((choice) => {
          if (choice) show();
        });
    } else {
      void vscode.window.showInformationMessage(l('Alran finished: {title}', { title: event.title }), l('Show')).then((choice) => {
        if (choice) show();
      });
    }
  }

  dispose(): void {
    for (const disposable of this.disposables) disposable.dispose();
  }
}

/** Attributes files changed by commands (not edit tools) to the running turn. */
function createChangeWatcher(runtime: AlranRuntime): vscode.Disposable {
  const watcher = vscode.workspace.createFileSystemWatcher('**/*');
  const running = new Set<string>();
  const onChange = (uri: vscode.Uri) => {
    if (uri.scheme !== 'file' || running.size === 0 || !isInterestingPath(uri.fsPath)) return;
    for (const sessionId of running) {
      runtime.manager.sessions.get(sessionId)?.noteExternalChange(uri.fsPath);
    }
  };
  const disposables = [
    watcher,
    watcher.onDidChange(onChange),
    watcher.onDidCreate(onChange),
    watcher.onDidDelete(onChange),
    runtime.onDidChangeTurn(({ sessionId, running: isRunning }) => {
      if (isRunning) running.add(sessionId);
      else running.delete(sessionId);
    }),
  ];
  return vscode.Disposable.from(...disposables);
}

function registerContextKeys(runtime: AlranRuntime, account: AccountService): vscode.Disposable {
  const keys = new ContextKeys((key, value) => {
    void vscode.commands.executeCommand('setContext', key, value);
  });
  const update = () => keys.apply(readContextKeys(runtime, account));
  update();
  return vscode.Disposable.from(
    runtime.onDidChangeMeta(update),
    runtime.onDidChangeTabs(update),
    runtime.onDidChangeConnection(update),
    account.onDidChange(update),
  );
}

/** Says once per version when the installed CLI is older than this extension needs. */
function warnAboutOldCli(runtime: AlranRuntime, actions: AlranActions): vscode.Disposable {
  let warned: string | undefined;
  return runtime.onDidChangeConnection((connection) => {
    if (connection.state !== 'connected' || !connection.version || warned === connection.version) return;
    if (compareVersions(connection.version, MIN_CLI_VERSION) >= 0) return;
    warned = connection.version;
    const update = 'Update Alran CLI';
    void vscode.window
      .showWarningMessage(
        `Alran CLI ${connection.version} is older than this extension needs (${MIN_CLI_VERSION}). Sign-in, models, credit, billing and the Plugin Store need the update.`,
        update,
      )
      .then((choice) => {
        if (choice === update) void actions.guarded(() => actions.update());
      });
  });
}

const HIDE_MISSING_CLI_KEY = 'alran.hideMissingCliNotice';

/**
 * The extension is a front end for the Alran CLI and does nothing without it.
 * Say so right after startup, not only when the chat is opened.
 */
function checkCliInstalled(
  context: vscode.ExtensionContext,
  runtime: AlranRuntime,
  actions: AlranActions,
): vscode.Disposable[] {
  // resolveCli() can take a while. If a connection succeeds during that await,
  // this check's result is stale: applying it would resurrect the "CLI missing"
  // context (and the install warning) over a working connection.
  let connectedDuringCheck = false;
  const check = async (): Promise<void> => {
    connectedDuringCheck = false;
    let missing = false;
    try {
      await runtime.resolveCli();
    } catch (error) {
      missing = error instanceof AlranCliNotFoundError;
    }
    if (connectedDuringCheck) return;
    void vscode.commands.executeCommand('setContext', 'alran.cliMissing', missing);
    if (!missing || context.globalState.get<boolean>(HIDE_MISSING_CLI_KEY)) return;
    const install = 'Install Alran CLI';
    const locate = 'It Is Installed…';
    const hide = "Don't Show Again";
    const choice = await vscode.window.showWarningMessage(
      'Alran Code needs the Alran CLI on this machine. The extension runs it to do the work.',
      install,
      locate,
      hide,
    );
    if (choice === install || choice === locate) await actions.guarded(() => actions.offerInstall());
    else if (choice === hide) await context.globalState.update(HIDE_MISSING_CLI_KEY, true);
  };
  void check();
  return [
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('alran.executablePath') || event.affectsConfiguration('alran.env')) {
        void context.globalState.update(HIDE_MISSING_CLI_KEY, undefined);
        void check();
      }
    }),
    runtime.onDidChangeConnection((state) => {
      if (state.state !== 'connected') return;
      connectedDuringCheck = true;
      void vscode.commands.executeCommand('setContext', 'alran.cliMissing', false);
    }),
  ];
}
