import { describe, expect, it } from 'vitest';

import { compareVersions, MIN_CLI_VERSION, parseVersion } from '../../src/core/cli';
import { chooseAttachMode } from '../../src/core/session';

describe('CLI version probe', () => {
  it('parses dotted versions out of --version output', () => {
    expect(parseVersion('alran 1.5.1\n')).toBe('1.5.1');
    expect(parseVersion('v1.2.0-beta.1')).toBe('1.2.0-beta.1');
    expect(parseVersion('no version here')).toBeUndefined();
  });

  it('compares versions numerically, ignoring prerelease and a leading v', () => {
    expect(compareVersions('1.5.1', MIN_CLI_VERSION)).toBeGreaterThan(0);
    expect(compareVersions('v1.2.0', MIN_CLI_VERSION)).toBe(0);
    expect(compareVersions('1.1.9', MIN_CLI_VERSION)).toBeLessThan(0);
    expect(compareVersions('1.2.0-rc.1', MIN_CLI_VERSION)).toBe(0);
  });
});

describe('chooseAttachMode', () => {
  it('resumes only with a transcript in memory, resume support, and no pending interaction', () => {
    expect(chooseAttachMode({ supportsResume: true, hasTranscript: true, hasPendingInteraction: false })).toBe('resume');
    expect(chooseAttachMode({ supportsResume: true, hasTranscript: false, hasPendingInteraction: false })).toBe('load');
    expect(chooseAttachMode({ supportsResume: true, hasTranscript: true, hasPendingInteraction: true })).toBe('load');
    expect(chooseAttachMode({ supportsResume: false, hasTranscript: true, hasPendingInteraction: false })).toBe('load');
  });
});
