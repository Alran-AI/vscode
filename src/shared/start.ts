/** What the start screen offers, decided from what is true about this project. */

export type StarterId = 'review' | 'explain' | 'bug' | 'tests' | 'agents' | 'resume';

export interface ProjectFacts {
  readonly hasFolder: boolean;
  readonly hasAgentsFile: boolean;
  /** `undefined` when the editor cannot say (no Git). */
  readonly hasChanges: boolean | undefined;
  readonly hasTestScript: boolean;
  readonly hasActiveFile: boolean;
  readonly hasEarlierSessions: boolean;
}

export interface LastSessionView {
  readonly id: string;
  readonly title: string;
  readonly updatedAt?: string;
}

export interface StartView {
  readonly lastSession?: LastSessionView;
  readonly facts: ProjectFacts;
}

/** Only what can be done here and now: nothing to review means no review offer. */
export function startersFor(facts: ProjectFacts): StarterId[] {
  const starters: StarterId[] = [];
  if (facts.hasFolder) {
    if (facts.hasChanges !== false) starters.push('review');
    starters.push('explain', 'bug');
  }
  if (facts.hasActiveFile) starters.push('tests');
  if (facts.hasFolder && !facts.hasAgentsFile) starters.push('agents');
  if (facts.hasEarlierSessions) starters.push('resume');
  return starters;
}

/** "5 min. ago" in the editor's language; empty for a time that cannot be read. */
export function relativeTime(iso: string | undefined, locale: string, now = Date.now()): string {
  const then = iso ? Date.parse(iso) : Number.NaN;
  if (Number.isNaN(then)) return '';
  const format = new Intl.RelativeTimeFormat(locale || 'en', { numeric: 'auto', style: 'narrow' });
  const seconds = Math.min(0, Math.round((then - now) / 1000));
  if (seconds > -60) return format.format(0, 'second');
  if (seconds > -3600) return format.format(Math.round(seconds / 60), 'minute');
  if (seconds > -86_400) return format.format(Math.round(seconds / 3600), 'hour');
  return format.format(Math.round(seconds / 86_400), 'day');
}
