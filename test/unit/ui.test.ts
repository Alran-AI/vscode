import { describe, expect, it } from 'vitest';

import type { ThoughtItem, ToolItem, TranscriptItem } from '../../src/shared/types';
import {
  describeWave,
  failedCauseLine,
  formatElapsed,
  groupToolWaves,
  patchStat,
  rankByQuery,
  splitMatch,
  textStat,
  waveDiffStat,
  waveFailureLines,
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

describe('groupToolWaves', () => {
  const group = (items: readonly TranscriptItem[], skipThoughts = false) => groupToolWaves(items, { skipThoughts });
  const shape = (entries: ReturnType<typeof group>) =>
    entries.map((entry) => (entry.kind === 'wave' ? `[${entry.tools.map((item) => item.id).join(',')}]` : entry.id));

  it('folds two or more consecutive tools of any kind', () => {
    const items = [tool('a', 'read'), tool('b', 'execute'), tool('c', 'edit')];
    expect(shape(group(items))).toEqual(['[a,b,c]']);
  });

  it('leaves a lone tool alone', () => {
    expect(shape(group([tool('a', 'read')]))).toEqual(['a']);
  });

  it('is broken by anything that is not a tool call', () => {
    const assistant: TranscriptItem = { kind: 'assistant', id: 'm', text: '…', streaming: false, timestamp: 0 };
    const items = [tool('a', 'read'), assistant, tool('b', 'read'), tool('c', 'read')];
    expect(shape(group(items))).toEqual(['a', 'm', '[b,c]']);
  });

  it('keeps a wave that is still running together with its finished calls', () => {
    const items = [tool('a', 'execute'), tool('b', 'read', { status: 'in_progress' })];
    expect(shape(group(items))).toEqual(['[a,b]']);
  });

  it('keeps a program and its own run separate from its child calls', () => {
    const items = [tool('p', 'execute'), tool('a', 'read', { parentId: 'p' }), tool('b', 'read'), tool('c', 'read')];
    expect(shape(group(items))).toEqual(['p', 'a', '[b,c]']);
  });

  it('lets a thought that is not shown sit inside a run', () => {
    const items = [tool('a', 'read'), thought('t'), tool('b', 'read')];
    expect(shape(group(items, true))).toEqual(['[a,b]', 't']);
    expect(shape(group(items, false))).toEqual(['a', 't', 'b']);
  });

  it('keeps the id of the first call when the wave grows', () => {
    const two = group([tool('a', 'read'), tool('b', 'read')]);
    const three = group([tool('a', 'read'), tool('b', 'read'), tool('c', 'read')]);
    expect(two[0]?.id).toBe(three[0]?.id);
  });
});

describe('describeWave', () => {
  it('sums up the kinds of work in first-appearance order', () => {
    expect(describeWave([tool('a', 'read'), tool('b', 'execute'), tool('c', 'read'), tool('d', 'search')])).toBe(
      'Read 2 files · Ran 1 command · Searched 1 time',
    );
    expect(describeWave([tool('a', 'search'), tool('b', 'search')])).toBe('Searched 2 times');
    expect(describeWave([tool('a', 'move')])).toBe('Ran 1 tool');
  });

  it('uses the running verb for a kind that is still running', () => {
    expect(describeWave([tool('a', 'read'), tool('b', 'read', { status: 'in_progress' })])).toBe('Reading 2 files');
    expect(describeWave([tool('a', 'execute', { status: 'pending' })])).toBe('Running 1 command');
  });

  it('leaves failed calls out of the summary; they get their own red line', () => {
    expect(describeWave([tool('a', 'read'), tool('b', 'read', { status: 'failed' })])).toBe('Read 1 file');
    expect(describeWave([tool('a', 'execute', { status: 'failed' }), tool('b', 'execute', { status: 'in_progress' })])).toBe(
      'Running 1 command',
    );
  });

  it('falls back to a failure count when every call failed, so the header is not blank', () => {
    expect(describeWave([tool('a', 'execute', { status: 'failed' })])).toBe('Failed 1 call');
    expect(describeWave([tool('a', 'execute', { status: 'failed' }), tool('b', 'read', { status: 'failed' })])).toBe(
      'Failed 2 calls',
    );
    expect(describeWave([])).toBe('');
  });
});

describe('waveDiffStat', () => {
  const patch = (added: number, removed: number) =>
    ['--- a/x.ts', '+++ b/x.ts', '@@ -1 +1 @@', ...Array.from({ length: added }, () => '+new'), ...Array.from({ length: removed }, () => '-old')].join('\n');

  it('adds up the patches of the wave', () => {
    expect(waveDiffStat([tool('a', 'edit', { patch: patch(2, 1) }), tool('b', 'edit', { patch: patch(1, 0) })])).toEqual({
      added: 3,
      removed: 1,
    });
  });

  it('is undefined when no call carried a diff', () => {
    expect(waveDiffStat([tool('a', 'read'), tool('b', 'execute')])).toBeUndefined();
  });
});

describe('failedCauseLine', () => {
  it('takes the last line that looks like an error', () => {
    expect(failedCauseLine('some output\nTypeError: boom\n    at x')).toBe('TypeError: boom');
    expect(failedCauseLine('Error: first\nError: second')).toBe('Error: second');
  });

  it('falls back to the last visible line', () => {
    expect(failedCauseLine('hello\nworld')).toBe('world');
    expect(failedCauseLine('error: bad\n\n\n')).toBe('error: bad');
  });

  it('is undefined for empty output and truncates long lines', () => {
    expect(failedCauseLine(undefined)).toBeUndefined();
    expect(failedCauseLine('')).toBeUndefined();
    expect(failedCauseLine('x'.repeat(400))).toHaveLength(200);
  });
});

describe('waveFailureLines', () => {
  it('names the call and its cause in one line, for every failed call in order', () => {
    const lines = waveFailureLines([
      tool('a', 'search', { name: 'grep', title: 'grep', input: { pattern: 'AI SDK|ai-sdk|aisdk' }, status: 'failed', output: 'no matches\n' }),
      tool('b', 'read'),
      tool('c', 'execute', { name: 'bash', title: 'bash', input: { command: 'npm test' }, status: 'failed', output: 'exit 1\nError: suite failed' }),
    ]);
    expect(lines).toEqual([
      { toolId: 'a', label: 'Search AI SDK|ai-sdk|aisdk', cause: 'no matches' },
      { toolId: 'c', label: 'Run npm test', cause: 'Error: suite failed' },
    ]);
  });

  it('omits the cause when the output says nothing', () => {
    expect(waveFailureLines([tool('a', 'read', { status: 'failed' })])).toEqual([{ toolId: 'a', label: 'Read' }]);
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
