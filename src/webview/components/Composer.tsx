import { useEffect, useMemo, useRef, useState } from 'preact/hooks';

import { composerHint } from '../../shared/composer';
import { mergeCommands } from '../../shared/commands';
import { formatTokensPerSecond } from '../../shared/rate';
import type {
  ChatPreferences,
  CommandView,
  ComposerAttachment,
  ConfigOptionView,
  MentionCandidate,
  SessionMeta,
} from '../../shared/types';
import { rankByQuery, splitMatch } from '../../shared/ui';
import { composerEvents, draftKey, flushComposerQueue, post, readDraft, saveDraft } from '../store';
import { Icon } from './Transcript';

interface MenuEntry {
  readonly key: string;
  readonly label: string;
  readonly detail?: string;
  readonly icon: string;
  /** What was typed to find this entry; the matching part of the label is marked. */
  readonly query: string;
  apply(): void;
}

/** A label with the part that matches the typed text in bold. */
function Highlighted({ text, query }: { readonly text: string; readonly query: string }) {
  const parts = splitMatch(text, query);
  if (!parts) return <>{text}</>;
  return (
    <>
      {parts[0]}
      <mark class="match">{parts[1]}</mark>
      {parts[2]}
    </>
  );
}

const MAX_HISTORY = 100;
const IS_MAC = /Mac|iPhone|iPad/u.test(navigator.platform || navigator.userAgent);
let attachmentCounter = 0;

function newAttachmentId(): string {
  attachmentCounter += 1;
  return `local-${String(attachmentCounter)}`;
}

function attachmentIcon(attachment: ComposerAttachment): string {
  switch (attachment.kind) {
    case 'file':
      return 'file';
    case 'selection':
      return 'selection';
    case 'image':
      return 'file-media';
    case 'plugin':
      return 'extensions';
    case 'text':
      return 'note';
  }
}

function basename(path: string): string {
  return path.split(/[\\/]/u).pop() ?? path;
}

function uriToPath(uri: string): string | undefined {
  try {
    const url = new URL(uri);
    if (url.protocol !== 'file:') return undefined;
    const decoded = decodeURIComponent(url.pathname);
    return /^\/[a-zA-Z]:/u.test(decoded) ? decoded.slice(1) : decoded;
  } catch {
    return undefined;
  }
}

function readImage(file: File): Promise<ComposerAttachment | undefined> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const [, data] = String(reader.result).split(',');
      resolve(
        data
          ? {
              kind: 'image',
              id: newAttachmentId(),
              label: file.name || 'Pasted image',
              mimeType: file.type,
              data,
            }
          : undefined,
      );
    };
    reader.onerror = () => resolve(undefined);
    reader.readAsDataURL(file);
  });
}

/**
 * The mention token being completed: an `@` at the start of the text or after whitespace, with
 * the query running to the caret. The query may contain `@` itself (`@a@b` is one token), so
 * code that replaces the token must use the match's position — the last `@` in the text is not
 * necessarily the one being completed.
 */
const MENTION_PATTERN = /(^|\s)@([^\s]*)$/u;

export function findMention(before: string): RegExpExecArray | null {
  return MENTION_PATTERN.exec(before);
}

/**
 * The text and cursor after applying a mention: the matched `@query` token is removed (the
 * attachment becomes a chip) and the caret lands where the token started.
 */
export function replaceMention(
  text: string,
  cursor: number,
  match: RegExpExecArray,
): { readonly text: string; readonly cursor: number } {
  const start = match.index + (match[1]?.length ?? 0);
  return { text: text.slice(0, start) + text.slice(cursor), cursor: start };
}

/**
 * Alt+M cycles the permission mode. On macOS Option+M types `µ`, so the key arrives as `µ`,
 * never `m`; accepting it there keeps the advertised shortcut alive. Other platforms must not
 * accept `µ`: on Windows it can arrive with AltGr (Ctrl+Alt), which must not trigger the cycle.
 */
