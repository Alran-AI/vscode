# Task Prompt: Port Alran Code CLI features into the VS Code extension

**Status:** ready to implement  
**Branch:** `feat/cli-port-task-prompt` (based on `origin/main`)  
**Repository:** `Alran-AI/vscode` — the `alran-vscode` extension, the editor front end of the `alran` CLI

---

## Goal

Bring the features of the Alran Code CLI (the `alran` command as used in the terminal UI) into this VS Code extension as native editor features — or improvise equivalent editor UI where the CLI has no headless form.

This document is the *task prompt* for that work: it inventories what the CLI/TUI can do that the extension still hands off to the real terminal, decides for each item whether to port it natively, improvise an equivalent, or keep it in the TUI, and defines how to validate. Implementing the items is the follow-up task.

---

## Background and current state

- The extension is the editor front end of the `alran` CLI (minimum CLI version `0.9.0`, enforced in `src/extension.ts`). The agent runs over ACP (`src/acp/agent.ts`); account/provider/plugin/telemetry commands run headless through `src/core/cli.ts` (`runCli`, `runChecked`, `runJson`).
- Slash commands are dispatched in `src/host/slash.ts`. Most are implemented natively in the extension. A dozen still delegate to `tui(command)`, which calls `actions.openTui(...)` — that detaches the current session and opens it in the **real Alran TUI inside an integrated terminal**, reattaching when the terminal closes.
- Commands that still open the TUI (`src/host/slash.ts`, handlers using `tui(...)`):
  - `link` — inter-session messaging: peers, messages, held approvals
  - `ci` — CI Fixer setup and management (`init | status | doctor | disable`)
  - `statusline` — TUI status line configuration
  - `theme` — TUI color theme
  - `output-style` — answer style appended to the system prompt (`default | concise | explanatory | <text>`)
  - `ratelimit` — retry behavior for provider throttling (429): `default | none | once | infinite [interval]`
  - `feedback` — product feedback (`<message>`)
  - `rewind` — rewind this session
  - `edit` — edit an earlier message
  - `rename` — rename this session
  - `history` — browse session history
  - `add-dir` — add a workspace directory
- `mascot` and `update` already run `alran mascot` / `alran update` in an integrated terminal and the agent reloads after an update — that terminal-based behavior is acceptable and is **not** in scope.
- `settings` and `changelog` are partly native with TUI fallbacks — not in scope.
- Headless `alran exec` is not wrapped by the extension (docs/feature-parity.md) — optional, see "Improvise / partial".
- ACP exposes (`src/acp/agent.ts`): sessions (new/list/load/fork/close), prompt, cancel, setMode, setConfigOption, activate, steer, queue (list/enqueue/update/delete/steer), goals (get/create/patch/clear), delegation (get/stop). ACP does **not** expose inter-session messaging, answer style, rate-limit config, feedback, rewind, edit, rename, history, add-dir, or CI setup today.

Route meanings (docs/feature-parity.md): **ACP** = answered by the agent over the Agent Client Protocol; **CLI** = the extension runs an `alran` subcommand; **Native** = implemented in the extension with the editor's own UI; **TUI** = the session opens in the real TUI in an integrated terminal.

---

## Feature-by-feature spec

For each feature: current route, target route, what to implement, acceptance criteria, dependencies.

### 1. Port now — `/feedback` (CLI → Native)

- **Current:** `tui('feedback')` — opens the TUI.
- **Target:** Native. `alran feedback <message>` is a headless CLI call.
- **What to implement:**
  - Add command `alran.feedback` ("Alran: Send Feedback…") and slash `/feedback <message>`.
  - Prompt for the message (input box, defaulting to the slash args), then call the CLI headlessly via `runCli`/`runChecked` from `src/core/cli.ts`, reporting success or a translated failure (see `AlranCliError`, `cliFailureMessage`).
  - Show the result as a notification; no terminal.
- **Acceptance criteria:**
  - `/feedback hello` and the palette command both send feedback without opening a terminal.
  - Success shows a notification; CLI failure shows the CLI's own message (update hints/Node traces filtered out).
  - Unit test for the new handler path.
