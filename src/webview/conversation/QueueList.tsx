/** Messages written while Alran works, waiting their turn: edit, send now or take back. */
import { useState } from 'preact/hooks';

import type { SessionMeta } from '../../shared/types';
import { t } from '../i18n';
import { post } from '../store';
import { Icon, type IconName } from '../ui/icons';

export function QueueList({ meta }: { readonly meta: SessionMeta }) {
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  if (meta.queue.length === 0) return null;
  const button = (icon: IconName, label: string, run: () => void) => (
    <button class="a-iconbutton" title={label} aria-label={label} onClick={run}>
      <Icon name={icon} />
    </button>
  );
  return (
    <section class="a-queue" aria-label={t('queue.title', { count: meta.queue.length })}>
      <div class="a-queue-title">
        <span>{t('queue.title', { count: meta.queue.length })}</span>
        <button class="a-link" onClick={() => post({ type: 'queue', operation: { op: 'clear' } })}>
          {t('queue.clear')}
        </button>
      </div>
      {meta.queue.map((item) => (
        <div key={item.id} class="a-queue-item">
          {editing?.id === item.id ? (
            <input
              class="a-text"
              aria-label={t('queue.edit')}
              value={editing.text}
              ref={(input) => input?.focus()}
              onInput={(event) => setEditing({ id: item.id, text: (event.target as HTMLInputElement).value })}
              onKeyDown={(event) => {
                if (event.isComposing) return;
                if (event.key === 'Enter') {
                  post({ type: 'queue', operation: { op: 'edit', id: item.id, text: editing.text } });
                  setEditing(null);
                } else if (event.key === 'Escape') setEditing(null);
              }}
            />
          ) : (
            <span class="a-queue-text" title={item.text}>
              {item.text}
            </span>
          )}
          {button('pencil', t('queue.edit'), () => setEditing({ id: item.id, text: item.text }))}
          {button('arrow-up', t('queue.sendNow'), () => post({ type: 'queue', operation: { op: 'steer', id: item.id } }))}
          {button('close', t('queue.remove'), () => post({ type: 'queue', operation: { op: 'delete', id: item.id } }))}
        </div>
      ))}
    </section>
  );
}
