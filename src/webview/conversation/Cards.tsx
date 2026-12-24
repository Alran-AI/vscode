/** What asks for a decision or reports a problem: permission, question, plan, failure, notice. */
import { useState } from 'preact/hooks';

import type { FailureAction, FailureView } from '../../shared/errors';
import type { TextKey } from '../../shared/i18n';
import { describeTool, isRecord, decisionOf } from '../../shared/model';
import type { NoticeItem, PermissionItem, PermissionOption, PlanItem, QuestionField, QuestionItem } from '../../shared/types';
import { TextDiffView } from '../components/Diff';
import { Markdown } from '../components/Markdown';
import { germanFailure } from '../../shared/errorsDe';
import { t } from '../i18n';
import { currentPreferences, post } from '../store';
import { Icon, type IconName } from '../ui/icons';
import { Marker } from '../ui/Marker';

const MAX_PREVIEW = 4_000;

/** Everything the call would do, not only its first line. */
function PermissionPreview({ item }: { readonly item: PermissionItem }) {
  if (!isRecord(item.input)) return null;
  const { command, old_string: oldText, new_string: newText, content } = item.input;
  if (typeof command === 'string') return <pre class="a-pre a-command">{command}</pre>;
  if (typeof oldText === 'string' && typeof newText === 'string') return <TextDiffView before={oldText} after={newText} />;
  if (typeof content === 'string') {
    return <pre class="a-pre a-command">{content.length > MAX_PREVIEW ? `${content.slice(0, MAX_PREVIEW)}…` : content}</pre>;
  }
  return <pre class="a-pre a-command">{JSON.stringify(item.input, null, 2)}</pre>;
}

export function permissionTitle(item: PermissionItem): string {
  if (item.toolKind === 'execute') return t('permission.command');
  if (item.toolKind === 'edit') return t('permission.edit');
  return describeTool({ name: item.toolName ?? item.title, title: item.title, input: item.input, locations: item.locations });
}

function optionLabel(option: PermissionOption): string {
  if (option.kind === 'allow_once') return t('permission.allowOnce');
  if (option.kind === 'allow_always') return t('permission.allowAlways');
  if (option.kind === 'reject_once') return t('permission.reject');
  // Anything the engine names in its own way keeps its name.
  return option.name;
}

function optionClass(kind: string): string {
  if (kind === 'allow_once') return 'a-button primary';
  return kind.startsWith('allow') ? 'a-button' : 'a-button danger';
}

/** The recorded outcome in the display language. */
function decisionText(item: Parameters<typeof decisionOf>[0]): string {
  const decision = decisionOf(item);
  return decision ? t(`decision.${decision}`) : (item.resolution ?? '');
}

export function PermissionCard({ item }: { readonly item: PermissionItem }) {
  const [showPreview, setShowPreview] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const pending = !item.resolution;
  const reject = item.options.find((option) => option.kind === 'reject_once');
  const answer = (optionId: string) => post({ type: 'permission', id: item.id, optionId });
  // The note reaches Alran as a message into the running turn, after the refusal.
  const rejectWithNote = () => {
    if (!reject) return;
    answer(reject.id);
    const text = note?.trim();
    // Into the running turn, whatever Enter does while Alran works.
    const alternate = currentPreferences().enterWhileRunning !== 'steer';
    if (text) post({ type: 'send', text, attachments: [], includeActiveFile: false, ...(alternate ? { alternate } : {}) });
  };
  if (!pending) {
    return (
      <div class="a-decided">
        <button class="a-tool-line" onClick={() => setShowPreview(!showPreview)} aria-expanded={showPreview}>
          <Icon name="shield" />
          <span class="a-tool-target">{permissionTitle(item)}</span>
          <span class="a-tool-count">{decisionText(item)}</span>
        </button>
        {showPreview ? <PermissionPreview item={item} /> : null}
      </div>
    );
  }
  return (
    <div class="a-card a-permission" role="alertdialog" aria-label={`${t('permission.waiting')} ${permissionTitle(item)}`}>
      <div class="a-card-title">
        <Icon name="shield" size={15} />
        <span>{permissionTitle(item)}</span>
      </div>
      {item.locations.map((path) => (
        <button key={path} class="a-link a-path" onClick={() => post({ type: 'openFile', path })}>
          {path}
        </button>
      ))}
      <PermissionPreview item={item} />
      <div class="a-card-actions">
        {item.options.map((option) => (
          <button key={option.id} class={optionClass(option.kind)} onClick={() => answer(option.id)}>
            {optionLabel(option)}
          </button>
        ))}
        {item.toolKind === 'edit' ? (
          <button class="a-link" onClick={() => post({ type: 'previewPermissionDiff', id: item.id })}>
            {t('tool.openDiff')}
          </button>
        ) : null}
        {reject && note === null ? (
          <button class="a-link" onClick={() => setNote('')}>
            {t('permission.addNote')}
          </button>
        ) : null}
      </div>
      {note !== null ? (
        <div class="a-note">
          <input
            class="a-text"
            autoFocus
            value={note}
            placeholder={t('permission.notePlaceholder')}
            aria-label={t('permission.notePlaceholder')}
            onInput={(event) => setNote((event.target as HTMLInputElement).value)}
            onKeyDown={(event) => {
              if (event.isComposing) return;
              if (event.key === 'Enter') rejectWithNote();
              else if (event.key === 'Escape') {
                event.stopPropagation();
                setNote(null);
              }
            }}
          />
          <button class="a-button danger" onClick={rejectWithNote}>
            {t('permission.reject')}
          </button>
        </div>
      ) : null}
    </div>
  );
}

