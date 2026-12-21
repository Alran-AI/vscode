import { beforeEach, describe, expect, it, vi } from 'vitest';

// PanelHost talks to VS Code only through a handful of APIs; the mock keeps the
// page-loading logic testable in plain Node, like the rest of the unit suite.
const { executeCommand } = vi.hoisted(() => ({ executeCommand: vi.fn(async () => undefined) }));

vi.mock('vscode', () => ({
  ThemeIcon: class ThemeIcon {
    constructor(readonly id: string) {}
  },
  TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
  EventEmitter: class EventEmitter {
    private readonly listeners: Array<(value: never) => void> = [];
    readonly event = (listener: (value: never) => void): { dispose: () => void } => {
      this.listeners.push(listener);
      return { dispose: () => undefined };
    };
    fire(value: never): void {
      for (const listener of [...this.listeners]) listener(value);
    }
    dispose(): void {
      this.listeners.length = 0;
    }
  },
  commands: { executeCommand },
}));

import { PanelHost } from '../../src/host/panels';
import type { AccountService } from '../../src/host/account';
import type { AlranRuntime } from '../../src/host/runtime';

function fakeTree(nodes: readonly unknown[] = [], gate?: Promise<void>) {
  return {
    async getChildren(parent?: unknown): Promise<readonly unknown[]> {
      if (gate) await gate;
      return parent === undefined ? nodes : [];
    },
    getTreeItem(): { label: string } {
      return { label: 'row' };
    },
    onDidChangeTreeData(): { dispose: () => void } {
      return { dispose: () => undefined };
    },
  };
}

function createHost(options: { signedIn?: boolean; changesGate?: Promise<void> } = {}) {
  const trees = {
    sessions: fakeTree(),
    changes: fakeTree([], options.changesGate),
    agents: fakeTree(),
    capabilities: fakeTree(),
    account: fakeTree(),
  };
  return new PanelHost({} as unknown as AlranRuntime, { signedIn: options.signedIn ?? true } as unknown as AccountService, trees as never);
}

describe('PanelHost toolbar invocations', () => {
  beforeEach(() => executeCommand.mockClear());

  it('keeps another page’s buttons when a different page is built', async () => {
    const host = createHost();
    await host.build('changes');
    // The editor shows another page while the sidebar still shows Changes.
    await host.build('account');
    await host.runToolbar('changes:tb:alran.refreshChanges');
    expect(executeCommand).toHaveBeenCalledWith('alran.refreshChanges');
    host.dispose();
  });

  it('registers the building page’s buttons before its rows finish loading', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const host = createHost({ changesGate: gate });
    const building = host.build('changes');
    // Rows are still loading; the toolbar must already work.
    await host.runToolbar('changes:tb:alran.refreshChanges');
    expect(executeCommand).toHaveBeenCalledWith('alran.refreshChanges');
    release();
    await building;
    host.dispose();
  });

  it('replaces a page’s own buttons when it reloads', async () => {
    const host = createHost();
    await host.build('account');
    await host.runToolbar('account:tb:alran.refreshAccount');
    expect(executeCommand).toHaveBeenCalledWith('alran.refreshAccount');
    host.dispose();
  });

  it('leaves out account buttons that do not apply while signed out', async () => {
    const signedOut = createHost({ signedIn: false });
    await signedOut.build('account');
    await signedOut.runToolbar('account:tb:alran.openBilling');
    expect(executeCommand).not.toHaveBeenCalled();
    await signedOut.runToolbar('account:tb:alran.refreshAccount');
    expect(executeCommand).toHaveBeenCalledWith('alran.refreshAccount');
    signedOut.dispose();

    const signedIn = createHost({ signedIn: true });
    await signedIn.build('account');
    await signedIn.runToolbar('account:tb:alran.openBilling');
    expect(executeCommand).toHaveBeenCalledWith('alran.openBilling');
    signedIn.dispose();
  });

  it('registers empty-state buttons for the page it builds', async () => {
    const host = createHost();
    // The sessions tree is empty, so the view carries its empty-state actions.
    await host.build('sessions');
    await host.runToolbar('sessions:empty:alran.resumeSession');
    expect(executeCommand).toHaveBeenCalledWith('alran.resumeSession');
    host.dispose();
  });
});

describe('PanelHost load freshness', () => {
  it('rebuilds a page whose tree changed while the load was in flight', async () => {
    // The first getChildren hangs on a gate; the tree fires a change while the
    // load runs. When the gate opens, the captured (stale) rows must be
    // discarded and the page rebuilt from the tree's current data instead.
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let fireChange: (() => void) | undefined;
    let calls = 0;
    const changesTree = {
      async getChildren(parent?: unknown): Promise<readonly unknown[]> {
        calls += 1;
        if (calls === 1) await gate;
        // First (stale) read saw no rows; the rebuild sees one.
        return parent === undefined ? (calls === 1 ? [] : ['fresh-node']) : [];
      },
      getTreeItem(): { label: string } {
        return { label: 'row' };
      },
      onDidChangeTreeData(listener: () => void): { dispose: () => void } {
        fireChange = listener;
        return { dispose: () => undefined };
      },
    };
    const host = new PanelHost(
      {} as unknown as AlranRuntime,
      { signedIn: true } as unknown as AccountService,
      {
        sessions: fakeTree(),
        changes: changesTree,
        agents: fakeTree(),
        capabilities: fakeTree(),
        account: fakeTree(),
      } as never,
    );
    const building = host.build('changes');
    fireChange?.();
    release();
    const view = await building;
    expect(view.page).toBe('changes');
    // The stale empty read was dropped; the rebuilt view has the fresh row.
    expect(view.rows).toHaveLength(1);
    host.dispose();
  });
});

describe('PanelHost badges', () => {
  it('counts every active sub-agent status, matching the live area', () => {
    const runtime = {
      manager: {
        active: {
          meta: {
            delegation: [
              { sessionId: 'a', status: 'running' },
              { sessionId: 'b', status: 'queued' },
              { sessionId: 'c', status: 'in_progress' },
              { sessionId: 'd', status: 'completed' },
            ],
          },
          changes: { list: () => [1, 2] },
        },
      },
    };
    const host = new PanelHost(
      runtime as unknown as AlranRuntime,
      {} as unknown as AccountService,
      {
        sessions: fakeTree(),
        changes: fakeTree(),
        agents: fakeTree(),
        capabilities: fakeTree(),
        account: fakeTree(),
      } as never,
    );
    // 'in_progress' counts too: the badge and the chat's sub-agent rows use
    // the same predicate, so they can never disagree.
    expect(host.badges()).toEqual({ changes: 2, agents: 3 });
    host.dispose();
  });
});