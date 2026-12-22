/** Skills, connectors, plugins and model providers: one card each. */
import type { PanelRow } from '../../shared/panels';
import type { TextKey } from '../../shared/i18n';
import { t } from '../i18n';
import { post, useOpen } from '../store';
import { Icon, type IconName } from '../ui/icons';
import { Marker } from '../ui/Marker';
import { countRows, run, RowActions } from './parts';

interface Kind {
  readonly title: TextKey;
  readonly icon: IconName;
  readonly link?: readonly [TextKey, string];
}

const KINDS: Readonly<Record<string, Kind>> = {
  'group.skills': { title: 'cap.skills', icon: 'wand', link: ['cap.browse', 'alran.openSkillLibrary'] },
  'group.mcp': { title: 'cap.mcp', icon: 'plug' },
  'group.plugins': { title: 'cap.plugins', icon: 'capabilities', link: ['cap.browse', 'alran.openStore'] },
  'group.providers': { title: 'cap.providers', icon: 'model', link: ['cap.add', 'alran.providerAdd'] },
};

const initials = (name: string) =>
  name
    .split(/[\s\-_:/]+/u)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]!.toUpperCase())
    .join('');

/** What stands at the end of a row: a state in words, or the button that changes it. */
function State({ row }: { readonly row: PanelRow }) {
  const install = row.context === 'plugin.available' ? row.actions[0] : undefined;
  if (install) {
    return (
      <button class="a-button" onClick={() => run(row, install)}>
        {t('cap.install')}
      </button>
    );
  }
  const state: readonly [TextKey, 'done' | 'idle'] | undefined =
    row.context === 'plugin.enabled'
      ? ['cap.enabled', 'done']
      : row.context === 'plugin.disabled'
        ? ['cap.disabled', 'idle']
        : row.icon === 'circle-filled'
          ? ['cap.connected', 'done']
          : row.icon === 'circle-outline'
            ? ['cap.off', 'idle']
            : row.icon === 'star-full'
              ? ['cap.active', 'done']
              : undefined;
  return (
    <>
      <RowActions row={row} />
      {state ? (
        <span class={`a-state-word ${state[1]}`}>
          <Marker tone={state[1]} />
          {t(state[0])}
        </span>
      ) : null}
    </>
  );
}

function Entry({ row, group }: { readonly row: PanelRow; readonly group: string }) {
  if (row.note) return <li class="a-muted a-list-note">{row.label}</li>;
  if (group === 'group.skills') {
    return (
      <li class="a-item">
        <button class="a-item-main" data-row title={row.tooltip ?? row.label} onClick={() => run(row)}>
          <span class="a-skill">{row.label}</span>
          <span class="a-item-detail">{row.description}</span>
        </button>
      </li>
    );
  }
  return (
    <li class="a-item" title={row.tooltip ?? row.description ?? row.label}>
      <span class="a-avatar" aria-hidden="true">
        {initials(row.label)}
      </span>
      <span class="a-item-title" data-row tabIndex={0}>
        {row.label}
      </span>
      <State row={row} />
    </li>
  );
}

function Card({ row, forceOpen }: { readonly row: PanelRow; readonly forceOpen: boolean }) {
  const [closed, setClosed] = useOpen(`closed:${row.context ?? row.id}`);
  const open = forceOpen || !closed;
  const group = row.context ?? '';
  const kind = KINDS[group];
  const children = row.children ?? [];
  return (
    <section class="a-group-card">
      <div class="a-group-head">
        <button class="a-group-toggle" aria-expanded={open} onClick={() => setClosed(!closed)}>
          <Icon name={open ? 'chevron-down' : 'chevron-right'} size={12} />
          <Icon name={kind?.icon ?? 'info'} />
          <span>{kind ? t(kind.title) : row.label}</span>
          {countRows(children) > 0 ? <span class="a-count">{countRows(children)}</span> : null}
        </button>
        {kind?.link ? (
          <button class="a-link" onClick={() => post({ type: 'command', command: kind.link![1] })}>
            {t(kind.link[0])}
          </button>
        ) : null}
      </div>
      {open ? (
        <ul class="a-list">
          {children.map((child) => (
            <Entry key={child.id} row={child} group={group} />
          ))}
        </ul>
      ) : null}
    </section>
  );
}

export function Capabilities({ rows, forceOpen }: { readonly rows: readonly PanelRow[]; readonly forceOpen: boolean }) {
  return (
    <>
      {rows.map((row) => (
        <Card key={row.id} row={row} forceOpen={forceOpen} />
      ))}
    </>
  );
}

