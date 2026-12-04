import { describe, expect, it } from 'vitest';

import type { ThoughtItem, ToolItem, TranscriptItem } from '../../src/shared/types';
import {
  activityStat,
  describeActivity,
  describeExploration,
  formatElapsed,
  groupActivity,
  patchStat,
  rankByQuery,
  splitMatch,
  textStat,
  toolFamily,
  type TranscriptEntryModel,
} from '../../src/shared/ui';

function tool(id: string, toolKind: string, extra: Partial<ToolItem> = {}): ToolItem {
  return {
    kind: 'tool',
    id,
    name: toolKind,
    title: toolKind,
    toolKind,
    status: 'completed',
    blocks: [],
    locations: [],
    timestamp: 0,
    ...extra,
  };
}

function thought(id: string): ThoughtItem {
  return { kind: 'thought', id, text: 'hm', streaming: false, timestamp: 0 };
}

describe('rankByQuery', () => {
  const names = ['review', 'preview', 'plan', 'add-dir', 'permission', 'plugin', 'store'];
  const rank = (query: string) => rankByQuery(names, query, (name) => name);

  it('keeps the order of the list for an empty query', () => {
    expect(rank('')).toEqual(names);
    expect(rank('  ')).toEqual(names);
  });

  it('puts names that start with the query before names that contain it', () => {
    expect(rank('pl')).toEqual(['plan', 'plugin']);
    // "review" starts with it; "preview" and "store" only contain it, in the order of the list.
    expect(rank('re')).toEqual(['review', 'preview', 'store']);
  });

  it('ranks the start of a word above the middle of one', () => {
    expect(rank('dir')).toEqual(['add-dir']);
    expect(rankByQuery(['xdir', 'a-dir', 'dirx'], 'dir', (name) => name)).toEqual(['dirx', 'a-dir', 'xdir']);
  });

  it('ignores case and drops what does not match', () => {
    expect(rank('PLAN')).toEqual(['plan']);
    expect(rank('zzz')).toEqual([]);
  });
});

describe('splitMatch', () => {
  it('splits around the first match, in the original case', () => {
    expect(splitMatch('/Review', 'rev')).toEqual(['/', 'Rev', 'iew']);
  });

  it('says nothing for an empty or missing query', () => {
    expect(splitMatch('review', '')).toBeUndefined();
    expect(splitMatch('review', 'x')).toBeUndefined();
  });
});

describe('formatElapsed', () => {
  it('counts seconds, then minutes, then hours', () => {
    expect(formatElapsed(-5)).toBe('0s');
    expect(formatElapsed(999)).toBe('0s');
    expect(formatElapsed(7_400)).toBe('7s');
    expect(formatElapsed(65_000)).toBe('1m 05s');
    expect(formatElapsed(3_725_000)).toBe('1h 02m');
  });
});

describe('patchStat', () => {
  it('counts added and removed lines and ignores the file header', () => {
    const patch = ['--- a/x.ts', '+++ b/x.ts', '@@ -1,3 +1,4 @@', ' keep', '-old', '+new', '+extra', ' end'].join('\n');
    expect(patchStat(patch)).toEqual({ added: 2, removed: 1 });
  });

  it('is undefined without a patch or without a change', () => {
    expect(patchStat(undefined)).toBeUndefined();
    expect(patchStat('')).toBeUndefined();
    expect(patchStat('@@ -1 +1 @@\n same')).toBeUndefined();
  });
});

describe('toolFamily', () => {
  it('folds reads and searches into exploration', () => {
    expect(toolFamily(tool('a', 'read'))).toBe('exploration');
    expect(toolFamily(tool('a', 'search'))).toBe('exploration');
    expect(toolFamily(tool('a', 'other', { name: 'Grep' }))).toBe('exploration');
    expect(toolFamily(tool('a', 'other', { name: 'Glob' }))).toBe('exploration');
  });

  it('folds shell commands into execute', () => {
    expect(toolFamily(tool('a', 'execute'))).toBe('execute');
    expect(toolFamily(tool('a', 'other', { name: 'Bash' }))).toBe('execute');
  });

  it('folds file changes into edit', () => {
    expect(toolFamily(tool('a', 'edit'))).toBe('edit');
    expect(toolFamily(tool('a', 'delete'))).toBe('edit');
    expect(toolFamily(tool('a', 'move'))).toBe('edit');
    expect(toolFamily(tool('a', 'other', { name: 'Write' }))).toBe('edit');
    expect(toolFamily(tool('a', 'other', { name: 'apply_patch' }))).toBe('edit');
  });

  it('keeps everything else on its own row, including child calls and thoughts', () => {
    expect(toolFamily(tool('a', 'fetch'))).toBeUndefined();
    expect(toolFamily(tool('a', 'other'))).toBeUndefined();
    expect(toolFamily(tool('a', 'read', { parentId: 'p' }))).toBeUndefined();
    expect(toolFamily(thought('t'))).toBeUndefined();
  });
});

