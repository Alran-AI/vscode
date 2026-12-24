/** What the Changes page shows. Built by the host, rendered by the webview. */
import type { DiffStat } from './ui';

export interface ChangeLine {
  readonly type: 'context' | 'add' | 'remove';
  readonly text: string;
}

export interface ChangeBlockView {
  readonly id: string;
  readonly lines: readonly ChangeLine[];
}

export interface ChangedFileView {
  readonly path: string;
  readonly name: string;
  /** Relative to the workspace, with a trailing slash; empty at its top. */
  readonly folder: string;
  readonly kind: 'modified' | 'added' | 'deleted';
  /** What Alran changed, not what the person changed since. */
  readonly stat?: DiffStat;
  /** `false` when the earlier text is not known: nothing can be undone then. */
  readonly canUndo: boolean;
  /** Blocks can be kept or undone one by one. */
  readonly byBlock: boolean;
  readonly blocks: readonly ChangeBlockView[];
  /** Changed lines that are not shown. */
  readonly hidden: number;
}

export interface ChangesView {
  readonly branch?: string;
  readonly files: readonly ChangedFileView[];
  /** Turns whose file edits can still be taken back (see `turnKey`). */
  readonly turns: readonly string[];
}
