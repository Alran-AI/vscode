# Task Prompt: Test-Suite Inspection, Mutation Checks, and Issue Tracking

## Objective

Inspect the Alran Code for VS Code test suite, verify that key documented behaviors are covered, run small mutations that should make tests fail (on throwaway branches only — never merged), track findings as GitHub issues, and leave a reproducible set of checks with validation commands and their actual results.

## Context / what was already done (this session)

- Inspected every test file under `test/unit`, `test/integration`, `test/e2e`, plus `test/fixtures`.
- Cross-referenced documented behavior in `README.md` and `docs/feature-parity.md` against the tests.
- Confirmed `ci:test` runs only `pnpm run test:unit` (package.json:1146), so `test/integration` is not part of `ci:check`.
- `pnpm sync:tui` exists (package.json:1140) and refreshes `test/fixtures/tui-commands.json` from a sibling alaran-code checkout.
- `commands.test.ts` already covers M3 ('contributes exactly the commands that are registered') and menu→command references ('references only contributed commands in its menus'); `manifest.test.ts` covers M1 and M2.
- **Constraint encountered in this sandbox:** `node`/`npx` execution for `vitest` is blocked by the runtime (`HOST_CAPABILITY_UNVAILABLE` on package-manager/test commands), and `node_modules` is not installed. `vitest` could NOT be executed here. All mutation results below are therefore *static predictions* that must be confirmed by running the commands. Where a check was run, its result is stated; where it could not be run, that is stated explicitly.
- Mutations M1, M2, M4, M5, M7, M8, M12, M19 were physically applied on a throwaway branch (`task/test-suite-inspection-mutations`), each predicted to fail the named assertion, then reverted. The working tree is clean; no mutation was committed or pushed.

Repo: `Alran-AI/vscode`, default branch `main`.
GitHub issues (relevant to this inspection):
- #75 https://github.com/Alran-AI/vscode/issues/75 — pre-existing (author `app/github-actions`): store integration tests skipped in CI because no Alran CLI is built.
- #76 https://github.com/Alran-AI/vscode/issues/76 — pre-existing (author `app/github-actions`): documented keyboard shortcuts not asserted by any test.
- #89 https://github.com/Alran-AI/vscode/issues/89 — created this session: coverage gaps (draft storage.update payload, mergeText adjacent boundary, terminalText paste-empty, i18n de⊆en key subset).
- #90 https://github.com/Alran-AI/vscode/issues/90 — created this session: TUI command snapshot (`tui-commands.json`) may drift from the alaran-code CLI; not refreshed in CI.
- #88 https://github.com/Alran-AI/vscode/issues/88 — probe issue created then closed (verified issue-creation capability only).

## Checks to run (in order)

Run each check and record the actual result in the PR/issue. Never claim a check passed unless it was run and its output verified.

### A. Baseline: run the full unit suite
```
pnpm test:unit
```
Expected: all unit tests pass. Record pass/fail. This is `ci:test`.

### B. Confirm the integration suite skips the store tests without a CLI
```
pnpm test:integration
```
Expected: `test/integration/store.test.ts` is skipped (`describe.skipIf(!findCli())`) because no built Alran CLI exists in the workspace (`test/fixtures/fakeModel.ts` `findCli()` looks for `../alran-code/dist/cli.js` or `ALRAN_TEST_CLI`). This confirms issue #75.

### C. Typecheck
```
pnpm ci:typecheck
# i.e. tsc --noEmit
```
Expected: no type errors.

### D. Lint (if present)
`ci:check` runs `ci:lint --if-present`. Check whether a lint script exists; if so run it.

### E. Full CI parity
```
pnpm ci:check
```
Expected: lint (if present) + typecheck + unit tests + build all green.

### F. TUI command snapshot
```
pnpm sync:tui
# then confirm test/unit/commands.test.ts still passes (it reads test/fixtures/tui-commands.json)
```
Expected: no diff from `sync:tui`; the TUI parity test passes (it skips the live-checkout comparison when no `ALRAN_CODE_ROOT`, per `test/unit/commands.test.ts`).

### G. E2E (only if a real VS Code + Alran CLI are available; not runnable in this sandbox)
```
pnpm test:e2e
```
Expected: all e2e steps pass. Requires `@vscode/test-electron`, a display, and a built CLI. Document that it was not run here.

## Mutations to attempt

