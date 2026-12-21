/**
 * Runs one step script against the open walkthrough window:
 *
 *   node test/ui/loop/drive.mjs step.mjs
 *
 * The step exports `default async ({ page, chat, shot, theme, command, loop }) => {}`.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { chromium } from 'playwright-core';

const base = process.env.ALRAN_UI_DIR ?? '/tmp/alran-ui';
const loop = JSON.parse(readFileSync(path.join(base, 'loop.json'), 'utf8'));
const shots = process.env.ALRAN_UI_SHOTS ?? path.join(base, 'shots');
mkdirSync(shots, { recursive: true });

const browser = await chromium.connectOverCDP(`http://127.0.0.1:${process.env.ALRAN_UI_CDP_PORT ?? '18931'}`);
const context = browser.contexts()[0] ?? (await browser.newContext());
let page = context.pages().find((candidate) => candidate.url().startsWith(loop.url.split('?')[0]));
if (!page) {
  page = await context.newPage();
  await page.goto(loop.url);
  await page.locator('.monaco-workbench').waitFor({ timeout: 60_000 });
}

const [width, height] = (process.env.ALRAN_UI_VIEWPORT ?? '1440x900').split('x').map(Number);
await page.setViewportSize({ width, height });

/** The chat webview's document (VS Code nests it two iframes deep). */
async function chat(timeout = 30_000) {
  const started = Date.now();
  for (;;) {
    for (const frame of page.frames()) {
      if (frame !== page.mainFrame() && (await frame.locator('#app > *').count().catch(() => 0)) > 0) return frame;
    }
    if (Date.now() - started > timeout) throw new Error('No chat webview found.');
    await page.waitForTimeout(100);
  }
}

async function shot(name, options = {}) {
  await page.waitForTimeout(options.wait ?? 400);
  const file = path.join(shots, `${name}.png`);
  if (options.clip === 'sidebar') await page.locator('.part.sidebar').first().screenshot({ path: file });
  else await page.screenshot({ path: file });
  console.log(file);
}

/** Switches the editor's theme; VS Code watches its settings file. */
async function theme(name) {
  const settings = JSON.parse(readFileSync(loop.settings, 'utf8'));
  writeFileSync(loop.settings, JSON.stringify({ ...settings, 'workbench.colorTheme': name }, null, 2));
  await page.waitForTimeout(1500);
}

/** Runs a command through the command palette. */
async function command(title) {
  await page.keyboard.press('F1');
  await page.locator('.quick-input-widget input').fill(`>${title}`);
  await page.waitForTimeout(400);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(600);
}

try {
  const step = await import(pathToFileURL(path.resolve(process.argv[2])).href);
  await step.default({ page, chat, shot, theme, command, loop });
} finally {
  // Disconnects only; the window stays for the next step.
  await browser.close();
}
