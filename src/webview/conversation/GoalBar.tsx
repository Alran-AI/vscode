/** The session's Goal: what it is, how it stands, and pause, resume and clear. */
import type { TextKey } from '../../shared/i18n';
import type { GoalView } from '../../shared/types';
import { t } from '../i18n';
import { post } from '../store';
import { Icon, type IconName } from '../ui/icons';
import { Marker, type Tone } from '../ui/Marker';

const STATES: Readonly<Record<string, readonly [Tone, TextKey]>> = {
  active: ['working', 'goal.active'],
  paused: ['idle', 'goal.paused'],
  blocked: ['attention', 'goal.blocked'],
  complete: ['done', 'goal.complete'],
  budget_limited: ['attention', 'goal.budget'],
};

export function GoalBar({ goal }: { readonly goal: GoalView }) {
  const percent =
    goal.tokenBudget && goal.tokensUsed !== undefined
      ? Math.min(100, Math.round((goal.tokensUsed / goal.tokenBudget) * 100))
      : undefined;
  const [tone, key] = STATES[goal.status] ?? ['idle', undefined];
  const word = key ? t(key) : goal.status.replace(/_/gu, ' ');
  const control = (op: 'pause' | 'resume' | 'clear', icon: IconName, label: string) => (
    <button class="a-iconbutton" title={label} aria-label={label} onClick={() => post({ type: 'goal', operation: { op } })}>
      <Icon name={icon} />
    </button>
  );
  return (
    <div class="a-banner a-goal">
      <Marker tone={tone} />
      <span class="a-banner-text" title={goal.objective}>
        {goal.objective}
      </span>
      <span class="a-banner-figure">{percent !== undefined ? `${word} · ${String(percent)}%` : word}</span>
      {goal.status === 'active' ? control('pause', 'pause', t('goal.pause')) : null}
      {goal.status === 'paused' || goal.status === 'blocked' ? control('resume', 'play', t('goal.resume')) : null}
      {control('clear', 'close', t('goal.clear'))}
    </div>
  );
}
