/**
 * The walkthrough loop: this checkout in a real VS Code (code-server) with the real `alran` CLI, a
 * scripted model and a scripted Ottili account. Listens on 127.0.0.1 only and needs no network.
 *
 *   bun test/ui/loop/serve.ts     # after `pnpm build`
 *
 * `ALRAN_UI_EXTENSION` (default: this checkout) is the extension to load, `ALRAN_UI_DIR` (default /tmp/alran-ui) holds the throwaway profile, `ALRAN_UI_PORT` (default
 * 18930) the port and `ALRAN_TEST_CLI` the CLI to run.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { createFixture } from '../../fixtures/fakeModel';
import { createFakeOttili } from '../../fixtures/fakeOttili';

async function main(): Promise<void> {
  const base = process.env.ALRAN_UI_DIR ?? '/tmp/alran-ui';
  const port = process.env.ALRAN_UI_PORT ?? '18930';
  rmSync(base, { recursive: true, force: true });
  mkdirSync(base, { recursive: true });
  process.env.ALRAN_E2E_ROOT = path.join(base, 'project');
  const fixture = await createFixture();
  const ottili = await createFakeOttili({ upstream: fixture.modelOrigin });

  const userData = path.join(base, 'user-data');
  const extensions = path.join(base, 'extensions');
  mkdirSync(path.join(userData, 'Machine'), { recursive: true });
  mkdirSync(extensions, { recursive: true });
  symlinkSync(process.env.ALRAN_UI_EXTENSION ?? process.cwd(), path.join(extensions, 'ottili.alran-vscode'));
  // The web client keeps its user settings in the browser; the machine settings are the ones on disk.
  writeFileSync(
    path.join(userData, 'Machine', 'settings.json'),
    JSON.stringify(
      {
        'alran.executablePath': fixture.cliPath,
        'alran.notifications.when': 'never',
        'workbench.startupEditor': 'none',
        'workbench.colorTheme': process.env.ALRAN_UI_THEME ?? 'Default Light Modern',
        'workbench.tips.enabled': false,
        'workbench.secondarySideBar.defaultVisibility': 'hidden',
        'window.commandCenter': false,
        'chat.disableAIFeatures': true,
        'telemetry.telemetryLevel': 'off',
        'extensions.autoUpdate': false,
        'editor.minimap.enabled': false,
      },
      null,
      2,
    ),
  );

  // Only what an editor needs: nothing of the shell that starts the loop (tokens, agent settings)
  // reaches the editor or the agent.
  const inherited = Object.fromEntries(
    ['PATH', 'LANG', 'LC_ALL', 'TERM', 'USER', 'SHELL', 'TMPDIR'].flatMap((key) =>
      process.env[key] ? [[key, process.env[key]]] : [],
    ),
  );
  const own = Object.fromEntries(
    Object.entries(fixture.env).filter(([key]) => key === 'HOME' || /^(ALRAN_|MAVIS_|XDG_)/u.test(key)),
  );
  const server = spawn(
    'code-server',
    [
      '--bind-addr', `127.0.0.1:${port}`,
      '--auth', 'none',
      '--disable-telemetry',
      '--disable-update-check',
      '--disable-workspace-trust',
      '--disable-getting-started-override',
      '--user-data-dir', userData,
      '--extensions-dir', extensions,
      fixture.workspace,
    ],
    { env: { ...inherited, ...own, ...ottili.env }, stdio: 'inherit' },
  );
  writeFileSync(
    path.join(base, 'loop.json'),
    JSON.stringify(
      {
        url: `http://127.0.0.1:${port}/?folder=${encodeURIComponent(fixture.workspace)}`,
        workspace: fixture.workspace,
        settings: path.join(userData, 'Machine', 'settings.json'),
        ottili: ottili.origin,
      },
      null,
      2,
    ),
  );

  let closing = false;
  const close = async () => {
    if (closing) return;
    closing = true;
    server.kill('SIGTERM');
    await ottili.close();
    await fixture.cleanup();
    process.exit(0);
  };
  process.on('SIGINT', () => void close());
  process.on('SIGTERM', () => void close());
  server.on('exit', () => void close());
}

void main();
