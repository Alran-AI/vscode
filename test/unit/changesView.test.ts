import type { FileChange } from '../../src/core/changes';
import { describe, expect, it } from 'vitest';

import { changedFile } from '../../src/core/changesView';

const change = (overrides: Partial<FileChange> = {}, root = '/home/project'): [FileChange, string] => [
  {
    path: overrides.path ?? `${root.replace(/\/+$/, '')}/src/file.ts`,
    before: 'one\ntwo\n',
    after: 'one\nthree\n',
    origin: 'tool',
    toolIds: new Set(),
    ...overrides,
  },
  root,
];

describe('changedFile', () => {
  it('shows only the file name for a file at the project root', () => {
    const [c] = change({ path: '/home/project/file.ts' });
    const view = changedFile(c, '/home/project');
    expect(view.folder).toBe('');
    expect(view.name).toBe('file.ts');
    expect(view.path).toBe('/home/project/file.ts');
  });

  it('shows the workspace-relative folder for a nested file', () => {
    const view = changedFile(change({ path: '/home/project/src/file.ts' })[0], '/home/project');
    expect(view.folder).toBe('src/');
    expect(view.name).toBe('file.ts');
  });

  it('never shows an absolute folder path, even without a working directory', () => {
    const view = changedFile(change({ path: '/home/project/file.ts' })[0], undefined);
    expect(view.folder).toBe('');
    expect(view.name).toBe('file.ts');
  });

  it('keeps an informative relative folder for a file outside the working directory', () => {
    const view = changedFile(change({ path: '/other/file.ts' })[0], '/home/project');
    expect(view.folder).toBe('../../other/');
    expect(view.name).toBe('file.ts');
  });

  it('reports added when the file was created', () => {
    const view = changedFile(change({ before: null, after: 'new\n' })[0], '/home/project');
    expect(view.kind).toBe('added');
    expect(view.canUndo).toBe(true);
  });

  it('reports deleted when the file was removed', () => {
    const view = changedFile(change({ before: 'gone\n', after: null })[0], '/home/project');
    expect(view.kind).toBe('deleted');
    expect(view.canUndo).toBe(true);
  });

  it('reports modified for an edited file', () => {
    const view = changedFile(change()[0], '/home/project');
    expect(view.kind).toBe('modified');
  });

  it('allows undo only when the earlier text is known', () => {
    expect(changedFile(change({ before: undefined, after: 'x\n' })[0], '/home/project').canUndo).toBe(false);
    expect(changedFile(change({ before: 'x\n', after: 'y\n' })[0], '/home/project').canUndo).toBe(true);
  });

  it('computes the added/removed stat when both sides are known', () => {
    const view = changedFile(change()[0], '/home/project');
    expect(view.stat).toEqual({ added: 1, removed: 1 });
  });

  it('omits the stat when either side is unknown', () => {
    const view = changedFile(change({ before: undefined })[0], '/home/project');
    expect(view.stat).toBeUndefined();
  });

  it('allows per-block undo only when both sides are strings and nothing is mixed', () => {
    expect(changedFile(change()[0], '/home/project').byBlock).toBe(true);
    expect(changedFile(change({ mixed: true })[0], '/home/project').byBlock).toBe(false);
    expect(changedFile(change({ before: null })[0], '/home/project').byBlock).toBe(false);
    expect(changedFile(change({ after: undefined })[0], '/home/project').byBlock).toBe(false);
  });
});
