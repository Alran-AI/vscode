# Task Prompt: Port Alran Code CLI features into the VS Code extension

**Status:** ready to implement (verified against `origin/main`)  
**Branch:** `feat/cli-port-task-prompt` (based on `origin/main`)  
**Repository:** `Alran-AI/vscode` — the `alran-vscode` extension, the editor front end of the `alran` CLI

---

## Goal

Bring the features of the Alran Code CLI (the `alran` command as used in the terminal UI) into this VS Code extension as native editor features — or improvise equivalent editor UI where the CLI has no headless form.

This document is the *task prompt* for that work: it inventories what the CLI/TUI can do that the extension still hands off to the real terminal, decides for each item whether to port it natively, improvise an equivalent, or keep it in the TUI, and defines how to validate. Implementing the remaining items is the follow-up task.

---

## Background and current state

- The extension is the editor front end of the `alran` CLI (minimum CLI version `0.9.0`, enforced in `src/extension.ts`). The agent runs over ACP (`src/acp/agent.ts`); account/provider/plugin/telemetry commands run headless through `src/core/cli.ts` (`runCli`, `runChecked`, `runJson`).
- Slash commands are dispatched in `src/host/slash.ts`. Most are implemented natively in the extension. Several still delegate to `tui(command)`, which calls `actions.openTui(...)` — that detaches the current session and opens it in the **real Alran TUI inside an integrated terminal**, reattaching when the terminal closes.
- `mascot` and `update` already run `alran mascot` / `alran update` in an integrated terminal and the agent reloads after an update — that terminal-based behavior is acceptable and is **not** in scope.
- `settings` and `changelog` are partly native with TUI fallbacks — **not** in scope.
- Headless `alran exec` is not wrapped by the extension (docs/feature-parity.md) — optional, see "Features still to implement".
- ACP exposes (`src/acp/agent.ts`): sessions (new/list/load/fork/close), prompt, cancel, setMode, setConfigOption, activate, steer, queue (list/enqueue/update/delete/steer), goals (get/create/patch/clear), delegation (get/stop). ACP does **not** expose inter-session messaging, answer style, rate-limit config, feedback, rewind, edit, rename, history, add-dir, or CI setup today.

Route meanings (docs/feature-parity.md): **ACP** = answered by the agent over the Agent Client Protocol; **CLI** = the extension runs an `alran` subcommand; **Native** = implemented in the extension with the editor's own UI; **TUI** = the session opens in the real TUI in an integrated terminal.

---

## Verified current state (checked against `origin/main`)

### Done — ported natively, no terminal

| Feature | Where it lives | Verified |
|---|---|---|
| `/feedback` — `alran feedback <message>` headlessly | `src/core/cli.ts` (`feedback.send`), `src/host/actions.ts` (`feedback`, actions.ts:816), `src/host/commands.ts` (`alran.feedback`, commands.ts:140), `src/host/slash.ts` (slash.ts:113) | Implemented; runs via `runChecked`, no terminal. |
| `/ci status`, `/ci doctor`, `/ci disable` | `src/core/cli.ts` (`ci.status/doctor/disable`, cli.ts:360), `src/host/actions.ts` (`ciStatus/ciDoctor/ciDisable`, actions.ts:929), `src/host/slash.ts` (slash.ts:43), palette commands `alran.ciStatus`/`alran.ciDoctor`/`alran.ciDisable` | Implemented; `/ci init` still opens the TUI. |
| `/output-style [style]` | Extension settings `alran.outputStyle` / `alran.outputStyleCustom`; `src/host/actions.ts` (`pickOutputStyle`, actions.ts:671); `src/host/slash.ts` (slash.ts:104); `src/host/runtime.ts` passes it to the agent as `--append-system-prompt` (runtime.ts:211) | Implemented; picker and slash both work without a terminal. |
| `/ratelimit [mode]` | Setting `alran.rateLimit`; `src/host/actions.ts` (`pickRateLimit`, actions.ts:718); `src/host/slash.ts` (slash.ts:105); palette command `alran.rateLimit` | Implemented natively (editor setting); no CLI call yet — the CLI subcommand was never confirmed, so this is an editor-only equivalent. |
| `/rename <title>` | `src/host/actions.ts` (`rename`, actions.ts:652); `src/host/slash.ts` (slash.ts:116) | Implemented; renames the session in the tree and tab. |
| `/history [limit]` | `src/host/actions.ts` (`showHistory`, actions.ts:753); `src/host/slash.ts` (slash.ts:135) | Implemented; scratch editor with restorable turns. |

Note: the earlier draft of this document marked `/ratelimit` as "blocked pending CLI confirmation" — the code now implements it as a native editor setting instead, so it is **done as an editor-only equivalent**, not blocked.

### Still to implement — optional

| Feature | Current route | Decision |
|---|---|---|
| Headless `alran exec <prompt>` | Not wrapped; runs unchanged in the terminal (docs/feature-parity.md) | **Optional command `alran.exec`** — run `alran exec <prompt>` in a terminal (or output channel for read-only cases), stream output, honor the exit code. Intentionally out of the core scope. |