function QuestionFieldView({
  scope,
  field,
  values,
  onChange,
}: {
  /** Field names repeat between questions; radio groups must not. */
  readonly scope: string;
  readonly field: QuestionField;
  readonly values: Record<string, string | string[]>;
  readonly onChange: (id: string, value: string | string[]) => void;
}) {
  const current = values[field.id];
  const selected = Array.isArray(current) ? current : current ? [current] : [];
  return (
    <fieldset class="a-field">
      <legend>
        {field.title}
        {field.required ? <span class="a-required"> *</span> : null}
      </legend>
      {field.description ? <div class="a-muted">{field.description}</div> : null}
      {field.type === 'text' ? (
        <textarea
          class="a-text"
          rows={2}
          aria-label={field.title}
          value={typeof current === 'string' ? current : ''}
          onInput={(event) => onChange(field.id, (event.target as HTMLTextAreaElement).value)}
        />
      ) : (
        field.options.map((option) => (
          <label key={option.value} class="a-option">
            <input
              type={field.type === 'multiple' ? 'checkbox' : 'radio'}
              name={`${scope}:${field.id}`}
              checked={selected.includes(option.value)}
              onChange={() => {
                if (field.type === 'multiple') {
                  onChange(
                    field.id,
                    selected.includes(option.value) ? selected.filter((value) => value !== option.value) : [...selected, option.value],
                  );
                } else {
                  onChange(field.id, option.value);
                  if (field.otherFieldId) onChange(field.otherFieldId, '');
                }
              }}
            />
            <span>
              {option.label}
              {option.description ? <span class="a-muted"> · {option.description}</span> : null}
            </span>
          </label>
        ))
      )}
      {field.otherFieldId ? (
        <input
          class="a-text"
          placeholder={t('question.other')}
          aria-label={t('question.other')}
          value={(values[field.otherFieldId] as string | undefined) ?? ''}
          onInput={(event) => {
            const text = (event.target as HTMLInputElement).value;
            onChange(field.otherFieldId ?? '', text);
            if (text && field.type === 'single') onChange(field.id, '');
          }}
        />
      ) : null}
    </fieldset>
  );
}

export function QuestionCard({ item }: { readonly item: QuestionItem }) {
  const [values, setValues] = useState<Record<string, string | string[]>>({});
  const set = (id: string, value: string | string[]) => setValues((previous) => ({ ...previous, [id]: value }));
  const hasAnswer = (field: QuestionField) => {
    const value = values[field.id];
    const other = field.otherFieldId ? values[field.otherFieldId] : undefined;
    return (Array.isArray(value) ? value.length > 0 : !!value) || !!other;
  };
  const canSubmit = item.fields.every((field) => !field.required || hasAnswer(field));
  const submit = () => {
    const content = Object.fromEntries(
      Object.entries(values).filter(([, value]) => (Array.isArray(value) ? value.length > 0 : value !== '')),
    );
    post({ type: 'question', id: item.id, action: 'accept', content });
  };
  if (item.resolution) {
    return (
      <div class="a-decided">
        <div class="a-tool-line">
          <Icon name="info" />
          <span class="a-tool-target">{item.message}</span>
          <span class="a-tool-count">{decisionText(item)}</span>
        </div>
      </div>
    );
  }
  return (
    <div class="a-card a-question" role="group" aria-label={item.message}>
      <div class="a-card-title">
        <Marker tone="attention" size={8} />
        <span>{item.message}</span>
      </div>
      {item.fields.map((field) => (
        <QuestionFieldView key={field.id} scope={item.id} field={field} values={values} onChange={set} />
      ))}
      <div class="a-card-actions">
        <button class="a-button primary" disabled={!canSubmit} onClick={submit}>
          {t('question.answer')}
        </button>
        <button class="a-button" onClick={() => post({ type: 'question', id: item.id, action: 'decline' })}>
          {t('question.skip')}
        </button>
      </div>
    </div>
  );
}

