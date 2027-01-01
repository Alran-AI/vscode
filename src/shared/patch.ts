/**
 * Minimal unified-diff support: the agent reports edits as unified patches, and
 * the extension needs the pre-edit text to show diffs and revert a file.
 */

export interface PatchHunk {
  readonly oldStart: number;
  readonly newStart: number;
  readonly lines: readonly string[];
}

const HUNK_HEADER = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/u;

export function parsePatch(patch: string): PatchHunk[] {
  const hunks: Array<{ oldStart: number; newStart: number; lines: string[] }> = [];
  let current: { oldStart: number; newStart: number; lines: string[] } | undefined;
  for (const line of patch.split('\n')) {
    const header = HUNK_HEADER.exec(line);
    if (header) {
      current = { oldStart: Number(header[1]), newStart: Number(header[2]), lines: [] };
      hunks.push(current);
      continue;
    }
    if (!current) continue;
    if (line.startsWith('+') || line.startsWith('-') || line.startsWith(' ')) {
      current.lines.push(line);
    }
  }
  return hunks;
}

/**
 * Reconstructs the file as it was before `patch`, or returns undefined when the
 * current text no longer matches the patch (the file changed again since).
 */
export function reverseApplyPatch(current: string, patch: string): string | undefined {
  const hunks = parsePatch(patch);
  if (hunks.length === 0) return undefined;
  const eol = current.includes('\r\n') ? '\r\n' : '\n';
  const lines = current.split(/\r?\n/u);
  for (const hunk of [...hunks].reverse()) {
    const newLines = hunk.lines.flatMap((line) => (line.startsWith('-') ? [] : [line.slice(1)]));
    const oldLines = hunk.lines.flatMap((line) => (line.startsWith('+') ? [] : [line.slice(1)]));
    const start = locate(lines, newLines, Math.max(0, hunk.newStart - 1));
    if (start === undefined) return undefined;
    lines.splice(start, newLines.length, ...oldLines);
  }
  return lines.join(eol);
}

/**
 * How far `locate` may drift from a hunk's recorded position when the exact anchor is missing.
 * The fallback exists for small shifts (an edit nearby moved the anchor); scanning the whole
 * file could splice the reversed block at an identical snippet far away — duplicated imports
 * or boilerplate — and destroy unrelated content, so anything beyond this window fails the
 * revert instead.
 */
const FALLBACK_WINDOW = 1024;

function locate(lines: readonly string[], needle: readonly string[], hint: number): number | undefined {
  if (needle.length === 0) return Math.min(hint, lines.length);
  const matches = (at: number) =>
    at >= 0 &&
    at + needle.length <= lines.length &&
    needle.every((line, offset) => lines[at + offset] === line);
  if (matches(hint)) return hint;
  // Tolerate offsets from other hunks in the same file, nearest position first, but only
  // within FALLBACK_WINDOW lines of the hint; a match farther away is a different occurrence.
  const limit = Math.min(lines.length, FALLBACK_WINDOW);
  for (let distance = 1; distance <= limit; distance += 1) {
    if (matches(hint - distance)) return hint - distance;
    if (matches(hint + distance)) return hint + distance;
  }
  return undefined;
}

export type DiffLine =
  | { readonly type: 'context' | 'add' | 'remove'; readonly text: string }
  | { readonly type: 'hunk'; readonly text: string };

/** Display lines of a unified patch, without the file header. */
export function patchToDiffLines(patch: string): DiffLine[] {
  const result: DiffLine[] = [];
  let inHunk = false;
  for (const line of patch.split('\n')) {
    if (line.startsWith('@@')) {
      inHunk = true;
      result.push({ type: 'hunk', text: line });
      continue;
    }
    // `--- `/`+++ ` are file headers only before the first hunk. Inside a hunk they are
    // content: a removed line whose text starts with `-- ` (a SQL or Lua comment) arrives
    // as `--- x`, an added one whose text starts with `++ x` as `+++ x`. Skipping them
    // unconditionally would drop real diff lines the preview and the stat must show.
    if (!inHunk && (line.startsWith('--- ') || line.startsWith('+++ '))) continue;
    if (line.startsWith('+')) result.push({ type: 'add', text: line.slice(1) });
    else if (line.startsWith('-')) result.push({ type: 'remove', text: line.slice(1) });
    else if (line.startsWith(' ')) result.push({ type: 'context', text: line.slice(1) });
  }
  return result;
}

