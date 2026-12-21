import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

/** The Chromium to drive: `ALRAN_UI_CHROME`, else the newest one Playwright has installed. */
export function chromePath() {
  if (process.env.ALRAN_UI_CHROME) return process.env.ALRAN_UI_CHROME;
  const cache = path.join(homedir(), '.cache', 'ms-playwright');
  const found = existsSync(cache)
    ? readdirSync(cache)
        .filter((name) => /^chromium-\d+$/u.test(name))
        .sort((left, right) => Number(right.split('-')[1]) - Number(left.split('-')[1]))
        .map((name) => path.join(cache, name, 'chrome-linux64', 'chrome'))
        .find((file) => existsSync(file))
    : undefined;
  if (!found) throw new Error('No Chromium found. Set ALRAN_UI_CHROME.');
  return found;
}
