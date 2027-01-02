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

  it('has every German text in English with the same placeholders', () => {
    for (const [key, german] of Object.entries(DICTIONARIES.de)) {
      const english = DICTIONARIES.en[key as keyof typeof DICTIONARIES.en];
      expect(english, key).toBeTruthy();
      expect(placeholders(english), key).toEqual(placeholders(german));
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
});
