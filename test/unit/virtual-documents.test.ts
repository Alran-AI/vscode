import { describe, expect, it, vi } from 'vitest';

// diff.ts only needs the content-provider registration and Uri.from for the
// in-memory store; the diff-opening helpers are out of scope here.
vi.mock('vscode', () => ({
  workspace: {
    registerTextDocumentContentProvider: vi.fn(() => ({ dispose: vi.fn() })),
    asRelativePath: (value: string) => value,
  },
  Uri: {
    from: (parts: { scheme: string; path: string; query: string }) => ({ ...parts }),
    file: (path: string) => ({ scheme: 'file', path, query: '', fsPath: path }),
    joinPath: (base: unknown, ...segments: string[]) => ({ base, segments }),
  },
}));

vi.mock('../../src/core/changes', () => ({ proposedEdit: vi.fn(async () => undefined) }));

import { VirtualDocuments } from '../../src/host/diff';

describe('VirtualDocuments eviction', () => {
  it('returns an empty string for a document that is no longer held', () => {
    const documents = new VirtualDocuments();
    const uri = documents.create('a.ts', 'A');
    // Only `uri.query` is read, so a query-less stub is enough for the miss.
    expect(documents.provideTextDocumentContent({ query: 'missing' } as never)).toBe('');
    expect(documents.provideTextDocumentContent(uri)).toBe('A');
  });

  it('keeps a recently viewed document alive instead of the oldest created one', () => {
    const documents = new VirtualDocuments();
    const first = documents.create('a.ts', 'A');
    const second = documents.create('b.ts', 'B');

    // View the oldest document so it becomes the least-recently-evicted one.
    expect(documents.provideTextDocumentContent(first)).toBe('A');

    // Fill past the cap (200). The single eviction must drop `second`, which
    // was created earlier but never revisited — not `first`, which was just
    // viewed. Under the old FIFO-by-creation order `first` would be dropped.
    for (let id = 3; id <= 201; id += 1) documents.create(`f${String(id)}.ts`, String(id));

    expect(documents.provideTextDocumentContent(first)).toBe('A');
    expect(documents.provideTextDocumentContent(second)).toBe('');
  });
});