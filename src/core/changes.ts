import { execFile } from 'node:child_process';
import { readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { mkdir } from 'node:fs/promises';

import { applyBlocks, changeBlocks, mergeText, reverseApplyPatch } from '../shared/patch';
import type { ToolItem } from '../shared/types';

const MAX_SNAPSHOT_BYTES = 5 * 1024 * 1024;

export type ChangeOrigin = 'tool' | 'observed';

/**
 * `conflict`: the person changed the same lines, so nothing was written. `stale`: the block the
 * person pointed at is not there any more.
 */
export type RevertResult = 'reverted' | 'conflict' | 'stale';

/** Saved texts beyond this are dropped: the file is still listed, but can no longer be undone. */
const MAX_SAVED_CHARS = 8 * 1024 * 1024;
const MAX_TURNS = 40;

interface SavedChange {
  readonly path: string;
  readonly before?: string | null;
  readonly after?: string | null;
  readonly mixed?: boolean;
  readonly origin: ChangeOrigin;
  readonly toolIds: readonly string[];
}

export interface FileChange {
  readonly path: string;
  /** Text before the session touched it; `null` when the session created the file. */
  before: string | null | undefined;
  /** Text as Alran last left it; `null` when it deleted the file, `undefined` when unknown. */
  after?: string | null | undefined;
  /** Edits of the person sit between Alran's edits in a way that cannot be told apart. */
  mixed?: boolean;
  readonly origin: ChangeOrigin;
  readonly toolIds: Set<string>;
}

/**
 * Remembers what a session changed on disk so the editor can diff and revert
 * it. Alran writes files itself, so the pre-edit text is captured when a tool
 * call first names a path, and repaired from the tool's own patch when the
 * write won that race.
 */
export class ChangeTracker {
  private readonly changes = new Map<string, FileChange>();
  private readonly captures = new Map<string, Promise<void>>();
  /** How the changed files stood when each turn started, by turn. */
  private readonly turns = new Map<string, ReadonlyMap<string, string | null>>();
  /** Calls whose result has been read: a later update of one must not count the person's edits as Alran's. */
  private readonly settled = new Set<string>();

  list(): readonly FileChange[] {
    return [...this.changes.values()];
  }

  get(path: string): FileChange | undefined {
    return this.changes.get(resolve(path));
  }

  clear(): void {
    this.changes.clear();
    this.settled.clear();
    this.turns.clear();
  }

  /** Call as a turn starts: this is the state it can be taken back to. */
  markTurn(key: string): void {
    this.turns.set(
      key,
      new Map(this.list().flatMap((change) => (change.after === undefined ? [] : [[change.path, change.after] as const]))),
    );
    // Old turns go first: memory and the saved file stay small.
    for (const old of [...this.turns.keys()].slice(0, -MAX_TURNS)) this.turns.delete(old);
  }

  /** Files that differ from how they stood when the turn started, as far as Alran's edits go. */
  private since(key: string): { readonly change: FileChange; readonly target: string | null | undefined }[] {
    const saved = this.turns.get(key);
    if (!saved) return [];
    return this.list().flatMap((change) => {
      // A file not changed yet at that point stood as it did before the session.
      const target = saved.has(change.path) ? saved.get(change.path) : change.before;
      return change.after !== undefined && target !== change.after ? [{ change, target }] : [];
    });
  }

  /** The turns that still have something to take back. */
  restorableTurns(): string[] {
    return [...this.turns.keys()].filter((key) => this.since(key).length > 0);
  }

  /**
   * Takes the files back to how they stood when a turn started. Only edits Alran made with its
   * editing tools: the person's own edits stay, and a file where both touched the same lines is
   * left alone and named.
   */
  async restoreTurn(key: string): Promise<{ readonly restored: number; readonly skipped: readonly string[] }> {
    let restored = 0;
    const skipped: string[] = [];
    for (const { change, target } of this.since(key)) {
      const current = await readText(change.path);
      const { after } = change;
      let next: string | null | undefined;
      if (!change.mixed && current !== undefined && after !== undefined) {
        if (current === after) next = target;
        else if (current !== null && after !== null && typeof target === 'string') next = mergeText(after, current, target);
      }
      if (next === undefined) {
        skipped.push(change.path);
        continue;
      }
      if (next === null) await rm(change.path, { force: true });
      else {
        await mkdir(dirname(change.path), { recursive: true });
        await writeFile(change.path, next, 'utf8');
      }
      change.after = target;
      if (target === change.before) this.changes.delete(change.path);
      restored += 1;
    }
    return { restored, skipped };
  }

  /** Accepts a file, or one block of it: it stops being listed as something to undo. */
  keep(path: string, block?: string): 'kept' | 'stale' {
    const change = this.get(path);
    if (!change) return 'stale';
    if (block !== undefined) {
      const { before, after } = change;
      if (typeof before !== 'string' || typeof after !== 'string') return 'stale';
      if (!changeBlocks(before, after).some((candidate) => candidate.id === block)) return 'stale';
      change.before = applyBlocks(before, after, (id) => id === block);
      if (change.before !== after) return 'kept';
    }
    this.changes.delete(change.path);
    return 'kept';
  }

  /** Accepts everything. Later updates of calls already read stay without effect. */
  keepAll(): void {
    this.changes.clear();
  }

  /** What has to survive a window reload for the list and undo to work afterwards. */
  serialize(): string {
    let room = MAX_SAVED_CHARS;
    const changes = this.list().map((change): SavedChange => {
      const size = (change.before?.length ?? 0) + (change.after?.length ?? 0);
      const fits = size <= room;
      if (fits) room -= size;
      return {
        path: change.path,
        ...(fits && change.before !== undefined ? { before: change.before } : {}),
        ...(fits && change.after !== undefined ? { after: change.after } : {}),
        ...(change.mixed ? { mixed: true } : {}),
        origin: change.origin,
        toolIds: [...change.toolIds],
      };
    });
    const turns = [...this.turns]
      .reverse()
      .filter(([, files]) => {
        const size = [...files.values()].reduce((sum, text) => sum + (text?.length ?? 0), 0);
        if (size > room) return false;
        room -= size;
        return true;
      })
      .reverse()
      .map(([key, files]) => [key, [...files]]);
    return JSON.stringify({ version: 1, changes, settled: [...this.settled], turns });
  }

  /** Takes up a saved list. Entries already tracked here are newer and stay. */
  restore(saved: string): void {
    let data: { version?: unknown; changes?: SavedChange[]; settled?: string[]; turns?: [string, [string, string | null][]][] };
    try {
      data = JSON.parse(saved) as typeof data;
    } catch {
      return;
    }
    if (data.version !== 1 || !Array.isArray(data.changes)) return;
    for (const entry of data.changes) {
      if (typeof entry?.path !== 'string' || this.changes.has(entry.path)) continue;
      this.changes.set(entry.path, {
        path: entry.path,
        before: entry.before,
        after: entry.after,
        ...(entry.mixed ? { mixed: true } : {}),
        origin: entry.origin === 'observed' ? 'observed' : 'tool',
        toolIds: new Set(entry.toolIds),
      });
    }
    for (const key of data.settled ?? []) this.settled.add(key);
    for (const [key, files] of data.turns ?? []) if (!this.turns.has(key)) this.turns.set(key, new Map(files));
  }

  /** Call for every tool update; idempotent and safe to call repeatedly. */
  async observeTool(tool: ToolItem): Promise<boolean> {
    if (tool.toolKind !== 'edit' && tool.toolKind !== 'delete' && tool.toolKind !== 'move') {
      return false;
    }
    let changed = false;
    for (const location of tool.locations) {
      const path = resolve(location);
      // Read once already: a later update of the call must not bring back what was kept or undone.
      if (this.settled.has(`${tool.id}\n${path}`)) continue;
      if (tool.status === 'failed' && !this.changes.has(path)) continue;
      if (!this.changes.has(path)) {
        this.changes.set(path, { path, before: undefined, origin: 'tool', toolIds: new Set() });
        this.captures.set(path, this.capture(path));
        changed = true;
      }
      const change = this.changes.get(path);
      if (!change) continue;
      change.toolIds.add(tool.id);
      await this.captures.get(path);
      if (tool.status === 'completed') {
        changed = (await this.reconcile(change, tool)) || changed;
        changed = (await this.settle(change, tool)) || changed;
      }
    }
    return changed;
  }

  /** Records a file a command changed outside the edit tools (formatters, `sed`). */
  observeExternalChange(path: string): boolean {
    const absolute = resolve(path);
    if (this.changes.has(absolute)) return false;
    this.changes.set(absolute, {
      path: absolute,
      before: undefined,
      origin: 'observed',
      toolIds: new Set(),
    });
    return true;
  }

  /** Removes a failed edit's entry when it left the file untouched. */
  async pruneUnchanged(): Promise<boolean> {
    let changed = false;
    for (const change of this.changes.values()) {
      if (change.before === undefined) continue;
      const current = await readText(change.path);
      if (current === change.before) {
        this.changes.delete(change.path);
        changed = true;
      }
    }
    return changed;
  }

  /** Pre-edit text, falling back to the last Git commit for observed changes. */
  async baseline(path: string): Promise<string | null | undefined> {
    const change = this.get(path);
    if (!change) return undefined;
    if (change.before !== undefined) return change.before;
    return gitShowHead(change.path);
  }

  /**
   * Takes Alran's changes out of a file. Edits the person made elsewhere in it stay. Where both
   * changed the same lines nothing is written, unless `overwrite` says to restore the old text.
   */
  async revert(path: string, options: { readonly overwrite?: boolean; readonly block?: string } = {}): Promise<RevertResult> {
    const change = this.get(path);
    if (!change) throw new Error(`No recorded change for ${path}.`);
    if (options.block !== undefined) return this.revertBlock(change, options.block);
    const { before } = change;
    if (before === undefined) {
      throw new Error('The original content of this file was not captured, so it cannot be reverted.');
    }
    const current = await readText(change.path);
    if (current !== before) {
      const target = options.overwrite ? before : withoutAlran(change, before, current);
      if (target === undefined) return 'conflict';
      if (target === null) {
        await rm(change.path, { force: true });
      } else {
        await mkdir(dirname(change.path), { recursive: true });
        await writeFile(change.path, target, 'utf8');
      }
    }
    this.changes.delete(change.path);
    return 'reverted';
  }

  /** Takes one block of Alran's changes out of a file; the other blocks and the person's edits stay. */
  private async revertBlock(change: FileChange, block: string): Promise<RevertResult> {
    const { before, after } = change;
    if (typeof before !== 'string' || typeof after !== 'string') return 'stale';
    if (!changeBlocks(before, after).some((candidate) => candidate.id === block)) return 'stale';
    const without = applyBlocks(before, after, (id) => id !== block);
    const current = await readText(change.path);
    if (change.mixed || typeof current !== 'string') return 'conflict';
    const target = current === after ? without : mergeText(after, current, without);
    if (target === undefined) return 'conflict';
    await writeFile(change.path, target, 'utf8');
    change.after = without;
    if (without === before) this.changes.delete(change.path);
    return 'reverted';
  }

  /** Notes how Alran left the file after a call. Says whether that differs from before. */
  private async settle(change: FileChange, tool: ToolItem): Promise<boolean> {
    const key = `${tool.id}\n${change.path}`;
    if (this.settled.has(key)) return false;
    this.settled.add(key);
    const current = await readText(change.path);
    const beforeCall = tool.patch && typeof current === 'string' ? reverseApplyPatch(current, tool.patch) : undefined;
    // The file did not start this call as the last one left it: the person edited in between.
    // Their edit belongs to the text to go back to.
    if (typeof change.after === 'string' && beforeCall !== undefined && beforeCall !== change.after) {
      const rebased = typeof change.before === 'string' ? mergeText(change.after, change.before, beforeCall) : undefined;
      if (rebased === undefined) change.mixed = true;
      else change.before = rebased;
    }
    const moved = change.after !== current;
    change.after = current;
    return moved;
  }

  private async capture(path: string): Promise<void> {
    const change = this.changes.get(path);
    if (!change) return;
    change.before = await readText(path);
  }

  private async reconcile(change: FileChange, tool: ToolItem): Promise<boolean> {
    if (tool.created && change.toolIds.size === 1) {
      const changed = change.before !== null;
      change.before = null;
      return changed;
    }
    if (!tool.patch) return false;
    const current = await readText(change.path);
    if (current === undefined || current === null) return false;
    // A snapshot equal to the edited text means the write beat the snapshot.
    if (change.before === undefined || change.before === null || change.before === current) {
      const reconstructed = reverseApplyPatch(current, tool.patch);
      if (reconstructed !== undefined && reconstructed !== change.before) {
        change.before = reconstructed;
        return true;
      }
    }
    return false;
  }
}

/** What the file should hold once Alran's edits are gone; `undefined` when that cannot be told. */
function withoutAlran(change: FileChange, before: string | null, current: string | null | undefined): string | null | undefined {
  const { after } = change;
  if (change.mixed || after === undefined || current === undefined) return undefined;
  if (current === after) return before;
  if (current === null || before === null || after === null) return undefined;
  return mergeText(after, current, before);
}

/** `null` when the file does not exist; `undefined` when it is too large or binary. */
async function readText(path: string): Promise<string | null | undefined> {
  try {
    const info = await stat(path);
    if (!info.isFile() || info.size > MAX_SNAPSHOT_BYTES) return undefined;
    const buffer = await readFile(path);
    return buffer.includes(0) ? undefined : buffer.toString('utf8');
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? null : undefined;
  }
}

function git(cwd: string, args: readonly string[]): Promise<string | undefined> {
  return new Promise((done) => {
    execFile(
      'git',
      [...args],
      { cwd, encoding: 'utf8', maxBuffer: MAX_SNAPSHOT_BYTES * 2, timeout: 10_000 },
      (error, stdout) => done(error ? undefined : stdout),
    );
  });
}

async function gitShowHead(path: string): Promise<string | null | undefined> {
  const directory = dirname(path);
  const root = (await git(directory, ['rev-parse', '--show-toplevel']))?.trim();
  if (!root) return undefined;
  const relativePath = relative(root, path).split('\\').join('/');
  const content = await git(root, ['show', `HEAD:${relativePath}`]);
  return content ?? null;
}

const UNINTERESTING_SEGMENTS = new Set([
  '.git',
  'node_modules',
  '.alran',
  '.DS_Store',
  '__pycache__',
  '.venv',
  '.next',
  '.turbo',
  '.cache',
  'dist',
  'build',
  'out',
  'target',
]);

export function isInterestingPath(path: string): boolean {
  return !path.split(/[\\/]/u).some((segment) => UNINTERESTING_SEGMENTS.has(segment));
}

/** The file the permission card previews: its current and proposed text. */
export async function proposedEdit(
  input: unknown,
  cwd?: string,
): Promise<{ readonly path: string; readonly before: string; readonly after: string } | undefined> {
  if (typeof input !== 'object' || input === null) return undefined;
  const record = input as Record<string, unknown>;
  const named = [record.file_path, record.path, record.filePath].find(
    (value): value is string => typeof value === 'string' && value.length > 0,
  );
  if (!named) return undefined;
  // A relative path is the session's, not the extension host's: reading it from the wrong place
  // shows an empty "before" for a file that has content.
  const path = cwd && !isAbsolute(named) ? resolve(cwd, named) : named;
  const existing = await readText(path);
  const before = typeof existing === 'string' ? existing : '';
  if (typeof record.content === 'string') return { path, before, after: record.content };
  if (typeof record.old_string === 'string' && typeof record.new_string === 'string') {
    if (!before.includes(record.old_string)) return { path, before, after: before };
    return {
      path,
      before,
      after:
        record.replace_all === true
          ? before.split(record.old_string).join(record.new_string)
          : before.replace(record.old_string, () => record.new_string as string),
    };
  }
  return undefined;
}
