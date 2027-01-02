import type * as acp from '@agentclientprotocol/sdk';

import {
  AlranAgent,
  errorMessage,
  isAuthRequired,
  type AgentExit,
  type AgentHandlers,
} from '../acp/agent';
import type {
  ConnectionState,
  SessionMeta,
  TabView,
  TranscriptItem,
} from '../shared/types';
import { isTransientStorageFailure } from './cli';
import { SessionController, type AttentionEvent } from './session';

export interface PersistedSessionInfo {
  readonly sessionId: string;
  readonly cwd: string;
  readonly title?: string;
  readonly updatedAt?: string;
}

export interface ManagerListener {
  connection(state: ConnectionState): void;
  tabs(tabs: readonly TabView[], activeId: string | undefined): void;
  items(sessionId: string, items: readonly TranscriptItem[]): void;
  meta(meta: SessionMeta): void;
  snapshot(sessionId: string): void;
  changes(sessionId: string): void;
  attention(event: AttentionEvent): void;
  turn(sessionId: string, running: boolean): void;
  log(line: string): void;
}

export interface ManagerHost {
  /** Where change lists outlive the window. */
  readonly savedChanges?: {
    load(sessionId: string): Promise<string | undefined>;
    save(sessionId: string, data: () => string): void;
  };
  /** Builds the agent, or throws `AlranCliNotFoundError`. */
  createAgent(handlers: AgentHandlers): Promise<AlranAgent>;
  mcpServers(): acp.McpServer[];
  enterWhileRunning(): 'steer' | 'queue';
}

export class AuthRequiredError extends Error {
  constructor() {
    super('Sign in to Alran Code to continue.');
    this.name = 'AuthRequiredError';
  }
}

const MAX_AUTOMATIC_RESTARTS = 3;
/** An agent that ran this long was healthy; only then does a later crash start the count afresh. */
const STABLE_AFTER_MS = 60_000;

/** Owns the agent process and every open Session attached to it. */
/** `failed` when the last thing said was an error, `done` when there is a conversation. */
export function outcomeOf(items: readonly TranscriptItem[]): Pick<TabView, 'outcome'> {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index];
    if (!item) continue;
    if (item.kind === 'notice') {
      if (item.level === 'error') return { outcome: 'failed' };
      continue;
    }
    return { outcome: 'done' };
  }
  return {};
}

export class SessionManager {
  readonly sessions = new Map<string, SessionController>();
  private agent: AlranAgent | undefined;
  private connecting: Promise<AlranAgent> | undefined;
  private restarts = 0;
  private connectedAt = 0;
  private disposed = false;
  /** The timer of an auto-restart scheduled by `handleExit`; replaced on every crash. */
  private restartTimer: NodeJS.Timeout | undefined;
  private currentActiveId: string | undefined;
  private currentConnection: ConnectionState = { state: 'disconnected' };
  /** Serialized form of the last emitted tab list, so unchanged lists are not re-emitted. */
  private lastTabsKey: string | undefined;

  constructor(
    private readonly host: ManagerHost,
    private readonly listener: ManagerListener,
  ) {}

  get connection(): ConnectionState {
    return this.currentConnection;
  }

  get activeId(): string | undefined {
    return this.currentActiveId;
  }

  get active(): SessionController | undefined {
    return this.currentActiveId ? this.sessions.get(this.currentActiveId) : undefined;
  }

  get agentVersion(): string | undefined {
    return this.agent?.version;
  }

  get tabs(): TabView[] {
    return [...this.sessions.values()].map((session) => ({
      id: session.id,
      title: session.displayTitle,
      status: session.meta.status,
      ...(session.meta.isSide ? { isSide: true } : {}),
      ...outcomeOf(session.model.items),
    }));
  }

  connect(): Promise<AlranAgent> {
    if (this.disposed) throw new Error('The Alran manager has been shut down.');
    if (this.agent?.running) return Promise.resolve(this.agent);
    if (this.connecting) return this.connecting;
    this.setConnection({ state: 'connecting' });
    this.connecting = this.startAgent()
      .then((agent) => {
        this.restartTimer = undefined;
        this.agent = agent;
        this.connectedAt = Date.now();
        this.setConnection({
          state: 'connected',
          ...(agent.version ? { version: agent.version } : {}),
        });
        return agent;
      })
      .catch((error: unknown) => {
        const name = (error as { name?: string }).name;
        this.setConnection(
          name === 'AlranCliNotFoundError'
            ? { state: 'missing-binary', detail: errorMessage(error) }
            : { state: 'error', detail: errorMessage(error) },
        );
        throw error;
      })
      .finally(() => {
        this.connecting = undefined;
      });
    return this.connecting;
  }

