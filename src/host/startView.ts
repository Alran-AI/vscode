/** Gathers what the start screen says about the open project. */
import * as vscode from 'vscode';

import type { ProjectFacts, StartView } from '../shared/start';
import type { AlranRuntime } from './runtime';

export interface EarlierSession {
  readonly id: string;
  readonly cwd: string;
  readonly title: string;
  readonly updatedAt?: string;
}

interface GitRepository {
  readonly rootUri: vscode.Uri;
  readonly state: {
    readonly workingTreeChanges: readonly unknown[];
    readonly indexChanges: readonly unknown[];
    /** Listed apart by newer editors. */
    readonly untrackedChanges?: readonly unknown[];
    readonly HEAD?: { readonly name?: string };
  };
}

async function exists(uri: vscode.Uri): Promise<boolean> {
  try {
    await vscode.workspace.fs.stat(uri);
    return true;
  } catch {
    return false;
  }
}

async function hasTestScript(folder: vscode.Uri): Promise<boolean> {
  try {
    const bytes = await vscode.workspace.fs.readFile(vscode.Uri.joinPath(folder, 'package.json'));
    const manifest = JSON.parse(Buffer.from(bytes).toString('utf8')) as { scripts?: { test?: unknown } };
    return typeof manifest.scripts?.test === 'string';
  } catch {
    return false;
  }
}

/** From the editor's own Git extension, so nothing is run for it. */
function gitRepositories(): readonly GitRepository[] {
  const git = vscode.extensions.getExtension<{ getAPI(version: 1): { repositories: readonly GitRepository[] } }>('vscode.git');
  return git?.isActive ? git.exports.getAPI(1).repositories : [];
}

export function currentBranch(folder: string | undefined): string | undefined {
  const repositories = gitRepositories();
  return (repositories.find((repository) => repository.rootUri.fsPath === folder) ?? repositories[0])?.state.HEAD?.name;
}

function uncommittedChanges(): boolean | undefined {
  const repositories = gitRepositories();
  if (repositories.length === 0) return undefined;
  return repositories.some(
    ({ state }) => state.workingTreeChanges.length + state.indexChanges.length + (state.untrackedChanges?.length ?? 0) > 0,
  );
}

/** The newest titled Session of this workspace that no tab shows. */
async function earlierSessions(runtime: AlranRuntime): Promise<EarlierSession[]> {
  const { manager } = runtime;
  if (manager.connection.state !== 'connected') return [];
  const folders = vscode.workspace.workspaceFolders ?? [];
  try {
    const lists = folders.length
      ? await Promise.all(folders.map((folder) => manager.listSessions(folder.uri.fsPath)))
      : [await manager.listSessions()];
    return lists
      .flat()
      .flatMap((session) =>
        session.title && !manager.sessions.has(session.sessionId)
          ? [{ id: session.sessionId, cwd: session.cwd, title: session.title, ...(session.updatedAt ? { updatedAt: session.updatedAt } : {}) }]
          : [],
      )
      .sort((left, right) => (right.updatedAt ?? '').localeCompare(left.updatedAt ?? ''));
  } catch {
    return [];
  }
}

export async function buildStartView(
  runtime: AlranRuntime,
): Promise<{ readonly view: StartView; readonly last?: EarlierSession }> {
  const folder = vscode.workspace.workspaceFolders?.[0]?.uri;
  const [sessions, agentsFile, testScript] = await Promise.all([
    earlierSessions(runtime),
    folder ? exists(vscode.Uri.joinPath(folder, 'AGENTS.md')) : false,
    folder ? hasTestScript(folder) : false,
  ]);
  const facts: ProjectFacts = {
    hasFolder: folder !== undefined,
    hasAgentsFile: agentsFile,
    hasChanges: uncommittedChanges(),
    hasTestScript: testScript,
    hasActiveFile: vscode.window.activeTextEditor?.document.uri.scheme === 'file',
    hasEarlierSessions: sessions.length > 0,
  };
  const last = sessions[0];
  return {
    view: {
      facts,
      ...(last
        ? { lastSession: { id: last.id, title: last.title, ...(last.updatedAt ? { updatedAt: last.updatedAt } : {}) } }
        : {}),
    },
    ...(last ? { last } : {}),
  };
}
