/**
 * Status is a small square pixel marker plus a word; work in progress is a 2×2 grid of pixels that
 * steps round. A marker never stands alone for meaning: callers give the word as `label`.
 */
export type Tone = 'done' | 'failed' | 'attention' | 'idle' | 'detached' | 'working';

export function Marker({ tone, label, size = 7 }: { readonly tone: Tone; readonly label?: string; readonly size?: 7 | 8 }) {
  const labelled = label ? { role: 'img' as const, 'aria-label': label, title: label } : { 'aria-hidden': true };
  if (tone === 'working') {
    return (
      <span class={`a-grid size-${String(size)}`} {...labelled}>
        <i />
        <i />
        <i />
        <i />
      </span>
    );
  }
  return <span class={`a-marker ${tone} size-${String(size)}`} {...labelled} />;
}
