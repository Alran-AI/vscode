import { useEffect } from 'preact/hooks';

import type { TextKey } from '../../shared/i18n';
import { relativeTime, startersFor, type StarterId, type StartView } from '../../shared/start';
import type { AccountView } from '../../shared/types';
import { t } from '../i18n';
import { composerEvents, openPage, post } from '../store';
import { Icon, PixelMark, type IconName } from '../ui/icons';
import { Marker } from '../ui/Marker';

interface Starter {
  readonly icon: IconName;
  readonly title: TextKey;
  readonly detail: TextKey;
  /** A prompt put into the message box to look over, or a command to run. */
  readonly prompt?: TextKey;
  readonly command?: string;
}

const STARTERS: Readonly<Record<StarterId, Starter>> = {
  review: { icon: 'branch', title: 'starter.review', detail: 'starter.reviewDetail', command: 'alran.reviewChanges' },
  explain: { icon: 'book', title: 'starter.explain', detail: 'starter.explainDetail', prompt: 'starter.explainPrompt' },
  bug: { icon: 'bug', title: 'starter.bug', detail: 'starter.bugDetail', prompt: 'starter.bugPrompt' },
  tests: { icon: 'flask', title: 'starter.tests', detail: 'starter.testsDetail', prompt: 'starter.testsPrompt' },
  agents: { icon: 'file-lines', title: 'starter.agents', detail: 'starter.agentsDetail', command: 'alran.initProject' },
  resume: { icon: 'history', title: 'starter.resume', detail: 'starter.resumeDetail', command: 'alran.resumeSession' },
};

function AccountLine({ account }: { readonly account: AccountView }) {
  if (account.state === 'signed-in') {
    return (
      <button class="a-account" onClick={() => openPage('account')}>
        <Marker tone={account.lowCredit ? 'attention' : 'done'} />
        {t('start.signedIn', { name: account.name })}
        {account.lowCredit && account.credit ? <span class="a-account-low">· {t('start.lowCredit', { credit: account.credit })}</span> : null}
      </button>
    );
  }
  if (account.state === 'signed-out') {
    return (
      <button class="a-account" onClick={() => post({ type: 'signIn', method: 'options' })}>
        <Marker tone="idle" />
        {t('start.signedOut')}
      </button>
    );
  }
  if (account.state === 'api-key' || account.state === 'provider') {
    return (
      <span class="a-account">
        <Marker tone="done" />
        {account.state === 'api-key'
          ? t('start.apiKey', { label: account.label ?? '' })
          : account.label
            ? t('start.provider', { label: account.label })
            : t('start.ownProvider')}
      </span>
    );
  }
  return null;
}

/** An empty conversation: where things stand and good ways to begin. */
export function Start({ account, view }: { readonly account: AccountView; readonly view?: StartView }) {
  useEffect(() => post({ type: 'startNeeded' }), []);
  const last = view?.lastSession;
  const starters = view ? startersFor(view.facts) : [];
  return (
    <div class="a-start">
      <div class="a-hello">
        <PixelMark />
        <div>
          <h1>{t('start.title')}</h1>
          <AccountLine account={account} />
        </div>
      </div>
      {last ? (
        <>
          <div class="a-section">
            <span>{t('start.lastSession')}</span>
            <button class="a-link" onClick={() => openPage('sessions')}>
              {t('start.allSessions')}
            </button>
          </div>
          <div class="a-last">
            <div class="a-last-head">
              <Marker tone="idle" size={8} />
              <span class="a-last-title" title={last.title}>{last.title}</span>
              <span class="a-last-time">{relativeTime(last.updatedAt, document.documentElement.lang)}</span>
            </div>
            <div class="a-last-actions">
              <button class="a-button primary" onClick={() => post({ type: 'resume', id: last.id })}>
                <Icon name="history" /> {t('start.resume')}
              </button>
              {view.facts.hasChanges ? (
                <button class="a-button" onClick={() => post({ type: 'editor', view: 'source-control' })}>
                  <Icon name="changes" /> {t('start.review')}
                </button>
              ) : null}
            </div>
          </div>
        </>
      ) : null}
      {view && !view.facts.hasFolder ? (
        <div class="a-starters">
          <button class="a-starter" onClick={() => post({ type: 'editor', view: 'open-folder' })}>
            <span class="a-starter-icon"><Icon name="file" size={15} /></span>
            <span class="a-starter-text">
              <span class="a-starter-title">{t('start.openFolder')}</span>
              <span class="a-starter-detail">{t('start.openFolderDetail')}</span>
            </span>
          </button>
        </div>
      ) : null}
      {starters.length > 0 ? (
        <>
          <div class="a-section">
            <span>{t('start.begin')}</span>
          </div>
          <div class="a-starters">
            {starters.map((id) => {
              const starter = STARTERS[id];
              const detail = id === 'bug' && view && !view.facts.hasTestScript ? t('starter.bugNoTests') : t(starter.detail);
              return (
                <button
                  key={id}
                  class="a-starter"
                  title={detail}
                  onClick={() =>
                    starter.command
                      ? post({ type: 'command', command: starter.command })
                      : composerEvents.setDraft?.(starter.prompt ? t(starter.prompt) : '')
                  }
                >
                  <span class="a-starter-icon"><Icon name={starter.icon} size={15} /></span>
                  <span class="a-starter-text">
                    <span class="a-starter-title">{t(starter.title)}</span>
                    <span class="a-starter-detail">{detail}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </>
      ) : null}
      <p class="a-keys">
        <kbd>@</kbd> {t('start.keyContext')} · <kbd>/</kbd> {t('start.keyCommands')} · <kbd>Shift+Tab</kbd> {t('start.keyPlan')}
      </p>
    </div>
  );
}
