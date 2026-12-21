import { describe, expect, it, vi } from 'vitest';

import type { AccountService } from '../../src/host/account';
import { ContextKeys, readContextKeys, type ContextKeyValues } from '../../src/host/context-keys';
import type { AlranRuntime } from '../../src/host/runtime';

function fakeRuntime(
  meta: { status: string } | undefined,
  connection: { state: string },
): Pick<AlranRuntime, 'manager'> {
  return {
    manager: { active: meta === undefined ? undefined : { meta }, connection },
  } as unknown as Pick<AlranRuntime, 'manager'>;
}

function fakeAccount(snapshot: { status?: { signedIn?: boolean }; error?: string }): Pick<AccountService, 'snapshot'> {
  return { snapshot } as unknown as Pick<AccountService, 'snapshot'>;
}

const ALL_KEYS: Array<keyof ContextKeyValues> = [
  'signedIn',
  'accountKnown',
  'hasSession',
  'running',
  'connected',
];

describe('readContextKeys', () => {
  it('maps the runtime and account state to the five context keys', () => {
    const keys = readContextKeys(
      fakeRuntime({ status: 'awaiting-input' }, { state: 'connected' }),
      fakeAccount({ status: { signedIn: true } }),
    );
    expect(keys).toEqual({
      signedIn: true,
      accountKnown: true,
      hasSession: true,
      running: true,
      connected: true,
    });
  });

  it('treats cancelling as running and an unknown account as not signed in but known', () => {
    const keys = readContextKeys(
      fakeRuntime({ status: 'cancelling' }, { state: 'connecting' }),
      fakeAccount({ error: 'offline' }),
    );
    expect(keys.running).toBe(true);
    expect(keys.connected).toBe(false);
    expect(keys.signedIn).toBe(false);
    expect(keys.accountKnown).toBe(true);
  });

  it('reports no session and an unknown account before anything loaded', () => {
    const keys = readContextKeys(fakeRuntime(undefined, { state: 'disconnected' }), fakeAccount({}));
    expect(keys.hasSession).toBe(false);
    expect(keys.accountKnown).toBe(false);
    expect(keys.running).toBe(false);
  });
});

describe('ContextKeys', () => {
  const values = (overrides: Partial<ContextKeyValues> = {}): ContextKeyValues => ({
    signedIn: true,
    accountKnown: true,
    hasSession: true,
    running: false,
    connected: true,
    ...overrides,
  });

  it('sets every key on the first apply', () => {
    const setKey = vi.fn();
    new ContextKeys(setKey).apply(values());
    expect(setKey).toHaveBeenCalledTimes(5);
    for (const name of ALL_KEYS) {
      expect(setKey).toHaveBeenCalledWith(`alran.${name}`, expect.any(Boolean));
    }
  });

  it('sets nothing when every value is unchanged', () => {
    const setKey = vi.fn();
    const keys = new ContextKeys(setKey);
    keys.apply(values());
    setKey.mockClear();
    keys.apply(values());
    expect(setKey).not.toHaveBeenCalled();
  });

  it('sets only the keys whose value changed', () => {
    const setKey = vi.fn();
    const keys = new ContextKeys(setKey);
    keys.apply(values());
    setKey.mockClear();
    // A streaming turn flips only `running`, several times per second.
    keys.apply(values({ running: true }));
    keys.apply(values({ running: true }));
    expect(setKey).toHaveBeenCalledTimes(1);
    expect(setKey).toHaveBeenCalledWith('alran.running', true);
    keys.apply(values({ running: false }));
    expect(setKey).toHaveBeenCalledTimes(2);
    expect(setKey).toHaveBeenLastCalledWith('alran.running', false);
  });
});