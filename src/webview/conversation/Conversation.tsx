import { memo } from 'preact/compat';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';

import type { ToolItem, TranscriptItem } from '../../shared/types';
import { groupToolWaves, type TranscriptEntryModel } from '../../shared/ui';
import { t } from '../i18n';
import type { ScrollPosition } from '../persist';
import { readScroll, saveScroll } from '../store';
import { Icon } from '../ui/icons';
import { turnKeys } from '../../shared/model';
import { Notice, PermissionCard, PlanCard, QuestionCard } from './Cards';
import { AssistantMessage, Thought, UserMessage } from './Messages';
import { ToolRow, Wave, type ChildrenOf } from './Tools';

const Entry = memo(function Entry({
  item,
  childrenOf,
  showThinking,
  turn,
}: {
  /** The turn this message started, when its file edits can be taken back. */
  readonly turn?: string;
  readonly item: TranscriptEntryModel;
  readonly childrenOf: ChildrenOf;
  readonly showThinking: boolean;
}) {
  switch (item.kind) {
    case 'wave':
      return <Wave group={item} childrenOf={childrenOf} />;
    case 'user':
      return <UserMessage item={item} {...(turn ? { turn } : {})} />;
    case 'assistant':
      return <AssistantMessage text={item.text} streaming={item.streaming} plain={item.plain === true} />;
    case 'thought':
      return showThinking ? <Thought item={item} /> : null;
    case 'tool':
      return <ToolRow item={item} childrenOf={childrenOf} />;
    case 'permission':
      return <PermissionCard item={item} />;
    case 'question':
      return <QuestionCard item={item} />;
    case 'plan':
      return <PlanCard item={item} />;
    case 'notice':
      return <Notice item={item} />;
  }
});

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

/** Rows built at once. A long conversation builds more as the person scrolls up. */
const PAGE = 150;

/** The first row that reaches below the top of the view. */
function topRow(rows: HTMLCollection, top: number): HTMLElement | undefined {
  let low = 0;
  let high = rows.length - 1;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (rows[middle]!.getBoundingClientRect().bottom > top) high = middle;
    else low = middle + 1;
  }
  return rows[low] as HTMLElement | undefined;
}

