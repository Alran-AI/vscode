# Task Prompt: Test-Suite Inspection, Mutation Checks, and Issue Tracking

## Objective

Inspect the Alran Code for VS Code test suite, verify that key documented behaviors are covered, run small mutations that should make tests fail (on throwaway branches only — never merged), track findings as GitHub issues, and leave a reproducible set of checks with validation commands and their actual results.

## Context / what was done in this session

- Inspected every test file under `test/unit` (37 files), `test/integration` (4 files), `test/e2e`, plus `test/fixtures`.
- Cross-referenced documented behavior in `README.md` (keyboard shortcuts section) and `docs/feature-parity.md` against the tests.
- Confirmed `ci:test` runs only `pnpm run test:unit` (package.json:1146), so `test/integration` is not part of `ci:check`.
- Confirmed there is no `lint` script; `ci:lint --if-present` is a no-op (package.json scripts: build/watch/test/test:unit/test:integration/test:e2e/package/vscode:prepublish/sync:tui/test:walkthrough/test:gallery/ci:typecheck/ci:test/ci:build/ci:check; typecheck = `tsc --noEmit`).
- Environment constraint: `node`/`pnpm`/`vitest` execution is blocked by this runtime (`HOST_CAPABILITY_UNAVAILABLE`), so **no test was executed here**. Every check result below marked "not executed" is a static prediction that must be confirmed by running the command in an environment with node/pnpm.
- `gh` is authenticated as `github-actions[bot]`; creating issues via `gh issue create` is blocked in this sandbox (network writes unavailable), so new issues are documented below with exact proposed content to create manually.
- Issue-Agent rule (verified via GitHub API): only issues authored by `ottilibot`/`ottilibot_bot`, `@williott8411`, or `@ottilione` may be worked on/resolved. Existing issues #75 and #76 are authored by `github-actions[bot]`, so they are **referenced only, not resolved** by this session.

