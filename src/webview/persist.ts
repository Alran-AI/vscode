/**
 * What a chat view keeps across a window reload, so everything is where it was: the page, the open
 * conversation, half-written text, the scroll position and the opened details. Pure, so it can be
 * tested without a webview.
 */
import type { PanelPage } from '../shared/panels';
import type { SharedDraft } from '../shared/protocol';
import type { SessionMeta, TabView, TranscriptItem } from '../shared/types';

export type Draft = SharedDraft;

/**
 * A place in a conversation by the entry at the top of the view, not by pixels: the entries above
 * it may not be there yet, or be of another height.
 */
export interface ScrollPosition {
  readonly anchor?: string;
  /** Where that entry's top sits, in pixels from the top of the view. */
  readonly offset: number;
  /** The view follows the newest entry. */
  readonly stuck: boolean;
}

export interface ViewState {
  readonly page: PanelPage | 'chat';
  readonly tabs: readonly TabView[];
  readonly activeId?: string;
  readonly meta: SessionMeta | null;
  readonly items: readonly TranscriptItem[];
  readonly drafts: ReadonlyMap<string, Draft>;
  readonly scroll: ReadonlyMap<string, ScrollPosition>;
  readonly open: ReadonlySet<string>;
}

interface Stored {
  readonly version: 1;
  readonly page: PanelPage | 'chat';
  readonly tabs: readonly TabView[];
  readonly activeId?: string;
  readonly meta: SessionMeta | null;
  readonly items: readonly TranscriptItem[];
  readonly drafts: ReadonlyArray<readonly [string, Draft]>;
  readonly scroll: ReadonlyArray<readonly [string, ScrollPosition]>;
  readonly open: readonly string[];
}

/** The last entries are enough to paint the screen; the host sends the whole conversation after. */
const MAX_ITEMS = 120;
const MAX_TEXT = 4_000;
const MAX_OPEN = 200;

function clip(text: string): string {
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text;
}

const MAX_INPUT_TEXT = 500;

function shortTexts(input: unknown): Record<string, string> | undefined {
  if (typeof input !== 'object' || input === null) return undefined;
  return Object.fromEntries(
    Object.entries(input).flatMap(([name, value]) =>
      typeof value === 'string' && value.length <= MAX_INPUT_TEXT ? [[name, value]] : [],
    ),
  );
}

/** Without images and with long outputs cut: the editor stores this with the workspace. */
function slim(item: TranscriptItem): TranscriptItem {
  switch (item.kind) {
    case 'user':
      return { ...item, content: item.content.filter((part) => part.type !== 'image') };
    case 'assistant':
    case 'thought':
      return { ...item, text: clip(item.text), streaming: false };
    case 'tool': {
      const { input, patch: _patch, ...rest } = item;
      // The input's short texts name the line (path, command, pattern); the rest can wait.
      return { ...rest, input: shortTexts(input), blocks: [], ...(item.output ? { output: clip(item.output) } : {}) };
    }
    case 'permission':
      return { ...item, input: shortTexts(item.input) };
    default:
      return item;
  }
}

export function serialize(state: ViewState): Stored {
  const drafts = [...state.drafts].map(
    ([key, draft]) =>
      [key, { ...draft, attachments: draft.attachments.filter((entry) => entry.kind !== 'image') }] as const,
  );
  return {
    version: 1,
    page: state.page,
    tabs: state.tabs,
    ...(state.activeId ? { activeId: state.activeId } : {}),
    meta: state.meta,
    items: state.items.slice(-MAX_ITEMS).map(slim),
    drafts,
    scroll: [...state.scroll],
    open: [...state.open].slice(-MAX_OPEN),
  };
}

/** `undefined` for anything this version did not write. */
export function deserialize(stored: unknown): ViewState | undefined {
  if (typeof stored !== 'object' || stored === null) return undefined;
  const value = stored as Partial<Stored>;
  if (value.version !== 1 || !Array.isArray(value.tabs) || !Array.isArray(value.items)) return undefined;
  return {
    page: value.page ?? 'chat',
    tabs: value.tabs,
    ...(value.activeId ? { activeId: value.activeId } : {}),
    meta: value.meta ?? null,
    items: value.items,
    drafts: new Map(value.drafts ?? []),
    scroll: new Map(value.scroll ?? []),
    open: new Set(value.open ?? []),
  };
}
