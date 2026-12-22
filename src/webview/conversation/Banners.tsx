/** One line above the conversation when the session needs something or runs elsewhere. */
import type { ComponentChildren } from 'preact';

import type { ConnectionState, SessionMeta } from '../../shared/types';
import { t } from '../i18n';
import { post } from '../store';
import { Marker, type Tone } from '../ui/Marker';

function Banner({ tone, text, children }: { readonly tone: Tone; readonly text: string; readonly children?: ComponentChildren }) {
  return (
    <div class="a-banner" role="status">
      <Marker tone={tone} />
      <span class="a-banner-text">{text}</span>
      {children}
    </div>
  );
}

export function Banners({
  connection,
  meta,
  stale,
  hasConversation,
}: {
  readonly connection: ConnectionState;
  readonly meta: SessionMeta | null;
  readonly stale: boolean | undefined;
  readonly hasConversation: boolean;
}) {
  const signedOut = connection.state === 'auth-required';
  return (
    <>
      {signedOut && hasConversation ? (
        <Banner tone="attention" text={t('banner.signIn')}>
          <button class="a-link" onClick={() => post({ type: 'signIn' })}>
            {t('failure.signIn')}
          </button>
          <button class="a-link" onClick={() => post({ type: 'signIn', method: 'options' })}>
            {t('banner.otherWays')}
          </button>
        </Banner>
      ) : null}
      {meta?.status === 'background' ? <Banner tone="working" text={t('banner.background')} /> : null}
      {meta?.status === 'detached' && !stale && !signedOut ? (
        <Banner tone="detached" text={t(meta.detachedBy === 'tui' ? 'banner.terminal' : 'banner.disconnected')}>
          <button class="a-link" onClick={() => post({ type: 'command', command: 'alran.reconnectSession' })}>
            {t('banner.reconnect')}
          </button>
        </Banner>
      ) : null}
    </>
  );
}
