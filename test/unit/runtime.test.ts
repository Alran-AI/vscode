import { beforeEach, describe, expect, it, vi } from 'vitest';

// AlranRuntime talks to VS Code only through a handful of APIs; the mock keeps the CLI
// resolution cache testable in plain Node, like the rest of the unit suite.
const { resolveAlranCli, readLoginShellPath, configHandlers, settings } = vi.hoisted(() => ({
  resolveAlranCli: vi.fn(),
  readLoginShellPath: vi.fn(() => undefined),
  configHandlers: [] as Array<(event: { affectsConfiguration: (key: string) => boolean }) => void>,
  settings: new Map<string, unknown>(),
}));

vi.mock('vscode', () => ({
  EventEmitter: class EventEmitter {
    readonly event = (): { dispose: () => void } => ({ dispose: () => undefined });
    fire(): void {}
    dispose(): void {}
  },
  window: {
    createOutputChannel: () => ({
      info: () => undefined,
      warn: () => undefined,
      debug: () => undefined,
      dispose: () => undefined,
    }),
  },
  workspace: {
    getConfiguration: () => ({
      get: (key: string, fallback?: unknown) => (settings.has(key) ? settings.get(key) : fallback),
      inspect: (key: string) => (settings.has(key) ? { globalValue: settings.get(key) } : undefined),
    }),
    onDidChangeConfiguration: (handler: (event: { affectsConfiguration: (key: string) => boolean }) => void) => {
      configHandlers.push(handler);
      return { dispose: () => undefined };
    },
  },
}));

vi.mock('../../src/acp/binary', () => ({
  resolveAlranCli,
  readLoginShellPath,
  spawnCommand: vi.fn(),
}));

import { AlranRuntime } from '../../src/host/runtime';

function createContext() {
  const state = new Map<string, unknown>();
  return {
    extension: { packageJSON: { version: '1.0.0' } },
    extensionUri: {},
    workspaceState: {
      get: <T>(key: string) => state.get(key) as T | undefined,
      update: vi.fn(async (key: string, value: unknown) => {
        state.set(key, value);
      }),
    },
    globalStorageUri: { fsPath: '/tmp/alran-runtime-test' },
  };
}

const RESOLVED = { displayPath: '/opt/bin/alran', source: 'path' } as never;

function changeConfig(keys: readonly string[]) {
  for (const handler of configHandlers) {
    handler({ affectsConfiguration: (key) => keys.includes(key) });
  }
}

describe('AlranRuntime CLI resolution cache', () => {
  beforeEach(() => {
    resolveAlranCli.mockReset();
    configHandlers.length = 0;
    settings.clear();
    resolveAlranCli.mockResolvedValue(RESOLVED);
  });

  it('resolves the CLI once and reuses the result', async () => {
    const runtime = new AlranRuntime(createContext() as never);
    const [first, second] = await Promise.all([runtime.resolveCli(), runtime.resolveCli()]);
    expect(first).toBe(RESOLVED);
    expect(second).toBe(RESOLVED);
    expect(resolveAlranCli).toHaveBeenCalledTimes(1);
    runtime.dispose();
  });

  it('retries a failed resolution instead of caching the failure', async () => {
    resolveAlranCli.mockRejectedValueOnce(new Error('not found'));
    const runtime = new AlranRuntime(createContext() as never);
    await expect(runtime.resolveCli()).rejects.toThrow('not found');
    // The CLI has just been installed: the next call searches again and succeeds.
    await expect(runtime.resolveCli()).resolves.toBe(RESOLVED);
    expect(resolveAlranCli).toHaveBeenCalledTimes(2);
    runtime.dispose();
  });

  it('searches again when a setting that feeds the search changes', async () => {
    const runtime = new AlranRuntime(createContext() as never);
    await runtime.resolveCli();
    changeConfig(['alran.executablePath']);
    await runtime.resolveCli();
    expect(resolveAlranCli).toHaveBeenCalledTimes(2);
    changeConfig(['alran.env']);
    await runtime.resolveCli();
    expect(resolveAlranCli).toHaveBeenCalledTimes(3);
    runtime.dispose();
  });

  it('keeps the cache for settings the search does not use', async () => {
    const runtime = new AlranRuntime(createContext() as never);
    await runtime.resolveCli();
    changeConfig(['alran.chat.sendShortcut', 'alran.mcpServers']);
    await runtime.resolveCli();
    expect(resolveAlranCli).toHaveBeenCalledTimes(1);
    runtime.dispose();
  });
});

describe('AlranRuntime system prompt arguments', () => {
  beforeEach(() => {
    settings.clear();
  });

  function appendArgs(runtime: AlranRuntime): string[] {
    return runtime.systemPromptArgs();
  }

  it('appends no style text when outputStyle is default', () => {
    settings.set('outputStyle', 'default');
    const runtime = new AlranRuntime(createContext() as never);
    expect(appendArgs(runtime)).toHaveLength(0);
    runtime.dispose();
  });

  it('appends “Be concise.” for concise', () => {
    settings.set('outputStyle', 'concise');
    const runtime = new AlranRuntime(createContext() as never);
    expect(appendArgs(runtime)).toEqual(['--append-system-prompt', 'Be concise.']);
    runtime.dispose();
  });

  it('appends “Be explanatory and thorough.” for explanatory', () => {
    settings.set('outputStyle', 'explanatory');
    const runtime = new AlranRuntime(createContext() as never);
    expect(appendArgs(runtime)).toEqual(['--append-system-prompt', 'Be explanatory and thorough.']);
    runtime.dispose();
  });

  it('appends the custom text for custom', () => {
    settings.set('outputStyle', 'custom');
    settings.set('outputStyleCustom', 'answer in short paragraphs');
    const runtime = new AlranRuntime(createContext() as never);
    expect(appendArgs(runtime)).toEqual(['--append-system-prompt', 'answer in short paragraphs']);
    runtime.dispose();
  });

  it('ignores empty custom text', () => {
    settings.set('outputStyle', 'custom');
    settings.set('outputStyleCustom', '   ');
    const runtime = new AlranRuntime(createContext() as never);
    expect(appendArgs(runtime)).toHaveLength(0);
    runtime.dispose();
  });
});

describe('AlranRuntime CLI global arguments', () => {
  beforeEach(() => {
    settings.clear();
  });

  function globalArgs(runtime: AlranRuntime): string[] {
    return runtime.globalArgs();
  }

  it('passes --rate-limit when a non-default mode is set', () => {
    settings.set('rateLimit', 'once');
    const runtime = new AlranRuntime(createContext() as never);
    expect(globalArgs(runtime)).toEqual(['--rate-limit', 'once']);
    runtime.dispose();
  });

  it('omits --rate-limit for the default mode', () => {
    settings.set('rateLimit', 'default');
    const runtime = new AlranRuntime(createContext() as never);
    expect(globalArgs(runtime)).toHaveLength(0);
    runtime.dispose();
  });
});