- **Depends on:** confirming the exact `alran feedback` subcommand/flags against the installed CLI (`alran feedback --help`).

### 2. Port now — `/ci` headless subcommands (CLI → Native + TUI fallback) — done

- **Status:** implemented. `src/core/cli.ts` wraps `alran ci status`, `alran ci doctor`, `alran ci disable` (via `runChecked`); `src/host/actions.ts` adds `ciStatus()`, `ciDoctor()`, `ciDisable()` (disable with a confirmation warning). `src/host/slash.ts` routes `/ci status|doctor|disable` headlessly; `/ci init` still opens the TUI. Palette commands `alran.ciStatus`, `alran.ciDoctor`, `alran.ciDisable`.
- **Acceptance criteria:** `/ci status` and `/ci doctor` run headless and show CLI output in the extension; `/ci init` still opens the TUI; no terminal flashes for status/doctor/disable.

### 3. Port now — `/output-style` (CLI → Native setting) — done

- **Current:** `tui('output-style')` — opens the TUI; the style is appended to the system prompt.
- **Status:** implemented. `src/host/runtime.ts` appends the chosen answer style to the `--append-system-prompt` argument for new agent sessions; `src/host/actions.ts` adds `pickOutputStyle()` (picker plus custom text); `src/host/slash.ts` routes `/output-style [default | concise | explanatory | <text>]` headlessly; palette command `alran.outputStyle`.
- **Acceptance criteria:** picker and slash both change the style without a terminal; choice persists and applies to new sessions after reloading the agent (`AGENT_SETTINGS` in `src/extension.ts`).
- **Target:** Native editor setting (no terminal).
- **What to implement:**
  - Extension setting `alran.outputStyle` with choices `default | concise | explanatory` plus free text (mirroring the CLI hint).
  - Slash `/output-style [default | concise | explanatory | <text>]` sets it; picker in the palette.
  - Apply it like the existing system prompt settings (`alran.appendSystemPrompt` etc.) — either written into the CLI `config.yaml` in the data dir or passed as an ACP/global agent arg; confirm the mechanism against the CLI behavior.
- **Acceptance criteria:**
  - Picker and slash both change the style without a terminal.
  - Choice persists and applies to new sessions; changing it offers "Reload Agent" like other agent settings (`AGENT_SETTINGS` in `src/extension.ts`).

### 4. Port now — `/ratelimit` (CLI → Native setting)

- **Current:** `tui('ratelimit')` — opens the TUI; controls retry behavior/interval for 429 throttling.
- **Target:** Native editor setting.
- **What to implement:**
  - Setting `alran.rateLimit` with choices `default | none | once | infinite` plus an interval (e.g. `500ms`), mirroring the CLI hint.
  - Slash `/ratelimit [default|none|once|infinite] [interval]` sets it.
  - Persist via extension setting or CLI config, applied to the agent like `alran.lane` / system prompt settings.
- **Acceptance criteria:**
  - Settable from picker and slash, no terminal; persists across sessions.

### 5. Improvise / partial — `/rename` (session rename)

- **Current:** `tui('rename')`.
- **Target:** Native rename in the Sessions view/tree if the CLI exposes a rename subcommand; otherwise editor-only rename of the session's display name.
- **What to implement:** rename action on a session in the Sessions tree; wrap `alran session rename <id> <name>` if it exists, else rename locally and document that the CLI-side name is unchanged.
- **Acceptance criteria:** session name updates in the tree and tab without opening the TUI.

### 6. Improvise / partial — `/history` (session history)

- **Current:** `tui('history')`.
- **Target:** Point at existing native coverage; document the gap.
- **What to implement:** The Sessions view and `/transcript` already surface session history and conversation. Add a "History" entry that opens the Sessions view / transcript, and document that full CLI-side history browsing needs ACP support that does not exist yet.
- **Acceptance criteria:** `/history` no longer opens the TUI; it opens the Sessions view or transcript.

### 7. Optional — headless `alran exec` wrapper

