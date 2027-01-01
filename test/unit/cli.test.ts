import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { cliFailureMessage, ci, type CliContext, type CliResult, feedback, pluginSelector, plugins, providers, rateLimit, runCli } from '../../src/core/cli';

const script = path.resolve(__dirname, '..', 'fixtures', 'stubborn-cli.cjs');
const context = (mode: string): CliContext => ({
  cli: { command: process.execPath, prefixArgs: [script], source: 'setting', displayPath: script },
  cwd: process.cwd(),
  env: { PATH: process.env.PATH ?? '' },
  globalArgs: [mode],
});

describe('runCli timeout', () => {
  it('returns normally when the command finishes', async () => {
    const result = await runCli(context('ok'), [], { timeoutMs: 5_000 });
    expect(result).toMatchObject({ code: 0, stdout: 'ok\n' });
    expect(result.timedOut).toBeUndefined();
  });

  it.skipIf(process.platform === 'win32')('kills a command that ignores SIGTERM', async () => {
    const started = Date.now();
    const result = await runCli(context('ignore-sigterm'), [], { timeoutMs: 150, killGraceMs: 150 });
    expect(result.timedOut).toBe(true);
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it.skipIf(process.platform === 'win32')('settles even when a descendant keeps the pipes open', async () => {
    const started = Date.now();
    const result = await runCli(context('leave-pipes'), [], { timeoutMs: 300, killGraceMs: 150 });
    expect(result.timedOut).toBe(true);
    expect(result.stdout).toContain('started');
    expect(Date.now() - started).toBeLessThan(5_000);
  });
});

describe('--json shape drift', () => {
  it('normalizes a plugin list whose arrays are missing or of the wrong type', async () => {
    const list = await plugins.list(context('plugin-list'));
    expect(list.installed).toEqual([]);
    expect(list.available).toEqual([]);
    expect(list.catalogError).toBeUndefined();
  });

  it('normalizes the offline fallback and keeps the catalog error', async () => {
    const list = await plugins.list(context('plugin-list-offline'));
    expect(list.installed).toEqual([]);
    expect(list.available).toEqual([]);
    expect(list.catalogError).toContain('catalog unavailable');
  });

  it('normalizes a provider list whose providers field is not an array', async () => {
    const list = await providers.list(context('provider-list'));
    expect(list.providers).toEqual([]);
  });

  it('degrades a plugin entry without any identifier to an empty selector', () => {
    expect(pluginSelector({} as never)).toBe('');
    expect(pluginSelector({ name: 'demo' })).toBe('demo');
    expect(pluginSelector({ name: 'demo', marketplaceName: 'ottili' })).toBe('demo@ottili');
    expect(pluginSelector({ id: 'plug@in', name: 'plug' })).toBe('plug@in');
  });
});

describe('cli.feedback', () => {
  it('runs the CLI with the feedback message and succeeds on exit 0', async () => {
    await expect(feedback.send(context('ok'), 'Great tool!')).resolves.toBe('ok\n');
  });
});

describe('cli.rateLimit', () => {
  it('runs alran ratelimit with a mode and succeeds on exit 0', async () => {
    await expect(rateLimit.set(context('ok'), 'once', '500ms')).resolves.toBe('ok\n');
  });

  it('runs alran ratelimit with a mode and no interval', async () => {
    await expect(rateLimit.set(context('ok'), 'none')).resolves.toBe('ok\n');
  });
});

describe('ci', () => {
  it('status runs headlessly and returns CLI output', async () => {
    const output = await ci.status(context('ok'));
    expect(output).toContain('ok');
  });

  it('doctor runs headlessly and returns CLI output', async () => {
    const output = await ci.doctor(context('ok'));
    expect(output).toContain('ok');
  });

  it('disable runs headlessly with an extended timeout', async () => {
    const output = await ci.disable(context('ok'));
    expect(output).toContain('ok');
  });
});

describe('cliFailureMessage', () => {
  const result = (code: number | null, stderr = '', stdout = '', timedOut?: boolean): CliResult => ({
    code,
    stderr,
    stdout,
    timedOut,
  });

  it('says "failed" without an exit code when the process was killed by signal', () => {
    expect(cliFailureMessage(result(null), ['login'])).toBe('`alran login` failed.');
  });

  it('keeps the CLI message when one is present even with a null exit code', () => {
    expect(cliFailureMessage(result(null, 'permission denied'), ['login'])).toBe('permission denied');
  });

  it('reports the exit code when the process exited normally', () => {
    expect(cliFailureMessage(result(1), ['provider', 'test'])).toBe(
      '`alran provider test` failed (exit code 1).',
    );
  });

  it('reports a timeout before the exit code wording', () => {
    expect(cliFailureMessage(result(124, '', '', true), ['run'])).toBe('`alran run` did not finish in time.');
  });
});
