import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { Readable, Writable } from 'node:stream';

import * as acp from '@agentclientprotocol/sdk';

import { spawnCommand, type ResolvedCli } from './binary';
import { StderrForwarder } from './stderr-forwarder';

/** JSON-RPC code ACP uses when `alran login` has not been completed. */
export const AUTH_REQUIRED_CODE = -32000;

export const EXTENSION_NAMESPACE = 'alran-code/extensions';
const EXTENSION_VERSION = 1;
/** The CLI tells the client the output speed the provider measured (the figure its own terminal UI shows). */
export const OUTPUT_RATE_NOTIFICATION = 'alran/session/output_rate_update';

export interface AgentLaunchOptions {
  readonly cli: ResolvedCli;
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
  /** Extra arguments placed before the `acp` subcommand (for example `--lane`). */
  readonly globalArgs?: readonly string[];
  /** Arguments after the `acp` subcommand (system prompt overrides). */
  readonly acpArgs?: readonly string[];
  readonly clientVersion?: string;
  /** How long the agent may take to answer `initialize` before it is stopped; default one minute. */
  readonly initializeTimeoutMs?: number;
}

/** A cold start of the CLI is seconds; a minute without an answer is a hung process, not a slow one. */
const DEFAULT_INITIALIZE_TIMEOUT_MS = 60_000;

/** How long the process gets to honour SIGTERM before it is SIGKILLed. */
const SIGKILL_AFTER_MS = 3_000;
/**
 * Node emits `close` only once the stdio streams are done with, and a descendant that inherited
 * the piped stdio keeps them open after the SIGKILL; past this grace after the SIGKILL, `stop()`
 * settles regardless so a stuck pipe cannot hang the caller for ever.
 */
const CLOSE_GRACE_MS = 5_000;
/** Control calls are answered in seconds; thirty without an answer is a hung process, not a slow one. */
const CONTROL_REQUEST_TIMEOUT_MS = 30_000;

export interface AgentHandlers {
  onUpdate(params: acp.SessionNotification): void;
  onPermission(
    params: acp.RequestPermissionRequest,
    signal: AbortSignal,
  ): Promise<acp.RequestPermissionResponse>;
  onElicitation(
    params: acp.CreateElicitationRequest,
    signal: AbortSignal,
  ): Promise<acp.CreateElicitationResponse>;
  onQueueUpdate(sessionId: string, items: readonly RuntimeQueueItem[]): void;
  onGoalUpdate(sessionId: string, goal: unknown): void;
  onDelegationUpdate(sessionId: string, snapshot: DelegationSnapshot): void;
  onOutputRate(sessionId: string, rate: CliOutputRate): void;
  onCurrentSession(sessionId: string | null): void;
  onLog(line: string): void;
  onExit(info: AgentExit): void;
}

/** Output tokens over decode time as the provider measured them; `estimated` is false for a measured figure. */
export interface CliOutputRate {
  readonly tokensPerSecond: number;
  readonly estimated: boolean;
}

export interface AgentExit {
  readonly code: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly expected: boolean;
  readonly lastStderr: string;
}

export interface RuntimeQueueItem {
  readonly itemId: string;
  readonly sessionId: string;
  readonly status: string;
  readonly source?: string;
  readonly reviewRequest?: { readonly scope: 'local_changes' };
  readonly content?: string;
  readonly attachments?: readonly unknown[];
  readonly failedReason?: string;
}

export interface DelegatedAgent {
  readonly sessionId: string;
  readonly parentSessionId: string;
  readonly agentName?: string;
  readonly task?: string;
  readonly status: string;
  readonly errorMessage?: string;
}

export interface DelegationSnapshot {
  readonly rootSessionId: string;
  readonly members: readonly DelegatedAgent[];
}

export interface DelegationStopReceipt {
  readonly rootStopped: boolean;
  readonly stoppedSessionIds: readonly string[];
  readonly activeSessionIds: readonly string[];
  readonly failedSessionIds: readonly string[];
}

export interface GoalPatch {
  readonly status?: 'active' | 'paused' | 'blocked' | 'complete' | 'budget_limited';
  readonly objective?: string;
  readonly tokenBudget?: number | null;
}

const identity = <T>(value: unknown): T => value as T;
const STDERR_TAIL_BYTES = 8_192;

/**
 * One `alran acp` process and its ACP connection. Free of `vscode` imports so
 * the protocol layer can be tested against the real CLI in plain Node.
 */
export class AlranAgent {
  private child: ChildProcessWithoutNullStreams | undefined;
  private connection: acp.ClientConnection | undefined;
  private stopping = false;
  private stderrTail = '';
  initializeResult: acp.InitializeResponse | undefined;

