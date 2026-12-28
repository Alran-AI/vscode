import { describe, expect, it } from 'vitest';

import { mergeText } from '../../src/shared/patch';

describe('mergeText edge cases', () => {
  it('merges adjacent edits on different lines', () => {
    // Line 1 and line 2 are different lines: both changes apply.
    expect(mergeText('a\nb\nc', 'A\nb\nc', 'a\nB\nc')).toBe('A\nB\nc');
  });

  it('merges non-overlapping edits', () => {
    expect(mergeText('a\nb\nc', 'A\nb\nc', 'a\nb\nC')).toBe('A\nb\nC');
  });

  it('returns base when both sides identical', () => {
    expect(mergeText('a\nb\nc', 'A\nb\nc', 'A\nb\nc')).toBe('A\nb\nc');
  });

  it('handles empty strings', () => {
    expect(mergeText('', '', '')).toBe('');
    expect(mergeText('a', '', '')).toBe('');
    expect(mergeText('', 'a', '')).toBe('a');
  });

  it('handles single-line changes', () => {
    expect(mergeText('hello', 'hello world', 'hello')).toBe('hello world');
    expect(mergeText('hello', 'hello', 'hello world')).toBe('hello world');
  });
});
