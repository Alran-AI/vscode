import type { ChangesView } from '../shared/changesView';
import { useEffect, useState } from 'preact/hooks';

import type { StartView } from '../shared/start';
import { deserialize, serialize, type Draft, type ScrollPosition } from './persist';

import type { PanelBadges, PanelPage, PanelView } from '../shared/panels';
import type { HostMessage, WebviewMessage } from '../shared/protocol';
import type {
  AccountView,
  ChatPreferences,
  ComposerAttachment,
  ConnectionState,
  MentionCandidate,
  SessionMeta,
  TabView,
  TranscriptItem,
} from '../shared/types';

interface VsCodeApi {
  postMessage(message: unknown): void;
  getState(): unknown;
  setState(state: unknown): void;
}

declare function acquireVsCodeApi(): VsCodeApi;

const api: VsCodeApi =
  typeof acquireVsCodeApi === 'function'
    ? acquireVsCodeApi()
    : { postMessage: () => undefined, getState: () => undefined, setState: () => undefined };

export function post(message: WebviewMessage): void {
  api.postMessage(message);
}

export interface ChatState {
  connection: ConnectionState;
  tabs: readonly TabView[];
  activeId?: string;
  meta: SessionMeta | null;
  items: readonly TranscriptItem[];
  preferences: ChatPreferences;
  activeFile?: string;
  account: AccountView;
  /** `sidebar` for the view, `panel` for a chat opened in an editor tab. */
  surface: 'sidebar' | 'panel';
  /** Which page is showing: the chat, or one of the pages next to it. */
  page: PanelPage | 'chat';
  /** The data of the open page; a page that has not arrived yet shows as loading. */
  panel?: PanelView;
  badges: PanelBadges;
  /** What the Changes page shows, once it was asked for. */
  changes?: ChangesView;
  /**
   * What is shown was remembered from before a reload and the host has not sent the conversation
   * yet. An empty answer from a host that is still starting does not wipe it.
   */
  stale?: boolean;
  /** What the start screen says about the project. */
  start?: StartView;
}

/** Saved before the reload; painted at once, then replaced by what the host sends. */
const restored = deserialize(api.getState());

let state: ChatState = {
  connection: { state: 'disconnected' },
  tabs: [],
  meta: null,
  items: [],
  account: { state: 'unknown' },
  ...(restored
    ? {
        tabs: restored.tabs,
        ...(restored.activeId ? { activeId: restored.activeId } : {}),
        meta: restored.meta,
        items: restored.items,
        stale: restored.meta !== null,
      }
    : {}),
  surface: document.body.dataset.surface === 'panel' ? 'panel' : 'sidebar',
  page: restored?.page ?? 'chat',
  badges: { changes: 0, agents: 0 },
  preferences: {
    enterWhileRunning: 'steer',
    showThinking: true,
    includeActiveFile: true,
    sendShortcut: 'enter',
  },
};

const listeners = new Set<() => void>();

export type { Draft };

const NO_SESSION = 'none';
/** What was typed but not sent. Kept here, not in the composer, which is rebuilt whenever a page or a tab changes. */
const drafts = new Map<string, Draft>(restored?.drafts);
const scroll = new Map<string, ScrollPosition>(restored?.scroll);
const open = new Set<string>(restored?.open);

let saveTimer: ReturnType<typeof setTimeout> | undefined;

/** Writes the view state now; a reload gives no warning. */
export function flushState(): void {
  clearTimeout(saveTimer);
  saveTimer = undefined;
  api.setState(serialize({ ...state, drafts, scroll, open }));
}

/** Saves soon: typing and streaming change the state many times a second. */
function saveSoon(): void {
  saveTimer ??= setTimeout(flushState, 300);
}

export function readScroll(key: string): ScrollPosition | undefined {
  return scroll.get(key);
}

export function saveScroll(key: string, position: ScrollPosition): void {
  scroll.set(key, position);
  saveSoon();
}

