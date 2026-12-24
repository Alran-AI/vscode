import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  DEFAULT_STDERR_MAX_LINES_PER_WINDOW,
  DEFAULT_STDERR_WINDOW_MS,
  StderrForwarder,
} from '../../src/acp/stderr-forwarder';

function makeSink(): { readonly lines: string[]; readonly sink: (line: string) => void } {
  const lines: string[] = [];
  return { lines, sink: (line: string) => lines.push(line) };
}

describe('StderrForwarder', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('forwards every line below the cap, in order', () => {
    const { lines, sink } = makeSink();
    const forwarder = new StderrForwarder(sink);
    for (let index = 0; index < DEFAULT_STDERR_MAX_LINES_PER_WINDOW; index += 1) {
      forwarder.write(`line ${String(index)}`);
    }
    expect(lines).toEqual(
      Array.from({ length: DEFAULT_STDERR_MAX_LINES_PER_WINDOW }, (_, index) => `line ${String(index)}`),
    );
  });

  it('keeps forwarding across chunks within the same window', () => {
    const { lines, sink } = makeSink();
    const forwarder = new StderrForwarder(sink);
    forwarder.write('first');
    forwarder.write('second');
    vi.advanceTimersByTime(DEFAULT_STDERR_WINDOW_MS - 1);
    forwarder.write('third');
    expect(lines).toEqual(['first', 'second', 'third']);
  });

  it('suppresses and counts lines over the cap, and summarises when the window closes', () => {
    const { lines, sink } = makeSink();
    const forwarder = new StderrForwarder(sink);
    for (let index = 0; index < DEFAULT_STDERR_MAX_LINES_PER_WINDOW; index += 1) {
      forwarder.write(`line ${String(index)}`);
    }
    const suppressed = 137;
    for (let index = 0; index < suppressed; index += 1) {
      forwarder.write(`flood ${String(index)}`);
    }
    // Over the cap: nothing more forwarded, and no summary yet — the window is still open.
    expect(lines).toHaveLength(DEFAULT_STDERR_MAX_LINES_PER_WINDOW);

    vi.advanceTimersByTime(DEFAULT_STDERR_WINDOW_MS);
    forwarder.write('after the window');
    expect(lines).toHaveLength(DEFAULT_STDERR_MAX_LINES_PER_WINDOW + 2);
    expect(lines[DEFAULT_STDERR_MAX_LINES_PER_WINDOW]).toBe(
      `… suppressed ${String(suppressed)} Alran agent stderr lines in the last ${String(DEFAULT_STDERR_WINDOW_MS / 1_000)} s.`,
    );
    // Normal forwarding resumes in the fresh window.
    expect(lines[DEFAULT_STDERR_MAX_LINES_PER_WINDOW + 1]).toBe('after the window');
  });

  it('emits at most one summary per window while the spam continues', () => {
    const { lines, sink } = makeSink();
    const forwarder = new StderrForwarder(sink);
    // Window 1: the cap is used, 30 more lines are suppressed.
    for (let index = 0; index < DEFAULT_STDERR_MAX_LINES_PER_WINDOW + 30; index += 1) {
      forwarder.write(`w1 ${String(index)}`);
    }
    // Window 2 opens on this line: one summary for window 1, then a fresh budget.
    vi.advanceTimersByTime(DEFAULT_STDERR_WINDOW_MS);
    for (let index = 0; index < DEFAULT_STDERR_MAX_LINES_PER_WINDOW + 10; index += 1) {
      forwarder.write(`w2 ${String(index)}`);
    }
    // Window 3 opens: one summary for window 2, and nothing for the still-open window 3.
    vi.advanceTimersByTime(DEFAULT_STDERR_WINDOW_MS);
    forwarder.write('w3 first');

    const summaries = lines.filter((line) => line.startsWith('… suppressed'));
    expect(summaries).toEqual([
      '… suppressed 30 Alran agent stderr lines in the last 5 s.',
      '… suppressed 10 Alran agent stderr lines in the last 5 s.',
    ]);
    expect(lines).toHaveLength(
      DEFAULT_STDERR_MAX_LINES_PER_WINDOW + 1 + DEFAULT_STDERR_MAX_LINES_PER_WINDOW + 1 + 1,
    );
  });

  it('does not summarise a window without suppressions', () => {
    const { lines, sink } = makeSink();
    const forwarder = new StderrForwarder(sink);
    forwarder.write('one');
    forwarder.write('two');
    vi.advanceTimersByTime(DEFAULT_STDERR_WINDOW_MS);
    forwarder.write('three');
    expect(lines).toEqual(['one', 'two', 'three']);
  });

  it('rolls the window at the boundary, not before', () => {
    const { lines, sink } = makeSink();
    const forwarder = new StderrForwarder(sink, { maxLinesPerWindow: 1, windowMs: 1_000 });
    forwarder.write('a'); // opens the window at t0, forwards
    forwarder.write('b'); // same window: suppressed
    forwarder.write('c'); // same window: suppressed
    vi.advanceTimersByTime(999);
    forwarder.write('d'); // still the same window: suppressed
    expect(lines).toEqual(['a']);
    vi.advanceTimersByTime(1); // now t0 + 1000: the window is over
    forwarder.write('e');
    expect(lines).toEqual(['a', '… suppressed 3 Alran agent stderr lines in the last 1 s.', 'e']);
  });

  it('honours custom caps, windows and source labels', () => {
    const { lines, sink } = makeSink();
    const forwarder = new StderrForwarder(sink, {
      maxLinesPerWindow: 2,
      windowMs: 250,
      source: 'plugin stderr',
    });
    forwarder.write('x');
    forwarder.write('y');
    forwarder.write('z'); // suppressed
    vi.advanceTimersByTime(250);
    forwarder.write('w');
    expect(lines).toEqual([
      'x',
      'y',
      '… suppressed 1 plugin stderr lines in the last 0.25 s.',
      'w',
    ]);
  });

  it('holds no timers of its own, so it cannot keep the event loop alive', () => {
    const { sink } = makeSink();
    const forwarder = new StderrForwarder(sink);
    forwarder.write('hello');
    vi.advanceTimersByTime(60_000);
    forwarder.write('world');
    expect(vi.getTimerCount()).toBe(0);
  });
});