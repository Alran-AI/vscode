import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ChangeTracker, isInterestingPath, proposedEdit } from '../../src/core/changes';
import { changeBlocks } from '../../src/shared/patch';
import type { ToolItem } from '../../src/shared/types';

describe('ChangeTracker', () => {
  let root: string;
  let file: string;
  let tracker: ChangeTracker;

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'alran-changes-'));
    file = path.join(root, 'a.txt');
    tracker = new ChangeTracker();
  });

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const tool = (extra: Partial<ToolItem>): ToolItem => ({
    kind: 'tool',
    id: 't1',
    name: 'edit',
    title: 'edit',
    toolKind: 'edit',
    status: 'in_progress',
    blocks: [],
    locations: [file],
    timestamp: 0,
    ...extra,
  });

  it('captures the file before the edit and reverts it', async () => {
    writeFileSync(file, 'before\n');
    await tracker.observeTool(tool({}));
    writeFileSync(file, 'after\n');
    await tracker.observeTool(tool({ status: 'completed' }));
    expect(tracker.get(file)?.before).toBe('before\n');
    await tracker.revert(file);
    expect(readFileSync(file, 'utf8')).toBe('before\n');
    expect(tracker.list()).toEqual([]);
  });

  it('repairs a snapshot taken after the write from the patch', async () => {
    writeFileSync(file, 'line TWO\n');
    await tracker.observeTool(
      tool({ status: 'completed', patch: '--- a\n+++ a\n@@ -1 +1 @@\n-line two\n+line TWO\n' }),
    );
    expect(tracker.get(file)?.before).toBe('line two\n');
  });

  it('deletes a created file on revert', async () => {
    await tracker.observeTool(tool({}));
    writeFileSync(file, 'new');
    await tracker.observeTool(tool({ status: 'completed', created: true }));
    expect(tracker.get(file)?.before).toBeNull();
    await tracker.revert(file);
    expect(existsSync(file)).toBe(false);
  });

  it('keeps the earliest baseline across several edits', async () => {
    writeFileSync(file, 'one');
    await tracker.observeTool(tool({ id: 'a' }));
    writeFileSync(file, 'two');
    await tracker.observeTool(tool({ id: 'b' }));
    writeFileSync(file, 'three');
    await tracker.observeTool(tool({ id: 'b', status: 'completed' }));
    expect(tracker.get(file)?.before).toBe('one');
  });

  it('ignores tools that do not modify files', async () => {
    await tracker.observeTool(tool({ toolKind: 'read' }));
    expect(tracker.list()).toEqual([]);
  });

  it('ignores a failed call that never produced a change', async () => {
    writeFileSync(file, 'same');
    await tracker.observeTool(tool({ status: 'failed' }));
    expect(tracker.list()).toEqual([]);
  });

  it('drops entries whose file ended up unchanged', async () => {
    writeFileSync(file, 'same');
    await tracker.observeTool(tool({}));
    expect(await tracker.pruneUnchanged()).toBe(true);
    expect(tracker.list()).toEqual([]);
  });

  it('refuses to revert an externally observed file without a baseline', async () => {
    writeFileSync(file, 'x');
    tracker.observeExternalChange(file);
    await expect(tracker.revert(file)).rejects.toThrow(/not captured/u);
    expect(readFileSync(file, 'utf8')).toBe('x');
  });

  const edited = async (start: string, result: string) => {
    writeFileSync(file, start);
    await tracker.observeTool(tool({}));
    writeFileSync(file, result);
    await tracker.observeTool(tool({ status: 'completed' }));
  };

  it('keeps the edits the person made elsewhere in the file', async () => {
    await edited('a\nb\nc\nd\ne\n', 'A\nb\nc\nd\ne\n');
    writeFileSync(file, 'A\nb\nc\nd\nE\n');
    expect(await tracker.revert(file)).toBe('reverted');
    expect(readFileSync(file, 'utf8')).toBe('a\nb\nc\nd\nE\n');
  });

  it('reverts Alran’s edit while keeping the person’s edit on the neighbouring line', async () => {
    await edited('a\nb\nc\nd\ne\n', 'a\nB\nc\nd\ne\n');
    // The person edits the line right next to Alran’s change: different lines, must merge.
    writeFileSync(file, 'a\nB\nmine\nd\ne\n');
    expect(await tracker.revert(file)).toBe('reverted');
    expect(readFileSync(file, 'utf8')).toBe('a\nb\nmine\nd\ne\n');
    expect(tracker.list()).toEqual([]);
  });

  it('writes nothing when both changed the same lines, unless told to overwrite', async () => {
    await edited('a\nb\n', 'alran\nb\n');
    writeFileSync(file, 'mine\nb\n');
    expect(await tracker.revert(file)).toBe('conflict');
    expect(readFileSync(file, 'utf8')).toBe('mine\nb\n');
    expect(tracker.list()).toHaveLength(1);
    expect(await tracker.revert(file, { overwrite: true })).toBe('reverted');
    expect(readFileSync(file, 'utf8')).toBe('a\nb\n');
  });

  it('does not take a later update of a finished call as leave to discard edits', async () => {
    await edited('a\nb\nc\nd\n', 'A\nb\nc\nd\n');
    writeFileSync(file, 'A\nb\nc\nmine\n');
    await tracker.observeTool(tool({ status: 'completed' }));
    await tracker.revert(file);
    expect(readFileSync(file, 'utf8')).toBe('a\nb\nc\nmine\n');
  });

  it('keeps an edit the person made between two of Alran\'s edits', async () => {
    await edited('a\nb\nc\nd\ne\n', 'A\nb\nc\nd\ne\n');
    // The person changes a middle line, then Alran changes the last one.
    writeFileSync(file, 'A\nb\nmine\nd\nE\n');
    await tracker.observeTool(tool({ id: 'second', status: 'completed', patch: '--- f\n+++ f\n@@ -5 +5 @@\n-e\n+E\n' }));
    expect(await tracker.revert(file)).toBe('reverted');
    expect(readFileSync(file, 'utf8')).toBe('a\nb\nmine\nd\ne\n');
  });

  it('asks before deleting a created file the person has edited', async () => {
    await tracker.observeTool(tool({}));
    writeFileSync(file, 'new');
    await tracker.observeTool(tool({ status: 'completed', created: true }));
    writeFileSync(file, 'new and mine');
    expect(await tracker.revert(file)).toBe('conflict');
    expect(existsSync(file)).toBe(true);
  });

  it('computes a proposed edit for the permission preview', async () => {
    writeFileSync(file, 'a b a');
    expect(await proposedEdit({ file_path: file, old_string: 'a', new_string: '$&X' })).toMatchObject({
      before: 'a b a',
      after: '$&X b a',
    });
    expect(await proposedEdit({ path: file, content: 'new' })).toMatchObject({ after: 'new' });
    expect(await proposedEdit({ command: 'ls' })).toBeUndefined();
  });

  it('filters generated directories', () => {
    expect(isInterestingPath('/w/src/a.ts')).toBe(true);
    expect(isInterestingPath('/w/node_modules/a.js')).toBe(false);
    expect(isInterestingPath('C:\\w\\.git\\HEAD')).toBe(false);
  });
});

