import { useEffect, useMemo, useRef, useState } from 'preact/hooks';

import { busyPlaceholderKey, composerHint } from '../../shared/composer';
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
import { composerEvents, currentPage, draftKey, flushComposerQueue, openPage, post, readDraft, saveDraft } from '../store';
import { t } from '../i18n';
import { Icon, type IconName } from '../ui/icons';

interface MenuEntry {
  readonly key: string;
  readonly label: string;
  readonly detail?: string;
  readonly icon: IconName;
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
      <mark>{parts[1]}</mark>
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

function attachmentIcon(attachment: ComposerAttachment): IconName {
  switch (attachment.kind) {
    case 'file':
      return 'file';
    case 'selection':
    case 'text':
      return 'file-lines';
    case 'image':
      return 'image';
    case 'plugin':
      return 'plug';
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

const MENTION_ICONS = {
  file: 'file',
  plugin: 'plug',
  folder: 'book',
  symbol: 'split',
  problems: 'info',
  terminal: 'terminal',
} as const;

/** A paste longer than this becomes a chip, so that the message stays readable. */
const PASTE_CHARS = 2000;
const PASTE_LINES = 30;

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
              label: file.name || t('composer.pastedImage'),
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

/** A choice shown as its value; `compact` ones keep only the icon in a narrow side bar. */
function Picker({ option, icon, compact }: { readonly option: ConfigOptionView; readonly icon: IconName; readonly compact?: boolean }) {
  const current = option.options.find((choice) => choice.value === option.currentValue)?.name ?? option.currentValue;
  return (
    <label class={`a-pick${compact ? ' compact' : ''}`} title={`${option.name}: ${current}${option.description ? ` · ${option.description}` : ''}`}>
      <Icon name={icon} />
      <span class="a-pick-label" aria-hidden="true">{current}</span>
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
    const trimmed = value.trim();
    if (!trimmed && attachments.length === 0) return;
    // Sending from another page shows the conversation it goes to.
    if (currentPage() !== 'chat') openPage('chat');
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
    composerEvents.replaceDraft = (changed, draft) => {
      if (changed !== key) return;
      setText(draft.text);
      setCursor(draft.text.length);
      setAttachments([...draft.attachments]);
      if (draft.includeActive !== undefined) setIncludeActive(draft.includeActive);
      setMenuDismissed(true);
    };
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
  const mentionMatch = !menuDismissed ? /(?:^|\s)@([^\s]*)$/u.exec(before) : null;
  const mentionQuery = mentionMatch?.[1];

  useEffect(() => {
    if (mentionQuery === undefined) return;
    mentionRequest.current += 1;
    post({ type: 'mentionQuery', requestId: mentionRequest.current, query: mentionQuery });
  }, [mentionQuery]);

  const commands = useMemo(() => mergeCommands(meta?.commands ?? []), [meta?.commands]);

  const applyMention = (candidate: MentionCandidate) => {
    const start = before.lastIndexOf('@');
    const next = `${text.slice(0, start)}${text.slice(cursor)}`;
    setText(next);
    setCursor(start);
    textarea.current?.focus();
    const { kind } = candidate;
    if (kind === 'symbol' || kind === 'problems' || kind === 'terminal') {
      post({ type: 'attachMention', kind, value: candidate.value });
      return;
    }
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
          icon: command.source === 'skill' ? ('wand' as const) : ('terminal' as const),
          query: slashQuery,
          apply: () => applyCommand(command),
        }));
    }
    if (mentionQuery !== undefined) {
      return mentions.map((candidate) => ({
        key: `${candidate.kind}:${candidate.value}`,
        label: candidate.label,
        ...(candidate.detail ? { detail: candidate.detail } : {}),
        icon: MENTION_ICONS[candidate.kind],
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
    // Enter that confirms an input method's candidate is not a send.
    if (event.isComposing) return;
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
    if (event.key.toLowerCase() === 'm' && event.altKey) {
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

  const onPaste = (event: ClipboardEvent) => {
    const files = [...(event.clipboardData?.files ?? [])].filter((file) => file.type.startsWith('image/'));
    if (files.length === 0) {
      const pasted = event.clipboardData?.getData('text/plain') ?? '';
      const lines = pasted.split('\n').length;
      if (pasted.length <= PASTE_CHARS && lines <= PASTE_LINES) return;
      event.preventDefault();
      setAttachments((previous) => [
        ...previous,
        { kind: 'text', id: newAttachmentId(), label: t('composer.pastedText', { lines }), text: pasted },
      ]);
      return;
    }
    event.preventDefault();
    void Promise.all(files.map(readImage)).then((images) => {
      const valid = images.filter((image): image is ComposerAttachment => image !== undefined);
      setAttachments((previous) => [...previous, ...valid]);
    });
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
    void Promise.all(images.map(readImage)).then((read) => {
      const valid = read.filter((image): image is ComposerAttachment => image !== undefined);
      setAttachments((previous) => [...previous, ...valid]);
    });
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
  const busyHint = busy
    ? busyPlaceholderKey({
        enterWhileRunning: preferences.enterWhileRunning,
        sendShortcut: preferences.sendShortcut,
        modifier,
      })
    : undefined;
  const placeholder = disabled
    ? t('composer.connect')
    : busy
      ? t(busyHint!.textKey, busyHint!.values)
      : currentPage() === 'changes'
        ? t('composer.askChanges')
        : preferences.sendShortcut === 'ctrlEnter'
          ? t('composer.askShortcut', { key: `${modifier}+Enter` })
          : t('composer.ask');
  const sendLabel = busy ? t(busyAction === 'steer' ? 'composer.sendSteer' : 'composer.sendQueue') : t('composer.send');
  const contextTitle = usage
    ? t('composer.context', { used: usage.used.toLocaleString(), size: usage.size.toLocaleString() })
    : '';

  return (
    <div
      class={`a-composer${busy ? ' busy' : ''}`}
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
        <div class="a-suggest" role="listbox" aria-label={t(slashQuery !== undefined ? 'composer.commands' : 'composer.contextMenu')} ref={menuList}>
          {menu.map((entry, index) => (
            <button
              key={entry.key}
              class={`a-suggest-item${index === selected ? ' selected' : ''}`}
              role="option"
              aria-selected={index === selected}
              onMouseDown={(event) => {
                event.preventDefault();
                entry.apply();
              }}
            >
              <Icon name={entry.icon} />
              <span class="a-suggest-label">
                <Highlighted text={entry.label} query={entry.query} />
              </span>
              {entry.detail ? <span class="a-suggest-detail">{entry.detail}</span> : null}
            </button>
          ))}
        </div>
      ) : noCommand ? (
        <div class="a-suggest a-suggest-empty" role="status">
          {t('composer.noCommand', { command: `/${slashQuery}` })}
        </div>
      ) : null}
      <div class={`a-box${dragging ? ' drag-over' : ''}`}>
        {dragging ? (
          <div class="a-drop" aria-hidden="true">
            <Icon name="upload" /> {t('composer.drop')}
          </div>
        ) : null}
        {attachments.length > 0 || (activeFile && includeActive) ? (
          <div class="a-chips">
            {activeFile && includeActive ? (
              <button class="a-chip" title={t('composer.stopSharing', { file: basename(activeFile) })} onClick={() => setIncludeActive(false)}>
                <Icon name="eye" /> <span class="a-chip-label">{basename(activeFile)}</span>
              </button>
            ) : null}
            {attachments.map((attachment) => (
              <span class="a-chip" key={attachment.id} title={attachment.label}>
                {attachment.kind === 'image' ? (
                  <img alt="" src={`data:${attachment.mimeType};base64,${attachment.data}`} />
                ) : (
                  <Icon name={attachmentIcon(attachment)} />
                )}
                <span class="a-chip-label">{attachment.label}</span>
                <button
                  class="a-chip-remove"
                  title={t('composer.remove', { name: attachment.label })}
                  aria-label={t('composer.remove', { name: attachment.label })}
                  onClick={() => setAttachments((previous) => previous.filter((item) => item.id !== attachment.id))}
                >
                  <Icon name="close" size={11} />
                </button>
              </span>
            ))}
          </div>
        ) : null}
        <textarea
          ref={textarea}
          class="a-input"
          rows={1}
          value={text}
          disabled={disabled}
          placeholder={placeholder}
          aria-label={t('composer.label')}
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
        <div class="a-controls">
          <div class="a-pickers">
            <button class="a-pick" title={t('composer.attach')} aria-label={t('composer.attach')} disabled={disabled} onClick={() => post({ type: 'pickAttachment' })}>
              <Icon name="plus" />
            </button>
            {activeFile && !includeActive ? (
              <button class="a-pick" title={t('composer.share')} aria-label={t('composer.share')} onClick={() => setIncludeActive(true)}>
                <Icon name="eye" />
              </button>
            ) : null}
            {meta && meta.modes.length > 1 ? (
              <button
                class={`a-pick compact${currentMode === 'plan' ? ' active' : ''}`}
                title={t('composer.planHint')}
                aria-pressed={currentMode === 'plan'}
                onClick={() => post({ type: 'cycleMode' })}
              >
                <Icon name="plan" /> <span class="a-pick-label">{t('composer.plan')}</span>
                {meta.pendingModeId ? <span class="a-pending" title={t('composer.planPending')} /> : null}
              </button>
            ) : null}
            {modelOption ? <Picker option={modelOption} icon="model" /> : null}
            {effortOption ? <Picker option={effortOption} icon="effort" compact /> : null}
            {permissionOption ? <Picker option={permissionOption} icon="shield" compact /> : null}
          </div>
          {meta?.outputRate ? (
            <span
              class="a-meter a-rate"
              title={t(meta.outputRate.estimated ? 'composer.rateEstimated' : 'composer.rateMeasured', { rate: formatTokensPerSecond(meta.outputRate.tokensPerSecond) })}
            >
              {meta.outputRate.estimated ? '~' : ''}{formatTokensPerSecond(meta.outputRate.tokensPerSecond)} tok/s
            </span>
          ) : null}
          {usagePercent !== undefined && usage ? (
            usagePercent >= 80 ? (
              <button
                class={`a-meter high${usagePercent >= 95 ? ' full' : ''}`}
                title={`${contextTitle} ${t('composer.compact')}`}
                aria-label={`${contextTitle} ${t('composer.compact')}`}
                onClick={() => post({ type: 'command', command: 'alran.compact' })}
              >
                {usagePercent}%
              </button>
            ) : (
              <span class="a-meter" title={`${contextTitle}${usage.costUsd !== undefined ? ` · $${usage.costUsd.toFixed(4)}` : ''}`}>
                {usagePercent}%
              </span>
            )
          ) : null}
          {busy ? (
            <button class="a-stop" title={t('composer.stopHint')} aria-label={t('composer.stop')} onClick={() => post({ type: 'cancel' })}>
              <Icon name="stop" size={15} />
            </button>
          ) : null}
          <button
            class="a-send"
            title={hint ? `${sendLabel} · ${hint}` : sendLabel}
            aria-label={sendLabel}
            disabled={disabled || (!text.trim() && attachments.length === 0)}
            onClick={() => send(text, false)}
          >
            <Icon name="send" size={15} />
          </button>
        </div>
      </div>
    </div>
  );
}
