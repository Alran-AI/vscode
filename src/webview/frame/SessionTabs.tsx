import { useEffect, useRef, useState } from 'preact/hooks';

import type { TextKey } from '../../shared/i18n';
import type { TabView } from '../../shared/types';
import { t } from '../i18n';
import { post } from '../store';
import { Icon } from '../ui/icons';
import { Marker, type Tone } from '../ui/Marker';

const MENU: ReadonlyArray<readonly [TextKey, string] | null> = [
  ['menu.fork', 'alran.forkSession'],
  ['menu.side', 'alran.sideQuestion'],
  ['menu.goal', 'alran.goalStart'],
  ['menu.review', 'alran.reviewChanges'],
  ['menu.compact', 'alran.compact'],
  null,
  ['menu.export', 'alran.exportSession'],
  ['menu.transcript', 'alran.showTranscript'],
  ['menu.editor', 'alran.openInEditor'],
  ['menu.window', 'alran.openInNewWindow'],
  ['menu.tui', 'alran.openTui'],
  ['menu.tuiCommands', 'alran.tuiCommand'],
  null,
  ['menu.account', 'alran.accountUsage'],
  ['menu.capabilities', 'alran.capabilities.focus'],
  ['menu.reload', 'alran.restartAgent'],
  ['menu.settings', 'alran.openSettings'],
  ['menu.logs', 'alran.showLogs'],
];

/** The marker and the word for a session, the same everywhere it is listed. */
export function sessionState(tab: Pick<TabView, 'status' | 'outcome'>): { readonly tone: Tone; readonly word: TextKey } {
  switch (tab.status) {
    case 'awaiting-input':
      return { tone: 'attention', word: 'status.waiting' };
    case 'running':
      return { tone: 'working', word: 'status.working' };
    case 'background':
      return { tone: 'working', word: 'status.background' };
    case 'cancelling':
      return { tone: 'working', word: 'status.stopping' };
    case 'detached':
      return { tone: 'detached', word: 'status.detached' };
    case 'loading':
      return { tone: 'idle', word: 'status.loading' };
    case 'idle':
      if (tab.outcome === 'failed') return { tone: 'failed', word: 'status.failed' };
      if (tab.outcome === 'done') return { tone: 'done', word: 'status.done' };
      return { tone: 'idle', word: 'status.idle' };
  }
}

function MoreMenu() {
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  // Opened from the keyboard or the mouse, the menu takes focus so the arrow keys work at once.
  useEffect(() => {
    if (open) menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if ((event.target as HTMLElement).closest('.a-menu-anchor')) return;
      setOpen(false);
    };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [open]);
  const onKeyDown = (event: KeyboardEvent) => {
    const items = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const index = items.indexOf(document.activeElement as HTMLElement);
    const move = (position: number) => {
      event.preventDefault();
      items[(position + items.length) % items.length]?.focus();
    };
    if (event.key === 'ArrowDown') move(index + 1);
    else if (event.key === 'ArrowUp') move(index - 1);
    else if (event.key === 'Home') move(0);
    else if (event.key === 'End') move(items.length - 1);
    else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
    } else if (event.key === 'Tab') setOpen(false);
  };
  return (
    <div class="a-menu-anchor">
      <button
        ref={trigger}
        class="a-iconbutton"
        title={t('tabs.more')}
        aria-label={t('tabs.more')}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Icon name="more" size={15} />
      </button>
      {open ? (
        <div class="a-menu" role="menu" ref={menu} onKeyDown={onKeyDown}>
          {MENU.map((entry, index) =>
            entry === null ? (
              <div key={index} class="a-menu-separator" role="separator" />
            ) : (
              <button
                key={entry[1]}
                class="a-menu-item"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  post({ type: 'command', command: entry[1] });
                }}
              >
                {t(entry[0])}
              </button>
            ),
          )}
        </div>
      ) : null}
    </div>
  );
}

/** The open sessions, and new chat, history and everything else at the right. */
export function SessionTabs({ tabs, activeId }: { readonly tabs: readonly TabView[]; readonly activeId?: string }) {
  const strip = useRef<HTMLDivElement>(null);
  // The active tab stays in view when another one opens or the strip is narrower than its tabs.
  useEffect(() => {
    strip.current?.querySelector('.a-tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeId, tabs.length]);
  return (
    <header class="a-header">
      <div class="a-tabs" role="tablist" aria-label={t('tabs.label')} ref={strip}>
        {tabs.map((tab) => {
          const state = sessionState(tab);
          const title = tab.title || t('tabs.new');
          return (
            <div key={tab.id} class={`a-tab${tab.id === activeId ? ' active' : ''}`}>
              <button
                class="a-tab-label"
                role="tab"
                aria-selected={tab.id === activeId}
                title={`${title} · ${t(state.word)}`}
                onClick={() => post({ type: 'activateTab', id: tab.id })}
                onMouseDown={(event) => {
                  // A middle click closes, as in the editor's own tabs.
                  if (event.button !== 1) return;
                  event.preventDefault();
                  post({ type: 'closeTab', id: tab.id });
                }}
              >
                <Marker tone={state.tone} label={t(state.word)} />
                {tab.isSide ? <span class="a-tab-side">{t('tabs.side')}</span> : null}
                <span class="a-tab-title">{title}</span>
              </button>
              <button
                class="a-tab-close"
                title={t('tabs.close', { title })}
                aria-label={t('tabs.close', { title })}
                onClick={() => post({ type: 'closeTab', id: tab.id })}
              >
                <Icon name="close" size={11} />
              </button>
            </div>
          );
        })}
      </div>
      <button class="a-iconbutton" title={t('tabs.new')} aria-label={t('tabs.new')} onClick={() => post({ type: 'newSession' })}>
        <Icon name="plus" size={15} />
      </button>
      <button
        class="a-iconbutton"
        title={t('tabs.history')}
        aria-label={t('tabs.history')}
        onClick={() => post({ type: 'command', command: 'alran.resumeSession' })}
      >
        <Icon name="history" size={15} />
      </button>
      <MoreMenu />
    </header>
  );
}
