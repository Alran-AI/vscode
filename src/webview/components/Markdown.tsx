import { memo } from 'preact/compat';
import { useMemo } from 'preact/hooks';

import { FILE_REFERENCE, renderMarkdown } from '../markdown';
import { post } from '../store';
import { useStreamedText } from '../useStreamedText';

/** The copy button shows a check for a moment, where the eye already is, instead of a message in the status bar. */
function confirmCopy(button: HTMLElement): void {
  const icon = button.querySelector('.codicon');
  if (!icon?.classList.contains('codicon-copy')) return;
  icon.classList.replace('codicon-copy', 'codicon-check');
  button.title = 'Copied';
  window.setTimeout(() => {
    icon.classList.replace('codicon-check', 'codicon-copy');
    button.title = 'Copy';
  }, 1500);
}

function onContentClick(event: MouseEvent): void {
  const target = event.target as HTMLElement;
  const button = target.closest<HTMLElement>('[data-code-action]');
  if (button) {
    const block = button.closest<HTMLElement>('.code-block');
    const code = block?.querySelector('code')?.textContent ?? '';
    const language = block?.dataset.language || undefined;
    const action = button.dataset.codeAction;
    if (action === 'copy') {
      post({ type: 'copy', text: code });
      confirmCopy(button);
    }
    else if (action === 'insert') post({ type: 'insertAtCursor', text: code });
    else if (action === 'new-file') {
      post({ type: 'applyToNewFile', text: code, ...(language ? { language } : {}) });
    } else if (action === 'run') post({ type: 'runInTerminal', text: code.trimEnd() });
    return;
  }
  const file = target.closest<HTMLElement>('[data-file]')?.dataset.file;
  if (file && FILE_REFERENCE.test(file)) {
    const [path = '', line] = file.split(':');
    post({ type: 'openFile', path, ...(line ? { line: Number(line) } : {}) });
  }
}

export const Markdown = memo(function Markdown({
  text,
  streaming = false,
}: {
  readonly text: string;
  readonly streaming?: boolean;
}) {
  // During a turn the text grows every few dozen milliseconds; parsing and re-highlighting
  // the whole message at that rate is the dominant streaming cost, so intermediate states
  // are throttled and the final text is parsed once when the turn settles.
  const shown = useStreamedText(text, streaming);
  const html = useMemo(() => renderMarkdown(shown), [shown]);
  return <div class="markdown" onClick={onContentClick} dangerouslySetInnerHTML={{ __html: html }} />;
});
