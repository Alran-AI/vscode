import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '..', '..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');

const README = read('README.md');
const manifest = JSON.parse(read('package.json')) as {
  contributes: {
    keybindings: Array<{ command: string; key: string; mac?: string; win?: string }>;
  };
};
const keybindings = manifest.contributes.keybindings;

/** `Ctrl+Alt+A` -> `ctrl+alt+a`. VS Code keybindings are lowercase, `+` separated. */
function normalize(key: string): string {
  return key.toLowerCase().replace(/\s+/gu, '');
}

function platformKey(
  entry: { key: string; mac?: string; win?: string },
  platform: 'mac' | 'linux' | 'win',
): string {
  if (platform === 'mac') return normalize(entry.mac ?? entry.key);
  if (platform === 'win') return normalize(entry.win ?? entry.key);
  return normalize(entry.key); // linux
}

interface ShortcutRow {
  mac: string;
  linux: string;
  win: string;
  action: string;
}

/** Rows of the keyboard shortcuts table in README.md. */
function shortcutRows(readme: string): ShortcutRow[] {
  const lines = readme.split('\n');
  let inTable = false;
  const rows: ShortcutRow[] = [];
  for (const line of lines) {
    if (!inTable) {
      if (line.trim() === '| macOS | Linux | Windows | Action |') inTable = true;
      continue;
    }
    const trimmed = line.trim();
    if (!trimmed.startsWith('|')) break;
    const cells = trimmed.split('|').map((cell) => cell.trim().replace(/^`+|`+$/g, ''));
    if (cells.length < 5) continue;
    const [, macCell, linuxCell, winCell, actionCell] = cells;
    const mac = macCell ?? '';
    const linux = linuxCell ?? '';
    const win = winCell ?? '';
    const action = actionCell?.trim() ?? '';
    if (mac === '' || mac === '---') continue;
    rows.push({ mac, linux, win, action });
  }
  return rows;
}

describe('keyboard shortcuts documented in README.md', () => {
  it('are all contributed as keybindings in package.json', () => {
    const rows = shortcutRows(README);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      const match = keybindings.find(
        (entry) =>
          platformKey(entry, 'mac') === normalize(row.mac) &&
          platformKey(entry, 'linux') === normalize(row.linux) &&
          platformKey(entry, 'win') === normalize(row.win),
      );
      expect(match, `No keybinding for ${row.action} (mac ${row.mac}, linux ${row.linux}, win ${row.win})`).toBeDefined();
    }
  });
});
