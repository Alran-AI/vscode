/**
 * Small pure helpers for the chat UI: ranking and highlighting for the `/` and `@` menus, the
 * elapsed-time label, the +/- statistic of an edit and the folding of long runs of read-only tool
 * calls. No `vscode` and no Node imports (see `types.ts`).
 */

import { diffText, patchToDiffLines } from './patch';
import { describeTool } from './model';
import type { ToolItem, TranscriptItem } from './types';

/**
 * Orders items for a typed query: names that start with it first, then names with a word that starts
 * with it, then names that merely contain it. Items that do not match are left out. The order inside
 * each group is the order of `items`, so a list that was sorted already stays sorted.
 */
export function rankByQuery<T>(items: readonly T[], query: string, text: (item: T) => string): T[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [...items];
  const prefix: T[] = [];
  const word: T[] = [];
  const inside: T[] = [];
  for (const item of items) {
    const haystack = text(item).toLowerCase();
    const index = haystack.indexOf(needle);
    if (index < 0) continue;
    if (index === 0) prefix.push(item);
    else if (/[\s\-_/.:]/u.test(haystack.charAt(index - 1))) word.push(item);
    else inside.push(item);
  }
  return [...prefix, ...word, ...inside];
}

/** Splits `text` around the first case-insensitive occurrence of `query`; `undefined` when absent. */
export function splitMatch(text: string, query: string): readonly [string, string, string] | undefined {
  const needle = query.trim().toLowerCase();
  if (!needle) return undefined;
  const index = text.toLowerCase().indexOf(needle);
  if (index < 0) return undefined;
  return [text.slice(0, index), text.slice(index, index + needle.length), text.slice(index + needle.length)];
}

/** `7s`, `1m 05s`, `1h 02m`: how long something has been running. */
export function formatElapsed(milliseconds: number): string {
  const total = Math.max(0, Math.floor(milliseconds / 1000));
  if (total < 60) return `${String(total)}s`;
  const minutes = Math.floor(total / 60);
  if (minutes < 60) return `${String(minutes)}m ${String(total % 60).padStart(2, '0')}s`;
  return `${String(Math.floor(minutes / 60))}h ${String(minutes % 60).padStart(2, '0')}m`;
}

export interface DiffStat {
  readonly added: number;
  readonly removed: number;
}

/** Added and removed lines of a unified patch; `undefined` when there is nothing to count. */
export function patchStat(patch: string | undefined): DiffStat | undefined {
  if (!patch) return undefined;
  let added = 0;
  let removed = 0;
  for (const line of patchToDiffLines(patch)) {
    if (line.type === 'add') added += 1;
    else if (line.type === 'remove') removed += 1;
  }
  return added + removed > 0 ? { added, removed } : undefined;
}

/** The lines of a text; an empty text has none, and the line break at the end of a file is not a line. */
function lineCount(text: string): number {
  return text === '' ? 0 : text.replace(/\n$/u, '').split('\n').length;
}

/** Added and removed lines between two texts; `undefined` when no line differs. */
export function textStat(before: string, after: string): DiffStat | undefined {
  if (before === '' || after === '') {
    const lines = lineCount(before === '' ? after : before);
    if (lines === 0) return undefined;
    return before === '' ? { added: lines, removed: 0 } : { added: 0, removed: lines };
  }
  const trim = (text: string) => text.replace(/\n$/u, '');
  let added = 0;
  let removed = 0;
  for (const line of diffText(trim(before), trim(after))) {
    if (line.type === 'add') added += 1;
    else if (line.type === 'remove') removed += 1;
  }
  return added + removed > 0 ? { added, removed } : undefined;
}

/** A top-level tool call, of any kind: a wave member. */
export function isWaveTool(item: TranscriptItem): item is ToolItem {
  return item.kind === 'tool' && !item.parentId;
}

export interface WaveGroup {
  readonly kind: 'wave';
  /** The id of the first tool, so the group keeps its identity while it grows. */
  readonly id: string;
  readonly tools: readonly ToolItem[];
}

export type TranscriptEntryModel = TranscriptItem | WaveGroup;

/**
 * Folds runs of at least `minimum` consecutive tool calls, of any kind, into one wave. Hidden
 * thoughts do not break a run. Everything else (messages, cards) keeps its place and its order.
 * Two or more calls read as one summary row; a lone call keeps its individual presentation.
 */