export function PlanCard({ item }: { readonly item: PlanItem }) {
  if (item.removed) return null;
  return (
    <div class="a-card">
      <div class="a-card-title">
        <Icon name="plan" size={15} />
        <span>{t('plan.title')}</span>
        <button class="a-link a-end" onClick={() => post({ type: 'openPlan', id: item.id })}>
          {t('plan.open')}
        </button>
      </div>
      {item.markdown ? <Markdown text={item.markdown} /> : null}
      {item.entries ? (
        <ul class="a-plan">
          {item.entries.map((entry, index) => (
            <li key={index}>
              <Marker
                tone={entry.status === 'completed' ? 'done' : entry.status === 'in_progress' ? 'working' : 'idle'}
                label={t(entry.status === 'completed' ? 'status.done' : entry.status === 'in_progress' ? 'status.working' : 'plan.open_')}
                size={8}
              />
              <span>{entry.content}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

const ACTIONS: Readonly<Record<FailureAction, readonly [TextKey, IconName]>> = {
  retry: ['failure.retry', 'refresh'],
  'sign-in': ['failure.signIn', 'account'],
  'add-credits': ['failure.addCredit', 'card'],
  'add-provider-key': ['failure.addKey', 'key'],
  'show-usage': ['failure.usage', 'gauge'],
  'switch-model': ['failure.switchModel', 'model'],
  'use-werk': ['failure.useWerk', 'sparkle'],
  'provider-settings': ['failure.providerSettings', 'plug'],
  compact: ['failure.compact', 'split'],
  'new-session': ['failure.newSession', 'plus'],
  'show-logs': ['failure.logs', 'file-lines'],
};

function FailureCard({ item, failure }: { readonly item: NoticeItem; readonly failure: FailureView }) {
  const [showRaw, setShowRaw] = useState(false);
  const { title, detail } = document.documentElement.lang.startsWith('de') ? germanFailure(failure) : failure;
  return (
    <div class="a-card a-failure" role="alert">
      <div class="a-card-title">
        <Marker tone="failed" size={8} label={t('status.failed')} />
        <span>{title}</span>
      </div>
      {detail ? <div class="a-muted">{detail}</div> : null}
      {failure.actions.length > 0 ? (
        <div class="a-card-actions">
          {failure.actions.map((action, index) => {
            const [label, icon] = ACTIONS[action];
            return (
              <button
                key={action}
                class={`a-button${index === 0 ? ' primary' : ''}`}
                onClick={() => (action === 'sign-in' ? post({ type: 'signIn' }) : post({ type: 'failureAction', action }))}
              >
                <Icon name={icon} /> {t(label)}
              </button>
            );
          })}
        </div>
      ) : null}
      {item.text && item.text !== failure.title ? (
        <>
          <button class="a-link a-start-link" onClick={() => setShowRaw(!showRaw)} aria-expanded={showRaw}>
            {t(showRaw ? 'failure.hideDetails' : 'failure.details')}
          </button>
          {showRaw ? (
            <>
              <pre class="a-pre a-command">{item.text}</pre>
              <button class="a-link a-start-link" onClick={() => post({ type: 'copy', text: item.text })}>
                {t('message.copy')}
              </button>
            </>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

export function Notice({ item }: { readonly item: NoticeItem }) {
  if (item.failure) return <FailureCard item={item} failure={item.failure} />;
  return (
    <div class="a-notice">
      <Marker tone={item.level === 'error' ? 'failed' : item.level === 'warning' ? 'attention' : 'idle'} size={8} />
      <span class="a-notice-text">{item.text}</span>
      {item.retryable ? (
        <button class="a-link" onClick={() => post({ type: 'retry' })}>
          {t('failure.retry')}
        </button>
      ) : null}
      {item.authRequired ? (
        <button class="a-link" onClick={() => post({ type: 'signIn' })}>
          {t('failure.signIn')}
        </button>
      ) : null}
    </div>
  );
}
