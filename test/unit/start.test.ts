import { describe, expect, it } from 'vitest';

import { relativeTime, startersFor, type ProjectFacts } from '../../src/shared/start';

const facts = (overrides: Partial<ProjectFacts> = {}): ProjectFacts => ({
  hasFolder: true,
  hasAgentsFile: false,
  hasChanges: true,
  hasTestScript: true,
  hasActiveFile: true,
  hasEarlierSessions: true,
  ...overrides,
});

describe('start screen offers', () => {
  it('offers all six for a project with changes, an open file and earlier sessions', () => {
    expect(startersFor(facts())).toEqual(['review', 'explain', 'bug', 'tests', 'agents', 'resume']);
  });

  it('leaves out what cannot be done', () => {
    expect(startersFor(facts({ hasChanges: false, hasAgentsFile: true, hasActiveFile: false, hasEarlierSessions: false }))).toEqual([
      'explain',
      'bug',
    ]);
    expect(startersFor(facts({ hasChanges: undefined }))).toContain('review');
    expect(startersFor(facts({ hasFolder: false, hasActiveFile: false, hasEarlierSessions: false }))).toEqual([]);
  });

  it('says how long ago in the editor language', () => {
    const now = Date.parse('2026-12-22T12:00:00Z');
    expect(relativeTime('2026-12-22T11:55:00Z', 'en', now)).toMatch(/5\s?m/u);
    expect(relativeTime('2026-12-20T12:00:00Z', 'de', now)).toMatch(/vorgestern|2/u);
    expect(relativeTime(undefined, 'en', now)).toBe('');
    expect(relativeTime('not a date', 'en', now)).toBe('');
  });
});