describe('keeping and undoing single blocks', () => {
  let root: string;
  let file: string;
  let tracker: ChangeTracker;
  const lines = (...values: string[]) => `${values.join('\n')}\n`;
  const BEFORE = lines('one', 'two', 'three', 'four', 'five', 'six', 'seven');
  const AFTER = lines('one', 'TWO', 'three', 'four', 'five', 'SIX', 'seven');
  const edit = (): ToolItem => ({
    kind: 'tool',
    id: 't1',
    name: 'edit',
    title: 'edit',
    toolKind: 'edit',
    status: 'in_progress',
    blocks: [],
    locations: [file],
    timestamp: 0,
  });
  const read = () => readFileSync(file, 'utf8');
  const blocks = () => {
    const change = tracker.get(file)!;
    return changeBlocks(change.before as string, change.after as string);
  };

  beforeEach(async () => {
    root = mkdtempSync(path.join(tmpdir(), 'alran-blocks-'));
    file = path.join(root, 'a.txt');
    tracker = new ChangeTracker();
    writeFileSync(file, BEFORE);
    await tracker.observeTool(edit());
    writeFileSync(file, AFTER);
    await tracker.observeTool({ ...edit(), status: 'completed' });
  });

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('lists each run of changed lines', () => {
    expect(blocks().map(({ oldStart, newStart, removed, added }) => ({ oldStart, newStart, removed, added }))).toEqual([
      { oldStart: 1, newStart: 1, removed: ['two'], added: ['TWO'] },
      { oldStart: 5, newStart: 5, removed: ['six'], added: ['SIX'] },
    ]);
  });

  it('undoes one block and leaves the other', async () => {
    expect(await tracker.revert(file, { block: blocks()[0]!.id })).toBe('reverted');
    expect(read()).toBe(lines('one', 'two', 'three', 'four', 'five', 'SIX', 'seven'));
    expect(blocks()).toHaveLength(1);
    await tracker.revert(file);
    expect(read()).toBe(BEFORE);
  });

  it('keeps one block, so that undoing the file takes back only the other', async () => {
    expect(tracker.keep(file, blocks()[0]!.id)).toBe('kept');
    await tracker.revert(file);
    expect(read()).toBe(lines('one', 'TWO', 'three', 'four', 'five', 'six', 'seven'));
  });

  it('drops the file once every block is kept', () => {
    tracker.keep(file, blocks()[0]!.id);
    tracker.keep(file, blocks()[0]!.id);
    expect(tracker.list()).toEqual([]);
  });

  it('keeps the person’s own edits when undoing a block', async () => {
    writeFileSync(file, `${AFTER}mine\n`);
    expect(await tracker.revert(file, { block: blocks()[1]!.id })).toBe('reverted');
    expect(read()).toBe(`${lines('one', 'TWO', 'three', 'four', 'five', 'six', 'seven')}mine\n`);
  });

  it('writes nothing when the person changed the lines of the block', async () => {
    const mine = AFTER.replace('TWO', 'my two');
    writeFileSync(file, mine);
    expect(await tracker.revert(file, { block: blocks()[0]!.id })).toBe('conflict');
    expect(read()).toBe(mine);
  });

  it('says so when the block is gone', async () => {
    const [first] = blocks();
    await tracker.revert(file, { block: first!.id });
    expect(await tracker.revert(file, { block: first!.id })).toBe('stale');
    expect(tracker.keep(file, first!.id)).toBe('stale');
  });

  it('does not list a kept file again on a late update of the same call', async () => {
    tracker.keep(file);
    await tracker.observeTool({ ...edit(), status: 'completed' });
    expect(tracker.list()).toEqual([]);
  });

  it('can still undo after being saved and restored', async () => {
    const reloaded = new ChangeTracker();
    reloaded.restore(tracker.serialize());
    expect(await reloaded.revert(file)).toBe('reverted');
    expect(read()).toBe(BEFORE);
  });

  it('ignores a saved list it cannot read', () => {
    const reloaded = new ChangeTracker();
    reloaded.restore('not json');
    reloaded.restore('{"version":99}');
    expect(reloaded.list()).toEqual([]);
  });
});

