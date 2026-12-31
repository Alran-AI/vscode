import type { CommandView } from './types';

/**
 * Every TUI slash command that is not delivered by the agent through ACP. The
 * host implements each natively; commands the TUI alone can perform reopen the
 * current Session in the real TUI. See docs/feature-parity.md.
 */
export const CLIENT_COMMANDS: readonly CommandView[] = [
  { name: 'new', description: 'Start a fresh session in the current workspace', source: 'client' },
  { name: 'clear', description: 'Start a fresh session (alias of /new)', source: 'client' },
  { name: 'sessions', description: 'Search, resume, and manage sessions', hint: '[query]', source: 'client' },
  { name: 'resume', description: 'Resume a session (alias of /sessions)', hint: '[query]', source: 'client' },
  { name: 'fork', description: 'Fork this session into a new one', source: 'client' },
  { name: 'btw', description: 'Ask a side question without interrupting the running task', hint: '[question]', source: 'client' },
  { name: 'side', description: 'Ask a side question (alias of /btw)', hint: '[question]', source: 'client' },
  { name: 'parent', description: 'Return from a side conversation to its parent', source: 'client' },
  { name: 'link', description: 'Message other Alran sessions: peers, messages and held approvals (opens the TUI)', hint: '[list|send <session> <text>|held|approve <id>|deny <id>|name <name>|inbound <policy>|log]', source: 'client' },
  { name: 'goal', description: 'Start or manage the current Session Goal', hint: '<objective | pause | resume | edit | clear | budget=>', source: 'client' },
  { name: 'plan', description: 'Switch Plan Mode or view the latest Plan', hint: '[on | off | status | view]', source: 'client' },
  { name: 'review', description: 'Review staged, unstaged, and untracked local changes', source: 'client' },
  { name: 'diff', description: 'Review every file change in this session with diffs', source: 'client' },
  { name: 'ci', description: 'Set up and manage the CI Fixer for this repository', hint: '[init | status | doctor | disable]', source: 'client' },
  { name: 'retry', description: 'Resend the last message after a failed response', source: 'client' },
  { name: 'steer', description: 'Steer current work without interrupting it', hint: '<message>', source: 'client' },
  { name: 'queue', description: 'Queue a message to run after the current response', hint: '<message>', source: 'client' },
  { name: 'stop', description: 'Interrupt the running turn', source: 'client' },
  { name: 'permission', description: 'Choose or inspect the permission mode', hint: '[status | ask | auto | full]', source: 'client' },
  { name: 'export', description: 'Export the current Session as Markdown', hint: '[path.md]', source: 'client' },
  { name: 'transcript', description: 'Browse and search the full conversation', source: 'client' },
  { name: 'copy', description: 'Copy last response as Markdown', source: 'client' },
  { name: 'tasks', description: 'Inspect background agents and Runtime tasks', source: 'client' },
  { name: 'provider', description: 'View providers and edit Alran credentials', source: 'client' },
  { name: 'plugin', description: 'Plugin Store: browse, install, update and manage Plugins and Skills', hint: '[filter]', source: 'client' },
  { name: 'plugins', description: 'Plugin Store (alias of /plugin)', hint: '[filter]', source: 'client' },
  { name: 'store', description: 'Plugin Store (alias of /plugin)', hint: '[filter]', source: 'client' },
  { name: 'login', description: 'Sign in to use Alran Code Agent features', source: 'client' },
  { name: 'logout', description: 'Sign out', source: 'client' },
  { name: 'update', description: 'Check for and install an Alran update', source: 'client' },
  { name: 'changelog', description: 'Show the packaged Alran update history', source: 'client' },
  { name: 'settings', description: 'Open Alran preferences (config.yaml and extension settings)', source: 'client' },
  { name: 'suggestions', description: 'Next-message suggestions (TUI only)', hint: '[on | off]', source: 'client' },
  { name: 'statusline', description: 'Configure the TUI status line (opens the TUI)', source: 'client' },
  { name: 'theme', description: 'Choose the TUI color theme (opens the TUI)', source: 'client' },
  { name: 'output-style', description: 'Choose the answer style appended to the system prompt (opens the TUI)', hint: '[default | concise | explanatory | <style text>]', source: 'client' },
  { name: 'ratelimit', description: 'Choose retry behavior or a fixed retry interval for provider throttling (opens the TUI)', hint: '[default|none|once|infinite] [interval, e.g. 500ms]', source: 'client' },
  { name: 'hotkeys', description: 'Open keyboard shortcuts', source: 'client' },
  { name: 'reload', description: 'Restart the agent and reload configuration (new chats load new Plugins and Skills)', source: 'client' },
  { name: 'feedback', description: 'Send redacted product feedback headlessly (no terminal)', hint: '<message>', source: 'client' },
  { name: 'rewind', description: 'Rewind this Session (opens the TUI)', source: 'client' },
  { name: 'edit', description: 'Edit an earlier message (opens the TUI)', source: 'client' },
  { name: 'rename', description: 'Rename this Session (opens the TUI)', hint: '[title]', source: 'client' },
  { name: 'history', description: 'Browse Session history (opens the TUI)', source: 'client' },
  { name: 'add-dir', description: 'Add a workspace directory (opens the TUI)', hint: '<path>', source: 'client' },
  { name: 'mascot', description: 'Visit the little man who lives in the TUI', source: 'client' },
  { name: 'quit', description: 'Close this session tab', source: 'client' },
  { name: 'exit', description: 'Close this session tab (alias of /quit)', source: 'client' },
];