describe('groupActivity', () => {
  const group = (items: readonly TranscriptItem[], options: { readonly minimum?: number } = {}) =>
    groupActivity(items, options);
  const shape = (entries: readonly TranscriptEntryModel[]) =>
    entries.map((entry) => (entry.kind === 'activity' ? `${entry.family}:[${entry.tools.map((item) => item.id).join(',')}]` : entry.id));

  it('folds three or more consecutive reads and searches', () => {
    const items = [tool('a', 'read'), tool('b', 'search'), tool('c', 'read'), tool('d', 'edit')];
    expect(shape(group(items))).toEqual(['exploration:[a,b,c]', 'd']);
  });

  it('leaves a short read run alone', () => {
    const items = [tool('a', 'read'), tool('b', 'read'), tool('c', 'edit')];
    expect(shape(group(items))).toEqual(['a', 'b', 'c']);
  });

  it('folds two or more shell commands', () => {
    expect(shape(group([tool('a', 'execute'), tool('b', 'execute')]))).toEqual(['execute:[a,b]']);
  });

  it('folds two or more file changes', () => {
    expect(shape(group([tool('a', 'edit'), tool('b', 'edit')]))).toEqual(['edit:[a,b]']);
  });

  it('is broken by anything outside the family', () => {
    const items = [
      tool('a', 'read'),
      tool('b', 'read'),
      tool('x', 'execute'),
      tool('c', 'read'),
      tool('d', 'read'),
      tool('e', 'read'),
    ];
    expect(shape(group(items))).toEqual(['a', 'b', 'x', 'exploration:[c,d,e]']);
  });

  it('splits the run when the family changes', () => {
    const items = [tool('a', 'execute'), tool('b', 'execute'), tool('c', 'edit'), tool('d', 'edit'), tool('e', 'read'), tool('f', 'read')];
    expect(shape(group(items))).toEqual(['execute:[a,b]', 'edit:[c,d]', 'e', 'f']);
  });

  it('is broken by a message in the middle of a run', () => {
    // A run that stays a run still groups...
    expect(shape(group([tool('a', 'read'), tool('b', 'read'), tool('c', 'read'), tool('d', 'read')]))).toEqual(['exploration:[a,b,c,d]']);
    // ...and a message between calls breaks it, so the run after the message starts over.
    const withMessage = [
      tool('a', 'read'),
      tool('b', 'read'),
      { kind: 'assistant' as const, id: 'm', text: 'let me check', streaming: false, timestamp: 0 },
      tool('c', 'read'),
      tool('d', 'read'),
      tool('e', 'read'),
    ];
    expect(shape(group(withMessage))).toEqual(['a', 'b', 'm', 'exploration:[c,d,e]']);
  });

  it('keeps a group that is still running together with its finished calls', () => {
    const items = [tool('a', 'execute'), tool('b', 'execute', { status: 'in_progress' })];
    expect(shape(group(items))).toEqual(['execute:[a,b]']);
  });

  it('does not take child calls of a program run into a group', () => {
    const items = [tool('a', 'execute'), tool('b', 'execute', { parentId: 'p' }), tool('c', 'execute')];
    expect(shape(group(items))).toEqual(['a', 'b', 'c']);
  });

  it('lets a thought sit inside a run, right after the group', () => {
    const items = [tool('a', 'read'), thought('t'), tool('b', 'read'), tool('c', 'read')];
    expect(shape(group(items))).toEqual(['exploration:[a,b,c]', 't']);
  });

  it('keeps the id of the first call when the group grows', () => {
    const three = group([tool('a', 'read'), tool('b', 'read'), tool('c', 'read')]);
    const four = group([tool('a', 'read'), tool('b', 'read'), tool('c', 'read'), tool('d', 'read')]);
    expect(three[0]?.id).toBe(four[0]?.id);
  });

  it('shows every call on its own row when the minimum is out of reach', () => {
    const items = [tool('a', 'read'), tool('b', 'read'), tool('c', 'read')];
    expect(shape(group(items, { minimum: Number.POSITIVE_INFINITY }))).toEqual(['a', 'b', 'c']);
  });

  it('carries the aggregated diff stat for edit groups', () => {
    const patch = ['--- a/x.ts', '+++ b/x.ts', '@@ -1 +1 @@', '-old', '+one', '+more'].join('\n');
    const items = [tool('a', 'edit', { patch }), tool('b', 'edit', { patch }), tool('c', 'read')];
    const [first] = group(items);
    expect(first).toMatchObject({ kind: 'activity', family: 'edit', id: 'a', stat: { added: 4, removed: 2 } });
  });

  it('adds no stat when no member changed lines', () => {
    const [first] = group([tool('a', 'edit'), tool('b', 'edit')]);
    expect(first).toMatchObject({ kind: 'activity', family: 'edit' });
    if (first?.kind === 'activity') expect(first.stat).toBeUndefined();
  });
});