  /** Starts the process; a transient storage race at first start is retried. */
  private async startAgent(): Promise<AlranAgent> {
    for (let attempt = 1; ; attempt += 1) {
      const agent = await this.host.createAgent(this.handlers());
      try {
        await agent.start();
        return agent;
      } catch (error) {
        await agent.stop().catch(() => undefined);
        if (attempt >= 3 || !isTransientStorageFailure(errorMessage(error))) throw error;
        this.listener.log(`agent start hit a storage race, retrying: ${errorMessage(error)}`);
        await new Promise((resolve) => setTimeout(resolve, 400 * attempt));
      }
    }
  }

  private requireAgent = (): AlranAgent => {
    if (!this.agent?.running) throw new Error('The Alran agent is not running.');
    return this.agent;
  };

  private createController(
    id: string,
    cwd: string,
    options: { readonly isSide?: boolean; readonly title?: string } = {},
  ): SessionController {
    const session = new SessionController(
      id,
      cwd,
      {
        agent: this.requireAgent,
        mcpServers: () => this.host.mcpServers(),
        enterWhileRunning: () => this.host.enterWhileRunning(),
        listener: {
          items: (sessionId, items) => this.listener.items(sessionId, items),
          meta: (meta) => {
            this.listener.meta(meta);
            this.emitTabs();
          },
          snapshot: (sessionId) => this.listener.snapshot(sessionId),
          changes: (sessionId) => {
            this.listener.changes(sessionId);
            const changes = this.sessions.get(sessionId)?.changes;
            if (changes) this.host.savedChanges?.save(sessionId, () => changes.serialize());
          },
          attention: (event) => this.listener.attention(event),
          turn: (sessionId, running) => this.listener.turn(sessionId, running),
          authRequired: () => this.setConnection({ state: 'auth-required' }),
          log: (line) => this.listener.log(line),
        },
      },
      options,
    );
    this.sessions.set(id, session);
    void this.host.savedChanges?.load(id).then((saved) => {
      if (!saved || this.sessions.get(id) !== session) return;
      session.changes.restore(saved);
      this.listener.changes(id);
    });
    return session;
  }

  /**
   * The agent runs but could not open the first Session (for example the model setup is refused).
   * Showing it as a connection error gives the chat its explanation and a retry, where a log line
   * would leave an empty chat that silently ignores the first message.
   */
  reportStartupFailure(error: unknown): void {
    if (this.active || this.currentConnection.state === 'missing-binary') return;
    this.setConnection({ state: 'error', detail: errorMessage(error) });
  }

  /** Opens a fresh Session. `activate: false` keeps the chat on its current tab. */
  async newSession(cwd: string, options: { readonly activate?: boolean } = {}): Promise<SessionController> {
    const agent = await this.connect();
    const response = await this.withAuthCheck(() => agent.newSession(cwd, this.host.mcpServers()));
    const session = this.createController(response.sessionId, cwd);
    session.applyControlState(response);
    session.markReady();
    if (options.activate === false) this.emitTabs();
    else this.setActive(session.id);
    void session.refreshExtensions().catch(() => undefined);
    return session;
  }

  async openSession(
    id: string,
    cwd: string,
    title?: string,
    options: { readonly activate?: boolean } = {},
  ): Promise<SessionController> {
    const activate = options.activate !== false;
    const existing = this.sessions.get(id);
    if (existing) {
      if (activate) this.setActive(id);
      return existing;
    }
    await this.connect();
    const session = this.createController(id, cwd, title ? { title } : {});
    if (activate) this.setActive(id);
    else this.emitTabs();
    try {
      await this.withAuthCheck(() => session.attach());
    } catch (error) {
      this.sessions.delete(id);
      session.dispose();
      if (this.currentActiveId === id) this.setActive(this.sessions.keys().next().value);
      throw error;
    }
    return session;
  }

  /**
   * Reopens saved tabs in their order. The saved active one comes to the front, but never over a
   * chat the person opened or picked while this was still running: the window already looks ready.
   */
  async restoreSessions(
    tabs: readonly { readonly id: string; readonly cwd: string; readonly title?: string }[],
    activeId: string | undefined,
    skipped: (id: string, error: unknown) => void,
  ): Promise<void> {
    for (const tab of tabs) {
      try {
        const activate = tab.id === activeId && this.currentActiveId === undefined;
        await this.openSession(tab.id, tab.cwd, tab.title, { activate });
      } catch (error) {
        if (error instanceof AuthRequiredError) throw error;
        skipped(tab.id, error);
      }
    }
    if (this.currentActiveId === undefined) this.setActive(this.sessions.keys().next().value);
  }

