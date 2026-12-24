import { beforeEach, describe, expect, it, vi } from 'vitest';

// AccountService talks to VS Code and the CLI through a small surface; the mocks keep the
// refresh/sign-in/sign-out races testable in plain Node, like the rest of the unit suite.
const mocks = vi.hoisted(() => ({
  status: vi.fn(),
  usage: vi.fn(),
  models: vi.fn(),
  companies: vi.fn(),
  billing: vi.fn(),
  logout: vi.fn(),
  startLogin: vi.fn(),
  providersList: vi.fn(),
}));

vi.mock('vscode', () => ({
  EventEmitter: class EventEmitter {
    private listeners: Array<(event: never) => void> = [];
    readonly event = (listener: (event: never) => void): { dispose: () => void } => {
      this.listeners.push(listener);
      return { dispose: () => undefined };
    };
    fire(event: never): void {
      for (const listener of [...this.listeners]) listener(event);
    }
    dispose(): void {
      this.listeners = [];
    }
  },
  Disposable: {
    from: (...items: Array<{ dispose(): void }>) => ({
      dispose: () => {
        for (const item of items) item.dispose();
      },
    }),
  },
  ProgressLocation: { Notification: 15, Window: 10 },
  UIKind: { Desktop: 1, Web: 2 },
  window: {
    withProgress: (
      _options: unknown,
      task: (progress: { report(): void }, token: { onCancellationRequested(): void }) => Promise<unknown>,
    ) => task({ report: () => undefined }, { onCancellationRequested: () => undefined }),
    showInformationMessage: vi.fn(async () => undefined),
    showErrorMessage: vi.fn(async () => undefined),
    showWarningMessage: vi.fn(async () => undefined),
    showQuickPick: vi.fn(async () => undefined),
    showInputBox: vi.fn(async () => undefined),
  },
  env: {
    remoteName: undefined,
    uiKind: 1,
    openExternal: vi.fn(async () => true),
    clipboard: { writeText: vi.fn(async () => undefined) },
  },
  commands: { executeCommand: vi.fn(async () => undefined) },
  authentication: { registerAuthenticationProvider: vi.fn(() => ({ dispose: () => undefined })) },
}));

vi.mock('../../src/core/account', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/core/account')>();
  return {
    ...actual,
    account: {
      ...actual.account,
      status: mocks.status,
      usage: mocks.usage,
      models: mocks.models,
      companies: mocks.companies,
      billing: mocks.billing,
      logout: mocks.logout,
    },
    startLogin: mocks.startLogin,
  };
});

vi.mock('../../src/core/cli', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/core/cli')>();
  return { ...actual, providers: { ...actual.providers, list: mocks.providersList } };
});

import { window } from 'vscode';

import { LoginCancelledError, type AccountStatus } from '../../src/core/account';
import { AccountService, OttiliAuthenticationProvider } from '../../src/host/account';

const SIGNED_OUT: AccountStatus = { signedIn: false };
const SIGNED_IN: AccountStatus = {
  signedIn: true,
  name: 'Ada',
  subjectId: 'subject-1',
  projectId: null,
  sessionExpiresAt: null,
};

/** Lets a test hold the first `auth status` call open until it says so. */
function gatedFirstStatus(captured: () => AccountStatus): { entered: Promise<void>; release: () => void } {
  let enteredResolve!: () => void;
  let releaseResolve!: () => void;
  const entered = new Promise<void>((resolve) => {
    enteredResolve = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    releaseResolve = resolve;
  });
  let calls = 0;
  mocks.status.mockImplementation(async () => {
    calls += 1;
    const snapshot = captured();
    if (calls === 1) {
      enteredResolve();
      await gate;
    }
    return snapshot;
  });
  return { entered, release: releaseResolve };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function createService() {
  const runtime = {
    cliContext: vi.fn(async () => ({}) as never),
    dataDir: () => '/tmp/alran-account-service-test-no-such-dir',
    output: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), show: vi.fn() },
    onDidChangeTurn: vi.fn(() => ({ dispose: () => undefined })),
  };
  const service = new AccountService(runtime as unknown as ConstructorParameters<typeof AccountService>[0]);
  const onCredentialsChanged = vi.fn(async () => undefined);
  service.onCredentialsChanged = onCredentialsChanged;
  return { service, runtime, onCredentialsChanged };
}

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.status.mockResolvedValue(SIGNED_OUT);
  mocks.usage.mockResolvedValue(undefined);
  mocks.models.mockResolvedValue(undefined);
  mocks.companies.mockResolvedValue(undefined);
  mocks.billing.mockResolvedValue(undefined);
  mocks.providersList.mockResolvedValue(undefined);
  mocks.logout.mockResolvedValue('');
});

