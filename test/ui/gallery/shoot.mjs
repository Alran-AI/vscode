/**
 * Screenshots of the built webview in a plain browser: every state in light, dark and high contrast
 * at side bar, wide side bar and editor-tab widths. Build first (`node esbuild.mjs`).
 *
 *   node test/ui/gallery/shoot.mjs [out directory] [--state=working] [--theme=dark] [--width=300] [--font=20]
 *
 * Fails when the page throws or when anything is wider than the view.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { chromium } from 'playwright-core';

import { chromePath } from '../chrome.mjs';
import { STATES } from './fixtures.mjs';
import { THEMES } from './themes.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const args = process.argv.slice(2);
const option = (name) => args.find((arg) => arg.startsWith(`--${name}=`))?.split('=')[1];
const out = path.resolve(args.find((arg) => !arg.startsWith('--')) ?? path.join(tmpdir(), 'alran-gallery'));
const states = option('state')?.split(',') ?? Object.keys(STATES);
const themes = option('theme')?.split(',') ?? Object.keys(THEMES);
const widths = option('width')?.split(',').map(Number) ?? [300, 420, 900];
/** A larger editor font, as people set it for their eyes. */
const font = option('font');

mkdirSync(out, { recursive: true });
const work = mkdtempSync(path.join(tmpdir(), 'alran-gallery-'));
const dist = pathToFileURL(path.join(root, 'dist', 'webview')).href;

function page(theme, surface) {
  const { bodyClass, vars } = THEMES[theme];
  const style = Object.entries(font ? { ...vars, '--vscode-font-size': `${font}px` } : vars).map(([name, value]) => `${name}: ${value};`).join(' ');
  const file = path.join(work, `${theme}-${surface}.html`);
  writeFileSync(
    file,
    `<!DOCTYPE html><html lang="en" style='${style}'><head><meta charset="UTF-8">
<link rel="stylesheet" href="${dist}/main.css"></head>
<body class="${bodyClass}" data-surface="${surface}"><div id="app"></div>
<script>window.acquireVsCodeApi = () => ({ postMessage() {}, getState() {}, setState() {} });</script>
<script src="${dist}/main.js"></script></body></html>`,
  );
  return pathToFileURL(file).href;
}

const browser = await chromium.launch({ executablePath: chromePath(), args: ['--allow-file-access-from-files'] });
const problems = [];
try {
  for (const theme of themes) {
    for (const width of widths) {
      for (const state of states) {
        const view = await browser.newPage({ viewport: { width, height: 760 }, reducedMotion: 'reduce' });
        const name = `${state}-${theme}-${String(width)}`;
        view.on('pageerror', (error) => problems.push(`${name}: ${error.message}`));
        await view.goto(page(theme, width >= 700 ? 'panel' : 'sidebar'));
        await view.evaluate((messages) => {
          for (const message of messages) window.dispatchEvent(new MessageEvent('message', { data: message }));
        }, STATES[state]);
        await view.waitForTimeout(150);
        // Anything sticking out of the view, other than inside something that scrolls on purpose.
        const wide = await view.evaluate(() =>
          [...document.querySelectorAll('#app *')]
            .filter((element) => {
              if (element.getBoundingClientRect().right <= window.innerWidth + 0.5) return false;
              for (let parent = element.parentElement; parent; parent = parent.parentElement) {
                if (/auto|scroll|hidden/u.test(getComputedStyle(parent).overflowX)) return false;
              }
              return true;
            })
            .slice(0, 3)
            .map((element) => `${element.tagName}.${element.getAttribute('class') ?? ''}`),
        );
        // The bars of the frame must never lose a control off their edge.
        const clipped = await view.evaluate(() =>
          [...document.querySelectorAll('.a-nav, .a-controls, .a-header')]
            .filter((bar) => [...bar.querySelectorAll('button, label')].some((control) => !control.closest('.a-tabs') && control.getBoundingClientRect().right > bar.getBoundingClientRect().right + 0.5))
            .map((bar) => bar.className),
        );
        if (wide.length > 0) problems.push(`${name}: wider than the view: ${wide.join(', ')}`);
        if (clipped.length > 0) problems.push(`${name}: controls cut off in ${clipped.join(', ')}`);
        await view.screenshot({ path: path.join(out, `${name}.png`) });
        await view.close();
      }
    }
  }
} finally {
  await browser.close();
  rmSync(work, { recursive: true, force: true });
}

console.log(`${String(themes.length * widths.length * states.length)} screenshots in ${out}`);
if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exitCode = 1;
}
