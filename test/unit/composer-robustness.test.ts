// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import {
  findMention,
  isPermissionCycleKey,
  replaceMention,
  sendWaitsForReads,
} from '../../src/webview/components/Composer';

// The pure core of the composer robustness fixes: the pending-read send gate, the mention
// replacement computation, and the Alt+M key check (Option+M types `µ` on macOS). The
// component wiring around these helpers — the read-counter lifecycle in readImages, the
// applyMention/keydown handlers — is not covered here: rendering the Preact component would
// need a store/FileReader harness. The helpers pin the exact computations the component
// performs. jsdom is only needed because importing the component pulls in webview/store.ts,
// which reads document.body at module load; the helpers themselves are pure.

describe('sendWaitsForReads — send gated while an image read is in flight', () => {
  it('blocks the send while a read is pending', () => {
    expect(sendWaitsForReads(1)).toBe(true);
    expect(sendWaitsForReads(2)).toBe(true);
  });

  it('allows the send once every read settled', () => {
    expect(sendWaitsForReads(0)).toBe(false);
  });
});

describe('findMention + replaceMention', () => {
  it('removes the @token at the caret and puts the caret where the token started', () => {
    const text = 'hello @wor';
    const match = findMention(text);
    expect(match?.[2]).toBe('wor');
    expect(replaceMention(text, text.length, match!)).toEqual({ text: 'hello ', cursor: 6 });
  });

  it('keeps the text after the caret', () => {
    const text = 'see @fo bar';
    const match = findMention(text.slice(0, 7));
    expect(replaceMention(text, 7, match!)).toEqual({ text: 'see  bar', cursor: 4 });
  });

  it('replaces the whole token when the query contains @ itself', () => {
    // The mention regex allows `@` inside the query; a last-`@` search splits `@a@b` at the
    // second `@`, leaving stray text and a wrong cursor.
    const text = '@a@b';
    const match = findMention(text);
    expect(match?.[2]).toBe('a@b');
    expect(replaceMention(text, text.length, match!)).toEqual({ text: '', cursor: 0 });
  });

  it('handles @ inside the query after other words', () => {
    const text = 'hi @al@ice';
    const match = findMention(text);
    expect(match?.[2]).toBe('al@ice');
    expect(replaceMention(text, text.length, match!)).toEqual({ text: 'hi ', cursor: 3 });
  });

  it('starts after the whitespace that precedes the token', () => {
    const text = '\t@foo';
    const match = findMention(text);
    expect(replaceMention(text, text.length, match!)).toEqual({ text: '\t', cursor: 1 });
  });

  it('matches a bare @ with an empty query', () => {
    const text = '@';
    const match = findMention(text);
    expect(match?.[2]).toBe('');
    expect(replaceMention(text, 1, match!)).toEqual({ text: '', cursor: 0 });
  });

  it('does not treat an @ inside a word as a mention', () => {
    expect(findMention('email me at a@na')).toBeNull();
  });
});

describe('isPermissionCycleKey — Alt+M, also on macOS', () => {
  it('fires on Alt+M anywhere', () => {
    expect(isPermissionCycleKey('m', true, false)).toBe(true);
    expect(isPermissionCycleKey('M', true, true)).toBe(true);
  });

  it('fires on the µ that Option+M types on macOS', () => {
    expect(isPermissionCycleKey('µ', true, true)).toBe(true);
  });

  it('does not fire on µ elsewhere, where AltGr (Ctrl+Alt) types it', () => {
    expect(isPermissionCycleKey('µ', true, false)).toBe(false);
  });

  it('needs the Alt modifier', () => {
    expect(isPermissionCycleKey('m', false, true)).toBe(false);
    expect(isPermissionCycleKey('µ', false, true)).toBe(false);
  });

  it('ignores other keys', () => {
    expect(isPermissionCycleKey('a', true, true)).toBe(false);
    expect(isPermissionCycleKey('Escape', true, false)).toBe(false);
  });
});