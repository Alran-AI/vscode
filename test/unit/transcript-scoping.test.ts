// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { h, render } from 'preact';

import type { QuestionItem, ToolItem, TranscriptItem } from '../../src/shared/types';
import { Transcript } from '../../src/webview/components/Transcript';

const question = (id: string, message: string): QuestionItem => ({
  kind: 'question',
  id,
  message,
  fields: [
    {
      id: 'answer',
      title: 'Pick one',
      type: 'single',
      options: [
        { value: 'a', label: 'A' },
        { value: 'b', label: 'B' },
      ],
      required: true,
    },
  ],
  timestamp: 1,
});

const tool = (id: string, title: string, parentId?: string): ToolItem => ({
  kind: 'tool',
  id,
  name: title,
  title,
  toolKind: 'other',
  status: 'completed',
  blocks: [],
  locations: [],
  ...(parentId ? { parentId } : {}),
  timestamp: 1,
});

function renderTranscript(items: readonly TranscriptItem[]): HTMLElement {
  const host = document.createElement('div');
  document.body.append(host);
  render(h(Transcript, { items, showThinking: false }), host);
  return host;
}

describe('Transcript session scoping', () => {
  it('scopes radio groups per question card so pending cards cannot deselect each other', () => {
    const host = renderTranscript([question('q1', 'First?'), question('q2', 'Second?')]);
    const names = [...host.querySelectorAll<HTMLInputElement>('input[type="radio"]')].map((input) => input.name);
    expect(names).toHaveLength(4);
    expect(new Set(names).size).toBe(2);
    expect(names).toContain('q1:answer');
    expect(names).toContain('q2:answer');
    host.remove();
  });

  it('renders grandchildren of nested tool calls', async () => {
    const host = renderTranscript([
      tool('a', 'run_code'),
      tool('b', 'inner call', 'a'),
      tool('c', 'deep call', 'b'),
    ]);
    // Preact flushes re-renders in a microtask; give each click one.
    const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
    // The depth-3 call is excluded from the top level; it is only reachable by
    // opening a child, which itself must resolve its own children.
    expect(host.textContent).not.toContain('deep call');
    // Open the top-level row, then re-query: the child's header only exists after.
    host.querySelector<HTMLButtonElement>('button.tool-header')?.click();
    await flush();
    const childHeader = [...host.querySelectorAll<HTMLButtonElement>('button.tool-header')].find(
      (button) => button.textContent?.includes('inner call'),
    );
    childHeader?.click();
    await flush();
    expect(host.textContent).toContain('deep call');
    host.remove();
  });
});