/**
 * Line diff of two short texts for previews (longest common subsequence with
 * trimmed common prefix and suffix). Falls back to remove-all/add-all when the
 * middle section is too large to compare cheaply.
 */
export function diffText(oldText: string, newText: string, maxCells = 4_000_000): DiffLine[] {
  const a = oldText.split('\n');
  const b = newText.split('\n');
  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix += 1;
  let suffix = 0;
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix += 1;
  }
  const midA = a.slice(prefix, a.length - suffix);
  const midB = b.slice(prefix, b.length - suffix);
  const head = a.slice(0, prefix).map((text): DiffLine => ({ type: 'context', text }));
  const tail = a.slice(a.length - suffix).map((text): DiffLine => ({ type: 'context', text }));
  if (midA.length * midB.length > maxCells) {
    return [
      ...head,
      ...midA.map((text): DiffLine => ({ type: 'remove', text })),
      ...midB.map((text): DiffLine => ({ type: 'add', text })),
      ...tail,
    ];
  }
  const width = midB.length + 1;
  const table = new Uint32Array((midA.length + 1) * width);
  for (let i = midA.length - 1; i >= 0; i -= 1) {
    for (let j = midB.length - 1; j >= 0; j -= 1) {
      table[i * width + j] =
        midA[i] === midB[j]
          ? (table[(i + 1) * width + j + 1] ?? 0) + 1
          : Math.max(table[(i + 1) * width + j] ?? 0, table[i * width + j + 1] ?? 0);
    }
  }
  const middle: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < midA.length && j < midB.length) {
    if (midA[i] === midB[j]) {
      middle.push({ type: 'context', text: midA[i] ?? '' });
      i += 1;
      j += 1;
    } else if ((table[(i + 1) * width + j] ?? 0) >= (table[i * width + j + 1] ?? 0)) {
      middle.push({ type: 'remove', text: midA[i] ?? '' });
      i += 1;
    } else {
      middle.push({ type: 'add', text: midB[j] ?? '' });
      j += 1;
    }
  }
  for (; i < midA.length; i += 1) middle.push({ type: 'remove', text: midA[i] ?? '' });
  for (; j < midB.length; j += 1) middle.push({ type: 'add', text: midB[j] ?? '' });
  return [...head, ...middle, ...tail];
}

/** Keeps changed lines plus `context` lines around them, joining the rest as a gap. */
export function collapseContext(lines: readonly DiffLine[], context = 3): DiffLine[] {
  const keep = new Array<boolean>(lines.length).fill(false);
  lines.forEach((line, index) => {
    if (line.type === 'context') return;
    for (let k = Math.max(0, index - context); k <= Math.min(lines.length - 1, index + context); k += 1) {
      keep[k] = true;
    }
  });
  const result: DiffLine[] = [];
  let skipped = 0;
  lines.forEach((line, index) => {
    if (keep[index]) {
      if (skipped > 0) result.push({ type: 'hunk', text: `⋯ ${String(skipped)} unchanged lines` });
      skipped = 0;
      result.push(line);
    } else {
      skipped += 1;
    }
  });
  if (skipped > 0 && result.length > 0) {
    result.push({ type: 'hunk', text: `⋯ ${String(skipped)} unchanged lines` });
  }
  return result;
}

interface Edit {
  /** The replaced lines of the base, `[start, end)`. */
  readonly start: number;
  readonly end: number;
  readonly lines: readonly string[];
}

function editsFrom(base: string, changed: string): Edit[] {
  const edits: Edit[] = [];
  let at = 0;
  let open: { start: number; end: number; lines: string[] } | undefined;
  for (const line of diffText(base, changed)) {
    if (line.type === 'context') {
      if (open) edits.push(open);
      open = undefined;
      at += 1;
      continue;
    }
    open ??= { start: at, end: at, lines: [] };
    if (line.type === 'remove') {
      at += 1;
      open.end = at;
    } else if (line.type === 'add') open.lines.push(line.text);
  }
  if (open) edits.push(open);
  return edits;
}

