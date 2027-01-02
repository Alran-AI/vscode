# Feature parity with the Alran Code TUI

The agent is always the Alran Code runtime (`alran acp`). This page records how each TUI capability reaches the editor.

| Route | Meaning |
| --- | --- |
| **ACP** | Provided by the agent over the Agent Client Protocol or Alran's ACP extensions |
| **CLI** | The extension runs an `alran` subcommand |
| **Native** | Implemented in the extension with the editor's own UI |
| **TUI** | ACP offers no equivalent, so the current Session opens in the real TUI in an integrated terminal and reattaches when the terminal closes |

`test/unit/commands.test.ts` fails if a public command of the TUI is not available in the extension — every TUI command must either be handled by the host (`CLIENT_COMMANDS`) or answered by the agent over ACP (`AGENT_HANDLED_COMMANDS`). It reads a snapshot of the TUI's commands, `test/fixtures/tui-commands.json`; run `pnpm sync:tui` with an `alran-code` (or `code`) checkout next to this repository, or set `ALRAN_CODE_ROOT=/path/to/alran-code`. When a checkout is there, the test also checks the snapshot against it; an `ALRAN_CODE_ROOT` that does not resolve fails the test instead of skipping.

## Slash commands

| Command | Route | In the editor |
| --- | --- | --- |
| `/help`, `/status`, `/doctor`, `/context`, `/usage`, `/skills`, `/mcp`, `/model`, `/compact` | ACP | Answered by the agent in the chat |
| `/new`, `/clear` | ACP | New Session tab |
| `/sessions`, `/resume` | ACP | Quick pick and Sessions view; history is replayed |
| `/fork` | ACP | Forks into a new tab |
| `/btw`, `/side` | ACP | Fork shown as a side tab, usable while the main turn runs |
| `/parent` | Native | Closes the side tab and returns to its parent |
| `/link` | TUI | Inter-session messaging — peers, messages, held approvals — opens in the real TUI |
| `/goal` | ACP | Goal bar and full `/goal` syntax, including `budget=` |
| `/plan` | ACP | Plan toggle; `on`, `off`, `status`, `view` |
| `/review` | ACP | Sends the TUI's review prompt |
| `/diff` | Native | Focuses the Changes view with every file change of the session |
| `/init` | ACP | Runs the runtime `init` Skill |
| `/ci` | CLI, Native | `ci status` and `ci doctor` run headless (`/ci status`, `/ci doctor`, palette **Alran: Show CI Fixer Status / Check CI Fixer Configuration**); `ci disable` turns it off with confirmation (`/ci disable`, **Alran: Turn Off CI Fixer**). Interactive setup `/ci init` stays in the TUI |
| `/steer` | ACP | Enter during a turn, or `/steer <message>` |
| `/queue` | ACP, Native | Persistent Runtime queue for text-only messages; local fallback for attachments and older CLIs |
| `/stop` | ACP | Stop button or `Esc` |
| `/permission` | ACP | Composer, status bar; `status`, `ask`, `auto`, `full` |
| `/retry` | Native | Retry button, or resends the last message |
| `/export` | Native | Saves the transcript as Markdown |
| `/transcript` | Native | Opens the transcript in an editor, with the editor's search |
| `/copy` | Native | Copies the last response |
| `/tasks` | ACP, TUI | Agents view lists sub-agents; background Bash tasks need the TUI |
| `/provider` | CLI | Capabilities view: list, add, remove, test, credential source, API key |
| `/plugin`, `/plugins`, `/store` | CLI, Native | The Plugin Store in a Quick Pick: Plugins, Skill Library, Installed, Stores; install, update, switch on or off, remove, details, add or remove a store. A Plugin that runs commands is approved first. Also in the Capabilities view |
| `/skills library [words]` | CLI, Native | The same Store, opened on the Skill Library and searched. `/skills` alone is answered by the agent |
| `/login`, `/logout` | CLI | In the editor: `alran auth login` runs without a terminal (browser or device code), `alran auth logout` revokes the session; Accounts menu |
| `/update`, `/mascot` | CLI | Integrated terminal; the agent reloads after an update |
| `/reload` | Native | Restarts the agent and reattaches open Sessions; Skills and Plugins you installed load in new chats |
| `/settings` | Native, TUI | Extension settings, `config.yaml`, or the TUI panel |
| `/hotkeys` | Native | Editor keyboard shortcuts |
| `/changelog` | Native, TUI | Opens the packaged changelog, or the TUI panel |
| `/quit`, `/exit` | Native | Closes the Session tab |
| `/suggestions` | Not applicable | Alran does not generate prompt suggestions for ACP clients |
| `/output-style` | Native | The answer style appended to the system prompt; choose it with `alran.outputStyle`, `/output-style`, or **Alran: Choose Answer Style…** |
| `/ratelimit` | Native | Retry behavior after provider throttling (429) or server errors (5xx); choose it with `alran.rateLimit`, `/ratelimit`, or **Alran: Set Retry Behavior…** |
| `/rewind`, `/edit`, `/add-dir`, `/statusline`, `/theme` | TUI | ACP has no equivalent |
| `/rename` | Native | Renames the session as shown in the Sessions view and tab title, no terminal |
| `/history` | Native | Lists the session's restorable turns in a scratch editor, no terminal |
| `/feedback` | Native | Prompt input box sends `alran feedback <message>` to the CLI, no terminal opened |

