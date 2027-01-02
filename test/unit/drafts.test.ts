import { describe, expect, it } from 'vitest';

import { DRAFTS_KEY, DraftBook, type DraftStorage } from '../../src/core/drafts';

function memory(): DraftStorage {
  const values = new Map<string, unknown>();
  return {
    get: <T>(key: string) => values.get(key) as T | undefined,
    update: async (key, value) => void values.set(key, JSON.parse(JSON.stringify(value))),
  };
}

const draft = (text: string) => ({ text, attachments: [], includeActive: undefined });

describe('shared drafts', () => {
  it('survives a restart of the extension', () => {
    const storage = memory();
    new DraftBook(storage).set('s1', draft('half written'));
    expect(new DraftBook(storage).all()[0]?.[1].text).toBe('half written');
  });

  it('forgets a draft once it is empty', () => {
    const book = new DraftBook(memory());
    book.set('s1', draft('a'));
    book.set('s1', draft(''));
    expect(book.all()).toEqual([]);
  });

  it('keeps the newest fifty', () => {
    const book = new DraftBook(memory());
    for (let index = 0; index < 60; index += 1) book.set(`s${String(index)}`, draft('x'));
    expect(book.all()).toHaveLength(50);
    expect(book.all()[0]?.[0]).toBe('s10');
  });

  it('persists the trimmed draft list to storage on every set', () => {
    const storage = memory();
    const book = new DraftBook(storage);
    for (let index = 0; index < 60; index += 1) book.set(`s${String(index)}`, draft('x'));
    const stored = storage.get<unknown>(DRAFTS_KEY);
    expect(Array.isArray(stored)).toBe(true);
    const pairs = stored as Array<readonly [string, unknown]>;
    expect(pairs).toHaveLength(50);
    expect(pairs[0]?.[0]).toBe('s10');
    expect(pairs[pairs.length - 1]?.[0]).toBe('s59');
  });
});