const sameEdit = (a: Edit, b: Edit) => a.start === b.start && a.end === b.end && a.lines.join('\n') === b.lines.join('\n');

/**
 * Two edits conflict when they touch a common line: an edit [s, e) touches lines s..e-1,
 * an insertion [p, p) touches line p. Two insertions at the same point both touch that line.
 */
function editsConflict(
  a: { readonly start: number; readonly end: number },
  b: { readonly start: number; readonly end: number },
): boolean {
  // The ranges overlap (covers two real edits, or an insertion strictly inside another).
  if (a.start < b.end && b.start < a.end) return true;
  // An insertion [p, p) touches line p: it conflicts with an edit whose range covers p,
  // including when p is the edit's first line (an insertion right before a replaced line).
  if (a.start === a.end && b.start <= a.start && a.start < b.end) return true;
  if (b.start === b.end && a.start <= b.start && b.start < a.end) return true;
  // Two insertions at the same point both touch that line.
  if (a.start === a.end && b.start === b.end && a.start === b.start) return true;
  return false;
}

/**
 * Applies both the changes from `base` to `ours` and from `base` to `theirs`, line by line.
 * `undefined` when the two touch the same lines in different ways: nothing is guessed then.
 * Edits that merely abut (one ends where the other begins) are different lines and can merge.
 */
export function mergeText(base: string, ours: string, theirs: string): string | undefined {
  const edits = editsFrom(base, ours);
  for (const edit of editsFrom(base, theirs)) {
    if (edits.some((other) => sameEdit(other, edit))) continue;
    if (edits.some((other) => editsConflict(other, edit))) return undefined;
    edits.push(edit);
  }
  const lines = base.split('\n');
  // From the end, so earlier positions stay valid.
  for (const edit of edits.sort((a, b) => b.start - a.start)) lines.splice(edit.start, edit.end - edit.start, ...edit.lines);
  return lines.join('\n');
}

/** One run of changed lines between two texts: what a person keeps or undoes on its own. */
export interface ChangeBlock {
  /** Stays the same for the same change, so a click on a list that has since moved on is noticed. */
  readonly id: string;
  /** Where the block starts, counted from 0: in the old text, and in the new one. */
  readonly oldStart: number;
  readonly newStart: number;
  readonly removed: readonly string[];
  readonly added: readonly string[];
}

const blockId = (edit: Edit) => {
  const text = edit.lines.join('\n');
  let hash = 5381;
  for (let i = 0; i < text.length; i += 1) hash = (Math.imul(hash, 33) ^ text.charCodeAt(i)) >>> 0;
  return `${String(edit.start)}-${String(edit.end)}-${hash.toString(36)}`;
};

export function changeBlocks(before: string, after: string): ChangeBlock[] {
  const lines = before.split('\n');
  let shift = 0;
  return editsFrom(before, after).map((edit) => {
    const block = {
      id: blockId(edit),
      oldStart: edit.start,
      newStart: edit.start + shift,
      removed: lines.slice(edit.start, edit.end),
      added: edit.lines,
    };
    shift += edit.lines.length - (edit.end - edit.start);
    return block;
  });
}

/** `before` with only the blocks that `pick` accepts applied to it. */
export function applyBlocks(before: string, after: string, pick: (id: string) => boolean): string {
  const lines = before.split('\n');
  const edits = editsFrom(before, after).filter((edit) => pick(blockId(edit)));
  for (const edit of edits.reverse()) lines.splice(edit.start, edit.end - edit.start, ...edit.lines);
  return lines.join('\n');
}

/** For every line of `before` that is still in `after`: where it is now, both counted from 0. */
export function keptLines(before: string, after: string): Map<number, number> {
  const kept = new Map<number, number>();
  let from = 0;
  let to = 0;
  for (const line of diffText(before, after)) {
    if (line.type === 'context') kept.set(from, to);
    if (line.type !== 'add') from += 1;
    if (line.type !== 'remove') to += 1;
  }
  return kept;
}