Skills appear as slash commands, as in the TUI. Built-in names take priority over Skills with the same name.

## Account commands

| Command | Route | In the editor |
| --- | --- | --- |
| `alran auth login` (`--device`, `--api-key`) | CLI | Sign-in notification with cancel; device code page opens with the code filled in; API key from a password box via stdin |
| `alran auth status` | CLI | Account view, status bar tooltip, Accounts menu |
| `alran auth switch-company`, `alran config company` | CLI | **Alran: Switch Company…** |
| `alran config project` | CLI | **Alran: Choose Project…** |
| `alran config model`, `alran models --set-default` | CLI | **Alran: Choose Default Model…**, star button in the model picker |
| `alran models` | CLI | Prices and availability in the model picker and the Account view |
| `alran usage` | CLI | Credit and this month's spending in the Account view |
| `alran billing` | CLI | Plan and payment method in the Account view; **Alran: Add Credit and Manage Billing** |
| `alran provider …` | CLI | Capabilities view |
| `alran plugin search`, `info`, `install`, `update`, `remove`, `enable`, `disable`, `list`, `marketplace …` | CLI | Plugin Store, Capabilities view |
| `alran skills list`, `search`, `info`, `install`, `update`, `remove` | CLI | Skill Library |
| `alran telemetry status`, `preview` | CLI | Output channel |

## Other capabilities

| Capability | Route | In the editor |
| --- | --- | --- |
| Streaming text, reasoning, tool calls, diffs | ACP | Chat transcript |
| Programmatic Tool Calling | ACP | `run_code` groups its child calls |
| Permission requests | ACP | Inline cards, notifications, activity bar badge |
| `ask_user` questionnaires | ACP | Inline forms, including multi-select and Other |
| Plan review | ACP | Plan card, opens in an editor |
| Images | ACP | Paste, drop, or attach |
| Plugin mentions | ACP | `@` inserts the durable `plugin://` form |
| Session MCP servers | ACP | `alran.mcpServers` |
| Context and cost | ACP | Composer meter and status bar |
| System prompt overrides | CLI flags | `alran.systemPrompt` and related settings |
| `--lane` | CLI flag | `alran.lane` |
| Terminal titles, OSC notifications | Native | Status bar, tab status, `alran.notifications.*` |
| Telemetry inspection | CLI | **Alran: Show Telemetry Status**, **Preview Telemetry Payload** |
| Headless `alran exec <command>` | Native | Runs `alran exec <command>` in an integrated terminal via the palette command **Alran: Run Shell Command…** or `/exec <command>`; a non-zero exit code is reported as an error |
| `@alran` in the editor's Chat view | ACP | One Alran session per chat conversation, continued in the Alran panel |
| Terminal UI | Native | *Alran Code* terminal profile |

## Editor-only additions

Change tracking with diff and revert, proposed-edit preview in the diff editor, Quick Fix and code actions, selection and terminal context, clickable file references, code block actions, and a chat tab in the editor area.

## Behaviour that differs from the TUI

These follow from what ACP exposes today. Fixing them belongs in Alran's ACP layer (`packages/tui/src/acp`).

**Runtime-queued turns appear by replay.** Current CLIs expose the durable queue through ACP (`queue/list`, `enqueue`, `update`, `delete`, and `steer`) and stream queue changes to the extension. Text-only queued messages therefore survive closing the editor and stay in sync with other Alran clients. ACP's queue API does not accept composer attachments: messages with files or images use the extension's local queue and are not persisted across a window close. A Runtime-queued turn is not a normal ACP prompt, so its transcript is made visible by replay rather than token-by-token streaming.

**Detached turns appear by replay.** Goal auto-continuation and questionnaire continuations run without a `session/prompt`, so ACP does not stream them. The extension shows "working in the background" and replays the persisted history as they progress, so output arrives in steps rather than token by token.

**Side conversations persist.** ACP has only a normal fork, so `/btw` Sessions show up in Session lists, unlike the TUI's hidden side Sessions.

**No additional directories.** Alran's ACP layer rejects `additionalDirectories`, so `/add-dir` needs the TUI.

**Changes made by commands.** Files changed by a shell command are listed, but their original text is known only if they are tracked by Git, and revert is unavailable for them.

**Permission mode is per process.** As in Alran's ACP layer, changing it applies to every open Session in the window.
