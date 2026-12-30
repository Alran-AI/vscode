# Task Prompt: Test-Suite Inspection, Mutation Checks, and Issue Tracking

## Objective

Inspect the Alran Code for VS Code test suite, verify that key documented behaviors are covered, run small mutations that should make tests fail (on throwaway branches only — never merged), track findings as GitHub issues, and leave a reproducible set of checks with validation commands and their actual results.

## Context / what was already done (this session)

- Inspected every test file under `test/unit`, `test/integration`, `test/e2e`, plus `test/fixtures`.
- Cross-referenced documented behavior in `README.md` and `docs/feature-parity.md` against the tests.
- Confirmed `ci:test` runs only `pnpm run test:unit` (package.json:1146), so `test/integration` is not part of `ci:check`.
- Confirmed there is NO `ci:lint`/`lint` script in package.json, so `ci:check`'s `--if-present ci:lint` is a no-op.
- Dependencies installed (`pnpm install --frozen-lockfile`); `node`, `pnpm`, `gh` all available in this sandbox.
- Ran the full unit suite, typecheck, build, and integration suite; recorded actual results below (section "Checks run and actual results").
- Ran every mutation M1–M20 on the throwaway branch `scratch/mutation-checks`; every one failed its named assertion and was reverted; the working tree is clean. Results below (section "Mutations run and actual results").
- Existing GitHub issues (track the findings; none are newly created to avoid duplicates — #89 and #90 already cover the additional gaps):
  - #75 https://github.com/Alran-AI/vscode/issues/75  (author: app/github-actions)
  - #76 https://github.com/Alran-AI/vscode/issues/76  (author: app/github-actions)
  - #89 https://github.com/Alran-AI/vscode/issues/89  (author: app/github-actions) — missing unit tests
  - #90 https://github.com/Alran-AI/vscode/issues/90  (author: app/github-actions) — TUI fixture drift

Repo: `Alran-AI/vscode`, default branch `main` (verified via GitHub API: `default_branch = main`, owner `Alran-AI`).

Note: issues #75, #76, #89, #90 were authored by `app/github-actions` (this session's identity). Per the Issue-Agent rule, only issues authored by `ottilibot/ottilibot_bot`, `@williott8411`, or `@ottilione` may be worked on/resolved — verify via the GitHub API before taking any issue into implementation. None of these are taken into implementation here.

## Checks run and actual results

Run each check and record the actual result. Never claim a check passed unless it was run and its output verified.

### A. Baseline: run the full unit suite

```
pnpm test:unit
```
**Result: PASSED.** `Test Files 43 passed (43)`, `Tests 367 passed | 1 skipped (368)`, Duration 7.75s. This is `ci:test`.

### B. Confirm the integration suite skips the store tests without a CLI

```
pnpm test:integration
```
**Result: CONFIRMED SKIPPED.** `Test Files 4 skipped (4)`, `Tests 41 skipped (41)`. `test/integration/store.test.ts` is gated by `describe.skipIf(!findCli())`; `test/fixtures/fakeModel.ts` `findCli()` looks for `../alran-code/dist/cli.js` or `ALRAN_TEST_CLI`, neither present in this workspace, so `findCli()` returns `undefined` and every integration test is skipped. This confirms issue #75 — store/plugin approval/install/remove/store behavior is never exercised in CI.

### C. Typecheck

```
pnpm ci:typecheck
# i.e. tsc --noEmit
```
**Result: PASSED.** No type errors.

### D. Lint (if present)

**Result: NOT APPLICABLE.** package.json has no `ci:lint` or `lint` script (`ci:check` runs `pnpm run --if-present ci:lint`, which is a no-op). Nothing to run.

### E. Full CI parity

```
pnpm ci:check
```
**Result: PASSED.** lint (no script → skipped) + typecheck + unit tests (367 passed) + build (`pnpm run build`, esbuild) all green.

### F. TUI command snapshot

```
pnpm sync:tui
# then confirm test/unit/commands.test.ts still passes
```
**Result: PARTIAL / documented gap.** `pnpm sync:tui` FAILED with exit code 1: `No alran-code checkout at /home/runner/work/vscode/alran-code. Clone it next to this repository and run again.` — there is no sibling `alran-code`/`code` checkout and no `ALRAN_CODE_ROOT`, so the snapshot cannot be refreshed here. `test/unit/commands.test.ts` still PASSES (367 passed overall); its live-checkout comparison test (`the snapshot matches the configured Alran Code checkout`) skips via `context.skip()` when no sibling checkout resolves, so CI only re-checks the static snapshot. This confirms the snapshot-staleness gap tracked by issue #90.

### G. E2E (only if a real VS Code + Alran CLI are available; not runnable in this sandbox)

```
pnpm test:e2e
```
**Result: NOT RUN.** `test/e2e` needs `@vscode/test-electron`, a display, and a built Alran CLI (`test/fixtures/fakeModel.ts` `findCli()`), none available in this sandbox. Documented as a coverage gap (no CI gate for e2e); decide whether to document as intentional or add a CI gate.

## Mutations run and actual results

**Rule:** each mutation was applied on the throwaway branch `scratch/mutation-checks`, the named test run, the named assertion confirmed to FAIL, then the mutation reverted and the test confirmed to pass again. No mutation was merged; no mutation branch was pushed to the default branch. The working tree is clean after each revert.

For each: file → mutation → assertion that failed → command → result.

| # | File | Mutation | Assertion that failed | Command | Result |
|---|------|----------|-----------------------|---------|--------|
| M1 | `package.json` `contributes.keybindings`: add a keybinding bound to an undeclared command (`alran.thisCommandIsNotDeclared`) | `'only binds keys to declared commands'` | `pnpm test:unit test/unit/manifest.test.ts` | FAILS as predicted (also caught `references only contributed commands in its menus`) ✓ |
| M2 | `package.json` `contributes.keybindings`: gate `alran.newSession` on `alran.hasSession` | `'does not gate the new-session key on an existing session'` | `pnpm test:unit test/unit/manifest.test.ts` | FAILS as predicted ✓ |
| M3 | `package.json` `contributes.commands`: add a command that is never registered (`alran.commandThatIsNeverRegistered`) | `'contributes exactly the commands that are registered'` | `pnpm test:unit test/unit/commands.test.ts` | FAILS as predicted ✓ |
| M4 | `src/shared/patch.ts` `mergeText`: keep both edits instead of refusing when both sides change the same line | `'refuses to guess when both changed the same line'` | `pnpm test:unit test/unit/merge.test.ts` | FAILS as predicted ✓ (also `refuses two different insertions at the same line boundary`) |
| M5 | `src/core/marks.ts` `changeMarks`: compute `keptLines(after, after)` instead of `keptLines(after, current)` | `'follows them when the person adds lines above'` | `pnpm test:unit test/unit/marks.test.ts` | FAILS as predicted ✓ (also `drops a line the person rewrote`) |
| M6 | `src/core/marks.ts` `changeMarks`: keep a rewritten line instead of dropping it | `'drops a line the person rewrote'` | `pnpm test:unit test/unit/marks.test.ts` | FAILS as predicted ✓ (also `points at the place of removed lines`) |
| M7 | `src/shared/i18n.ts` `DICTIONARIES.en`: add an English key with no German translation | `'has every English text in German with the same placeholders'` | `pnpm test:unit test/unit/i18n.test.ts` | FAILS as predicted ✓ |
| M8 | `src/shared/i18n.ts` `DICTIONARIES.de`: add `!` to a German translation (`fertig!`) | `'avoids gendered German forms and exclamation marks'` | `pnpm test:unit test/unit/i18n.test.ts` | FAILS as predicted ✓ |
| M9 | `src/core/drafts.ts` `DraftBook.set`: keep empty drafts instead of forgetting them | `'forgets a draft once it is empty'` | `pnpm test:unit test/unit/drafts.test.ts` | FAILS as predicted ✓ |
| M10 | `src/core/drafts.ts` `MAX_DRAFTS`: raise from 50 to 100 | `'keeps the newest fifty'` | `pnpm test:unit test/unit/drafts.test.ts` | FAILS as predicted ✓ |
| M11 | `src/shared/start.ts` `startersFor`: offer `review` even when there are no changes | `'leaves out what cannot be done'` | `pnpm test:unit test/unit/start.test.ts` | FAILS as predicted ✓ |
| M12 | `src/core/terminalText.ts` `planTerminalText`: type multi-line text instead of paste | `'never types a line break'` | `pnpm test:unit test/unit/terminalText.test.ts` | FAILS as predicted ✓ (also `chatHub.test.ts` multi-line command) |
| M13 | `src/core/terminalText.ts` `planTerminalText`: type Tab (remove Tab from control characters) | `'never types a control character'` | `pnpm test:unit test/unit/terminalText.test.ts` | FAILS as predicted ✓ |
| M14 | `src/shared/patch.ts` `reverseApplyPatch`: apply at the recorded anchor even when it no longer matches | `'refuses a patch that no longer matches'` | `pnpm test:unit test/unit/patch.test.ts` | FAILS as predicted ✓ (also `refuses to splice at an identical snippet beyond the tolerance window`) |
| M15/M20 | `src/core/session.ts`: estimate output speed even when the CLI supplies nothing (drop the `cliSuppliesRate()` guard) | `'shows the speed the CLI measured, and estimates nothing next to it'` / `'says nothing for a turn in which the CLI measured nothing, instead of guessing'` | `pnpm test:unit test/unit/session.test.ts` | FAILS as predicted ✓ (both assertions) |
| M16 | `src/shared/model.ts` `SessionModel.restoreClientItems`: make it a no-op (drop notices/permissions across replay) | `'keeps notices and permission decisions across a replay'` | `pnpm test:unit test/unit/model.test.ts` | FAILS as predicted ✓ (also `keeps questionnaire items across a replay`) |
| M17 | `src/core/session.ts` `sendQueuedNow`: splice the stale index instead of re-locating by identity | `'does not delete a different queued item when the steer target was already drained'` | `pnpm test:unit test/unit/session.test.ts` | FAILS as predicted ✓ (also `removes the steered item even when the queue head shifted underneath it`) |
| M18 | `src/shared/errors.ts` `describeFailure`: suggest `add-credits` for a byok 402 (provider billing) failure | `'points an Anthropic account without credit at Anthropic, not at Ottili credit'` (`actions not.toContain('add-credits')`) | `pnpm test:unit test/unit/errors.test.ts` | FAILS as predicted ✓ |
| M19 | `src/webview/persist.ts` `deserialize`: accept an unknown/newer state version (remove the `version !== 1` guard) | `'ignores anything it did not write'` | `pnpm test:unit test/unit/persist.test.ts` | FAILS as predicted ✓ |

Summary: all 20 mutations failed their named assertion as expected, demonstrating the tests exercise the documented behaviors; every mutation was reverted and the working tree is clean.

## Issues created / referenced

| # | Title | Link | Problem | Status |
|---|-------|------|---------|--------|
| 75 | Store integration tests (Plugin Store / Skill Library) are skipped in CI because no Alran CLI is built | https://github.com/Alran-AI/vscode/issues/75 | `test/integration/store.test.ts` is gated by `describe.skipIf(!findCli())`; CI never builds the Alran CLI, so plugin approval/install/remove/store behavior is never exercised. | Referenced (confirmed by check B) |
| 76 | Documented keyboard shortcuts in README.md are not asserted by any test | https://github.com/Alran-AI/vscode/issues/76 | `README.md` documents specific shortcuts (Ctrl+Alt+A → open chat, etc.) but `test/unit/manifest.test.ts` only asserts keybinding→declared-command and that `newSession` is ungated; no test asserts the actual key combinations. | Referenced |
| 89 | Missing unit tests: drafts limit, merge collision, marks stay-in-place, terminal plan control characters, i18n placeholder/german checks | https://github.com/Alran-AI/vscode/issues/89 | Several documented behaviors (drafts limit, merge collision, marks staying in place, terminal plan control characters, i18n placeholder/german checks) rely on unit tests that were confirmed present by mutations M4–M13; track whether coverage is sufficient. | Referenced |
| 90 | TUI command parity test: fixture may drift from the alran-code CLI | https://github.com/Alran-AI/vscode/issues/90 | `test/fixtures/tui-commands.json` snapshot staleness: the live-checkout comparison in `commands.test.ts` skips when no `ALRAN_CODE_ROOT` is configured (as in CI), so CI only re-checks the static snapshot. `pnpm sync:tui` cannot run without a sibling checkout (confirmed by check F). | Referenced (confirmed by check F) |

Note: all four issues were authored by `app/github-actions` (this session's identity). Per the Issue-Agent rule, only issues authored by `ottilibot/ottilibot_bot`, `@williott8411`, or `@ottilione` may be worked on/resolved — verify via the GitHub API before taking any issue into implementation. No issue is taken into implementation here; they are referenced for tracking only.

## Definition of done

- [x] Check A–F run and actual results recorded (A–E runnable here; G not runnable in this sandbox).
- [x] Each mutation M1–M20 applied on a throwaway branch, confirmed to fail the named assertion, then reverted; results recorded.
- [x] GitHub issues #75 and #76 created (done, prior session) and referenced; #89 and #90 also reference the additional gaps. No duplicate issues created.
- [x] Task prompt file (`TASK-PROMPT-test-suite-inspection.md`) delivered on a feature branch with a pull request against `main`.
- [x] No mutation or unrelated change is merged to `main`.

## Validation commands (summary)

```
pnpm ci:typecheck     # tsc --noEmit          (PASSED)
pnpm test:unit        # vitest run test/unit  (ci:test)  (PASSED: 367 passed, 1 skipped)
pnpm test:integration # vitest run test/integration (store suite skips without CLI) (CONFIRMED SKIPPED: 41 skipped)
pnpm ci:check         # lint + typecheck + test + build (PASSED; lint has no script → skipped)
pnpm sync:tui         # refresh test/fixtures/tui-commands.json (FAILS without a sibling alran-code checkout — documented gap #90)
```

## Notes

- `test/integration` and `test/e2e` require a built Alran CLI (`test/fixtures/fakeModel.ts` `findCli()`), which this workspace does not have. Treat skipped integration tests as a coverage gap (issue #75), not as a passing validation.
- README keyboard shortcuts were verified to match `package.json` `contributes.keybindings` exactly (open chat, new session, add selection, explain selection, pick model, plan mode, stop). No test asserts the actual key combinations — issue #76.
- Never commit or push directly to `main`; use a feature branch (`feat/`/`fix/`/`task/` prefix) and a pull request. Never force-push or rewrite shared branch history.
