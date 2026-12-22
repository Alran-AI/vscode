/**
 * Keeps each session's change list on disk, so that the list and undo work after a window reload.
 * The files hold earlier file contents: they stay in the editor's own storage, readable by the
 * user only, and are removed after a while.
 */
import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const WRITE_DELAY_MS = 400;

export class ChangeStore {
  private readonly pending = new Map<string, { data: () => string; timer: NodeJS.Timeout }>();

  constructor(private readonly directory: string) {
    this.prune();
  }

  private file(sessionId: string): string {
    return path.join(this.directory, `${sessionId.replace(/[^\w.-]/gu, '_')}.json`);
  }

  async load(sessionId: string): Promise<string | undefined> {
    return readFile(this.file(sessionId), 'utf8').catch(() => undefined);
  }

  /** Writes soon; a turn reports changes many times a second. */
  save(sessionId: string, data: () => string): void {
    clearTimeout(this.pending.get(sessionId)?.timer);
    this.pending.set(sessionId, { data, timer: setTimeout(() => this.write(sessionId), WRITE_DELAY_MS) });
  }

  /** Writes what is still waiting, before the window goes. */
  dispose(): void {
    for (const sessionId of [...this.pending.keys()]) this.write(sessionId);
  }

  private write(sessionId: string): void {
    const entry = this.pending.get(sessionId);
    if (!entry) return;
    clearTimeout(entry.timer);
    this.pending.delete(sessionId);
    try {
      mkdirSync(this.directory, { recursive: true, mode: 0o700 });
      writeFileSync(this.file(sessionId), entry.data(), { encoding: 'utf8', mode: 0o600 });
    } catch {
      // Without the file the list is simply empty after a reload.
    }
  }

  private prune(): void {
    try {
      for (const name of readdirSync(this.directory)) {
        const file = path.join(this.directory, name);
        if (Date.now() - statSync(file).mtimeMs > MAX_AGE_MS) rmSync(file, { force: true });
      }
    } catch {
      // Nothing saved yet.
    }
  }
}
