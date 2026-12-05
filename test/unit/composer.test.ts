import { describe, expect, it } from 'vitest';

import { composerHint, type ComposerHintInput } from '../../src/shared/composer';

const base: ComposerHintInput = {
  busy: true,
  hasDraft: true,
  enterWhileRunning: 'steer',
  sendShortcut: 'enter',
  modifier: 'Ctrl',
};

describe('composerHint', () => {
  it('says nothing while idle', () => {
    expect(composerHint({ ...base, busy: false })).toBeUndefined();
  });

  it('offers the stop while running with an empty draft', () => {
    expect(composerHint({ ...base, hasDraft: false })).toBe('Esc stop');
  });

  it('names both keys while Enter sends', () => {
    expect(composerHint(base)).toBe('Enter steer · Ctrl+Enter queue');
    expect(composerHint({ ...base, enterWhileRunning: 'queue' })).toBe('Enter queue · Ctrl+Enter steer');
  });

  it('names only the combo when it sends, because Enter keeps its newline', () => {
    expect(composerHint({ ...base, sendShortcut: 'ctrlEnter' })).toBe('Ctrl+Enter steer');
    expect(composerHint({ ...base, sendShortcut: 'ctrlEnter', enterWhileRunning: 'queue' })).toBe('Ctrl+Enter queue');
  });

  it('uses the platform modifier', () => {
    expect(composerHint({ ...base, modifier: 'Cmd' })).toBe('Enter steer · Cmd+Enter queue');
  });
});
