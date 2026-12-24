import { useEffect, useRef, useState } from 'preact/hooks';

/** How often a still-growing message is rendered again. */
export const STREAM_RENDER_MS = 80;

/**
 * While a message streams, renders it in even steps instead of on every delta: parsing and
 * highlighting the whole message thirty times a second is the dominant cost of a long answer.
 * The final text shows at once.
 */
export function useStreamedText(text: string, streaming: boolean): string {
  const [shown, setShown] = useState(text);
  const latest = useRef(text);
  latest.current = text;
  useEffect(() => {
    if (!streaming) return;
    const timer = window.setInterval(() => setShown(latest.current), STREAM_RENDER_MS);
    return () => window.clearInterval(timer);
  }, [streaming]);
  return streaming ? shown : text;
}
