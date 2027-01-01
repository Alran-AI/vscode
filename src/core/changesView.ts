/** Turns the tracked changes of a session into what the Changes page shows. */
import { basename, dirname, relative, sep } from 'node:path';

import type { ChangeBlockView, ChangedFileView, ChangeLine } from '../shared/changesView';
import { changeBlocks } from '../shared/patch';
import { textStat } from '../shared/ui';
import type { FileChange } from './changes';

/** A diff longer than this is for the editor, not for a side bar. */
const MAX_LINES = 120;
const CONTEXT = 2;

const folderOf = (path: string, root: string | undefined) => {
  // Never fall back to the file's absolute directory: a changed file at the
  // project root must not be listed with its full absolute path. Without a
  // working directory the folder is empty and only the file name is shown.
  const directory = root ? relative(root, dirname(path)) : '';
  return directory === '' ? '' : `${directory.split(sep).join('/')}/`;
};

/** The lines of a text, without the empty one a final line break leaves. */
const linesOf = (text: string) => {
  const lines = text.split('\n').map((line) => line.replace(/\r$/u, ''));
  if (lines.at(-1) === '') lines.pop();
  return lines;
};

function blocksOf(before: string | null, after: string | null): { blocks: ChangeBlockView[]; hidden: number } {
  const full: ChangeBlockView[] = [];
  if (before === null || after === null) {
    const type = before === null ? 'add' : 'remove';
    const text = before ?? after ?? '';
    full.push({ id: 'all', lines: linesOf(text).map((line) => ({ type, text: line })) });
  } else {
    const lines = linesOf(after);
    const trim = (values: readonly string[]) => values.map((line) => line.replace(/\r$/u, ''));
    for (const block of changeBlocks(before, after)) {
      const end = block.newStart + block.added.length;
      const context = (values: readonly string[]): ChangeLine[] => values.map((text) => ({ type: 'context', text }));
      full.push({
        id: block.id,
        lines: [
          ...context(lines.slice(Math.max(0, block.newStart - CONTEXT), block.newStart)),
          ...trim(block.removed).map((text): ChangeLine => ({ type: 'remove', text })),
          ...trim(block.added).map((text): ChangeLine => ({ type: 'add', text })),
          ...context(lines.slice(end, end + CONTEXT)),
        ],
      });
    }
  }
  let room = MAX_LINES;
  let hidden = 0;
  const blocks = full.flatMap((block) => {
    const shown = block.lines.slice(0, Math.max(0, room));
    hidden += block.lines.slice(shown.length).filter((line) => line.type !== 'context').length;
    room -= shown.length;
    return shown.length > 0 ? [{ id: block.id, lines: shown }] : [];
  });
  return { blocks, hidden };
}

export function changedFile(change: FileChange, root: string | undefined): ChangedFileView {
  const { before, after } = change;
  const known = before !== undefined && after !== undefined;
  const stat = known ? textStat(before ?? '', after ?? '') : undefined;
  return {
    path: change.path,
    name: basename(change.path),
    folder: folderOf(change.path, root),
    kind: before === null ? 'added' : after === null ? 'deleted' : 'modified',
    ...(stat ? { stat } : {}),
    canUndo: before !== undefined,
    byBlock: typeof before === 'string' && typeof after === 'string' && !change.mixed,
    ...(known ? blocksOf(before, after) : { blocks: [], hidden: 0 }),
  };
}
