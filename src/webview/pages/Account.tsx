/** Who is signed in, what it costs and which versions run. */
import type { PanelRow } from '../../shared/panels';
import type { TextKey } from '../../shared/i18n';
import { t } from '../i18n';
import { post } from '../store';
import { Icon } from '../ui/icons';
import { Marker } from '../ui/Marker';
import { iconFor, run } from './parts';

/** Rows the page names itself; anything else keeps the host's label. */
const LABELS: Readonly<Record<string, TextKey>> = {
  'account.model': 'account.model',
  'account.credits': 'account.credits',
  'account.anthropicKey': 'account.anthropicKey',
  'account.month': 'account.month',
  'account.billing': 'account.billing',
  'account.cli': 'account.cli',
  'account.extension': 'account.extension',
};
const IDENTITY = new Set(['account.user', 'account.company', 'account.project']);
const ABOUT = new Set(['account.billing', 'account.cli', 'account.extension']);

function Line({ row }: { readonly row: PanelRow }) {
  const label = row.key && row.key in LABELS ? t(LABELS[row.key]!) : row.label;
  const warn = row.icon === 'warning';
  const body = (
    <>
      <Icon name={iconFor(row.icon)} />
      <span class="a-item-title">{label}</span>
      <span class={`a-item-value${warn ? ' warn' : ''}`}>{row.description}</span>
      {row.clickable ? <Icon name="chevron-right" size={12} /> : null}
    </>
  );
  return (
    <li class="a-item" title={row.tooltip ?? label}>
      {row.clickable ? (
        <button class="a-item-main" data-row onClick={() => run(row)}>
          {body}
        </button>
      ) : (
        <span class="a-item-main">{body}</span>
      )}
    </li>
  );
}

export function Account({ rows }: { readonly rows: readonly PanelRow[] }) {
  const byKey = new Map(rows.map((row) => [row.key, row]));
  const user = byKey.get('account.user');
  const company = byKey.get('account.company');
  const project = byKey.get('account.project');
  const about = rows.filter((row) => ABOUT.has(row.key ?? ''));
  const usage = rows.filter((row) => !ABOUT.has(row.key ?? '') && !IDENTITY.has(row.key ?? ''));
  return (
    <>
      {user ? (
        <div class="a-identity">
          <span class="a-avatar large" aria-hidden="true">
            {user.label.slice(0, 1).toUpperCase()}
          </span>
          <span class="a-identity-text">
            <strong>{user.label}</strong>
            <span class="a-muted">
              {[company?.description, project?.description].filter(Boolean).join(' · ')}
            </span>
          </span>
          {company ? (
            <button class="a-button" onClick={() => run(company)}>
              {t('account.switch')}
            </button>
          ) : null}
        </div>
      ) : null}
      {usage.length > 0 ? (
        <>
          {user ? <h3 class="a-section-title">{t('account.usage')}</h3> : null}
          <ul class="a-list boxed">
            {project && user ? <Line row={project} /> : null}
            {usage.map((row) => (
              <Line key={row.id} row={row} />
            ))}
          </ul>
        </>
      ) : null}
      {about.length > 0 ? (
        <>
          <h3 class="a-section-title">{t('account.section')}</h3>
          <ul class="a-list boxed">
            {about.map((row) => (
              <Line key={row.id} row={row} />
            ))}
          </ul>
        </>
      ) : null}
      {user ? (
        <p class="a-signed">
          <Marker tone="done" />
          <span>{t('account.signedIn', { name: user.label })}</span>
          <button class="a-link" onClick={() => post({ type: 'command', command: 'alran.logout' })}>
            {t('account.signOut')}
          </button>
        </p>
      ) : null}
    </>
  );
}