describe('describeActivity', () => {
  it('describes a run of shell commands', () => {
    expect(describeActivity({ family: 'execute', tools: [tool('a', 'execute')] })).toBe('Ran 1 shell command');
    expect(describeActivity({ family: 'execute', tools: [tool('a', 'execute'), tool('b', 'execute')] })).toBe('Ran 2 shell commands');
    expect(describeActivity({ family: 'execute', tools: [tool('a', 'execute', { status: 'in_progress' })] })).toBe(
      'Running 1 shell command',
    );
  });

  it('describes a run of file changes and tells a new file apart', () => {
    expect(describeActivity({ family: 'edit', tools: [tool('a', 'edit')] })).toBe('Edited 1 file');
    expect(describeActivity({ family: 'edit', tools: [tool('a', 'edit'), tool('b', 'edit')] })).toBe('Edited 2 files');
    expect(describeActivity({ family: 'edit', tools: [tool('a', 'edit', { created: true }), tool('b', 'edit', { created: true })] })).toBe(
      'Wrote 2 files',
    );
    expect(describeActivity({ family: 'edit', tools: [tool('a', 'edit', { created: true }), tool('b', 'edit')] })).toBe('Edited 2 files');
    expect(describeActivity({ family: 'edit', tools: [tool('a', 'edit', { status: 'in_progress' })] })).toBe('Editing 1 file');
  });

  it('keeps the exploration wording for reads and searches', () => {
    expect(describeActivity({ family: 'exploration', tools: [tool('a', 'read'), tool('b', 'search')] })).toBe('Read 1 file, searched 1 time');
  });
});

describe('activityStat', () => {
  it('adds the stats of all members that carried a diff', () => {
    const one = ['--- a/x.ts', '+++ b/x.ts', '@@ -1 +1 @@', '-old', '+new'].join('\n');
    const two = ['--- a/y.ts', '+++ b/y.ts', '@@ -1 +2 @@', '+a', '+b', '-c'].join('\n');
    expect(activityStat([tool('a', 'edit', { patch: one }), tool('b', 'edit'), tool('c', 'edit', { patch: two })])).toEqual({
      added: 3,
      removed: 2,
    });
  });

  it('is undefined when nothing carried a diff', () => {
    expect(activityStat([tool('a', 'edit'), tool('b', 'read')])).toBeUndefined();
  });
});

describe('describeExploration', () => {
  it('says how many files were read and how often the code was searched', () => {
    expect(describeExploration([tool('a', 'read'), tool('b', 'read'), tool('c', 'search')])).toBe(
      'Read 2 files, searched 1 time',
    );
    expect(describeExploration([tool('a', 'search'), tool('b', 'search')])).toBe('Searched 2 times');
    expect(describeExploration([tool('a', 'read')])).toBe('Read 1 file');
  });
});

describe('textStat', () => {
  it('counts the lines that differ', () => {
    expect(textStat('a\nb\nc\n', 'a\nB\nc\nd\n')).toEqual({ added: 2, removed: 1 });
  });

  it('counts a whole new file and a whole removed file', () => {
    expect(textStat('', 'one\ntwo')).toEqual({ added: 2, removed: 0 });
    expect(textStat('one\ntwo', '')).toEqual({ added: 0, removed: 2 });
  });

  it('is undefined for the same text', () => {
    expect(textStat('same\n', 'same\n')).toBeUndefined();
  });
});