  constructor(
    private readonly options: AgentLaunchOptions,
    private readonly handlers: AgentHandlers,
  ) {}

  get running(): boolean {
    return this.child !== undefined && this.child.exitCode === null;
  }

  get version(): string | undefined {
    return this.initializeResult?.agentInfo?.version;
  }

  get extensionMethods(): ReadonlySet<string> {
    const raw = this.initializeResult?._meta?.[EXTENSION_NAMESPACE] as
      | { readonly methods?: readonly string[] }
      | undefined;
    return new Set(raw?.methods ?? []);
  }

  /** The durable Runtime queue is available only when the complete management API is advertised. */
  get supportsRuntimeQueue(): boolean {
    const methods = this.extensionMethods;
    return [
      'alran/session/queue/list',
      'alran/session/queue/enqueue',
      'alran/session/queue/update',
      'alran/session/queue/delete',
      'alran/session/queue/steer',
    ].every((method) => methods.has(method));
  }

  /** The notifications this CLI says it sends (an older CLI sends fewer). */
  get extensionNotifications(): ReadonlySet<string> {
    const raw = this.initializeResult?._meta?.[EXTENSION_NAMESPACE] as
      | { readonly notifications?: readonly string[] }
      | undefined;
    return new Set(raw?.notifications ?? []);
  }

  private get agent(): acp.ClientContext {
    if (!this.connection) throw new Error('The Alran agent is not connected.');
    return this.connection.agent;
  }

