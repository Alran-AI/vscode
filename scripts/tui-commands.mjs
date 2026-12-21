// Reads the slash commands of the Alran TUI from a checkout of alran-code.
// Used by `pnpm sync:tui` and by the parity test when that checkout exists.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const MARKER = path.join('packages', 'tui', 'src', 'tui', 'commands', 'catalog.ts');

// An explicit ALRAN_CODE_ROOT wins. Otherwise the first sibling checkout next to
// this repository counts: `alran-code` (the usual clone name) or `code` (some
// workspaces name the checkout after the product). When neither exists,
// SIBLING falls back to the usual name so error messages stay useful.
const configured = process.env.ALRAN_CODE_ROOT?.trim();
const siblings = [
  path.resolve(import.meta.dirname, '..', '..', 'alran-code'),
  path.resolve(import.meta.dirname, '..', '..', 'code'),
];
export const SIBLING = configured
  ? path.resolve(configured)
  : (siblings.find((candidate) => existsSync(path.join(candidate, MARKER))) ?? siblings[0]);

export function hasSibling() {
  return existsSync(path.join(SIBLING, MARKER));
}

/** Public command names and aliases of the TUI, sorted. */
export function readTuiCommands() {
  const catalog = readFileSync(path.join(SIBLING, MARKER), 'utf8');
  const descriptors = readFileSync(path.join(SIBLING, 'packages', 'tui', 'src', 'application', 'command-descriptors.ts'), 'utf8');
  // Names and aliases are lowercase words, digits, underscores and dashes. The
  // trailing comma is optional so a reformatted catalog still parses; a name the
  // pattern cannot read would silently shrink the snapshot, so keep it in step.
  const names = new Set([
    ...catalog.matchAll(/^\s+name: '([a-z0-9_-]+)',?/gmu),
    ...descriptors.matchAll(/^\s+name: '([a-z0-9_-]+)',?/gmu),
  ].map((match) => match[1]));
  const aliases = new Set(
    [...catalog.matchAll(/aliases: \[([^\]]+)\]/gu)].flatMap((match) => [...match[1].matchAll(/'([a-z0-9_-]+)'/gu)].map((alias) => alias[1])),
  );
  const version = JSON.parse(readFileSync(path.join(SIBLING, 'package.json'), 'utf8')).version;
  return { alranCodeVersion: version, names: [...names].sort(), aliases: [...aliases].sort() };
}