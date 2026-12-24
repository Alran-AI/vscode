/**
 * Clicks through the built extension in a real editor (code-server) with the real `alran` CLI, a
 * scripted model and a scripted Ottili account: start, task, permission, change, undo, reload and a
 * second session, then the same chat in an editor tab. Needs `code-server`, `bun` and a Chromium;
 * listens on 127.0.0.1 only. The CLI is `ALRAN_TEST_CLI`, else the installed `alran`.
 *
 *   node esbuild.mjs && node test/ui/walkthrough.mjs [screenshot directory]
 */
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright-core';

import { chromePath } from './chrome.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const base = mkdtempSync(path.join(tmpdir(), 'alran-walk-'));
const shots = path.resolve(process.argv[2] ?? path.join(tmpdir(), 'alran-walkthrough'));
const port = String(Number(process.env.AG_PORT ?? 18930));
mkdirSync(shots, { recursive: true });

const installedCli = () =>
  (process.env.PATH ?? '')
    .split(path.delimiter)
    .map((directory) => path.join(directory, 'alran'))
    .filter((candidate) => existsSync(candidate))
    .map((candidate) => realpathSync(candidate))[0];
const cli = process.env.ALRAN_TEST_CLI ?? installedCli();
const log = openSync(path.join(shots, 'server.log'), 'w');

// Its own process group, so the editor and the agent go down with it.
const server = spawn('bun', ['test/ui/loop/serve.ts'], {
  cwd: root,
  env: { ...process.env, ALRAN_UI_DIR: base, ALRAN_UI_PORT: port, ...(cli ? { ALRAN_TEST_CLI: cli } : {}) },
  stdio: ['ignore', log, log],
  detached: true,
});
let browser;

// Generous: on a loaded machine the editor alone takes most of a minute to start.
async function until(what, check, timeout = 90_000) {
  const started = Date.now();
  for (;;) {
    const value = await check().catch(() => undefined);
    if (value) return value;
    if (Date.now() - started > timeout) throw new Error(`Timed out waiting for ${what}.`);
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
}

let page;
/** The chat view's document, nested two frames deep in the editor. */
const chat = () =>
  until('the chat view', async () => {
    for (const frame of page.frames()) {
      if (frame !== page.mainFrame() && (await frame.locator('.a-app').count()) > 0) return frame;
    }
    return undefined;
  });
const seen = (frame, selector, what = selector, timeout) =>
  until(what, async () => (await frame.locator(selector).first().isVisible()) || undefined, timeout);

let step = 0;
async function shot(name) {
  step += 1;
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(shots, `${String(step).padStart(2, '0')}-${name}.png`) });
  console.log(`ok ${String(step)} ${name}`);
}

async function send(text) {
  const frame = await chat();
  await frame.locator('textarea.a-input').fill(text);
  await frame.locator('textarea.a-input').press('Enter');
}