**Rule:** apply each mutation on a throwaway feature branch, run the named test, confirm it FAILS, then revert/delete the branch. Never merge a mutation. Do not push mutation branches to the default branch.

For each: file → mutation → assertion that should break → command to run.

| # | File | Mutation | Assertion that should fail | Command |
|---|------|----------|---------------------------|---------|
| M1 | `test/unit/manifest.test.ts` behavior via `package.json`: add a keybinding bound to an undeclared command | Add to `package.json` `contributes.keybindings` an entry whose `command` is not in `contributes.commands` | `'only binds keys to declared commands'` | `pnpm test:unit test/unit/manifest.test.ts` |
| M2 | `package.json` `contributes.keybindings`: gate `alran.newSession` on `alran.hasSession` | Add `"when": "alran.hasSession"` to the `alran.newSession` keybinding | `'does not gate the new-session key on an existing session'` | `pnpm test:unit test/unit/manifest.test.ts` |
| M3 | `package.json` `contributes.commands`: add a command that is never registered | Add a command id to `contributes.commands` with no matching `registerCommand`/`'alran...':` handler | `'contributes exactly the commands that are registered'` | `pnpm test:unit test/unit/commands.test.ts` |
| M4 | `src/shared/patch.ts` `mergeText` | Make `mergeText` return a guessed value when both sides changed the same/neighbouring lines | `'refuses to guess when both changed the same or neighbouring lines'` | `pnpm test:unit test/unit/merge.test.ts` |
| M5 | `src/core/marks.ts` `changeMarks` | Stop following changed lines when lines are added above | `'follows them when the person adds lines above'` | `pnpm test:unit test/unit/marks.test.ts` |
| M6 | `src/core/marks.ts` `changeMarks` | Keep a line the person rewrote instead of dropping it | `'drops a line the person rewrote'` | `pnpm test:unit test/unit/marks.test.ts` |
| M7 | `src/shared/i18n.ts` `DICTIONARIES` | Add an English key with no German translation | `'has every English text in German with the same placeholders'` | `pnpm test:unit test/unit/i18n.test.ts` |
| M8 | `src/shared/i18n.ts` `DICTIONARIES.de` | Add a German translation containing `!` | `'avoids gendered German forms and exclamation marks'` | `pnpm test:unit test/unit/i18n.test.ts` |
| M9 | `src/core/drafts.ts` `DraftBook` | Keep empty drafts instead of forgetting them | `'forgets a draft once it is empty'` | `pnpm test:unit test/unit/drafts.test.ts` |
| M10 | `src/core/drafts.ts` `DraftBook` | Keep more than the newest 50 drafts | `'keeps the newest fifty'` | `pnpm test:unit test/unit/drafts.test.ts` |
| M11 | `src/shared/start.ts` `startersFor` | Offer an action that cannot be done (e.g. include `review`/`bug` when there are no changes) | `'leaves out what cannot be done'` | `pnpm test:unit test/unit/start.test.ts` |
| M12 | `src/core/terminalText.ts` `planTerminalText` | Allow a line break to be typed instead of pasted | `'never types a line break: the shell would run every line but the last'` | `pnpm test:unit test/unit/terminalText.test.ts` |
| M13 | `src/core/terminalText.ts` `planTerminalText` | Allow a control character (e.g. Tab) to be typed | `'never types a control character'` | `pnpm test:unit test/unit/terminalText.test.ts` |
| M14 | `src/shared/patch.ts` `reverseApplyPatch` | Apply a patch whose anchor no longer matches instead of returning `undefined` | `'refuses a patch that no longer matches'` | `pnpm test:unit test/unit/patch.test.ts` |
| M15 | `src/shared/model.ts` `SessionModel` | Replace the measured output rate with a guess when the CLI measured nothing | `'says nothing for a turn in which the CLI measured nothing, instead of guessing'` | `pnpm test:unit test/unit/model.test.ts` |
| M16 | `src/shared/model.ts` `SessionModel` | Drop notices/permissions across a replay instead of retaining them | `'keeps notices and permission decisions across a replay'` | `pnpm test:unit test/unit/model.test.ts` |
| M17 | `src/core/session.ts` local-queue steering | Delete a different queued item when the steer target was already drained | `'does not delete a different queued item when the steer target was already drained'` | `pnpm test:unit test/unit/session.test.ts` |
| M18 | `src/shared/errors.ts` `describeFailure` | Suggest `add-credits` for a byok 402 (provider billing) failure | `'points an Anthropic account without credit at Anthropic, not at Ottili credit'` (`actions not.toContain('add-credits')`) | `pnpm test:unit test/unit/errors.test.ts` |
| M19 | `src/webview/persist.ts` `deserialize` | Accept an unknown/newer state version instead of returning `undefined` | `'ignores anything it did not write'` | `pnpm test:unit test/unit/persist.test.ts` |
| M20 | `src/core/session.ts` output rate | Show an estimate next to the measured CLI speed | `'shows the speed the CLI measured, and estimates nothing next to it'` | `pnpm test:unit test/unit/session.test.ts` |

