import { describe, expect, it, vi } from 'vitest';

// chatParticipant.ts imports a wide graph (agent/binary/manager/model/actions)
// just for error helpers and one prompt constant; stub the heavy siblings so
// the test exercises only the handler's error/finish behaviour.
vi.mock('vscode', () => ({
  ChatResponseTurn: class ChatResponseTurn {},
  MarkdownString: class MarkdownString {
    constructor(readonly value: string) {}
  },
  Uri: { file: (path: string) => ({ scheme: 'file', path, fsPath: path }), joinPath: (b: unknown, ...s: string[]) => ({ b, s }) },
  Disposable: class Disposable {
    constructor(private readonly call: () => void) {}
    dispose(): void {
      this.call();
    }
  },
  workspace: { asRelativePath: (value: string) => value },
}));

vi.mock('../../src/acp/agent', () => ({
  errorMessage: (error: unknown) => (error instanceof Error ? error.message : String(error)),
}));
vi.mock('../../src/acp/binary', () => ({ AlranCliNotFoundError: class AlranCliNotFoundError extends Error {} }));
vi.mock('../../src/core/manager', () => ({ AuthRequiredError: class AuthRequiredError extends Error {} }));
vi.mock('../../src/shared/model', () => ({ describeTool: () => 'tool' }));
vi.mock('../../src/host/actions', () => ({ REVIEW_PROMPT: 'review the changes' }));

import { AlranChatParticipant } from '../../src/host/chatParticipant';

function makeSession(submit: () => Promise<void>) {
  return {
    id: 'sess-1',
    meta: { cwd: '/proj', status: 'idle' },
    busy: false,
    model: { items: [] },
    submit: vi.fn(submit),
    cancel: vi.fn(async () => undefined),
  };
}

function makeRuntime(session: ReturnType<typeof makeSession>) {
  return {
    manager: { sessions: new Map<string, unknown>(), newSession: vi.fn(async () => session) },
    onDidChangeItems: vi.fn(() => ({ dispose: vi.fn() })),
    restoreTabs: vi.fn(async () => undefined),
    defaultCwd: vi.fn(() => '/proj'),
    output: { warn: vi.fn(), info: vi.fn(), show: vi.fn() },
  };
}

function makeStream() {
  return { markdown: vi.fn(), button: vi.fn(), progress: vi.fn(), reference: vi.fn() };
}

const token = { onCancellationRequested: vi.fn(() => ({ dispose: vi.fn() })), isCancellationRequested: false };
const request = { command: undefined, prompt: 'do the thing', references: [] };
const context = { history: [] };

describe('AlranChatParticipant handler error path', () => {
  it('still finishes with session metadata and the continue button when submit rejects', async () => {
    const session = makeSession(async () => {
      throw new Error('submit exploded');
    });
    const participant = new AlranChatParticipant(makeRuntime(session) as never);
    const stream = makeStream();

    const result = await participant.handler(request as never, context as never, stream as never, token as never);

    // The error is surfaced to the user…
    expect(stream.markdown).toHaveBeenCalledWith('submit exploded');
    // …and finish() ran: the conversation keeps its session link and the
    // "Open in the Alran chat" button. Without the catch, submit's rejection
    // escaped the handler and both of these were lost.
    expect(result).toMatchObject({ metadata: { alranSessionId: 'sess-1', cwd: '/proj' } });
    expect(stream.button).toHaveBeenCalledWith(expect.objectContaining({ command: 'alran.showSession' }));
  });

  it('does not turn a successful submit into an error response', async () => {
    const session = makeSession(async () => undefined);
    const participant = new AlranChatParticipant(makeRuntime(session) as never);
    const stream = makeStream();

    const result = await participant.handler(request as never, context as never, stream as never, token as never);

    expect(stream.markdown).not.toHaveBeenCalledWith('submit exploded');
    expect(result).toMatchObject({ metadata: { alranSessionId: 'sess-1' } });
    expect(stream.button).toHaveBeenCalledWith(expect.objectContaining({ command: 'alran.showSession' }));
  });
});