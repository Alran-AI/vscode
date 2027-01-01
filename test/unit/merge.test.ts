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

  it('keeps an edit made at the same spot Alran later removes', () => {
    // Alran inserted 'X' after 'one'; the user inserted 'Y' at that same spot.
    // Reverting Alran's insertion must not take the user's insertion with it:
    // undo keeps your own edits.
    expect(
      mergeText(
        'one\nX\ntwo\nthree\nfour\nfive\n', // Alran's version (the base to undo)
        'one\nY\nX\ntwo\nthree\nfour\nfive\n', // user's version (their edit kept)
        'one\ntwo\nthree\nfour\nfive\n', // original
      ),
    ).toBe('one\nY\ntwo\nthree\nfour\nfive\n');
  });

  it('refuses two different insertions at the same line boundary', () => {
    expect(mergeText(base, 'one\\nmine\\ntwo\\nthree\\nfour\\nfive\\n', 'one\\ntheirs\\ntwo\\nthree\\nfour\\nfive\\n')).toBeUndefined();
  });

  it('refuses to guess when both changed the same line', () => {
    expect(mergeText(base, 'one\nmine\nthree\nfour\nfive\n', 'one\ntheirs\nthree\nfour\nfive\n')).toBeUndefined();
  });
});