try {
  const loopFile = path.join(base, 'loop.json');
  await until('the editor server', async () => existsSync(loopFile) || undefined, 120_000);
  const loop = JSON.parse(readFileSync(loopFile, 'utf8'));
  const file = path.join(loop.workspace, 'a.txt');

  browser = await chromium.launch({ executablePath: chromePath() });
  page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  await until('the port', async () => (await page.goto(loop.url)).ok() || undefined, 120_000);
  await page.locator('.monaco-workbench').waitFor({ timeout: 120_000 });
  const icon = page.locator('.activitybar a[aria-label^="Alran"]');
  await icon.waitFor({ timeout: 180_000 });
  await icon.click();

  await seen(await chat(), '.a-start .a-starter', 'the start screen', 180_000);
  await shot('start');

  await send('hello, what is in this project?');
  await seen(await chat(), '.a-assistant', 'an answer', 120_000);
  await shot('answer');

  // The CLI may start in a mode that asks for nothing: ask for permission, as the card is under test.
  await (await chat()).locator('select:has(option[value="bypassPermissions"])').selectOption('default');
  await page.waitForTimeout(1000);

  await send('DO_OUTSIDE please');
  await seen(await chat(), '.a-permission', 'the permission card', 120_000);
  await shot('permission');
  await (await chat()).locator('.a-permission .a-button.danger').first().click();
  await until('the answer to the rejection', async () =>
    (await (await chat()).locator('.a-assistant', { hasText: 'left the shared folder alone' }).count()) > 0 || undefined,
  );
  await shot('rejected');

  await send('DO_EDIT now');
  await until('the edit', async () => {
    if (readFileSync(file, 'utf8').includes('line TWO')) return true;
    const allow = (await chat()).locator('.a-permission .a-button.primary');
    if ((await allow.count()) > 0) await allow.first().click();
    return undefined;
  }, 120_000);
  await seen(await chat(), '.a-tool-line', 'the tool line');
  await shot('edited');

  let frame = await chat();
  await frame.locator('[data-page="changes"]').click();
  await seen(frame, '.a-file .a-diff-line.add', 'the diff of the changed file');
  await shot('changes');

  await frame.locator('[data-page="chat"]').click();
  await frame.locator('textarea.a-input').fill('half written text that must survive');
  await page.waitForTimeout(800);
  // The editor's own reload: it saves before it goes, unlike a reload of the browser tab.
  await page.locator('.activitybar').click({ position: { x: 4, y: 4 } });
  await page.keyboard.press('F1');
  await page.locator('.quick-input-widget input').fill('>Developer: Reload Window');
  await page.locator('.quick-input-list .monaco-list-row', { hasText: 'Reload Window' }).first().waitFor();
  await Promise.all([page.waitForEvent('load', { timeout: 120_000 }), page.keyboard.press('Enter')]);
  await page.locator('.monaco-workbench').waitFor({ timeout: 120_000 });
  frame = await chat();
  await seen(frame, '.a-assistant', 'the conversation after the reload', 120_000);
  await until('the draft after the reload', async () =>
    (await (await chat()).locator('textarea.a-input').inputValue()) === 'half written text that must survive' || undefined,
  );
  await shot('after-reload');

  // The list has to outlive the reload. The person edits the file afterwards; undo must leave that alone.
  appendFileSync(file, 'my own line\n');
  frame = await chat();
  await frame.locator('[data-page="changes"]').click();
  await seen(frame, '.a-file', 'the changed file after the reload');
  await frame.locator('.a-file', { hasText: 'a.txt' }).locator('.a-file-body .a-button:not(.primary)').click();
  await page.locator('.monaco-dialog-box').waitFor({ timeout: 15_000 });
  await shot('undo-question');
  await page.locator('.monaco-dialog-box .monaco-button', { hasText: 'Undo' }).click();
  // Wait for the finished text: a file is briefly empty while it is being written.
  await until('the undo', async () => readFileSync(file, 'utf8') === 'line one\nline two\nline three\nmy own line\n' || undefined);
  await seen(frame, '.a-page-empty', 'the empty list');
  await shot('undone');
  await frame.locator('[data-page="chat"]').click();

  // Another edit: the bar after the work, the marks in the editor, and back to before the message.
  const before = readFileSync(file, 'utf8');
  await frame.locator('textarea.a-input').fill('');
  await send('DO_EDIT now');
  await until('the second edit', async () => readFileSync(file, 'utf8').includes('line TWO') || undefined);
  await seen(await chat(), '.a-done', 'the bar after the work');
  await page.locator('.activitybar').click({ position: { x: 4, y: 4 } });
  await page.keyboard.press('Control+p');
  await page.locator('.quick-input-widget input').fill('a.txt');
  await page.locator('.quick-input-list .monaco-list-row', { hasText: 'a.txt' }).first().waitFor();
  await page.keyboard.press('Enter');
  await page.locator('.codelens-decoration', { hasText: 'Alran' }).first().waitFor({ timeout: 30_000 });
  await shot('editor-marks');
  await (await chat()).locator('.a-user').last().hover();
  await (await chat()).locator('.a-user').last().locator('button', { hasText: 'Undo file changes' }).click();
  await page.locator('.monaco-dialog-box').waitFor({ timeout: 15_000 });
  await shot('since-question');
  await page.locator('.monaco-dialog-box .monaco-button', { hasText: 'Undo' }).click();
  await until('the way back', async () => readFileSync(file, 'utf8') === before || undefined);
  await shot('since-undone');
  frame = await chat();

  frame = await chat();
  await frame.locator('textarea.a-input').fill('');
  await frame.locator('.a-header button[title="New chat"]').click();
  await until('a second tab', async () => (await (await chat()).locator('.a-tab').count()) === 2 || undefined);
  await seen(await chat(), '.a-start', 'the start screen of the new session');
  await shot('second-session');
  await (await chat()).locator('.a-tab:not(.active) .a-tab-label').first().click();
  await seen(await chat(), '.a-assistant', 'the first conversation again');
  await shot('back-to-first');

  // Every page shows its own content.
  for (const [name, selector] of [
    ['sessions', '.a-item-title'],
    ['capabilities', '.a-group-card'],
    ['account', '.a-page .a-item, .a-page-empty'],
    ['agents', '.a-page-empty'],
  ]) {
    frame = await chat();
    await frame.locator(`[data-page="${name}"]`).click();
    await seen(frame, selector, `the ${name} page`);
    await shot(name);
  }
  await (await chat()).locator('[data-page="chat"]').click();


  await page.locator('.activitybar').click({ position: { x: 4, y: 4 } });
  await page.keyboard.press('F1');
  await page.locator('.quick-input-widget input').fill('>Alran: Open Chat in Editor');
  await page.locator('.quick-input-list .monaco-list-row', { hasText: 'Open Chat in Editor' }).first().waitFor();
  await page.keyboard.press('Enter');
  const views = async () => {
    const found = [];
    for (const frame of page.frames()) {
      if (frame !== page.mainFrame() && (await frame.locator('.a-app').count()) > 0) found.push(frame);
    }
    return found;
  };
  await until('a second view with the conversation', async () => {
    const both = await views();
    if (both.length < 2) return undefined;
    const counts = await Promise.all(both.map((frame) => frame.locator('.a-assistant').count()));
    return counts.every((count) => count > 0 && count === counts[0]) || undefined;
  });
  const [one, other] = await views();
  await one.locator('textarea.a-input').fill('typed in one view');
  await until('the draft in the other view', async () =>
    (await other.locator('textarea.a-input').inputValue()) === 'typed in one view' || undefined,
  );
  await shot('editor-tab');

  console.log(`walkthrough passed, screenshots in ${shots}`);
} catch (error) {
  if (page) await page.screenshot({ path: path.join(shots, 'failure.png') }).catch(() => {});
  console.error(error instanceof Error ? error.message : error);
  console.error(`screenshot of the failure in ${shots}`);
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (server.pid) {
    try {
      process.kill(-server.pid, 'SIGTERM');
    } catch {
      // Already gone.
    }
  }
  await new Promise((resolve) => setTimeout(resolve, 2000));
  rmSync(base, { recursive: true, force: true });
}