describe('refresh dedupe races', () => {
  it('sign-out settles only after a refresh that started after the logout', async () => {
    // The server state flips when the logout runs; the in-flight refresh captured
    // the signed-in state before that, exactly the snapshot a stale wait would see.
    let serverSignedIn = true;
    const gate = gatedFirstStatus(() => (serverSignedIn ? SIGNED_IN : SIGNED_OUT));
    mocks.logout.mockImplementation(async () => {
      serverSignedIn = false;
      return '';
    });
    const { service } = createService();

    const inflight = service.refresh();
    await gate.entered;
    const signOut = service.signOut({ confirm: false });
    gate.release();

    await expect(inflight).resolves.toBeUndefined();
    await expect(signOut).resolves.toBe(true);
    expect(service.signedIn).toBe(false);
    expect(service.snapshot.status?.signedIn).toBe(false);
    expect(service.snapshot.credits).toBeUndefined();
  });

  it('sign-in reports success when a refresh was already in flight during the OAuth flow', async () => {
    let serverSignedIn = false;
    const gate = gatedFirstStatus(() => (serverSignedIn ? SIGNED_IN : SIGNED_OUT));
    mocks.startLogin.mockImplementation(() => {
      // The OAuth flow completes while the pre-login refresh is still in flight.
      serverSignedIn = true;
      return { done: Promise.resolve({ message: 'Signed in.', alreadySignedIn: false }), cancel: () => undefined };
    });
    const { service, onCredentialsChanged } = createService();

    const inflight = service.refresh();
    await gate.entered;
    const signIn = service.signIn();
    // Let doSignIn run up to its `await this.refresh({ usage: true })`.
    await tick();
    gate.release();

    await expect(inflight).resolves.toBeUndefined();
    await expect(signIn).resolves.toBe(true);
    expect(service.signedIn).toBe(true);
    expect(mocks.status).toHaveBeenCalledTimes(2);
    expect(onCredentialsChanged).toHaveBeenCalledTimes(1);
    expect(window.showInformationMessage).toHaveBeenCalledWith('Signed in to Ottili as Ada.');
  });

  it('runs requests made during a refresh as one coalesced trailing refresh', async () => {
    const gate = gatedFirstStatus(() => SIGNED_OUT);
    const { service } = createService();

    const first = service.refresh();
    await gate.entered;
    const second = service.refresh({ usage: true });
    const third = service.refresh();
    gate.release();

    await expect(Promise.all([first, second, third])).resolves.toBeDefined();
    // One refresh for the burst, one trailing refresh for the requests that
    // arrived during it — not one per caller.
    expect(mocks.status).toHaveBeenCalledTimes(2);
  });

  it('applies a plain refresh and clears credits when signed out', async () => {
    mocks.status.mockResolvedValue(SIGNED_IN);
    mocks.usage.mockResolvedValue({ available_microcents: 4_800_000 });
    const { service } = createService();

    await service.refresh();
    expect(service.snapshot.status).toEqual(SIGNED_IN);
    expect(service.snapshot.credential).toEqual({ kind: 'session' });
    expect(service.snapshot.credits).toEqual({ available_microcents: 4_800_000 });

    mocks.status.mockResolvedValue(SIGNED_OUT);
    await service.refresh();
    expect(service.snapshot.status).toEqual(SIGNED_OUT);
    expect(service.snapshot.credits).toBeUndefined();
  });
});

describe('auth provider sign-in and sign-out reporting', () => {
  it('reports a cancelled sign-in as a cancel, not as a failure', async () => {
    mocks.startLogin.mockImplementation(() => ({
      done: Promise.reject(new LoginCancelledError()),
      cancel: () => undefined,
    }));
    const { service } = createService();
    const provider = new OttiliAuthenticationProvider(service);

    await expect(provider.createSession()).rejects.toThrow('Sign-in was cancelled.');
  });

  it('reports a failed sign-in as a failure', async () => {
    mocks.startLogin.mockImplementation(() => ({
      done: Promise.reject(new Error('gateway unreachable')),
      cancel: () => undefined,
    }));
    const { service } = createService();
    const provider = new OttiliAuthenticationProvider(service);

    await expect(provider.createSession()).rejects.toThrow('Sign-in was not completed.');
    expect(window.showErrorMessage).toHaveBeenCalled();
  });

  it('removeSession fails when the sign-out failed', async () => {
    mocks.logout.mockRejectedValue(new Error('offline'));
    const { service } = createService();
    const provider = new OttiliAuthenticationProvider(service);

    await expect(provider.removeSession()).rejects.toThrow('Sign-out failed.');
    expect(window.showErrorMessage).toHaveBeenCalledWith(expect.stringContaining('Sign-out failed'));
  });

  it('removeSession resolves when the session is really gone', async () => {
    mocks.status.mockResolvedValue(SIGNED_OUT);
    const { service } = createService();
    const provider = new OttiliAuthenticationProvider(service);

    await expect(provider.removeSession()).resolves.toBeUndefined();
    expect(mocks.logout).toHaveBeenCalledTimes(1);
  });
});