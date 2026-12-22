import { memo } from 'preact/compat';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';

import type { ToolItem, TranscriptItem } from '../../shared/types';
import { groupToolWaves, type TranscriptEntryModel } from '../../shared/ui';
import { t } from '../i18n';
import { readScroll, saveScroll } from '../store';
import { Icon } from '../ui/icons';
import { Notice, PermissionCard, PlanCard, QuestionCard } from './Cards';
import { AssistantMessage, Thought, UserMessage } from './Messages';
import { ToolRow, Wave, type ChildrenOf } from './Tools';

const Entry = memo(function Entry({
  item,
  childrenOf,
  showThinking,
}: {
  readonly item: TranscriptEntryModel;
  readonly childrenOf: ChildrenOf;
  readonly showThinking: boolean;
}) {
  switch (item.kind) {
    case 'wave':
      return <Wave group={item} childrenOf={childrenOf} />;
    case 'user':
      return <UserMessage item={item} />;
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

/** The conversation. It follows new output until the person scrolls up. */
export function Conversation({
  sessionKey,
  items,
  showThinking,
}: {
  /** The conversation shown: its scroll position is remembered per conversation. */
  readonly sessionKey: string;
  readonly items: readonly TranscriptItem[];
  readonly showThinking: boolean;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  // Where this conversation was left, applied once there is something to scroll.
  const saved = useRef(readScroll(sessionKey));
  const stuck = useRef(saved.current?.stuck ?? true);
  const [atBottom, setAtBottom] = useState(saved.current?.stuck ?? true);

  const { entries, childrenOf } = useMemo(() => {
    const byParent = new Map<string, ToolItem[]>();
    for (const item of items) {
      if (item.kind === 'tool' && item.parentId) {
        const list = byParent.get(item.parentId) ?? [];
        list.push(item);
        byParent.set(item.parentId, list);
      }
    }
    const ids = new Set(items.map((item) => item.id));
    const topLevel = items.filter((item) => !(item.kind === 'tool' && item.parentId && ids.has(item.parentId)));
    return { entries: groupToolWaves(topLevel, { skipThoughts: !showThinking }), childrenOf: byParent };
  }, [items, showThinking]);

  // Keyed on the content: a render for any other reason must not cancel a smooth jump.
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    if (stuck.current) element.scrollTop = element.scrollHeight;
    else if (saved.current && element.scrollHeight > element.clientHeight) {
      element.scrollTop = saved.current.top;
      saved.current = undefined;
    }
  }, [items]);

  const onScroll = () => {
    const element = scroller.current;
    if (!element) return;
    const atEnd = element.scrollHeight - element.scrollTop - element.clientHeight < 40;
    stuck.current = atEnd;
    saved.current = undefined;
    saveScroll(sessionKey, { top: element.scrollTop, stuck: atEnd });
    setAtBottom(atEnd);
  };

  const jumpToLatest = () => {
    const element = scroller.current;
    if (!element) return;
    stuck.current = true;
    element.scrollTo({ top: element.scrollHeight, behavior: window.matchMedia(REDUCED_MOTION).matches ? 'auto' : 'smooth' });
  };

  const waiting = items.some((item) => (item.kind === 'permission' || item.kind === 'question') && !item.resolution);
  const streaming = items.some((item) => (item.kind === 'assistant' || item.kind === 'thought') && item.streaming);

  return (
    <div class="a-conversation">
      <div class="a-scroll" ref={scroller} onScroll={onScroll} role="log" aria-live="polite" aria-busy={streaming} aria-label={t('conversation.label')}>
        <div class="a-entries">
          {entries.map((item) => (
            <Entry key={item.id} item={item} childrenOf={childrenOf} showThinking={showThinking} />
          ))}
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
