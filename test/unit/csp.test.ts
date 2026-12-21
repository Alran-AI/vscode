import { describe, expect, it } from 'vitest';

import { contentSecurityPolicy } from '../../src/shared/csp';

describe('chat page content security policy', () => {
  const policy = contentSecurityPolicy('vscode-resource:', 'abc');
  const directive = (name: string) => policy.split('; ').find((part) => part.startsWith(`${name} `));

  it('denies everything that is not named', () => {
    expect(directive('default-src')).toBe("default-src 'none'");
    expect(directive('base-uri')).toBe("base-uri 'none'");
    expect(directive('form-action')).toBe("form-action 'none'");
    expect(directive('connect-src')).toBeUndefined();
    expect(directive('frame-src')).toBeUndefined();
  });

  it('runs only our own script and never inline or evaluated code', () => {
    expect(directive('script-src')).toBe("script-src 'nonce-abc'");
    expect(policy).not.toContain('unsafe-inline');
    expect(policy).not.toContain('unsafe-eval');
    expect(policy).not.toMatch(/https?:/u);
  });
});
