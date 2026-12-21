import { describe, expect, it, vi } from 'vitest';

// AlranActions only needs a slice of the VS Code API at construction time.
vi.mock('vscode', () => ({
  window: {
    onDidCloseTerminal: () => ({ dispose: () => undefined }),
    showInformationMessage: vi.fn(async () => undefined),
  },
}));

import { AlranActions } from '../../src/host/actions';

function createActions() {
  const closeSession = vi.fn(async () => undefined);
  const setActive = vi.fn();
  // forkSession returns a SessionController; only its id is used here.
  const forkSession = vi.fn(async () => ({ id: 'side-1' }));
  const manager = {
    active: undefined as { id: string; pushNotice: (level: string, text: string) => void } | undefined,
    closeSession,
    setActive,
    forkSession,
  };
  const actions = new AlranActions(
    { manager } as never,
    {} as never,
    {} as never,
    {
      focusChat: async () => undefined,
      addAttachments: () => undefined,
      setDraft: () => undefined,
    },
  );
  return { actions, manager, closeSession, setActive, forkSession };
}

describe('side conversation bookkeeping', () => {
  it('drops the side-parent entry when a side tab is closed', async () => {
    const { actions, manager, closeSession, setActive } = createActions();
    manager.active = { id: 'main-1', pushNotice: () => undefined };
    // /btw without a question: forks the side session, submits nothing.
    await actions.sideQuestion('');
    expect(forkSessionCallWas(manager)).toBe(true);

    // Close the side tab through the normal close-tab flow, not returnToParent.
    const notices: string[] = [];
    manager.active = { id: 'side-1', pushNotice: (_level, text) => notices.push(text) };
    await actions.closeTab('side-1');
    expect(closeSession).toHaveBeenCalledWith('side-1');

    // With the entry gone, returning reports "no parent" instead of acting on a stale
    // mapping: no setActive on the (already closed) parent, no second closeSession.
    await actions.returnToParent();
    expect(notices).toContain('This Session has no parent.');
    expect(setActive).not.toHaveBeenCalled();
    expect(closeSession).toHaveBeenCalledTimes(1);
  });

  it('still returns to the parent through returnToParent', async () => {
    const { actions, manager, setActive } = createActions();
    manager.active = { id: 'main-1', pushNotice: () => undefined };
    await actions.sideQuestion('');
    manager.active = { id: 'side-1', pushNotice: () => undefined };

    await actions.returnToParent();
    expect(setActive).toHaveBeenCalledWith('main-1');
  });
});

function forkSessionCallWas(manager: { forkSession: ReturnType<typeof vi.fn> }): boolean {
  return manager.forkSession.mock.calls.length === 1;
}