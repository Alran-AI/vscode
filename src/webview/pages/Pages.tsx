/** A page next to the chat: title, its buttons, a filter for long lists, and the page's own content. */
import { useMemo, useState } from 'preact/hooks';

import type { PanelPage, PanelRow, PanelView } from '../../shared/panels';
import { SECTIONS } from '../frame/SectionNav';
import { t } from '../i18n';
import { Icon } from '../ui/icons';
import { Marker } from '../ui/Marker';
import { Account } from './Account';
import { Capabilities } from './Capabilities';
import { List } from './Lists';
import { countRows, IconButton, onListKeys, runToolbar } from './parts';

/** A filter box is worth its space once a list has more rows than this. */
const FILTER_THRESHOLD = 8;

const matches = (row: PanelRow, needle: string) => `${row.label} ${row.description ?? ''}`.toLowerCase().includes(needle);

/** The rows that match, under their groups; a matching group keeps all of its rows. */
function filterRows(rows: readonly PanelRow[], needle: string): PanelRow[] {
  return rows.flatMap((row) => {
    if (row.note) return [];
    if (!row.group) return matches(row, needle) ? [row] : [];
    if (matches(row, needle)) return [row];
    const children = filterRows(row.children ?? [], needle);
    return children.length > 0 ? [{ ...row, children }] : [];
  });
}

export function PagePanel({ page, view }: { readonly page: PanelPage; readonly view: PanelView | undefined }) {
  const title = t(SECTIONS.find((entry) => entry.page === page)?.label ?? 'nav.chat');
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const total = useMemo(() => (view ? countRows(view.rows) : 0), [view]);
  const rows = useMemo(() => (view && needle ? filterRows(view.rows, needle) : (view?.rows ?? [])), [view, needle]);
  const filterable = (page === 'sessions' || page === 'capabilities') && (total > FILTER_THRESHOLD || needle !== '');
  const name = t('page.filter', { name: title });
  return (
    <section class="a-page" aria-label={title} onKeyDown={onListKeys}>
      <header class="a-page-head">
        <h2>{title}</h2>
        {page === 'sessions' && total > 0 ? <span class="a-count">{total}</span> : null}
        <span class="a-page-tools">
          {view?.toolbar.map((action) => <IconButton key={action.id} action={action} onRun={() => runToolbar(action)} />)}
        </span>
      </header>
      {filterable ? (
        <div class="a-filter">
          <Icon name="search" />
          <input
            type="search"
            placeholder={name}
            aria-label={name}
            value={query}
            onInput={(event) => setQuery((event.target as HTMLInputElement).value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && query) {
                event.preventDefault();
                setQuery('');
              }
            }}
          />
        </div>
      ) : null}
      {!view ? (
        <div class="a-waiting" aria-busy="true" aria-label={t('page.loading')}>
          <Marker tone="working" size={8} />
        </div>
      ) : view.rows.length === 0 ? (
        <div class="a-page-empty">
          <p>{view.empty ?? t('page.empty')}</p>
          <div class="a-card-actions">
            {(view.emptyActions ?? []).map((action) => (
              <button key={action.id} class="a-button" onClick={() => runToolbar(action)}>
                {action.label}
              </button>
            ))}
          </div>
        </div>
      ) : rows.length === 0 ? (
        <div class="a-page-empty">
          <p>{t('page.noMatch', { query: query.trim() })}</p>
          <button class="a-link" onClick={() => setQuery('')}>
            {t('page.clearFilter')}
          </button>
        </div>
      ) : page === 'capabilities' ? (
        <Capabilities rows={rows} forceOpen={needle !== ''} />
      ) : page === 'account' ? (
        <Account rows={rows} />
      ) : (
        <List rows={rows} forceOpen={needle !== ''} />
      )}
    </section>
  );
}
