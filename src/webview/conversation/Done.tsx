/** After Alran's work: how much changed, the way to look at it, and a commit message on request. */
import type { ChangesView } from '../../shared/changesView';
import { t } from '../i18n';
import { openPage, post } from '../store';

export function Done({ view }: { readonly view: ChangesView }) {
  const { files } = view;
  if (files.length === 0) return null;
  const added = files.reduce((sum, file) => sum + (file.stat?.added ?? 0), 0);
  const removed = files.reduce((sum, file) => sum + (file.stat?.removed ?? 0), 0);
  return (
    <div class="a-done">
      <button class="a-link" onClick={() => openPage('changes')}>
        {t('done.review')}
      </button>
      <span class="a-done-total">
        {t(files.length === 1 ? 'changes.oneFile' : 'changes.files', { count: files.length })}{' '}
        <span class="a-stat-add">+{added}</span> <span class="a-stat-del">−{removed}</span>
      </span>
      <button
        class="a-link"
        onClick={() => post({ type: 'send', text: t('done.commitPrompt'), attachments: [], includeActiveFile: false })}
      >
        {t('done.commit')}
      </button>
    </div>
  );
}
