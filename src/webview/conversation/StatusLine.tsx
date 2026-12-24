import { useEffect, useRef, useState } from 'preact/hooks';

import type { TextKey } from '../../shared/i18n';
import { buildLiveArea, type LiveState } from '../../shared/live';
import { formatTokensPerSecond } from '../../shared/rate';
import type { SessionMeta, TranscriptItem } from '../../shared/types';
import { formatElapsed } from '../../shared/ui';
import { t } from '../i18n';
import { permissionTitle } from './Cards';
import { openPage, post } from '../store';
import { Marker, type Tone } from '../ui/Marker';

const STATES: Readonly<Record<LiveState, readonly [Tone, TextKey]>> = {
  running: ['working', 'status.working'],
  stopping: ['working', 'status.stopping'],
  waiting: ['attention', 'status.waiting'],
};

const ACTIVITIES: Readonly<Record<string, TextKey>> = {
  Thinking: 'activity.thinking',
  Writing: 'activity.writing',
  Working: 'status.working',
};

/** Above the message box: what is happening, for how long, and how to stop it. */
export function StatusLine({ meta, items }: { readonly meta: SessionMeta; readonly items: readonly TranscriptItem[] }) {
  // When this view first saw the session: the fallback origin for the elapsed time.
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
  const active = !!model.main || model.subs.length > 0;
  // An idle session holds no timer.
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [active]);
  if (!active) return null;
  const main = model.main;
  // What is waited for says more than that something is.
  const open = main?.state === 'waiting' ? items.findLast((item) => (item.kind === 'permission' || item.kind === 'question') && !item.resolution) : undefined;
  const [tone, state] = main ? STATES[main.state] : (['working', 'status.background'] as const);
  const word: TextKey = open?.kind === 'permission' ? 'status.approval' : state;
  // The waiting state already says it; its activity would repeat it.
  const activity =
    open?.kind === 'permission'
      ? permissionTitle(open)
      : main?.activity && main.activity !== 'Waiting for you'
        ? main.activity
        : undefined;
  return (
    <div class="a-status" role="status">
      <div class="a-status-line">
        <Marker tone={tone} />
        <span class={`a-status-word ${tone}`}>{t(word)}</span>
        {activity ? <span class="a-status-activity">· {ACTIVITIES[activity] ? t(ACTIVITIES[activity]) : activity}</span> : null}
        {main?.stalledForMs ? <span class="a-status-stall">· {t('activity.stalled', { time: formatElapsed(main.stalledForMs) })}</span> : null}
        {main?.tokensPerSecond ? (
          <span class="a-status-figure">
            · {main.rateEstimated ? '~' : ''}
            {formatTokensPerSecond(main.tokensPerSecond)} tok/s
          </span>
        ) : null}
        {main && main.elapsedMs > 0 ? <span class="a-status-figure">· {formatElapsed(main.elapsedMs)}</span> : null}
      </div>
      {model.subs.map((sub) => (
        <div class="a-status-line" key={sub.id}>
          <Marker tone={sub.state === 'running' ? 'working' : 'idle'} />
          <span class="a-status-word">{sub.state === 'running' ? t('status.working') : sub.state}</span>
          <span class="a-status-activity">· {sub.label}</span>
        </div>
      ))}
      {model.subs.length > 0 ? (
        <div class="a-status-line">
          {model.hiddenSubs > 0 ? <span>{t('activity.more', { count: model.hiddenSubs })}</span> : null}
          <button class="a-link" onClick={() => openPage('agents')}>
            {t('activity.show')}
          </button>
          {model.subs.some((row) => row.state === 'running') ? (
            <button class="a-link" onClick={() => post({ type: 'stopDelegation' })}>
              {t('activity.stopAll')}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
