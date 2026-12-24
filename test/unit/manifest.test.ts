import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

interface Manifest {
  contributes: {
    commands: { command: string }[];
    keybindings: { command: string; when?: string }[];
  };
}

const manifest = JSON.parse(
  readFileSync(join(__dirname, '..', '..', 'package.json'), 'utf8'),
) as Manifest;

describe('package.json manifest consistency', () => {
  it('only binds keys to declared commands', () => {
    const declared = new Set(manifest.contributes.commands.map((entry) => entry.command));
    for (const binding of manifest.contributes.keybindings) {
      expect(declared.has(binding.command), `keybinding for undeclared command ${binding.command}`).toBe(true);
    }
  });

  it('does not gate the new-session key on an existing session', () => {
    // "New Session" is most needed exactly when no session exists (first run,
    // after closing the last tab), and `alran.newSession` works without one;
    // gating the chord on `alran.hasSession` disabled it in that case.
    const binding = manifest.contributes.keybindings.find((entry) => entry.command === 'alran.newSession');
    expect(binding).toBeDefined();
    expect(binding?.when ?? '').not.toContain('hasSession');
  });
});