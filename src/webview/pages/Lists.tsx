/** Sessions and sub-agents: rows with a mark, a title and when or what, in groups. */
import type { PanelRow } from '../../shared/panels';
import { useOpen } from '../store';
import { t } from '../i18n';
import { Icon } from '../ui/icons';
import { Marker } from '../ui/Marker';
import { run, RowActions, toneOf, countRows } from './parts';

const GROUPS = { 'sessions:open': 'sessions.open', 'sessions:earlier': 'sessions.earlier' } as const;

function Item({ row }: { readonly row: PanelRow }) {
  if (row.note) return <p class="a-muted a-list-note">{row.label}</p>;
  const meta = row.description === 'open' ? '' : row.description?.replace(/ ago$/u, '');
  return (
    <li class="a-item">
      <button
        class="a-item-main"
        data-row
        disabled={!row.clickable}
        title={row.tooltip ?? row.label}
        onClick={() => run(row)}
      >
        <Marker tone={toneOf(row)} />
        <span class="a-item-title">{row.label}</span>
        {meta ? <span class="a-item-meta">{meta}</span> : null}
      </button>
      <RowActions row={row} />
    </li>
  );
}

function Group({ row, forceOpen }: { readonly row: PanelRow; readonly forceOpen: boolean }) {
  const [closed, setClosed] = useOpen(`closed:${row.id}`);
  const open = forceOpen || !closed;
  const label = row.id in GROUPS ? t(GROUPS[row.id as keyof typeof GROUPS]) : row.label;
  return (
    <>
      <li>
        <button class="a-section-head" aria-expanded={open} onClick={() => setClosed(!closed)}>
          <Icon name={open ? 'chevron-down' : 'chevron-right'} size={12} />
          <span>{label}</span>
          <span class="a-count">{countRows(row.children ?? [])}</span>
        </button>
      </li>
      {open ? row.children?.map((child) => <Item key={child.id} row={child} />) : null}
    </>
  );
}

export function List({ rows, forceOpen }: { readonly rows: readonly PanelRow[]; readonly forceOpen: boolean }) {
  return (
    <ul class="a-list">
      {rows.map((row) =>
        row.group ? <Group key={row.id} row={row} forceOpen={forceOpen} /> : <Item key={row.id} row={row} />,
      )}
    </ul>
  );
}