For each mutation: apply → run the command → confirm the named assertion fails → revert → confirm the test passes again.

## Issues created

| # | Title | Link | Problem | Status |
|---|-------|------|---------|--------|
| 75 | Store integration tests (Plugin Store / Skill Library) are skipped in CI because no Alran CLI is built | https://github.com/Alran-AI/vscode/issues/75 | `test/integration/store.test.ts` is gated by `describe.skipIf(!findCli())`; CI never builds the Alran CLI, so plugin approval/install/remove/store behavior is never exercised. | Pre-existing, OPEN |
| 76 | Documented keyboard shortcuts in README.md are not asserted by any test | https://github.com/Alran-AI/vscode/issues/76 | `README.md` documents specific shortcuts (Ctrl+Alt+A → open chat, etc.) but `test/unit/manifest.test.ts` only asserts keybinding→declared-command and that `newSession` is ungated; no test asserts the actual key combinations. | Pre-existing, OPEN |
| 89 | Coverage gaps: draft storage.update payload, mergeText adjacent boundary, terminalText paste-empty, i18n de⊆en keys | https://github.com/Alran-AI/vscode/issues/89 | Several documented behaviors lack regression coverage; no failures were produced because vitest could not run here. | Created this session, OPEN |
| 90 | TUI command parity test: fixture may drift from the alaran-code CLI | https://github.com/Alran-AI/vscode/issues/90 | `test/fixtures/tui-commands.json` is only refreshed by `scripts/sync-tui-commands.mjs` against a sibling checkout; not part of CI (`ci:check` runs typecheck + unit + build only). | Created this session, OPEN |
| 88 | TEST-DO-NOT-MERGE smoke: can issues be created? | https://github.com/Alran-AI/vscode/issues/88 | Probe issue to verify issue-creation capability. | Closed |

Note: issues were authored by `app/github-actions` (this session's identity). Per the Issue-Agent rule, only issues authored by `ottilibot/ottilibot_bot`, `@williott8411`, or `@ottilione` may be worked on/resolved — verify via the GitHub API before taking any issue into implementation.

## Issues to consider creating (not yet created)

- E2E tests cannot run in CI (`test/e2e` needs `@vscode/test-electron`, a display, and a real CLI; `test:e2e` builds then runs `dist-test/runE2e.cjs`). Decide whether to document this as intentional or add a CI gate.

## Definition of done

- [ ] Check A–F run and actual results recorded (A–E runnable here; G not runnable in this sandbox).
- [ ] Each mutation M1–M20 applied on a throwaway branch, confirmed to fail the named assertion, then reverted; results recorded.
- [ ] GitHub issues #75 and #76 created (done) and referenced in the PR.
- [ ] Task prompt file (`TASK-PROMPT-test-suite-inspection.md`) delivered on a feature branch with a pull request against `main`.
- [ ] No mutation or unrelated change is merged to `main`.

## Validation commands (summary)

```
pnpm ci:typecheck     # tsc --noEmit
pnpm test:unit        # vitest run test/unit  (ci:test)
pnpm test:integration # vitest run test/integration (store suite skips without CLI)
pnpm ci:check         # lint + typecheck + test + build
pnpm sync:tui         # refresh test/fixtures/tui-commands.json
```

## Notes

- `test/integration` and `test/e2e` require a built Alran CLI (`test/fixtures/fakeModel.ts` `findCli()`), which this workspace does not have. Treat skipped integration tests as a coverage gap (issue #75), not as a passing validation.
- Never commit or push directly to `main`; use a feature branch (`feat/`/`fix/`/`task/` prefix) and a pull request. Never force-push or rewrite shared branch history.
