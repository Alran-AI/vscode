import { describe, expect, it } from 'vitest';

import type { SessionMeta, TranscriptItem } from '../../src/shared/types';
import { deserialize, serialize, type ViewState } from '../../src/webview/persist';

function state(overrides: Partial<ViewState> = {}): ViewState {
  return {
    page: 'changes',
    tabs: [{ id: 's1', title: 'Fix the parser', status: 'idle' }],
    activeId: 's1',
    meta: { sessionId: 's1' } as unknown as SessionMeta,
    items: [{ id: 'u1', kind: 'user', content: [{ type: 'text', text: 'hello' }] } as unknown as TranscriptItem],
    drafts: new Map([['s1', { text: 'half written', attachments: [], includeActive: false }]]),
    scroll: new Map([['s1', { anchor: 'u1', offset: -12, stuck: false }]]),
    open: new Set(['tool-3']),
    ...overrides,
  };
}

/** What the editor does with webview state: it stores it as JSON. */
const roundTrip = (value: ViewState) => deserialize(JSON.parse(JSON.stringify(serialize(value))));

describe('view state across a reload', () => {
  it('brings back the page, conversation, draft, scroll position and open sections', () => {
    const restored = roundTrip(state());
    expect(restored?.page).toBe('changes');
    expect(restored?.activeId).toBe('s1');
    expect(restored?.items).toHaveLength(1);
    expect(restored?.drafts.get('s1')?.text).toBe('half written');
    expect(restored?.scroll.get('s1')).toEqual({ anchor: 'u1', offset: -12, stuck: false });
    expect(restored?.open.has('tool-3')).toBe(true);
  });

  it('keeps only the end of a long conversation and cuts long outputs', () => {
    const items = Array.from({ length: 500 }, (_, index) => ({
      id: `t${String(index)}`,
      kind: 'tool',
      output: 'x'.repeat(10_000),
      input: { command: 'npm test', content: 'z'.repeat(10_000) },
      blocks: [{ type: 'text', text: 'y'.repeat(10_000) }],
    })) as unknown as TranscriptItem[];
    const restored = roundTrip(state({ items }));
    expect(restored?.items).toHaveLength(120);
    expect(restored?.items.at(-1)?.id).toBe('t499');
    // What names a tool line survives; the large part of its input does not.
    expect(restored?.items.at(-1)).toMatchObject({ input: { command: 'npm test' } });
    expect(JSON.stringify(restored?.items).length).toBeLessThan(600_000);
  });

  it('does not store pasted images', () => {
    const attachments = [{ kind: 'image' as const, id: 'i', label: 'shot.png', mimeType: 'image/png', data: 'AAAA' }];
    const restored = roundTrip(state({ drafts: new Map([['s1', { text: 'a', attachments, includeActive: undefined }]]) }));
    expect(restored?.drafts.get('s1')?.attachments).toEqual([]);
  });

  it('ignores anything it did not write', () => {
    expect(deserialize(undefined)).toBeUndefined();
    expect(deserialize(null)).toBeUndefined();
    expect(deserialize({ version: 2, tabs: [], items: [] })).toBeUndefined();
    expect(deserialize('text')).toBeUndefined();
  });
});
