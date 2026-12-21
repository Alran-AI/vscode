// @vitest-environment jsdom
// store.ts reads document.body when the module loads, so it cannot be imported under the plain
// node environment. This file runs under jsdom, the way markdown-sanitize.test.ts does.
import { describe, expect, it, vi } from 'vitest';

// The store posts through acquireVsCodeApi; the stub makes what it sends observable, so the
// test can tell "ignored" from "applied". It is installed before the module is imported.
const posted: unknown[] = [];
vi.stubGlobal('acquireVsCodeApi', () => ({ postMessage: (message: unknown) => posted.push(message) }));
const { handleHostMessage } = await import('../../../src/webview/store');

describe('webview store handleHostMessage', () => {
  it('ignores event data that is not a shaped host message', () => {
    // null and undefined used to throw a TypeError out of the switch; a primitive, an empty
    // object, or an object without a usable type is ignored instead of being acted on.
    const malformed: unknown[] = [null, undefined, 0, 42, 'ready', true, [], {}, { type: 42 }, { type: null }];
    for (const message of malformed) {
      expect(() => handleHostMessage(message)).not.toThrow();
    }
    expect(posted).toEqual([]);
  });

  it('still applies well-formed messages', () => {
    handleHostMessage({ type: 'showPage', page: 'changes' });
    expect(posted).toEqual([{ type: 'page', page: 'changes' }]);
  });
});