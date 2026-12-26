# Task prompt: "Run a TUI Command…" should only list commands that open the TUI

## Problem

The **Alran: Run a TUI Command…** command (`alran.tuiCommand`, implemented in `src/host/commands.ts:426`) opens a Quick Pick whose placeholder says *"Open this Session in the TUI with…"*. Its list is hand-maintained:

```ts
['/rewind', '/edit', '/rename', '/history', '/tasks', '/add-dir', '/feedback', '/settings', '/statusline', '/theme', '/hotkeys']
```

Two things are wrong with it:

1. **It offers commands that never open the TUI.** `/tasks`, `/settings` and `/hotkeys` are handled natively by the extension's `SlashRouter` (`src/host/slash.ts` — `tasks` focuses the Agents view, `settings` opens editor settings, `hotkeys` opens keybindings). Choosing them from this picker passes them to `alran` as a terminal argument (`actions.openTui(picked.label)` → `alran --session … /tasks`), where they do nothing useful. The user picks a command expecting to open the session in the TUI with it, and nothing happens.
2. **It omits commands whose own descriptions say they open the TUI.** `src/shared/commands.ts` `CLIENT_COMMANDS` marks exactly these with the trailing phrase "(opens the TUI)": `/link`, `/statusline`, `/theme`, `/output-style`, `/ratelimit`, `/feedback`, `/rewind`, `/edit`, `/rename`, `/history`, `/add-dir`. The picker is missing `/link`, `/output-style` and `/ratelimit`.

The single source of truth for "this command opens the TUI" already exists: the description of each entry in `CLIENT_COMMANDS`. The picker list should be derived from it instead of maintained by hand.

## Required change

In `src/host/commands.ts`, rewrite the `alran.tuiCommand` handler so the Quick Pick offers **exactly** the `CLIENT_COMMANDS` entries whose `description` ends with `(opens the TUI)` (case-sensitive, as written), mapped to `{ label: `/${command.name}` }`, sorted alphabetically by name, keeping the existing placeHolder `"Open this Session in the TUI with…"`.

Extract the list-building into a small pure function (for example `tuiPickerItems(commands: readonly CommandView[]): { readonly label: string }[]`) so it can be unit-tested without VS Code.

Do **not** change `CLIENT_COMMANDS` descriptions, do **not** add or remove commands from it, and do **not** change what `openTui` does. Keep `/mascot` out (its description is "Visit the little man who lives in the TUI", not "(opens the TUI)").

Expected result after the change: the picker offers `/add-dir`, `/edit`, `/feedback`, `/history`, `/link`, `/output-style`, `/ratelimit`, `/rename`, `/rewind`, `/statusline`, `/theme` — and nothing else.

## Tests

- Add a unit test in `test/unit/commands.test.ts` covering the pure list-building function: it returns exactly the commands whose description ends with `(opens the TUI)`, sorted by name, each label prefixed with `/`.
- Run `pnpm test:unit` (vitest) and `pnpm typecheck` and confirm they pass.
- If you add a test that needs `CommandView` from `../shared/commands`, import from there.

## Delivery (repository rules)

- Work in a dedicated worktree on a feature branch `fix/tui-command-picker` created from `origin/main` (`main` is the default branch).
- Do not commit or push to `main`; push only the task branch.
- Commit message style: short imperative summary, then body describing problem/fix/scope, ending with:

  ```
  Co-Authored-By: Alran Code using nemotron-3.5-super-vl-120b-a12b <noreply@alran.dev>
  ```

- Open a pull request against `main` from the task branch. The PR description must state the problem, implementation, scope, risks, and exact validation commands with their actual results. Do not merge the PR yourself.

## Out of scope

- Rewriting the TUI command UI, changing `CLIENT_COMMANDS`, or altering `openTui`.
