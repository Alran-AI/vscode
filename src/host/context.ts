import { randomUUID } from 'node:crypto';
import path from 'node:path';

import * as vscode from 'vscode';

import type { ComposerAttachment, MentionCandidate } from '../shared/types';

import { translator } from '../shared/i18n';

const IMAGE_TYPES: Readonly<Record<string, string>> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

const SEARCH_EXCLUDE = '**/{node_modules,.git,dist,out,build,.next,.turbo,target,__pycache__,.venv}/**';
const MAX_MENTION_RESULTS = 30;

export function relativeLabel(uri: vscode.Uri): string {
  return vscode.workspace.asRelativePath(uri, false);
}

export function fileAttachment(uri: vscode.Uri): ComposerAttachment {
  return { kind: 'file', id: randomUUID(), path: uri.fsPath, label: relativeLabel(uri) };
}

export function selectionAttachment(editor: vscode.TextEditor): ComposerAttachment | undefined {
  const { document, selection } = editor;
  if (selection.isEmpty) return undefined;
  const startLine = selection.start.line + 1;
  // A selection ending at column 0 stops on the previous line for the reader.
  const endLine = selection.end.character === 0 ? selection.end.line : selection.end.line + 1;
  const label = `${relativeLabel(document.uri)}:${String(startLine)}-${String(endLine)}`;
  return {
    kind: 'selection',
    id: randomUUID(),
    path: document.uri.fsPath,
    label,
    text: document.getText(selection),
    language: document.languageId,
    startLine,
    endLine,
  };
}

export function textAttachment(label: string, text: string): ComposerAttachment {
  return { kind: 'text', id: randomUUID(), label, text };
}

/** Files or images the user picked; images are inlined for the prompt. */
export async function attachmentsFromUris(uris: readonly vscode.Uri[]): Promise<ComposerAttachment[]> {
  const attachments: ComposerAttachment[] = [];
  for (const uri of uris) {
    const mimeType = IMAGE_TYPES[path.extname(uri.fsPath).toLowerCase()];
    if (mimeType) {
      const bytes = await vscode.workspace.fs.readFile(uri);
      attachments.push({
        kind: 'image',
        id: randomUUID(),
        label: path.basename(uri.fsPath),
        mimeType,
        data: Buffer.from(bytes).toString('base64'),
      });
    } else {
      attachments.push(fileAttachment(uri));
    }
  }
  return attachments;
}

export function formatDiagnostics(
  document: vscode.TextDocument,
  diagnostics: readonly vscode.Diagnostic[],
): string {
  return diagnostics
    .map((diagnostic) => {
      const line = diagnostic.range.start.line + 1;
      const severity = vscode.DiagnosticSeverity[diagnostic.severity];
      const source = diagnostic.source ? ` (${diagnostic.source})` : '';
      return `${relativeLabel(document.uri)}:${String(line)} ${severity}${source}: ${diagnostic.message}`;
    })
    .join('\n');
}

function escapeGlob(value: string): string {
  return value.replace(/[[\]{}()*?!]/gu, '\\$&');
}

async function fileCandidates(query: string): Promise<MentionCandidate[]> {
  const trimmed = query.trim();
  const openFiles = vscode.window.tabGroups.all
    .flatMap((group) => group.tabs)
    .flatMap((tab) => (tab.input instanceof vscode.TabInputText ? [tab.input.uri] : []))
    .filter((uri) => uri.scheme === 'file');
  const pattern = trimmed
    ? `**/*${escapeGlob(trimmed).replace(/\s+/gu, '*')}*`
    : '**/*';
  const found = await vscode.workspace.findFiles(pattern, SEARCH_EXCLUDE, MAX_MENTION_RESULTS);
  const needle = trimmed.toLowerCase();
  const seen = new Set<string>();
  return [...openFiles.filter((uri) => relativeLabel(uri).toLowerCase().includes(needle)), ...found]
    .filter((uri) => {
      if (seen.has(uri.fsPath)) return false;
      seen.add(uri.fsPath);
      return true;
    })
    .slice(0, MAX_MENTION_RESULTS)
    .map((uri) => ({
      kind: 'file',
      label: path.basename(uri.fsPath),
      detail: relativeLabel(uri),
      value: uri.fsPath,
    }));
}

const MAX_SYMBOLS = 8;

/** Folders of the matched files whose own name or path matches. */
function folderCandidates(files: readonly MentionCandidate[], needle: string): MentionCandidate[] {
  if (!needle) return [];
  const folders = new Map<string, MentionCandidate>();
  for (const file of files) {
    const relative = file.detail ?? '';
    const parts = relative.split('/').slice(0, -1);
    for (let depth = parts.length; depth > 0; depth -= 1) {
      const folder = parts.slice(0, depth).join('/');
      if (!parts[depth - 1]!.toLowerCase().includes(needle) || folders.has(folder)) continue;
      let directory = file.value;
      for (let up = 0; up < parts.length - depth + 1; up += 1) directory = path.dirname(directory);
      folders.set(folder, { kind: 'folder', label: `${parts[depth - 1]!}/`, detail: folder, value: directory });
    }
  }
  return [...folders.values()].slice(0, 5);
}