describe('going back to the start of a turn', () => {
  let root: string;
  let file: string;
  let tracker: ChangeTracker;
  const read = () => readFileSync(file, 'utf8');
  const edit = async (id: string, content: string) => {
    const tool: ToolItem = { kind: 'tool', id, name: 'edit', title: 'edit', toolKind: 'edit', status: 'in_progress', blocks: [], locations: [file], timestamp: 0 };
    await tracker.observeTool(tool);
    writeFileSync(file, content);
    await tracker.observeTool({ ...tool, status: 'completed' });
  };

  beforeEach(async () => {
    root = mkdtempSync(path.join(tmpdir(), 'alran-turns-'));
    file = path.join(root, 'a.txt');
    writeFileSync(file, 'one\ntwo\nthree\nfour\nfive\n');
    tracker = new ChangeTracker();
    tracker.markTurn('1');
    await edit('t1', 'ONE\ntwo\nthree\nfour\nfive\n');
    tracker.markTurn('2');
    await edit('t2', 'ONE\ntwo\nTHREE\nfour\nfive\n');
  });

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('takes back only what came after', async () => {
    expect(await tracker.restoreTurn('2')).toEqual({ restored: 1, skipped: [] });
    expect(read()).toBe('ONE\ntwo\nthree\nfour\nfive\n');
    expect(tracker.restorableTurns()).toEqual(['1']);
    await tracker.restoreTurn('1');
    expect(read()).toBe('one\ntwo\nthree\nfour\nfive\n');
    expect(tracker.list()).toEqual([]);
  });

  it('keeps the person\u2019s own lines', async () => {
    writeFileSync(file, 'ONE\ntwo\nTHREE\nfour\nfive\nmine\n');
    await tracker.restoreTurn('1');
    expect(read()).toBe('one\ntwo\nthree\nfour\nfive\nmine\n');
  });

  it('leaves a file alone where both changed the same line', async () => {
    writeFileSync(file, 'ONE\ntwo\nmy three\nfour\nfive\n');
    expect(await tracker.restoreTurn('2')).toEqual({ restored: 0, skipped: [file] });
    expect(read()).toBe('ONE\ntwo\nmy three\nfour\nfive\n');
  });

  it('survives being saved and restored', async () => {
    const reloaded = new ChangeTracker();
    reloaded.restore(tracker.serialize());
    expect(reloaded.restorableTurns()).toEqual(['1', '2']);
  });
});