export function groupToolWaves(
  items: readonly TranscriptItem[],
  options: { readonly skipThoughts: boolean; readonly minimum?: number },
): TranscriptEntryModel[] {
  const minimum = options.minimum ?? 2;
  const result: TranscriptEntryModel[] = [];
  let run: ToolItem[] = [];
  let pending: TranscriptItem[] = [];
  const flush = () => {
    if (run.length >= minimum) {
      const [first] = run;
      if (first) result.push({ kind: 'wave', id: first.id, tools: run });
    } else {
      result.push(...run);
    }
    result.push(...pending);
    run = [];
    pending = [];
  };
  for (const item of items) {
    if (isWaveTool(item)) {
      // A thought that sat between two calls stays where it was, after the group.
      run.push(item);
    } else if (options.skipThoughts && item.kind === 'thought' && run.length > 0) {
      pending.push(item);
    } else {
      flush();
      result.push(item);
    }
  }
  flush();
  return result;
}

interface WavePartPresentation {
  readonly done: string;
  readonly running: string;
  readonly singular: string;
  readonly plural: string;
}

const WAVE_PARTS: Readonly<Record<string, WavePartPresentation>> = {
  execute: { done: 'Ran', running: 'Running', singular: 'command', plural: 'commands' },
  edit: { done: 'Edited', running: 'Editing', singular: 'file', plural: 'files' },
  read: { done: 'Read', running: 'Reading', singular: 'file', plural: 'files' },
  search: { done: 'Searched', running: 'Searching', singular: 'time', plural: 'times' },
  fetch: { done: 'Fetched', running: 'Fetching', singular: 'time', plural: 'times' },
};

const WAVE_PART_OTHER: WavePartPresentation = { done: 'Ran', running: 'Running', singular: 'tool', plural: 'tools' };

/**
 * The wave's single muted summary: one part per kind of work, in first-appearance order
 * (`Read 2 files · Ran 1 command`). A kind that is still running uses its running verb. Failed
 * calls never fold into the summary; each gets its own red line. When every call failed there
 * is nothing to fold, and the header would render with no text at all, so it falls back to a
 * failure count instead of an empty label.
 */
export function describeWave(tools: readonly ToolItem[]): string {
  const parts = new Map<string, ToolItem[]>();
  let failed = 0;
  for (const tool of tools) {
    if (tool.status === 'failed') {
      failed += 1;
      continue;
    }
    const part = parts.get(tool.toolKind);
    if (part) part.push(tool);
    else parts.set(tool.toolKind, [tool]);
  }
  if (parts.size === 0) {
    if (failed === 0) return '';
    return `Failed ${String(failed)} ${failed === 1 ? 'call' : 'calls'}`;
  }
  return [...parts.entries()]
    .map(([kind, partTools]) => {
      const presentation = WAVE_PARTS[kind] ?? WAVE_PART_OTHER;
      const running = partTools.some((tool) => tool.status === 'in_progress' || tool.status === 'pending');
      const noun = partTools.length === 1 ? presentation.singular : presentation.plural;
      return `${running ? presentation.running : presentation.done} ${String(partTools.length)} ${noun}`;
    })
    .join(' · ');
}

/** The +/− totals of every patch in the wave; `undefined` when no call carried a diff. */
export function waveDiffStat(tools: readonly ToolItem[]): DiffStat | undefined {
  let added = 0;
  let removed = 0;
  for (const tool of tools) {
    const stat = patchStat(tool.patch);
    if (!stat) continue;
    added += stat.added;
    removed += stat.removed;
  }
  return added + removed > 0 ? { added, removed } : undefined;
}

const ERRORISH_LINE_PATTERN =
  /error|fail|exception|denied|enoent|cannot|refused|panic|traceback|unhandled|no such file|usage:|abort|not iterable/iu;

/**
 * The most informative line of a failed tool's output: the last line that looks like an error
 * message, falling back to the last visible line. Error output conventionally ends with the
 * message that matters.
 */
export function failedCauseLine(output: string | undefined): string | undefined {
  const lines = (output ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
  if (lines.length === 0) return undefined;
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index] ?? '';
    if (ERRORISH_LINE_PATTERN.test(line)) return line.slice(0, 200);
  }
  const last = lines[lines.length - 1] ?? '';
  return last === '' ? undefined : last.slice(0, 200);
}

export interface WaveFailureLine {
  readonly toolId: string;
  /** One-line human title of the call, e.g. `Search foo` or `Run npm test`. */
  readonly label: string;
  /** Why it failed, in one line, when the output says so. */
  readonly cause?: string;
}

/** The red lines under a wave's summary: one per failed call, in the order the calls ran. */
export function waveFailureLines(tools: readonly ToolItem[]): WaveFailureLine[] {
  return tools
    .filter((tool) => tool.status === 'failed')
    .map((tool) => {
      const cause = failedCauseLine(tool.output);
      return { toolId: tool.id, label: describeTool(tool), ...(cause ? { cause } : {}) };
    });
}
