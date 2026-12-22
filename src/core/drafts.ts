/**
 * Half-written messages, one per conversation, shared by every chat view and kept with the
 * workspace. Images stay in the view that holds them: they are too large to store.
 */
import type { SharedDraft } from '../shared/protocol';

export const DRAFTS_KEY = 'alran.drafts';
const MAX_DRAFTS = 50;

export interface DraftStorage {
  get<T>(key: string): T | undefined;
  update(key: string, value: unknown): PromiseLike<void>;
}

export class DraftBook {
  private readonly drafts: Map<string, SharedDraft>;

  constructor(private readonly storage: DraftStorage) {
    this.drafts = new Map(storage.get<Array<[string, SharedDraft]>>(DRAFTS_KEY) ?? []);
  }

  all(): Array<readonly [string, SharedDraft]> {
    return [...this.drafts];
  }

  /** An empty draft removes the entry; the oldest drafts give way to new ones. */
  set(key: string, draft: SharedDraft): void {
    this.drafts.delete(key);
    if (draft.text || draft.attachments.length > 0 || draft.includeActive !== undefined) this.drafts.set(key, draft);
    for (const oldest of this.drafts.keys()) {
      if (this.drafts.size <= MAX_DRAFTS) break;
      this.drafts.delete(oldest);
    }
    void this.storage.update(DRAFTS_KEY, this.all());
  }
}
