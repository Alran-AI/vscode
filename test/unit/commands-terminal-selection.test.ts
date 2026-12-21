import { describe, expect, it, vi } from 'vitest';

// commands.ts registers every palette command; the test only drives
// alran.addTerminalSelection, so the vscode surface is a mutable clipboard,
// a command registry, and the one info message the failure path shows.
const registered = new Map<string, (...args: never[]) => unknown>();
let clipboardBox = '';
let copiedByTerminal: string | null = null;
const infoMessages: string[] = [];
const addedAttachments: unknown[] = [];

vi.mock('vscode', () => ({
  commands: {
    registerCommand: vi.fn((id: string, handler: (...args: never[]) => unknown) => {
      registered.set(id, handler);
      return { dispose: vi.fn() };
    }),
    executeCommand: vi.fn(async (command: string) => {
      // Simulate the terminal writing its selection to the clipboard.
      if (command === 'workbench.action.terminal.copySelection' && copiedByTerminal !== null) {
        clipboardBox = copiedByTerminal;
      }
    }),
  },
  env: {
    clipboard: {
      readText: vi.fn(async () => clipboardBox),
      writeText: vi.fn(async (value: string) => {
        clipboardBox = value;
      }),
    },
  },
  window: {
    showInformationMessage: vi.fn((message: string) => {
      infoMessages.push(message);
    }),
    activeTextEditor: undefined,
  },
  workspace: { asRelativePath: (value: string) => value },
}));

vi.mock('../../src/core/cli', () => ({ telemetry: { status: vi.fn(async () => ''), preview: vi.fn(async () => '') } }));
vi.mock('../../src/core/store', () => ({ itemFromPluginInfo: () => ({}), itemFromSelector: () => ({}) }));
vi.mock('../../src/shared/errors', () => ({ describeFailure: () => '' }));
vi.mock('../../src/host/context', () => ({
  textAttachment: (label: string, text: string) => ({ kind: 'text', id: 't', label, text }),
  fileAttachment: () => ({ kind: 'file', id: 'f' }),
  selectionAttachment: () => undefined,
  attachmentsFromUris: vi.fn(async () => []),
  formatDiagnostics: () => '',
}));
vi.mock('../../src/host/diff', () => ({ openChangeDiff: vi.fn(async () => undefined) }));

import { registerCommands } from '../../src/host/commands';

function register(): void {
  registerCommands({
    runtime: { output: { info: vi.fn(), warn: vi.fn(), show: vi.fn() }, cliContext: vi.fn(async () => ({})) },
    // guarded() must run the wrapped handler for the test to reach it.
    actions: { guarded: vi.fn(async (run: () => Promise<void>) => run()), documents: {} },
    hub: {
      focus: vi.fn(async () => undefined),
      addAttachments: vi.fn((attachments: unknown[]) => {
        addedAttachments.push(...attachments);
      }),
    },
    account: {},
    sessions: { refresh: vi.fn() },
    changes: { refresh: vi.fn() },
    agents: { refresh: vi.fn() },
    capabilities: { refresh: vi.fn() },
    store: { open: vi.fn(), apply: vi.fn() },
  } as never);
}

describe('alran.addTerminalSelection', () => {
  it('adds the selection to the chat when it differs from the previous clipboard', async () => {
    registered.clear();
    infoMessages.length = 0;
    addedAttachments.length = 0;
    clipboardBox = 'old clipboard content';
    copiedByTerminal = 'selected terminal text';
    register();

    await registered.get('alran.addTerminalSelection')!();

    expect(addedAttachments).toEqual([{ kind: 'text', id: 't', label: 'Terminal selection', text: 'selected terminal text' }]);
    expect(infoMessages).toHaveLength(0);
    // The user's clipboard is restored afterwards.
    expect(clipboardBox).toBe('old clipboard content');
  });

  it('adds the selection even when it equals the previous clipboard content (regression)', async () => {
    registered.clear();
    infoMessages.length = 0;
    addedAttachments.length = 0;
    clipboardBox = 'same text';
    // The terminal copies exactly what was already on the clipboard. The old
    // comparison (`text !== previous`) reported this as a failed copy; the
    // sentinel makes the real selection distinguishable from the sentinel.
    copiedByTerminal = 'same text';
    register();

    await registered.get('alran.addTerminalSelection')!();

    expect(addedAttachments).toEqual([{ kind: 'text', id: 't', label: 'Terminal selection', text: 'same text' }]);
    expect(infoMessages).toHaveLength(0);
  });

  it('reports an empty selection and restores the clipboard when nothing was copied', async () => {
    registered.clear();
    infoMessages.length = 0;
    addedAttachments.length = 0;
    clipboardBox = 'old clipboard content';
    // Nothing selected: copySelection leaves the sentinel in place.
    copiedByTerminal = null;
    register();

    await registered.get('alran.addTerminalSelection')!();

    expect(addedAttachments).toHaveLength(0);
    expect(infoMessages).toHaveLength(1);
    expect(clipboardBox).toBe('old clipboard content');
  });
});