Repo: `Alran-AI/vscode`, default branch `main`.
Task branch: `feat/test-suite-inspection-update` (continues PR #98, head branch `feat/test-suite-inspection` at 82455f4; does not merge to `main`).

## Issues verified (already exist)

| # | Title | Link | Author | State | Actionable by this session? |
|---|-------|------|--------|-------|------------------------------|
| 75 | Store integration tests (Plugin Store / Skill Library) are skipped in CI because no Alran CLI is built | https://github.com/Alran-AI/vscode/issues/75 | github-actions[bot] | open | No (not an allowed author) — reference only |
| 76 | Documented keyboard shortcuts in README.md are not asserted by any test | https://github.com/Alran-AI/vscode/issues/76 | github-actions[bot] | open | No (not an allowed author) — reference only |

Verification of #75: `test/integration/store.test.ts:9` is `describe.skipIf(!findCli())('Plugin Store and Skill Library', ...)`; `findCli()` in `test/fixtures/fakeModel.ts:38` looks for `../alran-code/dist/cli.js` or `ALRAN_TEST_CLI`; neither exists in this workspace, so the suite is skipped. CI never builds the Alran CLI, so plugin approval/install/remove/store behavior is never exercised.
Verification of #76: `README.md:91-101` documents seven shortcuts (Ctrl+Alt+A open chat, Ctrl+Alt+N new session, Ctrl+Alt+L add selection, Ctrl+Alt+E explain selection, Ctrl+Alt+M choose model, Ctrl+Alt+P plan mode, Ctrl+Alt+Backspace stop). `test/unit/manifest.test.ts` only asserts "keybinding → declared command" and that `alran.newSession` is ungated; no test asserts the actual key combinations.

## New issues to create (content ready; creation blocked in this sandbox)

### Issue A — E2E tests cannot run in CI

Title: `E2E tests cannot run in CI`

Body:
```
## Problem
`test/e2e` (drives the real Alran CLI via `@vscode/test-electron`) cannot run in CI: it needs a display, a built Alran CLI (`test/fixtures/fakeModel.ts` `findCli()` looks for `../alran-code/dist/cli.js` or `ALRAN_TEST_CLI`), and `pnpm test:e2e` builds then runs `dist-test/runE2e.cjs`.

## Current state
`ci:test` runs only `pnpm run test:unit` (package.json:1146), and `ci:check` = (lint if present) + typecheck + test + build. `test/integration` and `test/e2e` are exercised nowhere in CI. `@vscode/test-electron` 3.1.0 is a devDependency but there is no e2e job in `.github/workflows/ci.yml` (CI delegates to Ottili-ONE/.github node-ci.yml).

## Suggested decisions
- Document this as intentional (E2E runs only locally with a real CLI and display), or
- Add a CI gate/workflow that runs `test:e2e` when `ALRAN_TEST_CLI` is set, and mark it skipped-but-tracked otherwise.

Related: #75 (store integration tests skipped for the same reason).
```

Labels: `test`, `ci`

### Issue B — TUI command snapshot is only statically checked in CI

Title: `TUI command snapshot staleness is not caught in CI`

Body:
```
## Problem
`test/unit/commands.test.ts` 'the snapshot matches the configured Alran Code checkout' skips the live-checkout comparison when no `ALRAN_CODE_ROOT` resolves (as in CI), per `test/unit/commands.test.ts:77-81`. CI therefore only re-checks the static snapshot `test/fixtures/tui-commands.json` against `src/host/slash.ts` and `src/host/commands.ts`; a drifted snapshot would not fail CI unless someone refreshes it with `pnpm sync:tui` next to an `alran-code` checkout.

## Suggested decisions
- Make `pnpm sync:tui` a CI step (fails on diff), or
- Fail loudly in CI when `ALRAN_CODE_ROOT` is set but unresolved (already done: `expect.fail`), and treat the static snapshot check as the only CI gate — document that.

## Docs
`docs/feature-parity.md:12` explains the snapshot and `ALRAN_CODE_ROOT`.
```

Labels: `test`, `ci`

## Checks to run (in order)

Run each check and record the actual result. Never claim a check passed unless it was run and its output verified.

| # | Check | Command | Expected | Actual (this session) |
|---|-------|---------|----------|------------------------|
| A | Baseline: full unit suite | `pnpm test:unit` (`vitest run test/unit`) | all unit tests pass; this is `ci:test` | **Not executed** — runtime blocks node/pnpm |
| B | Integration store suite skips without CLI | `pnpm test:integration` (`vitest run test/integration`) | `test/integration/store.test.ts` skipped via `describe.skipIf(!findCli())` | **Not executed**; statically confirmed skip gate exists (#75) |
| C | Typecheck | `pnpm ci:typecheck` (`tsc --noEmit`) | no type errors | **Not executed** |
| D | Lint (if present) | `ci:lint --if-present` via `pnpm ci:check` | no `lint` script exists; step is a no-op | **Confirmed statically** — no `lint` script in package.json |
| E | Full CI parity | `pnpm ci:check` | lint (if present) + typecheck + unit tests + build all green | **Not executed** |
| F | TUI command snapshot | `pnpm sync:tui` then `pnpm test:unit test/unit/commands.test.ts` | no diff from `sync:tui`; TUI parity test passes (skips live-checkout comparison without `ALRAN_CODE_ROOT`) | **Not executed**; statically confirmed skip behavior |
| G | E2E | `pnpm test:e2e` | all e2e steps pass; requires `@vscode/test-electron`, a display, and a built CLI | **Not runnable** in this sandbox; documented as a gap (Issue A) |

## Mutations to attempt

**Rule:** apply each mutation on a throwaway feature branch, run the named test, confirm it FAILS, then revert/delete the branch. Never merge a mutation. Do not push mutation branches to the default branch.

All mutations below are **static predictions** (tests could not be executed in this sandbox); each must be confirmed by running the command.

| # | File | Mutation | Assertion that should fail | Command |
|---|------|----------|---------------------------|---------|
| M1 | `package.json` `contributes.keybindings` (via `test/unit/manifest.test.ts`) | Add a keybinding whose `command` is not in `contributes.commands` | `'only binds keys to declared commands'` | `pnpm test:unit test/unit/manifest.test.ts` |
| M2 | `package.json` `contributes.keybindings` | Add `"when": "alran.hasSession"` to the `alran.newSession` binding | `'does not gate the new-session key on an existing session'` (`when` contains `hasSession`) | `pnpm test:unit test/unit/manifest.test.ts` |
| M3 | `package.json` `contributes.commands` | Add a command id with no matching `registerCommand`/`'alran...':` handler in src | `'contributes exactly the commands that are registered'` (`test/unit/commands.test.ts` manifest describe) | `pnpm test:unit test/unit/commands.test.ts` |
| M4 | `src/shared/patch.ts` `mergeText` | Make `mergeText` return a guessed value when both sides changed the same/neighbouring lines | `'refuses to guess when both changed the same line'` expects `undefined` | `pnpm test:unit test/unit/merge.test.ts` |
| M5 | `src/core/marks.ts` `changeMarks` | Stop following changed lines when lines are added above | `'follows them when the person adds lines above'` expects `[[2]]` | `pnpm test:unit test/unit/marks.test.ts` |
| M6 | `src/core/marks.ts` `changeMarks` | Keep a line the person rewrote instead of dropping it | `'drops a line the person rewrote'` expects `[]` | `pnpm test:unit test/unit/marks.test.ts` |
| M7 | `src/shared/i18n.ts` `DICTIONARIES.en` | Add an English key with no German translation | `'has every English text in German with the same placeholders'` expects a truthy German value | `pnpm test:unit test/unit/i18n.test.ts` |
| M8 | `src/shared/i18n.ts` `DICTIONARIES.de` | Add a German translation containing `!` | `'avoids gendered German forms and exclamation marks'` expects `not.toContain('!')` | `pnpm test:unit test/unit/i18n.test.ts` |
| M9 | `src/core/drafts.ts` `DraftBook` | Keep empty drafts instead of forgetting them | `'forgets a draft once it is empty'` expects `[]` | `pnpm test:unit test/unit/drafts.test.ts` |
| M10 | `src/core/drafts.ts` `DraftBook` | Keep more than the newest 50 drafts | `'keeps the newest fifty'` expects length 50 | `pnpm test:unit test/unit/drafts.test.ts` |
| M11 | `src/shared/start.ts` `startersFor` | Offer `review`/`bug` when there are no changes | `'leaves out what cannot be done'` expects `['explain','bug']` for `hasChanges: false` | `pnpm test:unit test/unit/start.test.ts` |
| M12 | `src/core/terminalText.ts` `planTerminalText` | Allow a line break to be typed instead of pasted | `'never types a line break'` expects `kind === 'paste'` | `pnpm test:unit test/unit/terminalText.test.ts` |
| M13 | `src/core/terminalText.ts` `planTerminalText` | Allow a control character (e.g. Tab) to be typed | `'never types a control character'` expects `kind === 'paste'` | `pnpm test:unit test/unit/terminalText.test.ts` |
| M14 | `src/shared/patch.ts` `reverseApplyPatch` | Apply a patch whose anchor no longer matches instead of returning `undefined` | `'refuses a patch that no longer matches'` expects `undefined` | `pnpm test:unit test/unit/patch.test.ts` |
| M15 | `src/core/session.ts` output-rate handling | Replace the measured output rate with a guess when the CLI measured nothing (remove the `cliSuppliesRate()` guard in `noteOutput`) | `'says nothing for a turn in which the CLI measured nothing, instead of guessing'` (session.test.ts 'output speed') expects `outputRate` undefined | `pnpm test:unit test/unit/session.test.ts` |
| M16 | `src/shared/model.ts` `SessionModel` | Drop notices/permissions across a replay instead of retaining them | `'keeps notices and permission decisions across a replay'` expects `['user','notice','user']` | `pnpm test:unit test/unit/model.test.ts` |
| M17 | `src/core/session.ts` local-queue steering | Delete by stale index instead of re-locating by identity when the steer target was already drained | `'does not delete a different queued item when the steer target was already drained'` expects queue `['q2']` | `pnpm test:unit test/unit/session.test.ts` |
| M18 | `src/shared/errors.ts` `describeFailure` | Suggest `add-credits` for a byok 402 (provider billing) failure | `'points an Anthropic account without credit at Anthropic, not at Ottili credit'` expects `actions` not to contain `add-credits` | `pnpm test:unit test/unit/errors.test.ts` |
| M19 | `src/webview/persist.ts` `deserialize` | Accept an unknown/newer state version instead of returning `undefined` | `'ignores anything it did not write'` expects `undefined` for `{ version: 2, ... }` | `pnpm test:unit test/unit/persist.test.ts` |
| M20 | `src/core/session.ts` output rate | Show an estimate next to the measured CLI speed | `'shows the speed the CLI measured, and estimates nothing next to it'` expects the CLI's figure, un-replaced | `pnpm test:unit test/unit/session.test.ts` |

For each mutation: apply → run the command → confirm the named assertion fails → revert → confirm the test passes again. Results must be recorded in the PR/issue.

## Definition of done

- [ ] Checks A–F executed and actual results recorded in the PR/issue (A, C, E, F, G not runnable in this sandbox; B statically confirmed; D statically confirmed).
- [ ] Each mutation M1–M20 applied on a throwaway branch, confirmed to fail the named assertion, then reverted; results recorded. (Static predictions only in this sandbox.)
- [ ] GitHub issues #75 and #76 verified (exist, open; not actionable by this session per Issue-Agent rule — authors are `github-actions[bot]`).
- [ ] New issues A and B created (content provided above; creation was blocked in this sandbox — create manually, e.g. via `gh issue create --repo Alran-AI/vscode`).
- [ ] Task prompt file delivered on a feature branch with a pull request against `main` (continues PR #98; no merge to `main`).
- [ ] No mutation or unrelated change is merged to `main`.

## Validation commands (summary)

```
pnpm ci:typecheck     # tsc --noEmit
pnpm test:unit        # vitest run test/unit  (ci:test)
pnpm test:integration # vitest run test/integration (store suite skips without CLI)
pnpm ci:check         # lint (no-op) + typecheck + test + build
pnpm sync:tui         # refresh test/fixtures/tui-commands.json
```

## Notes

- `test/integration` and `test/e2e` require a built Alran CLI (`test/fixtures/fakeModel.ts` `findCli()`), which this workspace does not have. Treat skipped integration tests as a coverage gap (issue #75), not as a passing validation.
- E2E (`test/e2e`, `@vscode/test-electron` 3.1.0) needs a display and a real CLI; not runnable in this sandbox (Issue A).
- Never commit or push directly to `main`; use a feature branch and a pull request. Never force-push or rewrite shared branch history.
