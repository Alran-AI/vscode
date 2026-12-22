import { useMemo } from 'preact/hooks';

import type { TextKey } from '../../shared/i18n';
import { toolParts, type ToolParts } from '../../shared/model';
import type { ToolItem } from '../../shared/types';
import { describeWave, failedCauseLine, patchStat, waveDiffStat, waveFailureLines, type WaveGroup } from '../../shared/ui';
import { DiffStatBadge, PatchView } from '../components/Diff';
import { t } from '../i18n';
import { post, useOpen } from '../store';
import { Icon, type IconName } from '../ui/icons';
import { Marker, type Tone } from '../ui/Marker';

const VERBS: Readonly<Record<ToolParts['verb'], readonly [TextKey, IconName]>> = {
  read: ['tool.read', 'eye'],
  write: ['tool.write', 'pencil'],
  edit: ['tool.edit', 'pencil'],
  run: ['tool.run', 'terminal'],
  search: ['tool.search', 'find'],
  find: ['tool.find', 'find'],
  skill: ['tool.skill', 'wand'],
  other: ['tool.tool', 'plug'],
};

const KIND_ICONS: Readonly<Record<string, IconName>> = {
  delete: 'trash',
  move: 'arrow-right',
  fetch: 'globe',
  think: 'effort',
};

function statusOf(status: ToolItem['status']): { readonly tone: Tone; readonly word: TextKey } {
  if (status === 'completed') return { tone: 'done', word: 'status.done' };
  if (status === 'failed') return { tone: 'failed', word: 'status.failed' };
  return { tone: 'working', word: 'status.working' };
}

export type ChildrenOf = ReadonlyMap<string, readonly ToolItem[]>;

const NO_CHILDREN: readonly ToolItem[] = [];

/** One call: what, on what, and how it went. Opens in place. */
export function ToolRow({ item, childrenOf }: { readonly item: ToolItem; readonly childrenOf: ChildrenOf }) {
  const [open, setOpen] = useOpen(item.id);
  const children = childrenOf.get(item.id) ?? NO_CHILDREN;
  const stat = useMemo(() => patchStat(item.patch), [item.patch]);
  const parts = toolParts(item);
  const [verb, verbIcon] = VERBS[parts.verb];
  const icon = KIND_ICONS[item.toolKind] ?? verbIcon;
  const state = statusOf(item.status);
  // A failed call says why without being opened: error output ends with what matters.
  const failure = item.status === 'failed' ? failedCauseLine(item.output) : undefined;
  const command = parts.verb === 'run' ? parts.target : undefined;
  const hasDetail = command !== undefined || !!item.output || !!item.patch || item.locations.length > 0 || children.length > 0;
  const failedChildren = children.filter((child) => child.status === 'failed').length;
  return (
    <div class={`a-tool${open ? ' open' : ''}`}>
      <button class="a-tool-line" onClick={() => hasDetail && setOpen(!open)} aria-expanded={hasDetail ? open : undefined}>
        <Icon name={icon} />
        {parts.verb === 'other' ? null : <span class="a-tool-verb">{t(verb)}</span>}
        <span class="a-tool-target" title={parts.target}>{parts.target}</span>
        {children.length > 0 ? (
          <span class="a-tool-count">
            {t(children.length === 1 ? 'tool.call' : 'tool.calls', { count: children.length })}
            {failedChildren > 0 ? `, ${t('tool.failed', { count: failedChildren })}` : ''}
          </span>
        ) : null}
        {stat ? <DiffStatBadge stat={stat} /> : null}
        <span class="a-tool-state">
          <Marker tone={state.tone} label={t(state.word)} size={8} />
        </span>
      </button>
      {!open && failure ? <div class="a-tool-error" title={failure}>{failure}</div> : null}
      {open ? (
        <div class="a-tool-body">
          {command !== undefined ? <pre class="a-pre">{command}</pre> : null}
          {item.patch ? <PatchView patch={item.patch} /> : null}
          {children.length > 0 ? (
            <div class="a-tool-children">
              {children.map((child) => (
                <ToolRow key={child.id} item={child} childrenOf={childrenOf} />
              ))}
            </div>
          ) : null}
          {item.output && !item.patch ? <pre class={`a-pre a-output${item.status === 'failed' ? ' failed' : ''}`}>{item.output}</pre> : null}
          {item.locations.length > 0 ? (
            <div class="a-tool-actions">
              <button class="a-link" onClick={() => post({ type: 'openFile', path: item.locations[0] ?? '' })}>
                {t('tool.openFile')}
              </button>
              {item.toolKind === 'edit' ? (
                <button class="a-link" onClick={() => post({ type: 'openToolDiff', toolId: item.id })}>
                  {t('tool.openDiff')}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** A run of calls in one line that opens into them. A failed call keeps its own line. */
export function Wave({ group, childrenOf }: { readonly group: WaveGroup; readonly childrenOf: ChildrenOf }) {
  const [open, setOpen] = useOpen(`wave:${group.id}`);
  const running = group.tools.some((tool) => tool.status === 'in_progress' || tool.status === 'pending');
  const failures = waveFailureLines(group.tools);
  const stat = waveDiffStat(group.tools);
  const state = statusOf(running ? 'in_progress' : failures.length > 0 ? 'failed' : 'completed');
  // When every call failed there is nothing to summarize: the count stands in.
  const summary = describeWave(group.tools) || t('tool.calls', { count: group.tools.length });
  return (
    <div class={`a-tool${open ? ' open' : ''}`}>
      <button class="a-tool-line" onClick={() => setOpen(!open)} aria-expanded={open}>
        <Icon name={open ? 'chevron-down' : 'chevron-right'} />
        <span class="a-tool-summary">{summary}</span>
        {stat ? <DiffStatBadge stat={stat} /> : null}
        <span class="a-tool-state">
          <Marker tone={state.tone} label={t(state.word)} size={8} />
        </span>
      </button>
      {!open
        ? failures.map((failure) => (
            <div key={failure.toolId} class="a-tool-error" title={failure.cause}>
              {failure.label}
              {failure.cause ? ` · ${failure.cause}` : ''}
            </div>
          ))
        : null}
      {open ? (
        <div class="a-tool-children">
          {group.tools.map((tool) => (
            <ToolRow key={tool.id} item={tool} childrenOf={childrenOf} />
          ))}
        </div>
      ) : null}
    </div>
  );
}