  /** Forks a Session. `side` marks a temporary `/btw` side conversation. */
  async forkSession(id: string, options: { readonly side?: boolean } = {}): Promise<SessionController> {
    const source = this.sessions.get(id);
    if (!source) throw new Error('That Session is not open.');
    const agent = await this.connect();
    const response = await agent.forkSession(id, source.meta.cwd, this.host.mcpServers());
    const session = this.createController(response.sessionId, source.meta.cwd, {
      ...(options.side ? { isSide: true, title: `Side: ${source.displayTitle}` } : {}),
    });
    this.setActive(session.id);
    try {
        await session.attach();
    } catch (error) {
        this.sessions.delete(response.sessionId);
        session.dispose();
        if (this.currentActiveId === response.sessionId) {
            this.currentActiveId = undefined;
            this.setActive(this.sessions.keys().next().value);
        }
        throw error;
    }
    return session;
  }

  async closeSession(id: string): Promise<void> {
    const session = this.sessions.get(id);
    if (!session) return;
    if (session.busy) await session.cancel().catch(() => undefined);
    session.dispose();
    this.sessions.delete(id);
    if (this.agent?.running) await this.agent.closeSession(id).catch(() => undefined);
    if (this.currentActiveId === id) {
      this.currentActiveId = undefined;
      this.setActive(this.sessions.keys().next().value);
    }
    this.emitTabs();
  }

  /** Stops a single sub-agent (a delegation member) without closing a user session tab. */
  async stopAgentSession(sessionId: string): Promise<void> {
    const agent = this.agent;
    if (!agent?.running) throw new Error('Alran is not connected; cannot stop this sub-agent.');
    const session = this.sessions.get(sessionId);
    if (session) await session.cancel().catch(() => undefined);
    // Let the remote stop failure reach the command's guarded error handler. Reporting
    // success when ACP rejected the request leaves a running sub-agent behind.
    await agent.closeSession(sessionId);
  }

  /**
   * Stops the sub-agents of every open session, not only the active one.
   * A session whose delegation fails is logged and skipped: one session must
   * not take the others down with it.
   */
  async stopAllAgentSessions(): Promise<void> {
    await Promise.all(
      [...this.sessions.values()].map((session) =>
        session.meta.delegation.length > 0
          ? session.stopDelegation().catch((error) => {
              this.listener.log(`stop all sub-agents: ${session.id}: ${error instanceof Error ? error.message : String(error)}`);
            })
          : undefined,
      ),
    );
  }

  /**
   * Cancels the active turn of every open session, not only the active one.
   * A session whose cancellation fails is logged and skipped: one session must
   * not take the others down with it. Sessions without a running turn are no-ops.
   */
  async cancelAllSessions(): Promise<void> {
    await Promise.all(
      [...this.sessions.values()].map((session) =>
        session.cancel().catch((error) => {
          this.listener.log(`cancel all turns: ${session.id}: ${error instanceof Error ? error.message : String(error)}`);
        }),
      ),
    );
  }

  /** Releases the ACP attachment so another Alran process can own the Session. */
  async detachForTui(id: string): Promise<void> {
    const session = this.sessions.get(id);
    if (!session) return;
    session.markDetached('This Session is open in the TUI.', 'tui');
    await this.agent?.closeSession(id).catch(() => undefined);
  }

  /** Reloads a Session the TUI may have changed. */
  async reattachSession(id: string): Promise<void> {
    await this.connect();
    await this.sessions.get(id)?.attach();
  }

  /** Lists persisted Sessions across every page. */
  async listSessions(cwd?: string, limit = 500): Promise<PersistedSessionInfo[]> {
    const agent = await this.connect();
    const sessions: PersistedSessionInfo[] = [];
    let cursor: string | undefined;
    do {
      const page = await this.withAuthCheck(() =>
        agent.listSessions({ ...(cwd ? { cwd } : {}), ...(cursor ? { cursor } : {}) }),
      );
      for (const session of page.sessions) {
        sessions.push({
          sessionId: session.sessionId,
          cwd: session.cwd,
          ...(session.title ? { title: session.title } : {}),
          ...(session.updatedAt ? { updatedAt: session.updatedAt } : {}),
        });
      }
      cursor = page.nextCursor ?? undefined;
    } while (cursor && sessions.length < limit);
    return sessions;
  }

  setActive(id: string | undefined): void {
    this.currentActiveId = id;
    this.emitTabs();
    this.listener.snapshot(id ?? '');
    if (id && this.agent?.running && this.sessions.has(id)) {
      void this.agent.activate(id).catch(() => undefined);
    }
  }

