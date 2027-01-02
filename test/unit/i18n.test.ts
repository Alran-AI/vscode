import { describe, expect, it } from 'vitest';

import { DICTIONARIES, translator } from '../../src/shared/i18n';

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/gu)].map((match) => match[1]).sort();

describe('interface texts', () => {
  it('has every English text in German with the same placeholders', () => {
    for (const [key, english] of Object.entries(DICTIONARIES.en)) {
      const german = DICTIONARIES.de[key as keyof typeof DICTIONARIES.de];
      expect(german, key).toBeTruthy();
      expect(placeholders(german), key).toEqual(placeholders(english));
    }
  });

  it('avoids gendered German forms and exclamation marks', () => {
    for (const [key, german] of Object.entries(DICTIONARIES.de)) {
      expect(german, key).not.toMatch(/[*:_]innen|\w\*in\b|Innen\b/u);
      expect(german, key).not.toContain('!');
    }
    for (const [key, english] of Object.entries(DICTIONARIES.en)) expect(english, key).not.toContain('!');
  });

  it('follows the editor language and fills in values', () => {
    expect(translator('de-CH')('tabs.close', { title: 'Parser' })).toBe('Parser schließen');
    expect(translator('fr')('tabs.close', { title: 'Parser' })).toBe('Close Parser');
    expect(translator(undefined)('nav.chat')).toBe('Chat');
  });

  it('translates the newly localized command-flow messages', () => {
    expect(translator('de')('editor.noFile')).toBe('Öffne zuerst eine Datei.');
    expect(translator('de')('diagnostics.noProblems')).toBe(
      'In dieser Datei wurden keine Probleme gemeldet.',
    );
    expect(translator('de')('terminal.noSelection')).toBe('Wähle zuerst Text im Terminal aus.');
    expect(translator('de')('tui.noSession')).toBe(
      'Keine Alran-Sitzung ist geöffnet. Starte zuerst eine, und führe dann einen TUI-Befehl aus.',
    );
    // English stays English for any non-German locale.
    expect(translator('fr')('editor.noFile')).toBe('Open a file first.');
    expect(translator('fr')('diagnostics.noProblems')).toBe('No problems were reported in this file.');
    expect(translator('fr')('terminal.noSelection')).toBe('Select some text in the terminal first.');
    expect(translator('fr')('tui.noSession')).toBe(
      'No Alran session is open. Start one first, then run a TUI command.',
    );
  });
});
