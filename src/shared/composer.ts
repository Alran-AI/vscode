import type { ChatPreferences } from './types';

export interface ComposerHintInput {
  readonly busy: boolean;
  /** A non-empty draft, or attachments without text. */
  readonly hasDraft: boolean;
  readonly enterWhileRunning: ChatPreferences['enterWhileRunning'];
  readonly sendShortcut: ChatPreferences['sendShortcut'];
  /** The platform's modifier name: `Ctrl`, or `Cmd` on macOS. */
  readonly modifier: 'Ctrl' | 'Cmd';
}

/**
 * The one footer hint, in the TUI's words: what the keys do right now. It is shown only while a
 * turn runs — the idle composer explains itself in its placeholder, the waiting-for-you state
 * speaks through the live agent area.
 */
export function composerHint(input: ComposerHintInput): string | undefined {
  if (!input.busy) return undefined;
  if (!input.hasDraft) return 'Esc stop';
  const combo = `${input.modifier}+Enter`;
  const primaryAction = input.enterWhileRunning === 'steer' ? 'steer' : 'queue';
  const alternateAction = primaryAction === 'steer' ? 'queue' : 'steer';
  if (input.sendShortcut === 'enter') {
    // Enter does the primary action; the modifier picks the other one.
    return `Enter ${primaryAction} · ${combo} ${alternateAction}`;
  }
  // Enter keeps its newline; only the combo acts on the run.
  return `${combo} ${primaryAction}`;
}

/** Which busy placeholder applies, accounting for the send shortcut: when only the modifier+Enter
 * combo sends, the placeholder names that combo instead of implying plain Enter acts on the run. */
export function busyPlaceholderKey(input: {
  readonly enterWhileRunning: ChatPreferences['enterWhileRunning'];
  readonly sendShortcut: ChatPreferences['sendShortcut'];
  readonly modifier: 'Ctrl' | 'Cmd';
}): { readonly textKey: 'composer.steer' | 'composer.queue' | 'composer.steerShortcut' | 'composer.queueShortcut'; readonly values?: { readonly key: string } } {
  const action = input.enterWhileRunning === 'steer' ? 'steer' : 'queue';
  const base = `composer.${action}` as const;
  if (input.sendShortcut === 'ctrlEnter') {
    return { textKey: `composer.${action}Shortcut` as const, values: { key: `${input.modifier}+Enter` } };
  }
  return { textKey: base };
}
