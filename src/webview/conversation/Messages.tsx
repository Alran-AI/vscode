import { useEffect, useState } from 'preact/hooks';

import type { ThoughtItem, UserItem } from '../../shared/types';
import { Markdown } from '../components/Markdown';
import { t } from '../i18n';
import { composerEvents, post, useOpen } from '../store';
import { Icon } from '../ui/icons';

/** A copy button that shows a check for a moment, so the click is answered where it happened. */
export function CopyButton({ text, label }: { readonly text: string; readonly label: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  const title = copied ? t('message.copied') : label;
  return (
    <button
      class="a-iconbutton small"
      title={title}
      aria-label={title}
      onClick={() => {
        post({ type: 'copy', text });
        setCopied(true);
      }}
    >
      <Icon name={copied ? 'check' : 'copy'} size={13} />
    </button>
  );
}

/** A pasted log or stack trace is shown folded. */
function isLong(text: string): boolean {
  return text.length > 700 || text.split('\n').length > 10;
}

function UserText({ id, text }: { readonly id: string; readonly text: string }) {
  const [expanded, setExpanded] = useOpen(`text:${id}`);
  const long = isLong(text);
  return (
    <>
      <div class={`a-user-text${long && !expanded ? ' clamped' : ''}`}>{text}</div>
      {long ? (
        <button class="a-link" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
          {t(expanded ? 'message.less' : 'message.more')}
        </button>
      ) : null}
    </>
  );
}

export function UserMessage({ item, turn }: { readonly item: UserItem; readonly turn?: string }) {
  const text = item.content.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n');
  return (
    <div class="a-message a-user">
      {item.steered ? <div class="a-tag">{t('message.steered')}</div> : null}
      {item.content.map((part, index) => {
        if (part.type === 'text') return <UserText key={index} id={`${item.id}:${String(index)}`} text={part.text} />;
        if (part.type === 'image') {
          return <img key={index} class="a-image" alt={t('composer.pastedImage')} src={`data:${part.mimeType};base64,${part.data}`} />;
        }
        return (
          <span key={index} class="a-ref" title={part.uri}>
            <Icon name="file" size={12} /> {part.name}
          </span>
        );
      })}
      {text ? (
        <div class="a-message-actions">
          <CopyButton text={text} label={t('message.copy')} />
          <button class="a-iconbutton small" title={t('message.editAgain')} aria-label={t('message.editAgain')} onClick={() => composerEvents.setDraft?.(text)}>
            <Icon name="pencil" size={13} />
          </button>
          {turn ? (
            <button class="a-link" onClick={() => post({ type: 'change', op: 'restore', turn })}>
              {t('message.undoSince')}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function AssistantMessage({ text, streaming, plain }: { readonly text: string; readonly streaming: boolean; readonly plain: boolean }) {
  return (
    <div class="a-message a-assistant">
      {plain ? <pre class="a-pre">{text}</pre> : <Markdown text={text} streaming={streaming} />}
      {streaming ? (
        <span class="a-caret" />
      ) : (
        <div class="a-message-actions">
          <CopyButton text={text} label={t('message.copyMarkdown')} />
        </div>
      )}
    </div>
  );
}

export function Thought({ item }: { readonly item: ThoughtItem }) {
  const [open, setOpen] = useOpen(item.id);
  return (
    <div class="a-thought">
      <button class="a-thought-line" onClick={() => setOpen(!open)} aria-expanded={open}>
        <Icon name={open ? 'chevron-down' : 'chevron-right'} size={12} />
        {t(item.streaming ? 'message.thinking' : 'message.thought')}
      </button>
      {open ? <div class="a-thought-text">{item.text}</div> : null}
    </div>
  );
}