  /**
   * A request with a deadline. `initialize` carries its own in `start()`, and `prompt` runs for
   * minutes by nature; everything routed through here is a control call the agent answers in
   * seconds, so a process that hangs without exiting surfaces as an error instead of leaving the
   * caller pending for ever. The underlying request keeps running; only the waiter gives up.
   */
  private request<T>(method: string, params: unknown): Promise<T> {
    const call = this.agent.request(method, params) as Promise<T>;
    let timer: NodeJS.Timeout | undefined;
    const noAnswer = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(
          new Error(
            `The Alran agent did not answer ${method} within ${Math.round(CONTROL_REQUEST_TIMEOUT_MS / 1000)} seconds.`,
          ),
        );
      }, CONTROL_REQUEST_TIMEOUT_MS);
    });
    return Promise.race([call, noAnswer]).finally(() => clearTimeout(timer));
  }

  async start(): Promise<acp.InitializeResponse> {
    const { cli, cwd, env, globalArgs = [], acpArgs = [] } = this.options;
    const spawnSpec = spawnCommand(cli, [...globalArgs, 'acp', ...acpArgs]);
    const child = spawn(spawnSpec.command, [...spawnSpec.args], {
      cwd,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      windowsVerbatimArguments: spawnSpec.windowsVerbatim === true,
    });
    this.child = child;

    const spawnFailure = new Promise<never>((_, reject) => {
      child.once('error', (error) => {
        reject(new Error(`Could not start ${cli.displayPath}: ${error.message}`));
      });
    });
    child.stderr.setEncoding('utf8');
    // A chatty CLI must not grow the OutputChannel without bound for the session's
    // lifetime: rate-limit the forwarding. The 8 KB tail still keeps the raw bytes
    // for crash diagnostics, and the handler contract is unchanged.
    const stderrForwarder = new StderrForwarder((line) => this.handlers.onLog(line));
    child.stderr.on('data', (chunk: string) => {
      this.stderrTail = (this.stderrTail + chunk).slice(-STDERR_TAIL_BYTES);
      for (const line of chunk.split(/\r?\n/u)) if (line.trim()) stderrForwarder.write(line);
    });
    const exited = new Promise<never>((_, reject) => {
      child.once('close', (code, signal) => {
        const info: AgentExit = {
          code,
          signal,
          expected: this.stopping,
          lastStderr: this.stderrTail.trim(),
        };
        this.child = undefined;
        this.connection?.close(new Error('The Alran agent process exited.'));
        this.connection = undefined;
        this.handlers.onExit(info);
        const codePart = code === null ? '' : ` (code ${String(code)})`;
        reject(
          new Error(
            `The Alran agent exited during startup${codePart}.${info.lastStderr ? `\n${info.lastStderr}` : ''}`,
          ),
        );
      });
    });
    // Rejections are consumed by the startup race; later ones have no listener.
    spawnFailure.catch(() => undefined);
    exited.catch(() => undefined);

    child.stdin.on('error', () => undefined);
    const stream = acp.ndJsonStream(
      Writable.toWeb(child.stdin) as WritableStream<Uint8Array>,
      Readable.toWeb(child.stdout) as unknown as ReadableStream<Uint8Array>,
    );
    this.connection = this.buildClient().connect(stream);
    void this.connection.closed.catch(() => undefined);

    const initialize = this.agent.request(acp.methods.agent.initialize, {
      protocolVersion: acp.PROTOCOL_VERSION,
      clientInfo: {
        name: 'alran-vscode',
        title: 'Alran Code for VS Code',
        version: this.options.clientVersion ?? '0.0.0',
      },
      clientCapabilities: {
        auth: { terminal: true },
        elicitation: { form: {} },
        plan: {},
        _meta: {
          [EXTENSION_NAMESPACE]: { version: EXTENSION_VERSION, notifications: true },
          'terminal-auth': true,
        },
      },
    });
    // Without a deadline a process that starts and then says nothing leaves the chat on
    // "connecting" for ever: the spawn did not fail and the process did not exit.
    const timeoutMs = this.options.initializeTimeoutMs ?? DEFAULT_INITIALIZE_TIMEOUT_MS;
    let timer: NodeJS.Timeout | undefined;
    let timedOut = false;
    const noAnswer = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        reject(
          new Error(
            `The Alran agent did not answer within ${Math.round(timeoutMs / 1000)} seconds of starting.${
              this.stderrTail.trim() ? `\n${this.stderrTail.trim()}` : ''
            }`,
          ),
        );
      }, timeoutMs);
    });
    noAnswer.catch(() => undefined);
    try {
      this.initializeResult = await Promise.race([initialize, spawnFailure, exited, noAnswer]);
    } catch (error) {
      // A process that was given up on must not be left running behind the error.
      if (timedOut) await this.stop();
      throw error;
    } finally {
      clearTimeout(timer);
    }
    return this.initializeResult;
  }

  private buildClient(): acp.ClientApp {
    const { handlers } = this;
    return acp
      .client({ name: 'alran-vscode' })
      .onNotification(acp.methods.client.session.update, ({ params }) => {
        handlers.onUpdate(params);
      })
      .onRequest(acp.methods.client.session.requestPermission, ({ params, signal }) =>
        handlers.onPermission(params, signal),
      )
      .onRequest(acp.methods.client.elicitation.create, ({ params, signal }) =>
        handlers.onElicitation(params, signal),
      )
      .onNotification(
        'alran/session/queue_update',
        identity<{ sessionId: string; items: RuntimeQueueItem[] }>,
        ({ params }) => handlers.onQueueUpdate(params.sessionId, params.items),
      )
      .onNotification(
        'alran/session/goal_update',
        identity<{ sessionId: string; goal: unknown }>,
        ({ params }) => handlers.onGoalUpdate(params.sessionId, params.goal),
      )
      .onNotification(
        'alran/session/delegation_update',
        identity<{ sessionId: string; snapshot: DelegationSnapshot }>,
        ({ params }) => handlers.onDelegationUpdate(params.sessionId, params.snapshot),
      )
      .onNotification(
        OUTPUT_RATE_NOTIFICATION,
        identity<{ sessionId: string; tokensPerSecond: number; estimated?: boolean }>,
        ({ params }) => {
          if (typeof params.tokensPerSecond !== 'number' || !Number.isFinite(params.tokensPerSecond) || params.tokensPerSecond <= 0) return;
          handlers.onOutputRate(params.sessionId, {
            tokensPerSecond: params.tokensPerSecond,
            estimated: params.estimated === true,
          });
        },
      )
      .onNotification(
        'alran/session/current_session_update',
        identity<{ sessionId: string | null }>,
        ({ params }) => handlers.onCurrentSession(params.sessionId),
      );
  }

  /** Stops the process, escalating when it ignores SIGTERM. */
  async stop(): Promise<void> {
    const child = this.child;
    if (!child) return;
    this.stopping = true;
    // A process that already exited never emits close again; don't wait for it. A process killed
    // by a signal keeps `exitCode === null`, so check `signalCode` too.
    if (child.exitCode !== null || child.signalCode !== null) {
      this.child = undefined;
      return;
    }
    const closed = new Promise<void>((resolve) => child.once('close', () => resolve()));
    this.connection?.close(new Error('The Alran agent is shutting down.'));
    child.kill('SIGTERM');
    const killTimer = setTimeout(() => child.kill('SIGKILL'), SIGKILL_AFTER_MS);
    // A killed process whose descendants still hold the piped stdio never emits `close`
    // (see src/core/cli.ts, which settles the same way); bound the wait so stop() always settles.
    let graceTimer: NodeJS.Timeout | undefined;
    const grace = new Promise<void>((resolve) => {
      graceTimer = setTimeout(resolve, SIGKILL_AFTER_MS + CLOSE_GRACE_MS);
    });
    await Promise.race([closed, grace]);
    clearTimeout(killTimer);
    clearTimeout(graceTimer);
  }

  newSession(cwd: string, mcpServers: acp.McpServer[]): Promise<acp.NewSessionResponse> {
    return this.request(acp.methods.agent.session.new, { cwd, mcpServers });
  }

  listSessions(params: { cwd?: string; cursor?: string }): Promise<acp.ListSessionsResponse> {
    return this.request(acp.methods.agent.session.list, params);
  }

  loadSession(sessionId: string, cwd: string, mcpServers: acp.McpServer[]): Promise<acp.LoadSessionResponse> {
    return this.request(acp.methods.agent.session.load, { sessionId, cwd, mcpServers });
  }

  forkSession(sessionId: string, cwd: string, mcpServers: acp.McpServer[]): Promise<acp.ForkSessionResponse> {
    return this.request(acp.methods.agent.session.fork, { sessionId, cwd, mcpServers });
  }

  closeSession(sessionId: string): Promise<acp.CloseSessionResponse> {
    return this.request(acp.methods.agent.session.close, { sessionId });
  }

  prompt(sessionId: string, prompt: acp.ContentBlock[]): Promise<acp.PromptResponse> {
    return this.agent.request(acp.methods.agent.session.prompt, { sessionId, prompt });
  }

  cancel(sessionId: string): Promise<void> {
    return this.agent.notify(acp.methods.agent.session.cancel, { sessionId });
  }

  setMode(sessionId: string, modeId: string): Promise<acp.SetSessionModeResponse> {
    return this.request(acp.methods.agent.session.setMode, { sessionId, modeId });
  }

  setConfigOption(
    sessionId: string,
    configId: string,
    value: string,
  ): Promise<acp.SetSessionConfigOptionResponse> {
    return this.request(acp.methods.agent.session.setConfigOption, {
      sessionId,
      configId,
      value,
    });
  }

  activate(sessionId: string): Promise<unknown> {
    return this.request('alran/session/activate', { sessionId });
  }

  steer(
    sessionId: string,
    text: string,
    clientRequestId?: string,
  ): Promise<{ turnId: string; mode: string }> {
    return this.request('alran/session/steer', {
      sessionId,
      text,
      ...(clientRequestId ? { clientRequestId } : {}),
    });
  }

  listQueued(sessionId: string): Promise<{ items: RuntimeQueueItem[] }> {
    return this.request('alran/session/queue/list', { sessionId });
  }

  enqueueQueued(sessionId: string, text: string): Promise<{ itemId: string; status?: string }> {
    return this.request('alran/session/queue/enqueue', { sessionId, text });
  }

  updateQueued(
    sessionId: string,
    itemId: string,
    text: string,
  ): Promise<{ item: RuntimeQueueItem | null }> {
    return this.request('alran/session/queue/update', { sessionId, itemId, text });
  }

  deleteQueued(sessionId: string, itemId: string): Promise<{ item: RuntimeQueueItem | null }> {
    return this.request('alran/session/queue/delete', { sessionId, itemId });
  }

  steerQueued(sessionId: string, itemId: string): Promise<{ queueItemId: string; turnId: string }> {
    return this.request('alran/session/queue/steer', { sessionId, itemId });
  }

  getGoal(sessionId: string): Promise<{ goal: unknown }> {
    return this.request('alran/session/goal/get', { sessionId });
  }

  createGoal(sessionId: string, objective: string, tokenBudget?: number | null): Promise<{ goal: unknown }> {
    return this.request('alran/session/goal/create', {
      sessionId,
      objective,
      ...(tokenBudget !== undefined ? { tokenBudget } : {}),
    });
  }

  patchGoal(sessionId: string, patch: GoalPatch): Promise<{ goal: unknown }> {
    return this.request('alran/session/goal/patch', { sessionId, ...patch });
  }

  clearGoal(sessionId: string): Promise<{ cleared: boolean }> {
    return this.request('alran/session/goal/clear', { sessionId });
  }

  getDelegation(sessionId: string): Promise<{ snapshot: DelegationSnapshot }> {
    return this.request('alran/session/delegation/get', { sessionId });
  }

  stopDelegation(sessionId: string): Promise<{ receipt: DelegationStopReceipt }> {
    return this.request('alran/session/delegation/stop', { sessionId });
  }
}

export function isAuthRequired(error: unknown): boolean {
  return (
    error instanceof acp.RequestError
      ? error.code === AUTH_REQUIRED_CODE
      : (error as { code?: unknown } | undefined)?.code === AUTH_REQUIRED_CODE
  );
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error) {
    return String((error as { message: unknown }).message);
  }
  return String(error);
}
