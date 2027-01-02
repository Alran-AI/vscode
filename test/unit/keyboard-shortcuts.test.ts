import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

interface Keybinding {
  command: string;
  key: string;
  mac?: string;
  win?: string;
  when?: string;
}

interface Manifest {
  contributes: {
    commands: { command: string }[];
    keybindings: Keybinding[];
  };
}

const manifest = JSON.parse(
  readFileSync(join(__dirname, '..', '..', 'package.json'), 'utf8'),
) as Manifest;

const readme = readFileSync(join(__dirname, '..', '..', 'README.md'), 'utf8');

const declaredCommands = new Set(manifest.contributes.commands.map((entry) => entry.command));
const bindings = manifest.contributes.keybindings;

function norm(key: string): string {
  return key.toLowerCase().replace(/\s+/g, '');
}

interface Shortcut {
  mac: string;
  linux: string;
  win: string;
  action: string;
}

/**
 * Rows of the README "Keyboard shortcuts" table: macOS, Linux, Windows and
 * the action each combination triggers. The header and separator rows are
 * skipped; anything past the shortcuts section (e.g. the settings table)
 * has a different column count and is ignored.
 */
function shortcutsFromReadme(readme: string): Shortcut[] {
  const section = readme.split('## Keyboard shortcuts')[1] ?? '';
  const shortcuts: Shortcut[] = [];
  for (const line of section.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('|')) continue;
    const cells = trimmed.split('|').slice(1, -1).map((cell) => cell.replace(/`/g, '').trim());
    if (cells.length !== 4) continue;
    if (cells.every((cell) => /^[\s:-]*$/.test(cell))) continue; // separator row
    const [macCell, linuxCell, winCell, actionCell] = cells;
    if (!macCell || !linuxCell || !winCell || !actionCell) continue;
    if (macCell === 'macOS') continue; // header row
    shortcuts.push({ mac: macCell, linux: linuxCell, win: winCell, action: actionCell });
  }
  return shortcuts;
}

function matchingBinding(shortcut: Shortcut): Keybinding[] {
  const mac = norm(shortcut.mac);
  const linux = norm(shortcut.linux);
  const win = norm(shortcut.win);
  return bindings.filter(
    // In VS Code, `mac`/`win` fall back to `key` when omitted, so an
    // absent platform key means "same chord as Linux".
    (b) => norm(b.key) === linux && norm(b.mac ?? b.key) === mac && norm(b.win ?? b.key) === win,
  );
}

describe('README keyboard shortcuts are bound in package.json', () => {
  const shortcuts = shortcutsFromReadme(readme);

  it('documents at least one shortcut', () => {
    expect(shortcuts.length).toBeGreaterThan(0);
  });

  it('binds every documented shortcut with matching macOS, Linux and Windows keys', () => {
    for (const shortcut of shortcuts) {
      const matches = matchingBinding(shortcut);
      expect(
        matches,
        `no keybinding for ${shortcut.action} (mac ${shortcut.mac}, linux ${shortcut.linux}, win ${shortcut.win})`,
      ).toHaveLength(1);
      const [bound] = matches;
      expect(bound).toBeDefined();
      expect(
        declaredCommands.has(bound!.command),
        `keybinding ${bound!.command} is not a declared command`,
      ).toBe(true);
    }
  });

  it('does not document the same Linux shortcut twice', () => {
    const linuxKeys = shortcuts.map((shortcut) => norm(shortcut.linux));
    expect(linuxKeys).toEqual([...new Set(linuxKeys)]);
  });
});
