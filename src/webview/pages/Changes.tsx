/** What Alran changed in this session: look at it, keep it or undo it, by file or by block. */
import type { ChangedFileView, ChangesView } from '../../shared/changesView';
import { t } from '../i18n';
import { post, useOpen } from '../store';
import { Icon } from '../ui/icons';

const KINDS = {
  modified: ['M', 'changes.modified'],
  added: ['A', 'changes.added'],
  deleted: ['D', 'changes.deleted'],
} as const;

const change = (op: 'keep' | 'undo' | 'diff' | 'open' | 'keepAll' | 'undoAll', path?: string, block?: string) =>
  post({ type: 'change', op, ...(path ? { path } : {}), ...(block ? { block } : {}) });

function Stat({ added, removed }: { readonly added: number; readonly removed: number }) {
  return (
    <span class="a-stat">
      <span class="a-stat-add">+{added}</span> <span class="a-stat-del">−{removed}</span>
    </span>
  );
}

function File({ file, first }: { readonly file: ChangedFileView; readonly first: boolean }) {
  const [toggled, setToggled] = useOpen(`change:${file.path}`);
  // The first file starts open: there is something to read without a click.
  const open = first ? !toggled : toggled;
  const [letter, kind] = KINDS[file.kind];
  const separate = file.byBlock && file.blocks.length > 1;
  return (
    <li class="a-file">
      <button class="a-file-head" aria-expanded={open} title={file.path} onClick={() => setToggled(!toggled)}>
        <span class={`a-file-kind ${file.kind}`} title={t(kind)} aria-label={t(kind)}>
          {letter}
        </span>
        <span class="a-file-name">{file.name}</span>
        <span class="a-file-folder">{file.folder}</span>
        {file.stat ? <Stat {...file.stat} /> : null}
      </button>
      {open ? (
        <div class="a-file-body">
          {file.blocks.map((block) => (
            <div key={block.id} class="a-block">
              <pre class="a-diff">
                {block.lines.map((line, index) => (
                  <div key={index} class={`a-diff-line ${line.type}`}>
                    <span class="a-diff-sign">{line.type === 'add' ? '+' : line.type === 'remove' ? '−' : ' '}</span>
                    {line.text}
                  </div>
                ))}
              </pre>
              {separate ? (
                <div class="a-block-actions">
                  <button class="a-link" onClick={() => change('keep', file.path, block.id)}>
                    {t('changes.keepBlock')}
                  </button>
                  <button class="a-link" onClick={() => change('undo', file.path, block.id)}>
                    {t('changes.undoBlock')}
                  </button>
                </div>
              ) : null}
            </div>
          ))}
          {file.hidden > 0 ? <p class="a-muted">{t('changes.hidden', { count: file.hidden })}</p> : null}
          {file.canUndo ? null : <p class="a-muted">{t('changes.cannotUndo')}</p>}
          <div class="a-card-actions">
            <button class="a-button primary" onClick={() => change('keep', file.path)}>
              {t('changes.keep')}
            </button>
            {file.canUndo ? (
              <button class="a-button" onClick={() => change('undo', file.path)}>
                {t('changes.undo')}
              </button>
            ) : null}
            <button class="a-link" onClick={() => change('diff', file.path)}>
              {t('changes.openDiff')}
            </button>
          </div>
        </div>
      ) : null}
    </li>
  );
}

export function ChangesPage({ view }: { readonly view: ChangesView | undefined }) {
  if (!view) return <section class="a-page" aria-busy="true" aria-label={t('nav.changes')} />;
  const { files } = view;
  const added = files.reduce((sum, file) => sum + (file.stat?.added ?? 0), 0);
  const removed = files.reduce((sum, file) => sum + (file.stat?.removed ?? 0), 0);
  return (
    <section class="a-page" aria-label={t('nav.changes')}>
      <header class="a-page-head">
        <h2>{t('nav.changes')}</h2>
        {files.length > 0 ? <span class="a-count">{files.length}</span> : null}
        {view.branch ? (
          <span class="a-branch" title={view.branch}>
            <Icon name="branch" size={13} />
            <span>{view.branch}</span>
          </span>
        ) : null}
      </header>
      {files.length === 0 ? (
        <p class="a-page-empty">{t('changes.empty')}</p>
      ) : (
        <>
          <ul class="a-files">
            {files.map((file, index) => (
              <File key={file.path} file={file} first={index === 0} />
            ))}
          </ul>
          <footer class="a-page-foot">
            {view.turns.length > 0 ? (
              <button class="a-button" onClick={() => post({ type: 'command', command: 'alran.session.restoreTurn' })}>
                {t('changes.restoreTurn')}
              </button>
            ) : null}
            {files.some((file) => file.canUndo) ? (
              <button class="a-button" onClick={() => change('undoAll')}>
                {t('changes.undoAll')}
              </button>
            ) : null}
            <button class="a-button primary" onClick={() => change('keepAll')}>
              {t('changes.keepAll')}
            </button>
            <span class="a-page-total">
              {t(files.length === 1 ? 'changes.oneFile' : 'changes.files', { count: files.length })} · <Stat added={added} removed={removed} />
            </span>
          </footer>
        </>
      )}
    </section>
  );
}