export function isOpen(id: string): boolean {
  return open.has(id);
}

export function setOpen(id: string, value: boolean): void {
  if (value) open.add(id);
  else open.delete(id);
  saveSoon();
}

/** `useState` for a section that stays open across a reload. */
export function useOpen(id: string): [boolean, (value: boolean) => void] {
  const [value, setValue] = useState(() => open.has(id));
  return [
    value,
    (next) => {
      setOpen(id, next);
      setValue(next);
    },
  ];
}

export function draftKey(sessionId: string | undefined): string {
  return sessionId ?? NO_SESSION;
}

export function readDraft(key: string): Draft | undefined {
  return drafts.get(key);
}

/** An empty draft is forgotten, so the map only holds what someone would miss. */
export function saveDraft(key: string, draft: Draft): void {
  const changed = draftText(draft) !== draftText(drafts.get(key));
  keepDraft(key, draft);
  saveSoon();
  // Only what was typed here goes to the host; what arrived from it does not go back.
  if (changed) shareSoon(key);
}

function keepDraft(key: string, draft: Draft): void {
  if (draft.text === '' && draft.attachments.length === 0 && draft.includeActive === undefined) drafts.delete(key);
  else drafts.set(key, draft);
}

/** The part of a draft that is shared between views and stored: everything but images. */
function shareable(draft: Draft | undefined): Draft {
  return {
    text: draft?.text ?? '',
    attachments: draft?.attachments.filter((entry) => entry.kind !== 'image') ?? [],
    includeActive: draft?.includeActive,
  };
}

function draftText(draft: Draft | undefined): string {
  return JSON.stringify(shareable(draft));
}

const shareTimers = new Map<string, ReturnType<typeof setTimeout>>();

function shareSoon(key: string): void {
  clearTimeout(shareTimers.get(key));
  shareTimers.set(
    key,
    setTimeout(() => {
      shareTimers.delete(key);
      post({ type: 'draft', key, draft: shareable(drafts.get(key)) });
    }, 250),
  );
}

/** A draft from the host: shown at once, keeping images that only this view has. */
function receiveDraft(key: string, shared: Draft): void {
  const images = drafts.get(key)?.attachments.filter((entry) => entry.kind === 'image') ?? [];
  const draft = { ...shared, attachments: [...shared.attachments, ...images] };
  keepDraft(key, draft);
  saveSoon();
  composerEvents.replaceDraft?.(key, draft);
}

/** Drops the drafts of sessions that are closed, and hands a draft typed before the first session to it. */
function reconcileDrafts(tabs: readonly TabView[], activeId: string | undefined): void {
  const open = new Set(tabs.map((tab) => tab.id));
  if (state.activeId === undefined && activeId !== undefined) {
    const early = drafts.get(NO_SESSION);
    if (early && !drafts.has(activeId)) drafts.set(activeId, early);
    drafts.delete(NO_SESSION);
    if (early) {
      shareSoon(activeId);
      shareSoon(NO_SESSION);
    }
  }
  // An empty list is a restart of the agent, not a close of every session: keep what was typed.
  if (tabs.length === 0) return;
  for (const key of [...drafts.keys()]) if (key !== NO_SESSION && !open.has(key)) drafts.delete(key);
}

/** Opens a page and tells the host, which keeps its data current while it stays open. */
export function openPage(page: PanelPage | 'chat'): void {
  update({ page, panel: page === 'chat' || state.panel?.page === page ? state.panel : undefined });
  post({ type: 'page', page });
}

function update(patch: Partial<ChatState>): void {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
  saveSoon();
}

/** The host is up but has nothing to show for the remembered conversation yet. */
function starting(): boolean {
  return state.connection.state === 'disconnected' || state.connection.state === 'connecting';
}

export function currentPreferences(): ChatPreferences {
  return state.preferences;
}

export function currentPage(): PanelPage | 'chat' {
  return state.page;
}

