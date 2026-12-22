/** What stands where the conversation would be until the agent can be used, each with the way out. */
import { describeStartupFailure } from '../../shared/errors';
import type { TextKey } from '../../shared/i18n';
import type { ConnectionState } from '../../shared/types';
import { t } from '../i18n';
import { post } from '../store';
import { Icon, PixelMark } from '../ui/icons';
import { Marker } from '../ui/Marker';

/** A small wait: the grid and what is being waited for. */
export function Waiting({ text }: { readonly text: string }) {
  return (
    <div class="a-state" aria-busy="true">
      <Marker tone="working" size={8} />
      <span class="a-muted">{text}</span>
    </div>
  );
}

const command = (name: string) => () => post({ type: 'command', command: name });

const STARTUP: Readonly<Record<string, readonly [TextKey, TextKey?]>> = {
  node: ['startup.node', 'startup.nodeDetail'],
  incomplete: ['startup.incomplete', 'startup.incompleteDetail'],
  permission: ['startup.permission', 'startup.permissionDetail'],
  unknown: ['startup.unknown'],
};

function StartupFailure({ detail }: { readonly detail: string }) {
  const failure = describeStartupFailure(detail);
  const [title, explanation] = STARTUP[failure.kind] ?? STARTUP.unknown!;
  return (
    <div class="a-state">
      <div class="a-card">
        <div class="a-card-title">
          <Marker tone="failed" />
          {t(title)}
        </div>
        {/* An unknown failure has only the agent's own last line. */}
        <p class="a-muted">{explanation ? t(explanation) : failure.detail}</p>
        <div class="a-card-actions">
          <button class="a-button primary" onClick={command('alran.restartAgent')}>
            <Icon name="refresh" /> {t('failure.retry')}
          </button>
          {failure.hint === 'node' ? (
            <button class="a-button" onClick={command('alran.openSettings')}>
              {t('startup.chooseNode')}
            </button>
          ) : null}
          {failure.hint === 'reinstall' ? (
            <button class="a-button" onClick={command('alran.installCli')}>
              {t('startup.reinstall')}
            </button>
          ) : null}
          <button class="a-link" onClick={command('alran.showLogs')}>
            {t('failure.logs')}
          </button>
        </div>
        <details class="a-details">
          <summary>{t('failure.details')}</summary>
          <pre>{detail}</pre>
        </details>
      </div>
    </div>
  );
}

function SignIn() {
  return (
    <div class="a-state">
      <PixelMark />
      <h2 class="a-state-title">{t('signIn.title')}</h2>
      <p class="a-muted">{t('signIn.text')}</p>
      <button class="a-button primary a-wide" onClick={() => post({ type: 'signIn' })}>
        <Icon name="account" /> {t('signIn.ottili')}
      </button>
      <div class="a-state-links">
        <button class="a-link" onClick={command('alran.loginWithDeviceCode')}>
          {t('signIn.code')}
        </button>
        <button class="a-link" onClick={() => post({ type: 'signIn', method: 'api-key' })}>
          {t('signIn.apiKey')}
        </button>
        <button class="a-link" onClick={() => post({ type: 'signIn', method: 'provider' })}>
          {t('signIn.ownProvider')}
        </button>
      </div>
    </div>
  );
}

export function ConnectionCard({ connection }: { readonly connection: ConnectionState }) {
  if (connection.state === 'connecting') return <Waiting text={t('connection.starting')} />;
  if (connection.state === 'auth-required') return <SignIn />;
  if (connection.state === 'error') return <StartupFailure detail={connection.detail} />;
  if (connection.state !== 'missing-binary') return null;
  return (
    <div class="a-state">
      <PixelMark />
      <h2 class="a-state-title">{t('install.title')}</h2>
      <p class="a-muted">{t('install.text')}</p>
      <button class="a-button primary a-wide" onClick={command('alran.installCli')}>
        {t('install.button')}
      </button>
      <div class="a-state-links">
        <button class="a-link" onClick={command('alran.restartAgent')}>
          {t('install.again')}
        </button>
      </div>
    </div>
  );
}
