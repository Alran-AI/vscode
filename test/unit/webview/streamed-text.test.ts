// @vitest-environment jsdom
import { h, render } from 'preact';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { STREAM_RENDER_INTERVAL_MS, useStreamedText } from '../../../src/webview/useStreamedText';

/** Renders a probe component through Preact and records what the hook returns each render. */
function mountProbe() {
  const state = { text: 'a', streaming: false };
  const shown: string[] = [];
  function Probe(): null {
    shown.push(useStreamedText(state.text, state.streaming));
    return null;
  }
  const root = document.createElement('div');
  render(h(Probe, {}), root);
  return {
    state,
    shown,
    last: () => shown[shown.length - 1],
    rerender: () => {
      render(h(Probe, {}), root);
    },
    unmount: () => {
      render(null, root);
    },
  };
}

describe('useStreamedText', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows non-streaming text immediately and holds no interval', async () => {
    vi.useFakeTimers();
    const probe = mountProbe();
    probe.state.text = 'hello';
    probe.rerender();
    expect(probe.last()).toBe('hello');
    // With no streaming there is no interval: time passing changes nothing.
    const renders = probe.shown.length;
    await vi.advanceTimersByTimeAsync(STREAM_RENDER_INTERVAL_MS * 3);
    expect(probe.shown.length).toBe(renders);
  });

  it('throttles intermediate text while streaming', async () => {
    vi.useFakeTimers();
    const probe = mountProbe();
    probe.state.streaming = true;
    probe.rerender();
    await vi.advanceTimersByTimeAsync(0); // let the effect arm the interval

    probe.state.text = 'hello world';
    probe.rerender();
    // The snapshot lags until the next interval tick ...
    expect(probe.last()).toBe('a');
    await vi.advanceTimersByTimeAsync(STREAM_RENDER_INTERVAL_MS - 1);
    expect(probe.last()).toBe('a');
    await vi.advanceTimersByTimeAsync(1);
    expect(probe.last()).toBe('hello world');
    // ... and a settled text does not schedule a second update.
    const renders = probe.shown.length;
    await vi.advanceTimersByTimeAsync(STREAM_RENDER_INTERVAL_MS * 3);
    expect(probe.shown.length).toBe(renders);
  });

  it('shows the final text immediately when the turn settles', async () => {
    vi.useFakeTimers();
    const probe = mountProbe();
    probe.state.streaming = true;
    probe.rerender();
    await vi.advanceTimersByTimeAsync(0);

    probe.state.text = 'the final answer';
    probe.rerender();
    probe.state.streaming = false;
    probe.rerender();
    // No timer advance: the settle render shows the full text right away.
    expect(probe.last()).toBe('the final answer');
    // The settle stopped the throttle interval: nothing renders afterwards.
    const renders = probe.shown.length;
    await vi.advanceTimersByTimeAsync(STREAM_RENDER_INTERVAL_MS * 3);
    expect(probe.shown.length).toBe(renders);
    probe.unmount();
  });
});