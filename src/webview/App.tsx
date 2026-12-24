/* The frame of the chat view: which parts show, in which order. */
import { Composer } from './components/Composer';
import { ChangesPage } from './pages/Changes';
import { PagePanel } from './pages/Pages';
import { Banners } from './conversation/Banners';
import { ConnectionCard, Waiting } from './conversation/Connection';
import { Done } from './conversation/Done';
import { Conversation } from './conversation/Conversation';
import { GoalBar } from './conversation/GoalBar';
import { QueueList } from './conversation/QueueList';
import { Start } from './conversation/Start';
import { StatusLine } from './conversation/StatusLine';
import { SectionNav, type ChatActivity } from './frame/SectionNav';
import { SessionTabs } from './frame/SessionTabs';
import { t } from './i18n';
import { openPage, useChatState } from './store';
import type { TabView } from '../shared/types';

/** Whether Alran is working in any session, or waits for an answer in one: the Chat tab shows it on every page. */
function chatActivity(tabs: readonly TabView[]): ChatActivity {
  if (tabs.some((tab) => tab.status === 'awaiting-input')) return 'waiting';
  if (tabs.some((tab) => tab.status === 'running' || tab.status === 'background' || tab.status === 'cancelling')) return 'working';
  return 'idle';
}

export function App() {
  const state = useChatState();
  const { connection, tabs, activeId, meta, items, preferences, activeFile, account, page, panel, badges, stale } = state;
  const status = meta?.status;
  const busy = status === 'running' || status === 'awaiting-input' || status === 'cancelling';
  const hasConversation = items.length > 0;
  // A conversation stays readable when the agent needs a sign-in or is still starting.
  const blocked =
    connection.state === 'missing-binary' ||
    (connection.state === 'error' && !stale) ||
    (connection.state === 'auth-required' && !hasConversation) ||
    (connection.state === 'connecting' && !meta);
  return (
    <div class="a-app">
      <SessionTabs tabs={tabs} {...(activeId ? { activeId } : {})} />
      <SectionNav page={page} badges={badges} activity={chatActivity(tabs)} onOpen={openPage} />
      {page === 'changes' ? (
        <ChangesPage view={state.changes} />
      ) : page !== 'chat' ? (
        <PagePanel key={page} page={page} view={panel?.page === page ? panel : undefined} />
      ) : (
        <>
          {meta?.goal ? <GoalBar goal={meta.goal} /> : null}
          <Banners connection={connection} meta={meta} stale={stale} hasConversation={hasConversation} />
          {blocked ? (
            <ConnectionCard connection={connection} />
          ) : !hasConversation ? (
            status === 'loading' ? (
              <Waiting text={t('connection.loading')} />
            ) : (
              <Start key={activeId ?? 'none'} account={account} {...(state.start ? { view: state.start } : {})} />
            )
          ) : (
            <Conversation
              key={activeId ?? 'none'}
              sessionKey={activeId ?? 'none'}
              items={items}
              showThinking={preferences.showThinking}
              turns={state.changes?.turns ?? []}
            />
          )}
          {!busy && hasConversation && state.changes ? <Done view={state.changes} /> : null}
          {meta ? <QueueList meta={meta} /> : null}
          {meta ? <StatusLine key={activeId ?? 'none'} meta={meta} items={items} /> : null}
        </>
      )}
      <Composer
        key={activeId ?? 'none'}
        sessionId={activeId}
        meta={meta}
        preferences={preferences}
        {...(activeFile ? { activeFile } : {})}
        busy={busy}
        disabled={blocked && connection.state !== 'connecting'}
      />
    </div>
  );
}
