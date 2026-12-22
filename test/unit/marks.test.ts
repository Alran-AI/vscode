import { describe, expect, it } from 'vitest';

import type { FileChange } from '../../src/core/changes';
import { changeMarks } from '../../src/core/marks';
import { keptLines } from '../../src/shared/patch';

const text = (...lines: string[]) => `${lines.join('\n')}\n`;
const change = (before: string | null, after: string): FileChange => ({ path: '/a', before, after, origin: 'tool', toolIds: new Set() });
const lines = (marks: ReturnType<typeof changeMarks>) => marks.map((mark) => mark.lines);

describe('marks of what Alran changed', () => {
  const before = text('one', 'two', 'three');
  const after = text('one', 'TWO', 'three');

  it('marks the changed lines', () => {
    expect(lines(changeMarks(change(before, after), after))).toEqual([[1]]);
  });

  it('follows them when the person adds lines above', () => {
    expect(lines(changeMarks(change(before, after), `mine\n${after}`))).toEqual([[2]]);
  });

  it('drops a line the person rewrote', () => {
    expect(changeMarks(change(before, after), text('one', 'my two', 'three'))).toEqual([]);
  });

  it('points at the place of removed lines', () => {
    const [mark] = changeMarks(change(before, text('one', 'three')), text('one', 'three'));
    expect(mark).toMatchObject({ lines: [], at: 1 });
  });

  it('marks all of a new file', () => {
    expect(lines(changeMarks(change(null, after), after))).toEqual([[0, 1, 2]]);
  });

  it('knows where the unchanged lines went', () => {
    expect([...keptLines('a\nb', 'x\na\nb')]).toEqual([[0, 1], [1, 2]]);
  });
});
