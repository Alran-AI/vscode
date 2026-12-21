import { useEffect, useRef, useState } from 'preact/hooks';

import { formatTokensPerSecond } from '../../shared/rate';
import { buildLiveArea } from '../../shared/live';
import type { SessionMeta, TranscriptItem } from '../../shared/types';
import { formatElapsed } from '../../shared/ui';
import { openPage, post } from '../store';

/**
 * The live agent area, directly above the composer: one rail row for the agent itself (state,
 * what it is doing, how long, how fast) and one row per active sub-agent. The model is built by
 * the pure `shared/live` module; this component adds the ticking clock and the render. It
 * replaces the old "Working…" line in the transcript and the sub-agent bar above it.
 */
export function LiveAgentArea({ meta, items }: { readonly meta: SessionMeta; readonly items: readonly TranscriptItem[] }) {
  // When this client first saw the session: the fallback origin for the elapsed time.
  const firstSeen = useRef(Date.now());
  const [now, setNow] = useState(() => Date.now());

  const model = buildLiveArea({
    status: meta.status,
    items,
    outputRate: meta.outputRate,
    delegation: meta.delegation,
    now,
    firstSeen: firstSeen.current,
  });
  const active = Boolean(model.main) || model.subs.length > 0 || model.hiddenSubs > 0;
  // An idle session renders nothing, so it must not tick: the interval would re-render
  // and re-scan the items every second for the whole lifetime of the tab.
  useEffect(() => {
    if (!active) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [active]);

  if (!active) return null;
  const hasSubs = model.subs.length > 0 || model.hiddenSubs > 0;

  return (
    <div class="live-area" role="status">
      {model.main ? (
        <div class="live-row">
          <span class="live-rail" aria-hidden="true">▎</span>
          <span class={`live-state ${model.main.state}`}>{model.main.state}</span>
          {model.main.activity ? <span class="live-activity">· {model.main.activity}</span> : null}
          {model.main.stalledForMs ? (
            <span class="live-stall">! no output for {formatElapsed(model.main.stalledForMs)}</span>
          ) : null}
          {model.main.tokensPerSecond ? (
            <span class="live-rate">
              · {model.main.rateEstimated ? '~' : ''}
              {formatTokensPerSecond(model.main.tokensPerSecond)} tok/s
            </span>
          ) : null}
          {model.main.elapsedMs > 0 ? <span class="live-elapsed">· {formatElapsed(model.main.elapsedMs)}</span> : null}
        </div>
      ) : null}
      {model.subs.map((sub) => (
        <div class="live-row" key={sub.id}>
          <span class="live-rail" aria-hidden="true">▎</span>
          <span class={`live-state ${sub.state}`}>{sub.state}</span>
          <span class="live-label">{sub.label}</span>
        </div>
      ))}
      {model.hiddenSubs > 0 ? (
        <div class="live-row">
          <span class="live-rail" aria-hidden="true">▎</span>
          <span class="live-subtle">+{model.hiddenSubs} more</span>
        </div>
      ) : null}
      {hasSubs ? (
        <div class="live-actions">
          <button class="link-button" onClick={() => openPage('agents')}>Show</button>
          {model.subs.some((row) => row.state === 'running') ? (
            <button class="link-button" onClick={() => post({ type: 'stopDelegation' })}>
              Stop all
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
