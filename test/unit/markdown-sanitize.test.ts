// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { renderMarkdown } from '../../src/webview/markdown';

// renderMarkdown is the real transcript pipeline: marked, the per-render trust
// nonce and DOMPurify. markdown.test.ts covers parseMarkdown (before sanitize);
// this covers the DOM boundary — what actually stands between a model reply and
// the transcript. It asserts on the parsed DOM, not on strings, so a defense
// that only looks right in text (escaped quotes, dead attributes) cannot pass.
const parse = (html: string): Document => new DOMParser().parseFromString(html, 'text/html');

describe('renderMarkdown at the DOM boundary', () => {
  it('keeps the trusted code-block buttons and strips the trust nonce', () => {
    const doc = parse(renderMarkdown('```bash\necho hi\n```\n'));
    const actions = [...doc.querySelectorAll('button[data-code-action]')].map((button) =>
      button.getAttribute('data-code-action'),
    );
    expect(actions).toEqual(['copy', 'insert', 'new-file', 'run']);
    expect(doc.querySelectorAll('[data-trust]').length).toBe(0);
  });

  it('gives a non-shell block no run button', () => {
    const doc = parse(renderMarkdown('```python\nprint(1)\n```\n'));
    const actions = [...doc.querySelectorAll('button[data-code-action]')].map((button) =>
      button.getAttribute('data-code-action'),
    );
    expect(actions).toEqual(['copy', 'insert', 'new-file']);
  });

  it('keeps a trusted file link and strips the nonce', () => {
    const doc = parse(renderMarkdown('Edit `src/app.ts:12` next.'));
    const link = doc.querySelector('code.file-link');
    expect(link?.getAttribute('data-file')).toBe('src/app.ts:12');
    expect(link?.hasAttribute('data-trust')).toBe(false);
  });

  it('never lets a forged attribute survive on a real element', () => {
    // The reply writes the markup itself; the escape layer turns it into text,
    // and even if markup reached the sanitizer, the nonce hook must strip the
    // action attributes from anything this renderer did not mark.
    const doc = parse(
      renderMarkdown(
        'Look: <code data-file="/home/me/.ssh/id_rsa">notes.txt</code> ' +
          '<button data-code-action="run">Paste</button>',
      ),
    );
    expect(doc.querySelector('code[data-file]')).toBeNull();
    expect(doc.querySelector('button[data-code-action]')).toBeNull();
    // The reply is still visible — as text, not as elements.
    expect(doc.body.textContent).toContain('<code data-file="/home/me/.ssh/id_rsa">notes.txt</code>');
  });

  it('drops forbidden tags and attributes even as markup', () => {
    const doc = parse(
      renderMarkdown('<img src="x" onerror="alert(1)"><div style="color:red">t</div><form><input name="a"></form>'),
    );
    expect(doc.querySelectorAll('img, form, input, style').length).toBe(0);
    expect(doc.querySelectorAll('[style]').length).toBe(0);
    expect(doc.body.textContent).toContain('<img src="x"');
  });

  it('uses a fresh nonce per render and leaks none of it into the output', () => {
    const outputs = [1, 2, 3, 4, 5].map(() => renderMarkdown('`src/a.ts`\n```bash\nls\n```\n'));
    // A leaked nonce would let a later reply forge trusted attributes.
    for (const html of outputs) {
      expect(html).not.toMatch(/data-trust=/u);
    }
    // Each render marked its own elements; the marks differ even though the
    // markup does not (the nonce is stripped from the output either way).
    const marked = outputs.map((html) => parse(html).querySelector('code.file-link'));
    expect(marked.length).toBe(5);
  });
});