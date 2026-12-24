/**
 * A headless Chromium that stays open between steps, so a walkthrough is a sequence of small scripts.
 *
 *   node test/ui/loop/browser.mjs          # keeps running; `drive.mjs` connects to it
 */
import { chromium } from 'playwright-core';

import { chromePath } from '../chrome.mjs';

const port = Number(process.env.ALRAN_UI_CDP_PORT ?? 18931);
const browser = await chromium.launch({
  executablePath: chromePath(),
  args: [`--remote-debugging-port=${String(port)}`, '--remote-debugging-address=127.0.0.1'],
});
process.on('SIGTERM', () => void browser.close().then(() => process.exit(0)));
process.on('SIGINT', () => void browser.close().then(() => process.exit(0)));
console.log(`chromium ready on 127.0.0.1:${String(port)}`);
