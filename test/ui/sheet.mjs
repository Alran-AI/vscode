/**
 * Puts screenshots side by side, to compare a result with its board or to review a set at once.
 *
 *   node test/ui/sheet.mjs out.png [--crop=x,y,w,h] [--cols=n] file.png[@label] ...
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { chromium } from 'playwright-core';

import { chromePath } from './chrome.mjs';

const args = process.argv.slice(2);
const out = args.shift();
const option = (name) => args.find((arg) => arg.startsWith(`--${name}=`))?.split('=')[1];
const crop = option('crop')?.split(',').map(Number);
const cols = Number(option('cols') ?? 5);
const items = args
  .filter((arg) => !arg.startsWith('--'))
  .map((arg) => {
    const [file, label] = arg.split('@');
    return { data: `data:image/png;base64,${readFileSync(file).toString('base64')}`, label: label ?? path.basename(file, '.png') };
  });

const figure = ({ data, label }) => {
  const image = crop
    ? `<div style="width:${String(crop[2])}px;height:${String(crop[3])}px;overflow:hidden"><img src="${data}" style="display:block;margin:-${String(crop[1])}px 0 0 -${String(crop[0])}px"></div>`
    : `<img src="${data}" style="display:block">`;
  return `<figure style="margin:0"><figcaption style="font:12px monospace;color:#fff;padding:4px 0">${label}</figcaption>${image}</figure>`;
};

const browser = await chromium.launch({ executablePath: chromePath() });
const page = await browser.newPage({ viewport: { width: 200, height: 100 } });
await page.setContent(
  `<body style="margin:0;background:#d0208a"><div id="sheet" style="display:grid;grid-template-columns:repeat(${String(cols)},max-content);gap:12px;padding:8px;width:max-content">${items.map(figure).join('')}</div></body>`,
);
await page.locator('#sheet').screenshot({ path: out });
await browser.close();
console.log(out);