/**
 * Commands whose slash handler reopens the current Session in the terminal TUI.
 * Keep names in sync with the `tui()` handlers in src/host/slash.ts; /ci is
 * listed with its required `init` argument because the other /ci actions are native.
 */
export interface TuiCommandChoice {
  readonly name: string;
  readonly args?: string;
  readonly description: string;
}

export const TUI_COMMANDS: readonly TuiCommandChoice[] = [
  { name: 'add-dir', description: 'Add a directory to the current session' },
  { name: 'ci', args: 'init', description: 'Initialize the CI Fixer in the TUI' },
  { name: 'edit', description: 'Edit a file from this session in the TUI' },
  { name: 'link', description: 'Manage links between Alran sessions' },
  { name: 'output-style', description: 'Choose the answer style' },
  { name: 'ratelimit', description: 'Set retry behavior for provider throttling' },
  { name: 'rewind', description: 'Rewind this session' },
  { name: 'statusline', description: 'Configure the TUI status line' },
  { name: 'theme', description: 'Choose the TUI color theme' },
];

/** Commands the agent answers itself must keep working through ACP. */
export const AGENT_HANDLED_COMMANDS: ReadonlySet<string> = new Set([
  'help',
  'init',
  'model',
  'status',
  'doctor',
  'context',
  'skills',
  'mcp',
  'usage',
  'compact',
]);

export interface SlashInvocation {
  readonly name: string;
  readonly args: string;
}

export function parseSlash(text: string): SlashInvocation | undefined {
  const match = /^\/([^\s/]+)(?:\s+([\s\S]*?))?\s*$/u.exec(text);
  if (!match?.[1]) return undefined;
  return { name: match[1], args: match[2]?.trim() ?? '' };
}

export function mergeCommands(agent: readonly CommandView[]): CommandView[] {
  const clientNames = new Set(CLIENT_COMMANDS.map((command) => command.name));
  const combined = [
    ...agent.filter((command) => !clientNames.has(command.name)),
    ...CLIENT_COMMANDS,
  ];
  return combined.sort((left, right) => {
    const rank = (command: CommandView) => (command.source === 'skill' ? 1 : 0);
    return rank(left) - rank(right) || left.name.localeCompare(right.name);
  });
}

/** Which icon the chat's slash-command menu shows for a command, by where it is handled. */
const COMMAND_MENU_ICON: Readonly<Record<CommandView['source'], 'wand' | 'sparkle' | 'terminal'>> = {
  agent: 'sparkle',
  client: 'terminal',
  skill: 'wand',
};

/** The menu icon for a command: `sparkle` for agent-answered commands, `terminal` for commands this extension implements, `wand` for Skills. */
export function commandMenuIcon(source: CommandView['source']): 'wand' | 'sparkle' | 'terminal' {
  return COMMAND_MENU_ICON[source];
}

/** `/goal` argument grammar from the TUI: an objective, an action, or `budget=`. */
export type GoalCommand =
  | { readonly action: 'show' }
  | { readonly action: 'pause' | 'resume' | 'clear' | 'help' }
  | { readonly action: 'edit'; readonly objective?: string }
  | { readonly action: 'budget'; readonly tokenBudget: number | null }
  | { readonly action: 'create'; readonly objective: string; readonly tokenBudget?: number };

export function parseGoalArgs(args: string): GoalCommand | { readonly error: string } {
  const trimmed = args.trim();
  if (!trimmed) return { action: 'show' };
  const [first = '', ...rest] = trimmed.split(/\s+/u);
  const lower = first.toLowerCase();
  if (lower === 'pause' || lower === 'resume' || lower === 'clear' || lower === 'help') {
    return { action: lower };
  }
  if (lower === 'edit') {
    const objective = rest.join(' ').trim();
    return objective ? { action: 'edit', objective } : { action: 'edit' };
  }
  if (lower.startsWith('budget=')) {
    const value = first.slice('budget='.length);
    if (value.toLowerCase() === 'clear') return { action: 'budget', tokenBudget: null };
    const tokens = parseTokenCount(value);
    return tokens === undefined
      ? { error: `Invalid token budget: ${value}. Use a value such as 50K, or budget=clear.` }
      : { action: 'budget', tokenBudget: tokens };
  }
  return { action: 'create', objective: trimmed };
}

export function parseTokenCount(value: string): number | undefined {
  const match = /^(\d+(?:\.\d+)?)([kKmM]?)$/u.exec(value.trim());
  if (!match?.[1]) return undefined;
  const scale = { '': 1, k: 1_000, m: 1_000_000 }[(match[2] ?? '').toLowerCase()] ?? 1;
  const tokens = Math.round(Number(match[1]) * scale);
  return Number.isFinite(tokens) && tokens > 0 ? tokens : undefined;
}
