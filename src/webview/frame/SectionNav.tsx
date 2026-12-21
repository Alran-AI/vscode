import { useRef } from 'preact/hooks';

import type { TextKey } from '../../shared/i18n';
import type { PanelBadges, PanelPage } from '../../shared/panels';
import { t } from '../i18n';
import { Icon, type IconName } from '../ui/icons';
import { Marker } from '../ui/Marker';

export type Page = PanelPage | 'chat';

/** What the Chat section shows about the conversations: nothing, working, or waiting for the person. */
export type ChatActivity = 'idle' | 'working' | 'waiting';

export const SECTIONS: ReadonlyArray<{ readonly page: Page; readonly label: TextKey; readonly icon: IconName }> = [
  { page: 'chat', label: 'nav.chat', icon: 'chat' },
  { page: 'sessions', label: 'nav.sessions', icon: 'history' },
  { page: 'changes', label: 'nav.changes', icon: 'changes' },
  { page: 'agents', label: 'nav.agents', icon: 'agents' },
  { page: 'capabilities', label: 'nav.capabilities', icon: 'capabilities' },
  { page: 'account', label: 'nav.account', icon: 'account' },
];

function countOf(page: Page, badges: PanelBadges): number {
  if (page === 'sessions') return badges.sessions ?? 0;
  if (page === 'changes') return badges.changes;
  if (page === 'agents') return badges.agents;
  return 0;
}

/** A narrow row of icons; only the open section carries its name. */
export function SectionNav({
  page,
  badges,
  activity = 'idle',
  onOpen,
}: {
  readonly page: Page;
  readonly badges: PanelBadges;
  readonly activity?: ChatActivity;
  readonly onOpen: (page: Page) => void;
}) {
  const bar = useRef<HTMLElement>(null);
  // Arrow keys move between the sections; only the open one is in the tab order.
  const onKeyDown = (event: KeyboardEvent) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const current = SECTIONS.findIndex((entry) => entry.page === page);
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? SECTIONS.length - 1
          : (current + (event.key === 'ArrowRight' ? 1 : -1) + SECTIONS.length) % SECTIONS.length;
    const target = SECTIONS[next];
    if (!target) return;
    event.preventDefault();
    onOpen(target.page);
    bar.current?.querySelector<HTMLElement>(`[data-page="${target.page}"]`)?.focus();
  };
  return (
    <nav class="a-nav" role="tablist" aria-label={t('nav.label')} ref={bar} onKeyDown={onKeyDown}>
      {SECTIONS.map((entry) => {
        const active = entry.page === page;
        const label = t(entry.label);
        const count = countOf(entry.page, badges);
        const status = entry.page === 'chat' ? activity : 'idle';
        const hint =
          status === 'waiting'
            ? t('nav.waiting', { section: label })
            : status === 'working'
              ? t('nav.working', { section: label })
              : label;
        return (
          <button
            key={entry.page}
            data-page={entry.page}
            class={`a-nav-item${active ? ' active' : ''}`}
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            title={hint}
            aria-label={count > 0 ? `${hint} (${String(count)})` : hint}
            onClick={() => onOpen(entry.page)}
          >
            <Icon name={entry.icon} size={14} />
            {active ? <span class="a-nav-label">{label}</span> : null}
            {count > 0 ? <span class="a-nav-count">{count > 99 ? '99+' : count}</span> : null}
            {status !== 'idle' && !active ? <Marker tone={status === 'waiting' ? 'attention' : 'working'} /> : null}
          </button>
        );
      })}
    </nav>
  );
}