  /** Restarts the process (config or plugin reload) and reattaches open Sessions. */
  async restart(): Promise<void> {
    // A manual restart supersedes any auto-restart the agent's exit may still have scheduled.
    clearTimeout(this.restartTimer);
    this.restartTimer = undefined;
    const openSessions = [...this.sessions.values()];
    for (const session of openSessions) session.markDetached('The agent was restarted.');
    const agent = this.agent;
    this.agent = undefined;
    await agent?.stop();
    await this.connect();
    await this.reattach(openSessions);
  }

  private async reattach(sessions: readonly SessionController[]): Promise<void> {
    for (const session of sessions) {
      await session.attach().catch((error: unknown) => {
        session.pushNotice('error', `Could not reopen this Session: ${errorMessage(error)}`);
      });
    }
  }

  private async withAuthCheck<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (isAuthRequired(error)) {
        this.setConnection({ state: 'auth-required' });
        throw new AuthRequiredError();
      }
      throw error;
    }
  }

  private handleExit(info: AgentExit): void {
    if (this.disposed || info.expected) return;
    this.agent = undefined;
    // Resetting on every successful connect would let an agent that crashes right after starting
    // respawn forever; the count only restarts after a stable run.
    if (this.connectedAt > 0 && Date.now() - this.connectedAt >= STABLE_AFTER_MS) this.restarts = 0;
    const detail = `The Alran agent stopped unexpectedly${info.code === null ? '' : ` (code ${String(info.code)})`}.`;
    const open = [...this.sessions.values()];
    for (const session of open) session.markDetached(detail);
    if (this.restarts >= MAX_AUTOMATIC_RESTARTS) {
      this.setConnection({
        state: 'error',
        detail: info.lastStderr ? `${detail}\n${info.lastStderr}` : detail,
      });
      return;
    }
    this.restarts += 1;
    this.setConnection({ state: 'connecting' });
    this.restartTimer = setTimeout(() => {
      this.restartTimer = undefined;
      // A manual restart or a fresh connect already replaced the agent, and a shut-down manager
      // must not start a replacement of its own.
      if (this.disposed || this.agent?.running || this.connecting) return;
      this.connect()
        .then(() => this.reattach(open))
        .catch((error: unknown) => {
          // The auto-restart could not reconnect: show an error state so the user
          // can retry manually instead of being stuck on "connecting" forever.
          this.setConnection({ state: 'error', detail: `The Alran agent could not be restarted: ${errorMessage(error)}` });
        });
    }, 500 * this.restarts);
  }

  private handlers(): AgentHandlers {
    return {
      onUpdate: ({ sessionId, update }) => this.sessions.get(sessionId)?.handleUpdate(update),
      onPermission: (params, signal) => {
        const session = this.sessions.get(params.sessionId);
        return session
          ? session.requestPermission(params, signal)
          : Promise.resolve({ outcome: { outcome: 'cancelled' } });
      },
      onElicitation: (params, signal) => {
        const session =
          'sessionId' in params && typeof params.sessionId === 'string'
            ? this.sessions.get(params.sessionId)
            : this.active;
        return session
          ? session.requestElicitation(params, signal)
          : Promise.resolve({ action: 'cancel' });
      },
      onQueueUpdate: (sessionId, items) => this.sessions.get(sessionId)?.handleRuntimeQueue(items),
      onGoalUpdate: (sessionId, goal) => this.sessions.get(sessionId)?.handleGoal(goal),
      onDelegationUpdate: (sessionId, snapshot) =>
        this.sessions.get(sessionId)?.handleDelegation(snapshot),
      onOutputRate: (sessionId, rate) => this.sessions.get(sessionId)?.handleOutputRate(rate),
      onCurrentSession: () => undefined,
      onLog: (line) => this.listener.log(line),
      onExit: (info) => this.handleExit(info),
    };
  }

  private setConnection(state: ConnectionState): void {
    this.currentConnection = state;
    this.listener.connection(state);
  }

  private emitTabs(): void {
    const tabs = this.tabs;
    const activeId = this.currentActiveId;
    // A streaming session changes its meta (output speed, goal, delegation) several times per
    // second, and every meta change used to re-emit the tab list even when it was identical.
    // Consumers rebuild trees, re-broadcast to every webview and persist to workspace state, so
    // re-emitting an unchanged list multiplied that work for nothing. Emit only when the list or
    // the active tab actually changed.
    const key = JSON.stringify({ tabs, activeId });
    if (key === this.lastTabsKey) return;
    this.lastTabsKey = key;
    this.listener.tabs(tabs, activeId);
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    clearTimeout(this.restartTimer);
    this.restartTimer = undefined;
    for (const session of this.sessions.values()) session.dispose();
    await this.agent?.stop();
    this.agent = undefined;
  }
}
