import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import os from 'node:os';

const harness = vi.hoisted(() => ({
  showInformationMessage: vi.fn(async () => undefined),
}));

// AlranActions talks to VS Code only through a handful of APIs; the mock keeps the
// session and terminal logic testable in plain Node, like actions-robustness.test.ts.
vi.mock('vscode', () => ({
  window: {
    onDidCloseTerminal: () => ({ dispose: () => undefined }),
    showInformationMessage: harness.showInformationMessage,
    createTerminal: () => ({ show: vi.fn(), exitStatus: undefined }),
  },
  env: { openExternal: vi.fn(async () => true) },
}));

import { AlranActions } from '../../src/host/actions';
import { enableTestHooks } from '../../src/host/account';

type FakeSession = { id: string; busy: boolean; pushNotice: ReturnType<typeof vi.fn>; meta: { title: string } };

function fakeSession(): FakeSession {
  return { id: 'session-1', busy: false, pushNotice: vi.fn(), meta: { title: 'Session' } };
}

function fakeManager(session: FakeSession) {
  return {
    sessions: new Map([[session.id, session]]),
    get active() {
      return session;
    },
    setActive: vi.fn(),
  } as never;
}

const hooks = {
  focusChat: async () => undefined,
  addAttachments: () => undefined,
  setDraft: () => undefined,
};

function makeActions(manager: ReturnType<typeof fakeManager>): AlranActions {
  return new AlranActions({ manager } as never, {} as never, {} as never, hooks);
}

describe('AlranActions.feedback', () => {
  let logFile: string;

  beforeEach(async () => {
    harness.showInformationMessage.mockClear();
    enableTestHooks(true);
    logFile = path.join(os.tmpdir(), `alran-feedback-test-${Date.now()}.txt`);
    await fs.writeFile(logFile, '');
    // openExternalUrl appends the URL here instead of launching a browser.
    process.env.ALRAN_TEST_OPEN_EXTERNAL_LOG = logFile;
  });

  afterEach(async () => {
    delete process.env.ALRAN_TEST_OPEN_EXTERNAL_LOG;
    try {
      await fs.unlink(logFile);
    } catch {
      /* ignore */
    }
  });

  it('warns on an empty message and opens nothing', async () => {
    const session = fakeSession();
    const actions = makeActions(fakeManager(session));
    await actions.feedback('');
    expect(session.pushNotice).toHaveBeenCalledWith('warning', 'Usage: /feedback <message>');
    expect((await fs.readFile(logFile, 'utf8')).trim()).toBe('');
  });

  it('opens the feedback issue with the message pre-filled', async () => {
    const session = fakeSession();
    const actions = makeActions(fakeManager(session));
    await actions.feedback('Great tool!');
    const log = (await fs.readFile(logFile, 'utf8')).trim();
    expect(log).toContain('https://github.com/Alran-AI/vscode/issues/new');
    expect(log).toContain('title=Feedback');
    expect(log).toContain('body=');
    expect(session.pushNotice).toHaveBeenCalledWith('info', 'Feedback opened — thanks!');
  });
});
