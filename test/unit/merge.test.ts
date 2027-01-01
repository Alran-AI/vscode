import { describe, expect, it } from 'vitest';

import { mergeText } from '../../src/shared/patch';

const base = 'one\ntwo\nthree\nfour\nfive\n';

describe('mergeText', () => {
  it('takes both changes when they are apart', () => {
    expect(mergeText(base, 'ONE\ntwo\nthree\nfour\nfive\n', 'one\ntwo\nthree\nfour\nFIVE\n')).toBe('ONE\ntwo\nthree\nfour\nFIVE\n');
  });

  it('keeps one side when only that side changed', () => {
    expect(mergeText(base, base, 'one\nthree\nfour\nfive\n')).toBe('one\nthree\nfour\nfive\n');
    expect(mergeText(base, 'zero\n' + base, base)).toBe('zero\n' + base);
  });

  it('accepts the same change made twice', () => {
    const changed = 'one\n2\nthree\nfour\nfive\n';
    expect(mergeText(base, changed, changed)).toBe(changed);
  });

  it('merges edits on different lines even when they are neighbours', () => {
    // Line 2 and line 3 are different lines: both changes apply.
    expect(mergeText(base, 'one\nmine\nthree\nfour\nfive\n', 'one\ntwo\ntheirs\nfour\nfive\n')).toBe('one\nmine\ntheirs\nfour\nfive\n');
  });

  it('refuses two different insertions at the same line boundary', () => {
    expect(mergeText(base, 'one\\nmine\\ntwo\\nthree\\nfour\\nfive\\n', 'one\\ntheirs\\ntwo\\nthree\\nfour\\nfive\\n')).toBeUndefined();
  });

  it('refuses an insertion at the start boundary when the other side replaced that line', () => {
    // Both sides touch line 1: one inserts before it, the other replaces it. Nothing is guessed.
    expect(mergeText(base, 'mine\none\ntwo\nthree\nfour\nfive\n', 'ONE\ntwo\nthree\nfour\nfive\n')).toBeUndefined();
  });

  it('refuses a replacement of the first line when the other side inserted before it', () => {
    expect(mergeText(base, 'ONE\ntwo\nthree\nfour\nfive\n', 'mine\none\ntwo\nthree\nfour\nfive\n')).toBeUndefined();
  });

  it('still merges an insertion at the start boundary with a later change', () => {
    // Insertion at line 1 and a change on line 4 are different lines: both apply.
    expect(mergeText(base, 'mine\none\ntwo\nthree\nfour\nfive\n', 'one\ntwo\nthree\nTHEIRS\nfour\nfive\n')).toBe('mine\none\ntwo\nthree\nTHEIRS\nfour\nfive\n');
  });

  it('refuses to guess when both changed the same line', () => {
    expect(mergeText(base, 'one\nmine\nthree\nfour\nfive\n', 'one\ntheirs\nthree\nfour\nfive\n')).toBeUndefined();
  });
});
