import { describe, expect, it } from 'vitest';

import { collapseContext, diffText, patchToDiffLines, reverseApplyPatch } from '../../src/shared/patch';
import { patchStat } from '../../src/shared/ui';

const PATCH = '--- f\n+++ f\n@@ -1,3 +1,3 @@\n line one\n-line two\n+line TWO\n line three\n';

describe('reverseApplyPatch', () => {
  it('reconstructs the original text', () => {
    expect(reverseApplyPatch('line one\nline TWO\nline three\n', PATCH)).toBe('line one\nline two\nline three\n');
  });

  it('keeps CRLF line endings', () => {
    expect(reverseApplyPatch('line one\r\nline TWO\r\nline three\r\n', PATCH)).toBe(
      'line one\r\nline two\r\nline three\r\n',
    );
  });

  it('finds a hunk that moved because of later edits', () => {
    expect(reverseApplyPatch('new first\nline one\nline TWO\nline three\n', PATCH)).toBe(
      'new first\nline one\nline two\nline three\n',
    );
  });

  it('applies several hunks', () => {
    const patch = '@@ -1,2 +1,2 @@\n-a\n+A\n b\n@@ -5,2 +5,2 @@\n e\n-f\n+F\n';
    expect(reverseApplyPatch('A\nb\nc\nd\ne\nF\n', patch)).toBe('a\nb\nc\nd\ne\nf\n');
  });

  it('refuses a patch that no longer matches', () => {
    expect(reverseApplyPatch('something else\n', PATCH)).toBeUndefined();
  });

  it('refuses an empty patch', () => {
    expect(reverseApplyPatch('x', 'no hunks')).toBeUndefined();
  });
});

describe('diff display', () => {
  it('parses patch lines without file headers', () => {
    expect(patchToDiffLines(PATCH).map((line) => line.type)).toEqual(['hunk', 'context', 'remove', 'add', 'context']);
  });

  it('computes a line diff', () => {
    expect(diffText('a\nb\nc', 'a\nX\nc')).toEqual([
      { type: 'context', text: 'a' },
      { type: 'remove', text: 'b' },
      { type: 'add', text: 'X' },
      { type: 'context', text: 'c' },
    ]);
  });

  it('falls back when the changed region is huge', () => {
    const lines = diffText('a\nb', 'c\nd', 1);
    expect(lines.map((line) => line.type)).toEqual(['remove', 'remove', 'add', 'add']);
  });

  it('collapses long unchanged runs', () => {
    const before = Array.from({ length: 30 }, (_, index) => `l${String(index)}`).join('\n');
    const after = before.replace('l15', 'changed');
    const collapsed = collapseContext(diffText(before, after), 1);
    expect(collapsed.filter((line) => line.type === 'hunk')).toHaveLength(2);
    expect(collapsed.some((line) => line.type === 'add' && line.text === 'changed')).toBe(true);
  });
});

describe('header-looking hunk lines', () => {
  // A removed diff line whose content starts with '-- ' arrives as '--- x', an added one
  // whose content starts with '++ x' as '+++ x'. Only before the first hunk are '--- '/'+++ '
  // file headers; inside a hunk they are content and must survive the preview and the stat.
  const PATCH = [
    '--- f',
    '+++ f',
    '@@ -1,3 +1,3 @@',
    ' keep',
    '--- select 1',
    '+++ select 2',
    ' end',
  ].join('\n');

  it('keeps removed and added lines that look like file headers inside a hunk', () => {
    expect(patchToDiffLines(PATCH)).toEqual([
      { type: 'hunk', text: '@@ -1,3 +1,3 @@' },
      { type: 'context', text: 'keep' },
      { type: 'remove', text: '-- select 1' },
      { type: 'add', text: '++ select 2' },
      { type: 'context', text: 'end' },
    ]);
  });

  it('still drops the real file headers before the first hunk', () => {
    expect(patchToDiffLines(PATCH)[0]?.type).toBe('hunk');
  });

  it('counts them in the +/- stat', () => {
    expect(patchStat(PATCH)).toEqual({ added: 1, removed: 1 });
  });
});

describe('revert anchor tolerance', () => {
  const filler = (start: number, count: number) =>
    Array.from({ length: count }, (_, index) => `filler ${String(start + index)}`);

  it('refuses to splice at an identical snippet beyond the tolerance window', () => {
    // The hunk's anchor is missing at its recorded position (line 501); an identical
    // 'ctx/new/ctx' snippet sits 1500 lines away. Reverting must fail instead of
    // rewriting that far-away block.
    const lines = [...filler(0, 500), 'not-the-anchor', ...filler(501, 1499), 'ctx', 'new', 'ctx', ...filler(2500, 100)];
    const patch = '@@ -501,3 +501,3 @@\n ctx\n-old\n+new\n ctx\n';
    expect(reverseApplyPatch(lines.join('\n'), patch)).toBeUndefined();
  });

  it('still finds the anchor within the tolerance window', () => {
    // The anchor moved 300 lines down; that shift is inside the tolerance and must revert.
    const lines = [...filler(0, 300), 'ctx', 'new', 'ctx'];
    const patch = '@@ -1,3 +1,3 @@\n ctx\n-old\n+new\n ctx\n';
    expect(reverseApplyPatch(lines.join('\n'), patch)).toBe([...filler(0, 300), 'ctx', 'old', 'ctx'].join('\n'));
  });
});