/** The conversation. It follows new output until the person scrolls up. */
export function Conversation({
  turns = [],
  sessionKey,
  items,
  showThinking,
}: {
  readonly turns?: readonly string[];
  /** The conversation shown: its scroll position is remembered per conversation. */
  readonly sessionKey: string;
  readonly items: readonly TranscriptItem[];
  readonly showThinking: boolean;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const position = useRef<ScrollPosition>(readScroll(sessionKey) ?? { offset: 0, stuck: true });
  const lastTop = useRef(0);
  const [atBottom, setAtBottom] = useState(position.current.stuck);

  const { entries, childrenOf } = useMemo(() => {
    const byParent = new Map<string, ToolItem[]>();
    for (const item of items) {
      if (item.kind === 'tool' && item.parentId) {
        const siblings = byParent.get(item.parentId) ?? [];
        siblings.push(item);
        byParent.set(item.parentId, siblings);
      }
    }
    const ids = new Set(items.map((item) => item.id));
    const topLevel = items.filter((item) => !(item.kind === 'tool' && item.parentId && ids.has(item.parentId)));
    // A few calls stay readable as lines; only a long run folds.
    const grouped = groupToolWaves(topLevel, { skipThoughts: !showThinking, minimum: 4 });
    return { entries: grouped.filter((item) => showThinking || item.kind !== 'thought'), childrenOf: byParent };
  }, [items, showThinking]);

  // The first row that is built. It follows the end; while the person reads further up it only moves back.
  const from = useRef<number | undefined>(undefined);
  const [revision, setRevision] = useState(0);
  const latest = Math.max(0, entries.length - PAGE);
  if (position.current.stuck) from.current = latest;
  else if (from.current === undefined) {
    const anchored = entries.findIndex((entry) => entry.id === position.current.anchor);
    from.current = anchored < 0 ? latest : Math.max(0, Math.min(latest, anchored - 10));
  }
  const start = Math.min(from.current, latest);
  const showEarlier = () => {
    from.current = Math.max(0, start - PAGE);
    setRevision((value) => value + 1);
  };

  /** Puts the view where it belongs: at the end, or with the same entry at the same place. */
  const hold = () => {
    const element = scroller.current;
    if (!element) return;
    const { stuck, anchor, offset } = position.current;
    if (stuck) element.scrollTop = element.scrollHeight;
    else if (anchor) {
      const row = list.current?.querySelector(`[data-id="${CSS.escape(anchor)}"]`);
      if (row) element.scrollTop += row.getBoundingClientRect().top - element.getBoundingClientRect().top - offset;
    }
    lastTop.current = element.scrollTop;
  };

  useLayoutEffect(hold, [entries, revision]);
  // Heights also change without new entries: text still being rendered, an opened detail, a taller message box.
  useEffect(() => {
    const observer = new ResizeObserver(() => {
      if (position.current.stuck) hold();
    });
    if (scroller.current) observer.observe(scroller.current);
    if (list.current) observer.observe(list.current);
    return () => observer.disconnect();
  }, []);

  const onScroll = () => {
    const element = scroller.current;
    if (!element || !list.current) return;
    const atEnd = element.scrollHeight - element.scrollTop - element.clientHeight < 40;
    // Only a move upwards leaves the end: content growing underneath does not.
    const stuck = atEnd || (position.current.stuck && element.scrollTop >= lastTop.current);
    lastTop.current = element.scrollTop;
    const top = element.getBoundingClientRect().top;
    const row = topRow(list.current.children, top);
    position.current = {
      stuck,
      ...(row?.dataset.id ? { anchor: row.dataset.id } : {}),
      offset: row ? row.getBoundingClientRect().top - top : 0,
    };
    saveScroll(sessionKey, position.current);
    setAtBottom(stuck);
    if (!stuck && start > 0 && element.scrollTop < 200) showEarlier();
  };

  const jumpToLatest = () => {
    const element = scroller.current;
    if (!element) return;
    position.current = { offset: 0, stuck: true };
    element.scrollTo({ top: element.scrollHeight, behavior: window.matchMedia(REDUCED_MOTION).matches ? 'auto' : 'smooth' });
    setAtBottom(true);
  };

  const waiting = items.some((item) => (item.kind === 'permission' || item.kind === 'question') && !item.resolution);
  const streaming = items.some((item) => (item.kind === 'assistant' || item.kind === 'thought') && item.streaming);

  // Only worked out while something can be taken back.
  const keys = useMemo(() => (turns.length > 0 ? turnKeys(items) : new Map<string, string>()), [items, turns]);

  return (
    <div class="a-conversation">
      <div class="a-scroll" ref={scroller} onScroll={onScroll} role="log" aria-live="polite" aria-busy={streaming} aria-label={t('conversation.label')}>
        <div class="a-entries" ref={list}>
          {start > 0 ? (
            <div class="a-row">
              <button class="a-link" onClick={showEarlier}>
                {t('conversation.earlier', { count: start })}
              </button>
            </div>
          ) : null}
          {entries.slice(start).map((item) => {
            const key = item.kind === 'user' ? keys.get(item.id) : undefined;
            const turn = key && turns.includes(key) ? key : undefined;
            return (
              <div key={item.id} class={`a-row k-${item.kind}`} data-id={item.id}>
                <Entry item={item} childrenOf={childrenOf} showThinking={showThinking} {...(turn ? { turn } : {})} />
              </div>
            );
          })}
        </div>
      </div>
      {!atBottom ? (
        <button class={`a-jump${waiting ? ' waiting' : ''}`} onClick={jumpToLatest}>
          <Icon name="arrow-down" /> {t(waiting ? 'conversation.waiting' : 'conversation.jump')}
        </button>
      ) : null}
    </div>
  );
}