### Keep in TUI (ACP has no equivalent today)

Do not port; keep `tui(...)` behavior and document why:

- **`/link`** — inter-session messaging (peers, messages, held approvals). ACP has no equivalent. Keep opening the TUI; optionally prefill `/link` so the user lands on the right screen.
- **`/add-dir`** — Alran's ACP layer rejects `additionalDirectories`, so this stays in the TUI (docs/feature-parity.md).
- **`/statusline`, `/theme`** — TUI-specific UI (status line, color theme). The extension has its own status bar and follows the VS Code theme; document that these remain TUI-only.
- **`/rewind`, `/edit`** — message-level time travel; needs ACP/CLI support that does not exist yet. Keep in TUI.

### Acceptable as-is (terminal-based)

- **`/mascot`**, **`/update`** — already run in an integrated terminal; acceptable.

---

## Feature still to implement: headless `alran exec` wrapper

**Current:** `alran exec <prompt>` runs unchanged in the terminal; the extension does not wrap it (docs/feature-parity.md, "Other capabilities → Headless `alran exec`").

**Target:** optional palette command `alran.exec` ("Alran: Run Headless Task…") that prompts for a task, runs `alran exec <prompt>` headlessly, streams output, and reports the exit code.

**What to implement:**

1. `src/core/cli.ts`: add an `exec` wrapper, e.g.

   ```ts
   export const exec = {
     /** `alran exec <prompt>` — run one task headlessly, streamed. */
     run: (context: CliContext, prompt: string) =>
       runCli(context, ['exec', prompt]),
   };
   ```

   Use `runCli` (not `runChecked`) so the caller sees the exit code and raw output.

2. `src/host/actions.ts`: add `exec(prompt?: string)` — prompts for the task when run from the palette, runs the wrapper via `runtime.cliContext()`, shows output in the extension output channel and reports success/failure by exit code. Follow the pattern of `ciStatus`/`ciDoctor` (`runtime.output.info`, `runtime.output.show`).

3. `src/host/commands.ts`: register `alran.exec` with title `%command.exec%`, icon `$(terminal)`.

4. `package.json`: contribute the `alran.exec` command (title, icon, category "Alran") and the `%command.exec%` localization string in `package.nls.json` / `package.nls.de.json`.

5. `docs/feature-parity.md`: update the "Headless `alran exec`" row to document the new command.

**Acceptance criteria:**

- Command exists in the palette; runs `alran exec` without opening the TUI.
- Output streams to the extension; a non-zero exit code is reported as a failure (not silently swallowed).
- No terminal flashes for the command itself (the CLI runs headless via `runCli`).

---

## Files to touch

- `docs/extension/cli-port-task-prompt.md` — this document; keep it in sync as items are implemented
- `src/core/cli.ts` — add the `exec` wrapper (existing `runCli`/`runChecked` shapes fit)
- `src/host/actions.ts` — add `exec()`
- `src/host/commands.ts` — register `alran.exec`
- `package.json`, `package.nls.json`, `package.nls.de.json` — contribute the command and localized title
- `docs/feature-parity.md` — update the Route column for the `exec` row
- `test/unit/cli.test.ts` — add tests for the new CLI wrapper function

---

## Validation

- `pnpm run ci:check` — `ci:typecheck` (`tsc --noEmit`), `ci:test` (`vitest run test/unit`), `ci:build` (`node esbuild.mjs`)
- `pnpm test:unit` — includes `test/unit/commands.test.ts` ("every public TUI slash command is available in the extension") and `test/unit/cli.test.ts`
- Manual: open the Alran panel, run **Alran: Run Headless Task…**, confirm output appears in the extension and a failing task reports a non-zero exit code.
- `pnpm sync:tui` — only if the TUI command set changes (needs an `alran-code`/`code` checkout at `../alran-code` or `ALRAN_CODE_ROOT`).

**Note:** `node`/vitest/tsc are not executable in this session (the runtime is gated behind a permission prompt), so the validation commands above have **not** been executed here. The feature-by-feature status above was verified by reading the checked-in source on `origin/main`.

---

## Risks and open questions

- Exact CLI subcommand names and flags must be confirmed against the installed `alran` CLI (`alran <command> --help`). No CLI is installed in this workspace, so this document deliberately avoids hard-coding unverified subcommands beyond those already in the codebase.
- Features needing ACP methods that don't exist yet (`/link` messaging, rewind/edit primitives, add-dir) should get an editor-only equivalent or stay in the TUI — do not invent ACP calls.
- CLI version drift: gate behavior behind `MIN_CLI_VERSION` semantics and degrade gracefully when the installed CLI is too old (the extension already warns via `warnAboutOldCli`).
- Do not touch the default branch; every change goes through a PR against `main`.

---

## Definition of done

- The task prompt accurately reflects the verified state of `origin/main` (done / pending / keep-in-TUI).
- Each implemented feature has a native code path; `tui(...)` removed for the ported commands.
- `docs/feature-parity.md` route column updated to match the code.
- Unit tests added or updated; `pnpm run ci:check` and `pnpm test:unit` pass.
- Pull request opened against `main`, review feedback addressed, checks green.
