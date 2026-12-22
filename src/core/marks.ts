/** Where Alran's changes sit in a file as it is now, after whatever the person did since. */
import { changeBlocks, keptLines } from '../shared/patch';
import type { FileChange } from './changes';

export interface ChangeMark {
  readonly block: string;
  /** Lines of the current text, from 0. Empty for a block that only removed lines. */
  readonly lines: readonly number[];
  /** Where the block begins in the current text. */
  readonly at: number;
}

export function changeMarks(change: FileChange, current: string): ChangeMark[] {
  const { before, after } = change;
  if (typeof after !== 'string') return [];
  const where = keptLines(after, current);
  const here = (from: number, count: number) =>
    Array.from({ length: count }, (_, offset) => where.get(from + offset)).filter((line) => line !== undefined);
  if (before === null) {
    const lines = here(0, after.split('\n').length - (after.endsWith('\n') ? 1 : 0));
    return lines.length > 0 ? [{ block: 'all', lines, at: lines[0]! }] : [];
  }
  if (typeof before !== 'string') return [];
  return changeBlocks(before, after).flatMap((block) => {
    const lines = here(block.newStart, block.added.length);
    if (block.added.length > 0) return lines.length > 0 ? [{ block: block.id, lines, at: lines[0]! }] : [];
    // Only removed: point at the line that followed, or the one before it.
    const at = where.get(block.newStart) ?? where.get(block.newStart - 1);
    return at === undefined ? [] : [{ block: block.id, lines: [], at }];
  });
}