- **Current:** Not wrapped; runs unchanged in the terminal (docs/feature-parity.md).
- **Target:** Optional command `alran.exec` running `alran exec <command>` in a terminal (or output channel for read-only cases).
- **Acceptance criteria (if taken on):** command exists, runs the CLI, streams output, honors the CLI's exit code. This is intentionally out of the core scope.

### 8. Keep in TUI (ACP has no equivalent today)

Do not port; keep `tui(...)` behavior and document why:

- **`/link`** — inter-session messaging (peers, messages, held approvals). ACP has no equivalent. Keep opening the TUI; optionally prefill `/link` so the user lands on the right screen.
- **`/add-dir`** — Alran's ACP layer rejects `additionalDirectories`, so this stays in the TUI (docs/feature-parity.md).
- **`/statusline`, `/theme`** — TUI-specific UI (status line, color theme). The extension has its own status bar and follows the VS Code theme; document that these remain TUI-only.
- **`/rewind`, `/edit`** — message-level time travel; needs ACP/CLI support that does not exist yet. Keep in TUI.
- **`/mascot`, `/update`** — already terminal-based; acceptable as-is.

---

## Files to touch

- `src/host/slash.ts` — replace `tui(...)` handlers for ported commands with native implementations; add `feedback`.
- `src/host/actions.ts` — add `feedback()`, `ciStatus()`/`ciDoctor()`/`ciDisable()` etc., calling the CLI via `src/core/cli.ts`.
- `src/core/cli.ts` — add helper wrappers if none of the existing `runCli`/`runChecked`/`runJson` shapes fit (e.g. a feedback wrapper with translated errors).
- `package.json` — contribute new commands (`alran.feedback`, …) with titles, icons, and `when` clauses; menus/keybindings as appropriate.
- `docs/feature-parity.md` — update the Route column for each ported feature (TUI → Native/CLI).
- `src/shared/commands.ts` — update `CLIENT_COMMANDS` descriptions (drop "(opens the TUI)" for ported commands).
- `test/unit/commands.test.ts` — keep the parity invariant green (every public TUI command covered).
- `test/unit/cli.test.ts` — add tests for new CLI wrapper functions.

---

## Validation

- `pnpm run ci:check` — `ci:lint` (if present), `ci:typecheck` (`tsc --noEmit`), `ci:test` (`vitest run test/unit`), `ci:build` (`node esbuild.mjs`)
- `pnpm test:unit` — includes `test/unit/commands.test.ts` ("every public TUI slash command is available in the extension") and `test/unit/cli.test.ts`
- Manual: open the Alran panel, run each ported command from the palette and as a slash command; confirm no terminal opens and the result appears in the extension.
- `pnpm sync:tui` — only if the TUI command set changes (needs an `alran-code`/`code` checkout at `../alran-code` or `ALRAN_CODE_ROOT`).

---

## Risks and open questions

- Exact CLI subcommand names and flags for `feedback`, `ci`, `ratelimit`, `output-style` must be confirmed against the installed `alran` CLI (`alran <command> --help`). No CLI is installed in this workspace, so this document deliberately avoids hard-coding unverified subcommands.
- Features needing ACP methods that don't exist yet (`session/rename`, queue/message history for `/link`, rewind/edit primitives) should get an editor-only equivalent or stay in the TUI — do not invent ACP calls.
- CLI version drift: gate behavior behind `MIN_CLI_VERSION` semantics and degrade gracefully when the installed CLI is too old (the extension already warns via `warnAboutOldCli`).
- Do not touch the default branch; every change goes through a PR against `main`.

---

## Definition of done

- Each ported feature has a native code path; `tui(...)` removed for the ported commands.
- `docs/feature-parity.md` route column updated to match the code.
- Unit tests added or updated; `pnpm run ci:check` and `pnpm test:unit` pass.
- Pull request opened against `main`, review feedback addressed, checks green.

---

## Note: verification in this session

I could not execute `node`/vitest/tsc in this shell — the `node` binary is gated behind a permission prompt ("HOST_CAPABILITY_UNAVAILABLE: this Runtime host cannot prompt for permission"), and the repository's tool/safety rules forbid bypassing permission boundaries. The validation commands above are therefore listed for the implementer to run; they have not been executed in this session.