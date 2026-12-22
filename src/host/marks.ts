/** Shows in the editor what Alran changed, with keep and undo above each block. */
import * as vscode from 'vscode';

import { changeMarks, type ChangeMark } from '../core/marks';
import type { FileChange } from '../core/changes';
import { translator } from '../shared/i18n';
import type { AlranRuntime } from './runtime';

const REDRAW_DELAY_MS = 150;

export class ChangeMarks implements vscode.CodeLensProvider, vscode.Disposable {
  private readonly lines = vscode.window.createTextEditorDecorationType({
    isWholeLine: true,
    backgroundColor: new vscode.ThemeColor('diffEditor.insertedLineBackground'),
    overviewRulerColor: new vscode.ThemeColor('editorOverviewRuler.addedForeground'),
    overviewRulerLane: vscode.OverviewRulerLane.Left,
  });
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeCodeLenses = this.changed.event;
  private readonly disposables: vscode.Disposable[];
  private timer: NodeJS.Timeout | undefined;

  constructor(private readonly runtime: AlranRuntime) {
    const later = () => {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.draw(), REDRAW_DELAY_MS);
    };
    this.disposables = [
      this.lines,
      this.changed,
      vscode.languages.registerCodeLensProvider({ scheme: 'file' }, this),
      runtime.onDidChangeFiles(later),
      runtime.onDidChangeTabs(later),
      vscode.window.onDidChangeVisibleTextEditors(later),
      vscode.workspace.onDidChangeTextDocument((event) => {
        if (this.changeOf(event.document)) later();
      }),
    ];
    later();
  }

  private changeOf(document: vscode.TextDocument): FileChange | undefined {
    if (document.uri.scheme !== 'file') return undefined;
    return this.runtime.manager.active?.changes.get(document.uri.fsPath);
  }

  private marks(document: vscode.TextDocument): readonly ChangeMark[] {
    const change = this.changeOf(document);
    return change ? changeMarks(change, document.getText()) : [];
  }

  private draw(): void {
    for (const editor of vscode.window.visibleTextEditors) {
      editor.setDecorations(
        this.lines,
        this.marks(editor.document).flatMap((mark) => mark.lines.map((line) => editor.document.lineAt(line).range)),
      );
    }
    this.changed.fire();
  }

  provideCodeLenses(document: vscode.TextDocument): vscode.CodeLens[] {
    const change = this.changeOf(document);
    if (!change) return [];
    const t = translator(vscode.env.language);
    const byBlock = typeof change.before === 'string' && !change.mixed;
    return this.marks(document).flatMap((mark) => {
      const range = new vscode.Range(mark.at, 0, mark.at, 0);
      const argument = { path: change.path, ...(byBlock ? { block: mark.block } : {}) };
      return [
        new vscode.CodeLens(range, { command: 'alran.keepChange', title: t('marks.keep'), arguments: [argument] }),
        new vscode.CodeLens(range, { command: 'alran.undoMarked', title: t('changes.undo'), arguments: [argument] }),
        new vscode.CodeLens(range, { command: 'alran.openMarked', title: t('changes.openDiff'), arguments: [argument] }),
      ];
    });
  }

  dispose(): void {
    clearTimeout(this.timer);
    for (const disposable of this.disposables) disposable.dispose();
  }
}
