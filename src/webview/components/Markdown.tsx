import { memo } from 'preact/compat';
import { useEffect, useMemo, useRef } from 'preact/hooks';

import { FILE_REFERENCE, renderMarkdown } from '../markdown';
import { post } from '../store';

/**
 * The copy confirmation of the code blocks below: the icon flips to a check for a moment and
 * back, the way the message CopyButton does. The timers belong to this rendered markdown — a
 * streamed update rebuilds the HTML, and a confirmation left running would fire against nodes
 * that are no longer in the page.
 */
function useCopyConfirm(rendered: string): (button: HTMLElement) => void {
  const timers = useRef(new Set<number>());
  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of pending) clearTimeout(timer);
      pending.clear();
    };
  }, [rendered]);
  return (button: HTMLElement) => {
    const icon = button.querySelector('.codicon');
    if (!icon?.classList.contains('codicon-copy')) return;
    icon.classList.replace('codicon-copy', 'codicon-check');
    button.title = 'Copied';
    timers.current.add(
      window.setTimeout(() => {
        icon.classList.replace('codicon-check', 'codicon-copy');
        button.title = 'Copy';
      }, 1500),
    );
  };
}

function onContentClick(event: MouseEvent, confirm: (button: HTMLElement) => void): void {
  const target = event.target as HTMLElement;
  const button = target.closest<HTMLElement>('[data-code-action]');
  if (button) {
    const block = button.closest<HTMLElement>('.code-block');
    const code = block?.querySelector('code')?.textContent ?? '';
    const language = block?.dataset.language || undefined;
    const action = button.dataset.codeAction;
    if (action === 'copy') {
      post({ type: 'copy', text: code });
      confirm(button);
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

export const Markdown = memo(function Markdown({ text }: { readonly text: string }) {
  const html = useMemo(() => renderMarkdown(text), [text]);
  const confirmCopy = useCopyConfirm(html);
  return (
    <div
      class="markdown"
      onClick={(event) => onContentClick(event, confirmCopy)}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
});
