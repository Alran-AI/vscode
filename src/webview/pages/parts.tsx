/** What the pages share: the rows the host sends, turned into the new marks, icons and buttons. */
import type { PanelAction, PanelRow } from '../../shared/panels';
import { post } from '../store';
import { Icon, type IconName } from '../ui/icons';
import type { Tone } from '../ui/Marker';

/** The host names the editor's icons; the pages draw their own. */
const ICONS: Readonly<Record<string, IconName>> = {
  add: 'plus',
  history: 'history',
  refresh: 'refresh',
  'repo-forked': 'branch',
  close: 'close',
  trash: 'trash',
  check: 'check',
  'circle-slash': 'pause',
  'cloud-download': 'arrow-down',
  'debug-stop': 'stop',
  extensions: 'capabilities',
  library: 'book',
  'credit-card': 'card',
  key: 'key',
  'sign-in': 'account',
  account: 'account',
  server: 'plug',
  discard: 'history',
  beaker: 'flask',
  'symbol-event': 'sparkle',
  organization: 'agents',
  project: 'file',
  hubot: 'model',
  graph: 'gauge',
  versions: 'package',
  'link-external': 'arrow-right',
  gift: 'sparkle',
  clock: 'history',
  undo: 'undo',
  warning: 'info',
};

export const iconFor = (icon: string | undefined): IconName => ICONS[icon ?? ''] ?? 'info';

export function toneOf(row: PanelRow): Tone {
  switch (row.icon?.replace('~spin', '')) {
    case 'loading':
      return 'working';
    case 'bell-dot':
      return 'attention';
    case 'pass':
    case 'circle-filled':
      return 'done';
    case 'error':
      return 'failed';
    default:
      return row.context === 'session.open' ? 'done' : 'idle';
  }
}

export const run = (row: PanelRow, action?: PanelAction) =>
  post({ type: 'panelRow', rowId: row.id, ...(action ? { actionId: action.id } : {}) });

export const runToolbar = (action: PanelAction) => post({ type: 'panelToolbar', actionId: action.id });

export function IconButton({ action, onRun }: { readonly action: PanelAction; readonly onRun: () => void }) {
  return (
    <button class="a-iconbutton" title={action.label} aria-label={action.label} onClick={onRun}>
      <Icon name={iconFor(action.icon)} />
    </button>
  );
}

export function RowActions({ row }: { readonly row: PanelRow }) {
  if (row.actions.length === 0) return null;
  return (
    <span class="a-row-actions">
      {row.actions.map((action) => (
        <IconButton key={action.id} action={action} onRun={() => run(row, action)} />
      ))}
    </span>
  );
}

/** The items among rows: group headings and notes are not items. */
export function countRows(rows: readonly PanelRow[]): number {
  return rows.reduce((total, row) => total + (row.group ? countRows(row.children ?? []) : row.note ? 0 : 1), 0);
}

/** Up and down move between rows, as in a tree. */
export function onListKeys(event: KeyboardEvent): void {
  const target = event.target as HTMLElement;
  if (!target.matches('[data-row]')) return;
  const stops = [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[data-row]')];
  const at = stops.indexOf(target);
  const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: stops.length - 1 }[event.key];
  if (to === undefined) return;
  event.preventDefault();
  stops[Math.max(0, Math.min(stops.length - 1, to))]?.focus();
}
