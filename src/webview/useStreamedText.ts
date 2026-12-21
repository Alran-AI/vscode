import { useEffect, useRef, useState } from 'preact/hooks';

/** How often the markdown of a streaming message is re-rendered while its turn runs. */
export const STREAM_RENDER_INTERVAL_MS = 200;

/**
 * While a message streams, its text grows every few dozen milliseconds. Re-parsing the whole
 * message at that rate (marked parse, syntax highlighting, sanitization) and swapping the DOM
 * node costs O(message size) about 30 times a second. This hook lets intermediate states
 * through at a fixed pace and always shows the final text immediately when the turn settles,
 * so the full render happens exactly once at the end.
 */
export function useStreamedText(text: string, streaming: boolean): string {
  const latest = useRef(text);
  latest.current = text;
  const [shown, setShown] = useState(text);
  useEffect(() => {
    if (!streaming) return undefined;
    const timer = window.setInterval(() => {
      setShown((previous) => (previous === latest.current ? previous : latest.current));
    }, STREAM_RENDER_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [streaming]);
  // Settled text renders immediately; only the streaming in-between is throttled.
  return streaming ? shown : text;
}