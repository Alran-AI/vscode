import { describe, expect, it, vi } from 'vitest';

// store.installed() drives `alran plugin list --json` and `alran skills list
// --installed`. The JSON shapes drift between CLI versions; the mock lets the
// view's shaping be tested against payloads an older or newer CLI could send.
vi.mock('../../src/core/cli', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/core/cli')>()),
  runJson: vi.fn(),
}));

import { runJson, type CliContext } from '../../src/core/cli';
import { store } from '../../src/core/store';

const runJsonMock = vi.mocked(runJson);

const context = {
  cli: {} as never,
  cwd: '/work',
  env: {},
} satisfies CliContext;

function respond(pluginPayload: unknown, skillPayload: unknown): void {
  runJsonMock.mockImplementation(
    (async (_ctx: CliContext, args: readonly string[]) =>
      (args[0] === 'plugin' ? pluginPayload : skillPayload)) as never,
  );
}

describe('store.installed view shaping', () => {
  it('lists installed Plugins ahead of installed Skills for a well-formed payload', async () => {
    respond(
      { installed: [{ name: 'resend', marketplaceName: 'ottili', installed: true }], available: [] },
      { items: [{ name: 'solo', description: '' }], notes: [] },
    );

    const listing = await store.installed(context);

    expect(listing.items.map((item) => item.name)).toEqual(['resend', 'solo']);
    expect(listing.items[0]).toMatchObject({ origin: 'ottili', installed: true });
  });

  it('keeps the Skills when the CLI sends no installed Plugins', async () => {
    respond({ available: [] }, { items: [{ name: 'solo', description: '' }], notes: [] });

    const listing = await store.installed(context);

    expect(listing.items.map((item) => item.name)).toEqual(['solo']);
  });

  it('treats a wrong-typed or missing installed field as an empty list, not a crash', async () => {
    respond({ installed: 'not-an-array' }, { items: [{ name: 'solo', description: '' }] });
    await expect(store.installed(context)).resolves.toMatchObject({
      items: [expect.objectContaining({ name: 'solo' })],
    });

    respond(null, { items: [] });
    await expect(store.installed(context)).resolves.toMatchObject({ items: [] });
  });
});