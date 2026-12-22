// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { h, render } from 'preact';

import type { PanelRow, PanelView } from '../../src/shared/panels';
import { PagePanel } from '../../src/webview/components/Pages';

function row(id: string, extra: Partial<PanelRow> = {}): PanelRow {
  return { id, label: id, clickable: true, actions: [], ...extra };
}

function view(rows: readonly PanelRow[]): PanelView {
  return { page: 'changes', title: 'Changes', rows, toolbar: [] };
}

function mount(viewToRender: PanelView): HTMLElement {
  const host = document.createElement('div');
  // Focus only works on elements that are part of the document.
  document.body.append(host);
  render(h(PagePanel, { page: 'changes', view: viewToRender }), host);
  return host;
}

function press(element: HTMLElement, key: string): void {
  element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

function labelOf(element: HTMLElement | null): string {
  return element?.querySelector('.row-label')?.textContent ?? '';
}

describe('PagePanel row keyboard navigation', () => {
  it('moves down from a group twisty to the row after the group, not back to the first', () => {
    const group = row('g1', { group: true, children: [row('c1')] });
    const host = mount(view([group]));
    // The group opens by default, so both rows are tab stops: g1 then c1.
    const twisty = host.querySelector<HTMLButtonElement>('button.row-twisty');
    expect(twisty).toBeTruthy();
    twisty?.focus();
    press(twisty as HTMLButtonElement, 'ArrowDown');
    // Before the fix the twisty itself missed the stop list (index -1) and
    // ArrowDown clamped back to the first row; it must land on c1.
    expect(document.activeElement?.classList.contains('row-main')).toBe(true);
    expect(labelOf(document.activeElement as HTMLElement)).toBe('c1');
  });
});

describe('PagePanel twisty while filtering', () => {
  it('disables the twisty when the filter forces groups open', async () => {
    const rows = [
      ...Array.from({ length: 9 }, (_, i) => row(`r${String(i)}`)),
      row('alpha', { group: true, children: [row('alpha-one')] }),
    ];
    const host = mount(view(rows));
    const twisty = () => host.querySelector<HTMLButtonElement>('button.row-twisty');
    expect(twisty()).toBeTruthy();
    expect(twisty()?.disabled).toBe(false);

    const input = host.querySelector<HTMLInputElement>('input.filter-input');
    expect(input).toBeTruthy();
    input!.value = 'alpha';
    input!.dispatchEvent(new Event('input', { bubbles: true }));
    // Preact flushes the re-render in a microtask.
    await new Promise((resolve) => setTimeout(resolve, 0));

    // The filter opens every group; a twisty that cannot collapse anything
    // must not offer to do so.
    expect(twisty()?.disabled).toBe(true);
  });
});