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

  it('refuses to guess when both changed the same or neighbouring lines', () => {
    expect(mergeText(base, 'one\nmine\nthree\nfour\nfive\n', 'one\ntheirs\nthree\nfour\nfive\n')).toBeUndefined();
    expect(mergeText(base, 'one\nmine\nthree\nfour\nfive\n', 'one\ntwo\ntheirs\nfour\nfive\n')).toBeUndefined();
  });
});
