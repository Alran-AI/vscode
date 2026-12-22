/** Undoing Alran's file changes from the editor, without ever discarding the person's edits unasked. */
import * as vscode from 'vscode';

import type { FileChange } from '../core/changes';
import type { SessionController } from '../core/session';
import { translator } from '../shared/i18n';
import { openChangeDiff, type VirtualDocuments } from './diff';

const texts = () => translator(vscode.env.language);
const nameOf = (path: string) => vscode.workspace.asRelativePath(path);

/** An editor with unsaved text would later save it over whatever is written now. */
function unsaved(path: string): boolean {
  return vscode.workspace.textDocuments.some((document) => document.isDirty && document.uri.fsPath === path);
}

export async function undoChange(documents: VirtualDocuments, session: SessionController, change: FileChange): Promise<void> {
  const t = texts();
  const file = nameOf(change.path);
  if (unsaved(change.path)) {
    await vscode.window.showWarningMessage(t('undo.unsaved', { file }), { modal: true });
    return;
  }
  const confirm = t('undo.confirm');
  const question = t(change.before === null ? 'undo.askCreated' : 'undo.ask', { file });
  if ((await vscode.window.showWarningMessage(question, { modal: true }, confirm)) !== confirm) return;
  if ((await session.changes.revert(change.path)) === 'reverted') {
    session.changesTouched();
    return;
  }
  const show = t('undo.show');
  const overwrite = t('undo.overwrite');
  const choice = await vscode.window.showWarningMessage(
    t('undo.conflict', { file }),
    { modal: true, detail: t('undo.conflictDetail') },
    show,
    overwrite,
  );
  if (choice === show) await openChangeDiff(documents, session, change.path);
  else if (choice === overwrite) {
    await session.changes.revert(change.path, { overwrite: true });
    session.changesTouched();
  }
}

/** One block: small and visible enough to need no question, but never over the person's own lines. */
export async function undoBlock(session: SessionController, path: string, block: string): Promise<void> {
  const t = texts();
  const file = nameOf(path);
  if (unsaved(path)) {
    await vscode.window.showWarningMessage(t('undo.unsaved', { file }), { modal: true });
    return;
  }
  const result = await session.changes.revert(path, { block });
  if (result === 'conflict') await vscode.window.showWarningMessage(t('undo.conflict', { file }), { modal: true });
  session.changesTouched();
}

export async function undoAllChanges(session: SessionController): Promise<void> {
  const t = texts();
  const revertible = session.changes.list().filter((change) => change.before !== undefined);
  if (revertible.length === 0) return;
  const confirm = t('undo.confirm');
  const question = t('undo.askAll', { count: revertible.length });
  if ((await vscode.window.showWarningMessage(question, { modal: true }, confirm)) !== confirm) return;
  const kept: string[] = [];
  for (const change of revertible) {
    if (unsaved(change.path) || (await session.changes.revert(change.path)) === 'conflict') kept.push(nameOf(change.path));
  }
  session.changesTouched();
  if (kept.length > 0) {
    await vscode.window.showWarningMessage(t('undo.kept', { count: kept.length, files: kept.join(', ') }));
  }
}

/** Back to how the files stood when a turn started. The conversation stays as it is. */
export async function undoSince(session: SessionController, turn: string): Promise<void> {
  const t = texts();
  const confirm = t('undo.confirm');
  const answer = await vscode.window.showWarningMessage(t('undo.askSince'), { modal: true, detail: t('undo.sinceDetail') }, confirm);
  if (answer !== confirm) return;
  const dirty = session.changes.list().find((change) => unsaved(change.path));
  if (dirty) {
    await vscode.window.showWarningMessage(t('undo.unsaved', { file: nameOf(dirty.path) }), { modal: true });
    return;
  }
  const { skipped } = await session.changes.restoreTurn(turn);
  session.changesTouched();
  if (skipped.length > 0) {
    await vscode.window.showWarningMessage(t('undo.kept', { count: skipped.length, files: skipped.map(nameOf).join(', ') }));
  }
}