export function isPermissionCycleKey(key: string, altKey: boolean, isMac: boolean): boolean {
  if (!altKey) return false;
  if (key.toLowerCase() === 'm') return true;
  return isMac && key === 'µ';
}

/**
 * True while an image read is in flight: a send posted now would go out without the image whose
 * chip is still being read, and the chip would land orphaned in the composer afterwards.
 */
export function sendWaitsForReads(pendingReads: number): boolean {
  return pendingReads > 0;
}

function ConfigSelect({ option, icon }: { readonly option: ConfigOptionView; readonly icon: string }) {
  return (
    <label class="config-select" title={option.description ?? option.name}>
      <Icon name={icon} />
      <select
        aria-label={option.name}
        value={option.currentValue}
        onChange={(event) => {
          const element = event.target as HTMLSelectElement;
          post({ type: 'setConfig', configId: option.id, value: element.value });
          // Controlled by the host: a declined change must not linger in the control.
          element.value = option.currentValue;
        }}
      >
        {option.options.map((choice) => (
          <option key={choice.value} value={choice.value}>
            {choice.name}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Composer({
  sessionId,
  meta,
  preferences,
  activeFile,
  busy,
  disabled = false,
}: {
  readonly sessionId: string | undefined;
  readonly meta: SessionMeta | null;
  readonly preferences: ChatPreferences;
  readonly activeFile?: string;
  readonly busy: boolean;
  /** No agent to talk to yet (CLI missing, sign-in needed, startup failed). */
  readonly disabled?: boolean;
}) {
  const key = draftKey(sessionId);
  // What was typed in this session before the composer was rebuilt (a page or a tab in between).
  const saved = useMemo(() => readDraft(key), [key]);
  const [text, setText] = useState(saved?.text ?? '');
  const [attachments, setAttachments] = useState<ComposerAttachment[]>([...(saved?.attachments ?? [])]);
  const [includeActive, setIncludeActive] = useState(saved?.includeActive ?? preferences.includeActiveFile);
  const [menuIndex, setMenuIndex] = useState(0);
  const [mentions, setMentions] = useState<readonly MentionCandidate[]>([]);
  const [menuDismissed, setMenuDismissed] = useState(false);
  const [cursor, setCursor] = useState((saved?.text ?? '').length);
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const menuList = useRef<HTMLDivElement>(null);
  const preferenceSeen = useRef(preferences.includeActiveFile);
  const history = useRef<string[]>([]);
  const historyIndex = useRef<number | null>(null);
  const mentionRequest = useRef(0);
  // A pasted or dropped image is read asynchronously; until the read settles there is no chip,
  // and a send would post the message without the image. The ref is the synchronous truth the
  // handlers gate on; the state mirrors it so the send button can disable.
  const pendingReadCount = useRef(0);
  const [readsInFlight, setReadsInFlight] = useState(false);

  // A changed setting wins over what this draft remembers; the first run only restores.
  useEffect(() => {
    if (preferenceSeen.current === preferences.includeActiveFile) return;
    preferenceSeen.current = preferences.includeActiveFile;
    setIncludeActive(preferences.includeActiveFile);
  }, [preferences.includeActiveFile]);

  useEffect(() => {
    saveDraft(key, {
      text,
      attachments,
      includeActive: includeActive === preferences.includeActiveFile ? undefined : includeActive,
    });
  }, [key, text, attachments, includeActive, preferences.includeActiveFile]);

  const send = (value: string, alternate: boolean) => {
    // An image that is still being read has no chip yet: sending now would post without it and
    // orphan the chip when it lands. The send button disables for the same window.
    if (sendWaitsForReads(pendingReadCount.current)) return;
    const trimmed = value.trim();
    if (!trimmed && attachments.length === 0) return;
    post({
      type: 'send',
      text: trimmed,
      attachments,
      includeActiveFile: includeActive && !!activeFile,
      ...(alternate ? { alternate: true } : {}),
    });
    if (trimmed) history.current = [trimmed, ...history.current].slice(0, MAX_HISTORY);
    historyIndex.current = null;
    setText('');
    setAttachments([]);
    setMenuDismissed(false);
  };

  // The host pushes drafts and attachments from editor commands.
  const latestSend = useRef(send);
  latestSend.current = send;
  useEffect(() => {
    composerEvents.addAttachments = (added) => setAttachments((previous) => [...previous, ...added]);
    composerEvents.setDraft = (draft, sendNow, menu) => {
      if (sendNow) latestSend.current(draft, false);
      else {
        setText(draft);
        setCursor(draft.length);
        setMenuIndex(0);
        // A draft from an editor command stays quiet unless it asks for the menu.
        setMenuDismissed(menu !== true);
        textarea.current?.focus();
      }
    };
    composerEvents.focus = () => textarea.current?.focus();
    composerEvents.mentions = (requestId, candidates) => {
      if (requestId === mentionRequest.current) {
        setMentions(candidates);
        setMenuIndex(0);
      }
    };
    // A draft or a file the host sent while a page was open waits for this moment.
    flushComposerQueue();
  }, []);

  useEffect(() => {
    const element = textarea.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${String(Math.min(element.scrollHeight, 240))}px`;
  }, [text]);

  const before = text.slice(0, cursor);
  const slashQuery = !menuDismissed && /^\/[^\s]*$/u.test(text) ? text.slice(1).toLowerCase() : undefined;
  const mentionMatch = !menuDismissed ? findMention(before) : null;
  const mentionQuery = mentionMatch?.[2];

  useEffect(() => {
    if (mentionQuery === undefined) return;
    mentionRequest.current += 1;
    post({ type: 'mentionQuery', requestId: mentionRequest.current, query: mentionQuery });
  }, [mentionQuery]);

  const commands = useMemo(() => mergeCommands(meta?.commands ?? []), [meta?.commands]);

  const applyMention = (candidate: MentionCandidate) => {
    // The replacement starts where the match says, not at the last `@`: the query may contain
    // `@` itself (`@a@b`), which the last-`@` search would split in half.
    if (!mentionMatch) return;
    const applied = replaceMention(text, cursor, mentionMatch);
    setText(applied.text);
    setCursor(applied.cursor);
    setAttachments((previous) => [
      ...previous,
      candidate.kind === 'plugin'
        ? { kind: 'plugin', id: newAttachmentId(), label: candidate.label, pluginId: candidate.value }
        : {
            kind: 'file',
            id: newAttachmentId(),
            path: candidate.value,
            label: candidate.detail ?? candidate.label,
          },
    ]);
    textarea.current?.focus();
  };

  const applyCommand = (command: CommandView) => {
    setText(`/${command.name} `);
    setCursor(command.name.length + 2);
    setMenuDismissed(true);
    textarea.current?.focus();
  };

  const menu: readonly MenuEntry[] = useMemo(() => {
    if (slashQuery !== undefined) {
      return rankByQuery(commands, slashQuery, (command) => command.name)
        .slice(0, 40)
        .map((command) => ({
          key: command.name,
          label: `/${command.name}${command.hint ? ` ${command.hint}` : ''}`,
          detail: command.description,
          icon: command.source === 'skill' ? 'wand' : 'symbol-event',
          query: slashQuery,
          apply: () => applyCommand(command),
        }));
    }
    if (mentionQuery !== undefined) {
      return mentions.map((candidate) => ({
        key: `${candidate.kind}:${candidate.value}`,
        label: candidate.label,
        ...(candidate.detail ? { detail: candidate.detail } : {}),
        icon: candidate.kind === 'plugin' ? 'extensions' : 'file',
        query: mentionQuery,
        apply: () => applyMention(candidate),
      }));
    }
    return [];
  }, [slashQuery, mentionQuery, commands, mentions, text, cursor]);

  const menuOpen = menu.length > 0;
  // A slash command that matches nothing says so; the keys still go to the text (it may be a path).
  const noCommand = slashQuery !== undefined && slashQuery !== '' && menu.length === 0;
  const selected = Math.min(menuIndex, menu.length - 1);

  // The arrow keys can move the selection below the visible part of the list.
  useEffect(() => {
    menuList.current?.querySelector('.selected')?.scrollIntoView({ block: 'nearest' });
  }, [selected, menu]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (menuOpen) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setMenuIndex((selected + 1) % menu.length);
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setMenuIndex((selected - 1 + menu.length) % menu.length);
        return;
      }
      if (event.key === 'Tab' || (event.key === 'Enter' && !event.shiftKey)) {
        event.preventDefault();
        menu[selected]?.apply();
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        setMenuDismissed(true);
        return;
      }
    }
    if (event.key === 'Tab' && event.shiftKey) {
      event.preventDefault();
      post({ type: 'cycleMode' });
      return;
    }
    if (isPermissionCycleKey(event.key, event.altKey, IS_MAC)) {
      event.preventDefault();
      post({ type: 'cyclePermission' });
      return;
    }
    if (event.key === 'Escape' && busy) {
      event.preventDefault();
      post({ type: 'cancel' });
      return;
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      const modifier = event.ctrlKey || event.metaKey;
      const sends = preferences.sendShortcut === 'enter' || modifier;
      if (sends) {
        event.preventDefault();
        // With Enter as the send key, the modifier picks the other busy behaviour.
        send(text, preferences.sendShortcut === 'enter' && modifier);
      }
      return;
    }
    const element = event.target as HTMLTextAreaElement;
    if (event.key === 'ArrowUp' && element.selectionStart === 0 && history.current.length > 0) {
      if (text && historyIndex.current === null) return;
      event.preventDefault();
      const next = historyIndex.current === null ? 0 : Math.min(historyIndex.current + 1, history.current.length - 1);
      historyIndex.current = next;
      setText(history.current[next] ?? '');
      setMenuDismissed(true);
    } else if (event.key === 'ArrowDown' && historyIndex.current !== null) {
      event.preventDefault();
      const next = historyIndex.current - 1;
      historyIndex.current = next < 0 ? null : next;
      setText(next < 0 ? '' : (history.current[next] ?? ''));
    }
  };

  /**
   * Reads pasted or dropped image files and adds them as chips. While a read is in flight the
   * send is gated (see `pendingReadCount`): the chip must exist before the message goes out.
   */
  const readImages = (files: readonly File[]): void => {
    pendingReadCount.current += 1;
    setReadsInFlight(true);
    void Promise.all(files.map(readImage))
      .then((images) => {
        const valid = images.filter((image): image is ComposerAttachment => image !== undefined);
        setAttachments((previous) => [...previous, ...valid]);
      })
      .finally(() => {
        pendingReadCount.current -= 1;
        setReadsInFlight(pendingReadCount.current > 0);
      });
  };

  const onPaste = (event: ClipboardEvent) => {
    const files = [...(event.clipboardData?.files ?? [])].filter((file) => file.type.startsWith('image/'));
    if (files.length === 0) return;
    event.preventDefault();
    readImages(files);
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    const transfer = event.dataTransfer;
    if (!transfer) return;
    const uris = (transfer.getData('text/uri-list') || transfer.getData('application/vnd.code.uri-list'))
      .split(/\r?\n/u)
      .filter((line) => line && !line.startsWith('#'))
      .flatMap((uri) => uriToPath(uri) ?? []);
    if (uris.length > 0) {
      setAttachments((previous) => [
        ...previous,
        ...uris.map(
          (path): ComposerAttachment => ({ kind: 'file', id: newAttachmentId(), path, label: basename(path) }),
        ),
      ]);
      return;
    }
    const images = [...transfer.files].filter((file) => file.type.startsWith('image/'));
    if (images.length > 0) readImages(images);
  };

  const modelOption = meta?.config.find((option) => option.id === 'model');
  const effortOption = meta?.config.find((option) => option.id === 'thinkingEffort');
  const permissionOption = meta?.config.find((option) => option.id === 'permissionMode');
  const currentMode = meta?.pendingModeId ?? meta?.currentModeId;
  const usage = meta?.usage;
  const usagePercent = usage && usage.size > 0 ? Math.round((usage.used / usage.size) * 100) : undefined;
  const busyAction = preferences.enterWhileRunning === 'steer' ? 'steer' : 'queue';
  const modifier = IS_MAC ? 'Cmd' : 'Ctrl';
  // What the keys do right now, in the TUI's words: the one hint in the footer.
  const hint = composerHint({
    busy,
    hasDraft: text.trim().length > 0 || attachments.length > 0,
    enterWhileRunning: preferences.enterWhileRunning,
    sendShortcut: preferences.sendShortcut,
    modifier,
  });
  const placeholder = disabled
    ? 'Connect Alran Code above to start'
    : busy
      ? busyAction === 'steer'
        ? 'Type to steer the running task'
        : 'Type to queue for the next turn'
      : preferences.sendShortcut === 'ctrlEnter'
        ? `Ask Alran. @ for context, / for commands, ${modifier}+Enter to send`
        : 'Ask Alran. @ for context, / for commands';

  return (
    <div
      class="composer"
      onDrop={onDrop}
      onDragOver={(event) => event.preventDefault()}
      onDragEnter={() => {
        dragDepth.current += 1;
        setDragging(true);
      }}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setDragging(false);
      }}
    >
      {menuOpen ? (
        <div class="menu" role="listbox" aria-label={slashQuery !== undefined ? 'Commands' : 'Context'} ref={menuList}>
          {menu.map((entry, index) => (
            <button
              key={entry.key}
              class={`menu-item${index === selected ? ' selected' : ''}`}
              role="option"
              aria-selected={index === selected}
              onMouseDown={(event) => {
                event.preventDefault();
                entry.apply();
              }}
            >
              <Icon name={entry.icon} />
              <span class="menu-label">
                <Highlighted text={entry.label} query={entry.query} />
              </span>
              {entry.detail ? <span class="menu-detail">{entry.detail}</span> : null}
            </button>
          ))}
        </div>
      ) : noCommand ? (
        <div class="menu menu-empty" role="status">
          <Icon name="search" /> No command matches <code>/{slashQuery}</code>. Enter sends it to Alran as typed.
        </div>
      ) : null}
      <div class={`composer-box${dragging ? ' drag-over' : ''}`}>
        {dragging ? (
          <div class="drop-hint" aria-hidden="true">
            <Icon name="cloud-upload" /> Drop files or images to add them
          </div>
        ) : null}
        {attachments.length > 0 || (activeFile && includeActive) ? (
          <div class="chips">
            {activeFile && includeActive ? (
              <button class="chip chip-ghost" title="Current file is shared. Click to stop." onClick={() => setIncludeActive(false)}>
                <Icon name="eye" /> {basename(activeFile)}
              </button>
            ) : null}
            {attachments.map((attachment) => (
              <span class={`chip${attachment.kind === 'image' ? ' chip-image' : ''}`} key={attachment.id} title={attachment.label}>
                {attachment.kind === 'image' ? (
                  <img class="chip-thumb" alt="" src={`data:${attachment.mimeType};base64,${attachment.data}`} />
                ) : (
                  <Icon name={attachmentIcon(attachment)} />
                )}{' '}
                {attachment.label}
                <button
                  class="chip-remove"
                  title="Remove"
                  onClick={() => setAttachments((previous) => previous.filter((item) => item.id !== attachment.id))}
                >
                  <Icon name="close" />
                </button>
              </span>
            ))}
          </div>
        ) : null}
        <div class="composer-input-row">
          <span class="composer-prompt" aria-hidden="true">&gt;</span>
          <textarea
            ref={textarea}
            class="composer-input"
            rows={1}
            value={text}
            disabled={disabled}
            placeholder={placeholder}
            aria-label="Message Alran"
            onInput={(event) => {
              const element = event.target as HTMLTextAreaElement;
              setText(element.value);
              setCursor(element.selectionStart);
              setMenuDismissed(false);
              setMenuIndex(0);
              historyIndex.current = null;
            }}
            onKeyUp={(event) => setCursor((event.target as HTMLTextAreaElement).selectionStart)}
            onClick={(event) => setCursor((event.target as HTMLTextAreaElement).selectionStart)}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
          />
        </div>
        <div class="composer-footer">
          <button class="icon-button" title="Attach files or images" aria-label="Attach files or images" disabled={disabled} onClick={() => post({ type: 'pickAttachment' })}>
            <Icon name="add" />
          </button>
          {activeFile && !includeActive ? (
            <button class="icon-button" title="Share the current file" onClick={() => setIncludeActive(true)}>
              <Icon name="eye-closed" />
            </button>
          ) : null}
          {meta && meta.modes.length > 1 ? (
            <button
              class={`mode-toggle${currentMode === 'plan' ? ' active' : ''}`}
              title="Toggle Plan Mode (Shift+Tab)"
              onClick={() => post({ type: 'cycleMode' })}
            >
              <Icon name="checklist" /> Plan
              {meta.pendingModeId ? <span class="pending-dot" title="Applies to the next prompt" /> : null}
            </button>
          ) : null}
          {modelOption ? <ConfigSelect option={modelOption} icon="hubot" /> : null}
          {effortOption ? <ConfigSelect option={effortOption} icon="lightbulb" /> : null}
          {permissionOption ? <ConfigSelect option={permissionOption} icon="shield" /> : null}
          <span class="spacer" />
          {hint ? <span class="composer-hint">{hint}</span> : null}
          {meta?.outputRate ? (
            <span
              class={`rate-meter${meta.outputRate.live ? ' live' : ''}`}
              title={`${meta.outputRate.live ? 'Writing at' : 'Last answer was written at'} about ${formatTokensPerSecond(meta.outputRate.tokensPerSecond)} tokens per second (${meta.outputRate.estimated ? 'estimated from the text length' : 'as measured by Alran Code from the provider\'s token count'})`}
            >
              ⚡ {meta.outputRate.estimated ? '~' : ''}{formatTokensPerSecond(meta.outputRate.tokensPerSecond)} tok/s
            </span>
          ) : null}
          {usagePercent !== undefined && usage ? (
            usagePercent >= 80 ? (
              <button
                class={`context-meter high${usagePercent >= 95 ? ' full' : ''}`}
                style={{ '--usage': `${String(Math.min(100, usagePercent))}%` }}
                title={`${usage.used.toLocaleString()} / ${usage.size.toLocaleString()} context tokens. The conversation is nearly full: click to compact it.`}
                aria-label={`Context ${String(usagePercent)} percent full. Compact the conversation`}
                onClick={() => post({ type: 'command', command: 'alran.compact' })}
              >
                <span class="context-ring" aria-hidden="true" /> {usagePercent}%
              </button>
            ) : (
              <span
                class="context-meter"
                style={{ '--usage': `${String(Math.min(100, usagePercent))}%` }}
                title={`${usage.used.toLocaleString()} / ${usage.size.toLocaleString()} context tokens${usage.costUsd !== undefined ? ` · $${usage.costUsd.toFixed(4)}` : ''}`}
              >
                <span class="context-ring" aria-hidden="true" /> {usagePercent}%
              </span>
            )
          ) : null}
          {busy ? (
            <button class="icon-button stop" title="Stop (Esc)" aria-label="Stop" onClick={() => post({ type: 'cancel' })}>
              <Icon name="debug-stop" />
            </button>
          ) : null}
          <button
            class="icon-button send"
            title={busy ? `Send (${busyAction})` : 'Send'}
            aria-label="Send"
            disabled={disabled || readsInFlight || (!text.trim() && attachments.length === 0)}
            onClick={() => send(text, false)}
          >
            <Icon name="send" />
          </button>
        </div>
      </div>
    </div>
  );
}
