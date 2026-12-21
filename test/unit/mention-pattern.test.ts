import { describe, expect, it, vi } from 'vitest';

// context.ts pulls in vscode at module load (the code-action class uses
// CodeActionKind in a static initializer); nothing else is needed for the
// pure pattern builder.
vi.mock('vscode', () => ({
  CodeActionKind: { QuickFix: 'quickfix', RefactorRewrite: 'refactor.rewrite' },
  CodeAction: class CodeAction {
    constructor(readonly title: string, readonly kind: string) {}
  },
}));

import { mentionPattern } from '../../src/host/context';

describe('mentionPattern', () => {
  it('returns the catch-all for an empty query', () => {
    expect(mentionPattern('')).toBe('**/*');
    expect(mentionPattern('   ')).toBe('**/*');
  });

  it('normalises backslashes so Windows-style paths match separator paths', () => {
    // `src\utils` must not become the glob `src\utils` (an escaped `u`),
    // which matches `srcutils` but never `src/utils`.
    expect(mentionPattern('src\\utils')).toBe('**/*src/utils*');
    expect(mentionPattern('C:\\proj\\src')).toBe('**/*C:/proj/src*');
  });

  it('escapes glob metacharacters in the query', () => {
    expect(mentionPattern('a[b]')).toBe('**/*a\\[b\\]*');
    expect(mentionPattern('(x)')).toBe('**/*\\(x\\)*');
    expect(mentionPattern('a{b}c')).toBe('**/*a\\{b\\}c*');
  });

  it('treats whitespace as a wildcard between words', () => {
    expect(mentionPattern('foo bar')).toBe('**/*foo*bar*');
  });
});