export function useChatState(): ChatState {
  const [, setTick] = useState(0);
  useEffect(() => {
    const listener = () => setTick((tick) => tick + 1);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
  return state;
}

export interface ComposerEvents {
  addAttachments?(attachments: readonly ComposerAttachment[]): void;
  setDraft?(text: string, send?: boolean, menu?: boolean): void;
  focus?(): void;
  replaceDraft?: (key: string, draft: Draft) => void;
  mentions?(requestId: number, candidates: readonly MentionCandidate[]): void;
}

export const composerEvents: ComposerEvents = {};

/**
 * What the host asked of the composer while another page was open (a draft from "Explain this code",
 * a file added from the Explorer). The composer does not exist on a page, so the chat comes forward
 * first and these run when the composer has mounted.
 */
const pendingComposer: Array<() => void> = [];

function whenComposerReady(action: () => void): void {
  if (state.page !== 'chat') openPage('chat');
  // The composer registers its handlers in an effect, after the first paint.
  if (composerEvents.setDraft) action();
  else pendingComposer.push(action);
}

/** The composer calls this once it has registered its handlers. */
export function flushComposerQueue(): void {
  for (const action of pendingComposer.splice(0)) action();
}

function upsertItems(sessionId: string, incoming: readonly TranscriptItem[]): void {
  if (sessionId !== state.activeId && sessionId !== state.meta?.id) return;
  const items = [...state.items];
  const index = new Map(items.map((item, position) => [item.id, position]));
  for (const item of incoming) {
    const position = index.get(item.id);
    if (position === undefined) {
      index.set(item.id, items.length);
      items.push(item);
    } else {
      items[position] = item;
    }
  }
  update({ items });
}

export function handleHostMessage(message: HostMessage): void {
  switch (message.type) {
    case 'connection':
      update({ connection: message.connection });
      break;
    case 'start':
      update({ start: message.view });
      break;
    case 'draft':
      receiveDraft(message.key, message.draft);
      break;
    case 'drafts':
      // What this view remembers itself is at least as new as what was stored.
      for (const [key, draft] of message.drafts) if (!drafts.has(key)) receiveDraft(key, draft);
      break;
    case 'tabs':
      // No tab in front yet: the agent is still starting, or the tabs are being reopened.
      if (state.stale && !message.activeId && (message.tabs.length > 0 || starting())) break;
      reconcileDrafts(message.tabs, message.activeId);
      update({ tabs: message.tabs, activeId: message.activeId });
      break;
    case 'snapshot': {
      // Keep the remembered conversation until the agent has replayed it.
      if (state.stale && (message.snapshot ? message.snapshot.meta.status === 'loading' : starting())) break;
      update({ meta: message.snapshot?.meta ?? null, items: message.snapshot?.items ?? [], stale: false });
      break;
    }
    case 'items':
      if (state.stale) break;
      upsertItems(message.sessionId, message.items);
      break;
    case 'meta':
      update({ meta: message.meta });
      break;
    case 'preferences':
      update({ preferences: message.preferences });
      break;
    case 'activeFile':
      update({ activeFile: message.label });
      break;
    case 'mentions':
      composerEvents.mentions?.(message.requestId, message.candidates);
      break;
    case 'addAttachments':
      whenComposerReady(() => composerEvents.addAttachments?.(message.attachments));
      break;
    case 'setDraft':
      whenComposerReady(() => composerEvents.setDraft?.(message.text, message.send, message.menu));
      break;
    case 'focusComposer':
      // Only when the chat is showing: focusing must not pull someone off the page they are reading.
      if (state.page === 'chat') composerEvents.focus?.();
      break;
    case 'account':
      update({ account: message.account });
      break;
    case 'panel':
      // A late answer for a page the person already left is dropped.
      if (message.view.page === state.page) update({ panel: message.view });
      break;
    case 'changes':
      update({ changes: message.view });
      break;
    case 'badges':
      update({ badges: message.badges });
      break;
    case 'showPage':
      openPage(message.page);
      break;
  }
}