async function symbolCandidates(query: string): Promise<MentionCandidate[]> {
  if (query.length < 2) return [];
  const symbols = await vscode.commands.executeCommand<vscode.SymbolInformation[] | undefined>(
    'vscode.executeWorkspaceSymbolProvider',
    query,
  );
  return (symbols ?? []).slice(0, MAX_SYMBOLS).map((symbol) => ({
    kind: 'symbol',
    label: symbol.name,
    detail: `${relativeLabel(symbol.location.uri)}:${String(symbol.location.range.start.line + 1)}`,
    value: JSON.stringify({
      path: symbol.location.uri.fsPath,
      start: symbol.location.range.start.line,
      end: symbol.location.range.end.line,
      name: symbol.name,
    }),
  }));
}

/** Everything `@` can name: problems, the terminal, files, folders and symbols. */
export async function findMentions(query: string): Promise<MentionCandidate[]> {
  const needle = query.trim().toLowerCase();
  const [files, symbols] = await Promise.all([fileCandidates(query), symbolCandidates(query.trim())]);
  const special: MentionCandidate[] = [];
  const problems = vscode.languages.getDiagnostics().reduce((sum, [, list]) => sum + list.length, 0);
  if (problems > 0 && 'problems'.startsWith(needle)) {
    special.push({ kind: 'problems', label: 'problems', detail: String(problems), value: 'problems' });
  }
  if (vscode.window.activeTerminal && 'terminal'.startsWith(needle)) {
    special.push({ kind: 'terminal', label: 'terminal', detail: vscode.window.activeTerminal.name, value: 'terminal' });
  }
  return [...special, ...folderCandidates(files, needle), ...files, ...symbols];
}

/** The content behind an entry that is not simply a path. */
export async function mentionAttachment(
  kind: 'symbol' | 'problems' | 'terminal',
  value: string,
): Promise<ComposerAttachment | undefined> {
  const t = translator(vscode.env.language);
  if (kind === 'problems') {
    const lines: string[] = [];
    for (const [uri, list] of vscode.languages.getDiagnostics()) {
      for (const diagnostic of list) {
        lines.push(`${relativeLabel(uri)}:${String(diagnostic.range.start.line + 1)} ${diagnostic.message}`);
      }
    }
    return lines.length ? textAttachment('Problems', lines.slice(0, 200).join('\n')) : undefined;
  }
  if (kind === 'terminal') {
    // No stable API reads the terminal selection, so it travels via the clipboard, which is put back.
    const previous = await vscode.env.clipboard.readText();
    await vscode.env.clipboard.writeText('');
    await vscode.commands.executeCommand('workbench.action.terminal.copySelection');
    const text = await vscode.env.clipboard.readText();
    await vscode.env.clipboard.writeText(previous);
    if (text) return textAttachment('Terminal selection', text);
    void vscode.window.showInformationMessage(t('terminal.noSelection'));
    return undefined;
  }
  const symbol = JSON.parse(value) as { path: string; start: number; end: number; name: string };
  const document = await vscode.workspace.openTextDocument(vscode.Uri.file(symbol.path));
  const last = Math.min(symbol.end, document.lineCount - 1);
  return {
    kind: 'selection',
    id: randomUUID(),
    path: symbol.path,
    label: `${relativeLabel(document.uri)}:${String(symbol.start + 1)}-${String(last + 1)}`,
    text: document.getText(new vscode.Range(symbol.start, 0, last, document.lineAt(last).text.length)),
    language: document.languageId,
    startLine: symbol.start + 1,
    endLine: last + 1,
  };
}

/** Lightbulb entries that hand a problem or selection to the agent. */
export class AlranCodeActions implements vscode.CodeActionProvider {
  static readonly kinds = [vscode.CodeActionKind.QuickFix, vscode.CodeActionKind.RefactorRewrite];

  provideCodeActions(
    document: vscode.TextDocument,
    range: vscode.Range | vscode.Selection,
    context: vscode.CodeActionContext,
  ): vscode.CodeAction[] {
    if (document.uri.scheme !== 'file') return [];
    const actions: vscode.CodeAction[] = [];
    if (context.diagnostics.length > 0) {
      const fix = new vscode.CodeAction('Fix with Alran', vscode.CodeActionKind.QuickFix);
      fix.command = {
        command: 'alran.fixDiagnostics',
        title: 'Fix with Alran',
        arguments: [document.uri, context.diagnostics],
      };
      fix.diagnostics = [...context.diagnostics];
      actions.push(fix);
    }
    if (!range.isEmpty) {
      const explain = new vscode.CodeAction('Explain with Alran', vscode.CodeActionKind.RefactorRewrite);
      explain.command = { command: 'alran.explainSelection', title: 'Explain with Alran' };
      const edit = new vscode.CodeAction('Ask Alran about this…', vscode.CodeActionKind.RefactorRewrite);
      edit.command = { command: 'alran.addSelection', title: 'Ask Alran about this…' };
      const test = new vscode.CodeAction('Write tests with Alran', vscode.CodeActionKind.RefactorRewrite);
      test.command = { command: 'alran.testSelection', title: 'Write tests with Alran' };
      const refactor = new vscode.CodeAction('Refactor with Alran', vscode.CodeActionKind.RefactorRewrite);
      refactor.command = { command: 'alran.refactorSelection', title: 'Refactor with Alran' };
      actions.push(explain, test, refactor, edit);
    }
    return actions;
  }
}
