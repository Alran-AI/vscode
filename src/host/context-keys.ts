import type { AccountService } from './account';
import type { AlranRuntime } from './runtime';

/** The five `alran.*` context keys the extension sets for menus, keybindings and welcome views. */
export interface ContextKeyValues {
  readonly signedIn: boolean;
  readonly accountKnown: boolean;
  readonly hasSession: boolean;
  readonly running: boolean;
  readonly connected: boolean;
}

/** Reads what the `alran.*` context keys should say right now. */
export function readContextKeys(
  runtime: Pick<AlranRuntime, 'manager'>,
  account: Pick<AccountService, 'snapshot'>,
): ContextKeyValues {
  const { snapshot } = account;
  const status = snapshot.status;
  const meta = runtime.manager.active?.meta;
  return {
    signedIn: status?.signedIn === true,
    accountKnown: status !== undefined || snapshot.error !== undefined,
    hasSession: meta !== undefined,
    running:
      meta?.status === 'running' || meta?.status === 'awaiting-input' || meta?.status === 'cancelling',
    connected: runtime.manager.connection.state === 'connected',
  };
}

/**
 * Sets each context key only when its value changed. A streaming session emits meta several times
 * per second, and dispatching five unchanged `setContext` commands for every one of them was the
 * extension's largest avoidable event cost while a turn runs.
 */
export class ContextKeys {
  private readonly last: { -readonly [K in keyof ContextKeyValues]?: boolean } = {};

  constructor(private readonly setKey: (key: string, value: boolean) => void) {}

  apply(next: ContextKeyValues): void {
    for (const name of Object.keys(next) as Array<keyof ContextKeyValues>) {
      if (this.last[name] === next[name]) continue;
      this.last[name] = next[name];
      this.setKey(`alran.${name}`, next[name]);
    }
  }
}