// A CLI that does not stop when asked. `leave-pipes` mode leaves a descendant holding stdout/stderr
// after the CLI itself is gone, so the stream never ends.
const { spawn } = require('node:child_process');
const mode = process.argv[2];
if (mode === 'ignore-sigterm') {
  process.on('SIGTERM', () => undefined);
  setInterval(() => undefined, 1_000);
} else if (mode === 'silent') {
  // Starts, reads its input, and never answers: the spawn succeeds and the process stays alive.
  process.stdin.resume();
  setInterval(() => undefined, 1_000);
} else if (mode === 'leave-pipes') {
  const child = spawn(process.execPath, ['-e', 'setTimeout(() => undefined, 20000)'], {
    detached: true,
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  child.unref();
  process.stdout.write('started\n');
  setTimeout(() => process.exit(0), 20);
} else if (mode === 'plugin-list') {
  // Catalog reachable, but the JSON shape drifted: `installed` is not an array and `available` is missing.
  process.stdout.write('{"installed": "not-an-array"}\n');
} else if (mode === 'plugin-list-offline') {
  // The catalog call fails; the fallback list has a drifted shape too.
  if (process.argv.includes('--available')) {
    process.stderr.write('catalog unavailable\n');
    process.exit(1);
  }
  process.stdout.write('{"available": null}\n');
} else if (mode === 'provider-list') {
  process.stdout.write('{"providers": "not-an-array"}\n');
} else {
  process.stdout.write('ok\n');
}
