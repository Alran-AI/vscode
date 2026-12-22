/**
 * Messages a host would send, one list per screen state. Test data only: none of it is ever shown
 * to a person using the extension.
 */
// Recent, so that a running state does not read as stalled for months.
const now = Date.now() - 2000;

const meta = (overrides = {}) => ({
  id: 's1',
  title: 'Fix the parser',
  cwd: '/work/demo',
  status: 'idle',
  commands: [],
  config: [
    { id: 'model', name: 'Model', currentValue: 'werk', options: [{ value: 'werk', name: 'Werk 1.1' }] },
    { id: 'thinkingEffort', name: 'Effort', currentValue: 'medium', options: [{ value: 'medium', name: 'Medium' }] },
    { id: 'permissionMode', name: 'Permissions', currentValue: 'auto', options: [{ value: 'auto', name: 'Auto' }] },
  ],
  modes: [
    { id: 'default', name: 'Default' },
    { id: 'plan', name: 'Plan' },
  ],
  currentModeId: 'default',
  queue: [],
  delegation: [],
  ...overrides,
});

const preferences = { enterWhileRunning: 'steer', showThinking: true, includeActiveFile: true, sendShortcut: 'enter' };

const base = [
  { type: 'preferences', preferences },
  { type: 'connection', connection: { state: 'connected' } },
  { type: 'account', account: { state: 'signed-in', name: 'Test Person' } },
];

const conversation = [
  { kind: 'user', id: 'u1', content: [{ type: 'text', text: 'Take a look at the parser and fix the off-by-one.' }], timestamp: now },
  { kind: 'thought', id: 'th1', text: 'Reading the parser first.', streaming: false, timestamp: now },
  { kind: 'tool', id: 't1', name: 'read', title: 'Read src/parser.ts', toolKind: 'read', status: 'completed', blocks: [], locations: ['src/parser.ts'], input: { path: 'src/parser.ts' }, timestamp: now, endedAt: now + 400 },
  { kind: 'tool', id: 't2', name: 'glob', title: 'Find test/**/parser*', toolKind: 'search', status: 'failed', blocks: [], locations: [], input: { pattern: 'test/**/parser*' }, output: 'No such directory: test', timestamp: now, endedAt: now + 100 },
  { kind: 'assistant', id: 'a1', text: 'The loop stops one element early. I will run the tests to confirm it.\n\n```ts\nfor (let i = 0; i < rows.length; i += 1) {}\n```', streaming: false, timestamp: now },
];

const permission = {
  kind: 'permission',
  id: 'p1',
  title: 'Run command',
  toolName: 'bash',
  toolKind: 'execute',
  input: { command: 'npm test -- parser' },
  locations: [],
  options: [
    { id: 'once', name: 'Allow once', kind: 'allow_once' },
    { id: 'always', name: 'Always allow', kind: 'allow_always' },
    { id: 'reject', name: 'Reject', kind: 'reject_once' },
  ],
  timestamp: now,
};

const tabs = (status, outcome) => ({
  type: 'tabs',
  activeId: 's1',
  tabs: [
    { id: 's1', title: 'Fix the parser', status, ...(outcome ? { outcome } : {}) },
    { id: 's2', title: 'Write the release notes', status: 'idle', outcome: 'done' },
  ],
});

const row = (id, label, extra = {}) => ({ id, label, clickable: true, actions: [], ...extra });
const page = (name, rows, toolbar = []) => [
  ...base,
  tabs('idle', 'done'),
  { type: 'snapshot', snapshot: { meta: meta(), items: conversation } },
  { type: 'badges', badges: { sessions: 12, changes: 0, agents: 0 } },
  { type: 'showPage', page: name },
  { type: 'panel', view: { page: name, title: name, rows, toolbar } },
];
const refresh = { id: 'r', label: 'Refresh', icon: 'refresh' };

export const STATES = {
  sessions: page(
    'sessions',
    [
      row('sessions:open', 'Open now', { group: true, clickable: false, children: [row('s1', 'Fix the parser', { context: 'session.open', description: 'open', icon: 'loading~spin' })] }),
      row('sessions:earlier', 'Earlier', {
        group: true,
        clickable: false,
        children: ['Work on the billing backend modules', 'Merge all open pull requests', 'Make the release checklist green', 'Why is the nvme mount still needed', 'Port the old settings screen', 'Improve the calm transcript'].map((label, i) =>
          row('e' + i, label, { context: 'session', description: (i + 1) * 3 + 'm ago', icon: 'comment-discussion', actions: [{ id: 'f', label: 'Fork', icon: 'repo-forked' }] }),
        ),
      }),
    ],
    [{ id: 'n', label: 'New session', icon: 'add' }, refresh],
  ),
  capabilities: page('capabilities', [
    row('g1', 'Skills', { group: true, context: 'group.skills', children: [row('k1', '/ci-fixer', { description: 'Repair red CI runs automatically' }), row('k2', '/code-review', { description: 'Review local changes, commits and pull requests' })] }),
    row('g2', 'MCP Servers', { group: true, context: 'group.mcp', children: [row('m1', 'GitHub', { icon: 'circle-filled', clickable: false }), row('m2', 'Stripe', { icon: 'circle-outline', clickable: false })] }),
    row('g3', 'Plugins', { group: true, context: 'group.plugins', children: [row('p1', 'AGI Super Skills', { context: 'plugin.enabled', clickable: false }), row('p2', 'Agentic SDLC', { context: 'plugin.available', clickable: false, actions: [{ id: 'i', label: 'Install', icon: 'cloud-download' }] })] }),
  ], [refresh]),
  account: page('account', [
    row('a1', 'Test Person', { key: 'account.user', icon: 'account', clickable: false }),
    row('a2', 'Company', { key: 'account.company', icon: 'organization', description: 'example-company' }),
    row('a3', 'Project', { key: 'account.project', icon: 'project', description: 'Default project' }),
    row('a4', 'Default model', { key: 'account.model', icon: 'hubot', description: 'Werk 1.1' }),
    row('a5', 'Credit', { key: 'account.credits', icon: 'credit-card', description: '$12.40 available' }),
    row('a6', 'Anthropic key', { key: 'account.anthropicKey', icon: 'warning', description: 'not added' }),
    row('a7', 'Charged', { key: 'account.month', icon: 'graph', description: '$0.79', clickable: false }),
    row('a8', 'Billing', { key: 'account.billing', icon: 'link-external', description: 'Prepaid credit' }),
    row('a9', 'Extension', { key: 'account.extension', icon: 'versions', description: '1.1.0', clickable: false }),
  ], [refresh]),

  start: [
    ...base,
    { type: 'tabs', activeId: 's1', tabs: [{ id: 's1', title: '', status: 'idle' }] },
    { type: 'snapshot', snapshot: { meta: meta({ title: '' }), items: [] } },
    { type: 'badges', badges: { sessions: 12, changes: 0, agents: 0 } },
    {
      type: 'start',
      view: {
        lastSession: { id: 'old', title: 'Fix the line wrapping in the terminal view', updatedAt: new Date(Date.now() - 300_000).toISOString() },
        facts: { hasFolder: true, hasAgentsFile: false, hasChanges: true, hasTestScript: true, hasActiveFile: true, hasEarlierSessions: true },
      },
    },
  ],
  working: [
    ...base,
    tabs('awaiting-input'),
    { type: 'snapshot', snapshot: { meta: meta({ status: 'awaiting-input', usage: { used: 36_000, size: 200_000 } }), items: [...conversation, permission] } },
    { type: 'activeFile', label: 'src/parser.ts' },
    { type: 'badges', badges: { sessions: 12, changes: 4, agents: 0 } },
  ],
  answered: [
    ...base,
    tabs('idle', 'done'),
    { type: 'snapshot', snapshot: { meta: meta({ usage: { used: 176_000, size: 200_000 } }), items: conversation } },
    { type: 'badges', badges: { sessions: 12, changes: 4, agents: 1 } },
  ],
  failed: [
    ...base,
    tabs('idle', 'failed'),
    {
      type: 'snapshot',
      snapshot: {
        meta: meta(),
        items: [
          conversation[0],
          { kind: 'notice', id: 'n1', level: 'error', text: '402 insufficient credit', failure: { kind: 'credits', title: 'No credit left', detail: 'Add credit, or use your own provider.', actions: ['add-credits', 'retry', 'show-logs'] }, timestamp: now },
          { kind: 'question', id: 'q1', message: 'Which parser should the tests cover?', fields: [{ id: 'choice', title: 'Parser', type: 'single', required: true, otherFieldId: 'other', options: [{ value: 'a', label: 'The line parser' }, { value: 'b', label: 'The argument parser', description: 'used by the command line' }] }], timestamp: now },
        ],
      },
    },
  ],
  busy: [
    ...base,
    tabs('running'),
    {
      type: 'snapshot',
      snapshot: {
        meta: meta({
          status: 'running',
          goal: { objective: 'Keep the parser tests green while the line wrapping is rewritten', status: 'active', tokenBudget: 200_000, tokensUsed: 46_000 },
          queue: [
            { id: 'q1', text: 'Then update the changelog with what you changed in the parser' },
            { id: 'q2', text: 'and run the linter' },
          ],
        }),
        items: conversation,
      },
    },
  ],
  detached: [
    ...base,
    tabs('detached'),
    { type: 'snapshot', snapshot: { meta: meta({ status: 'detached', detachedBy: 'tui' }), items: conversation } },
  ],
  broken: [
    { type: 'preferences', preferences },
    { type: 'connection', connection: { state: 'error', detail: "Error: Cannot find module '/usr/lib/node_modules/alran/cli.js'" } },
    { type: 'tabs', tabs: [] },
    { type: 'snapshot', snapshot: null },
  ],
  changes: [
    ...base,
    tabs('idle', 'done'),
    { type: 'snapshot', snapshot: { meta: meta(), items: conversation } },
    { type: 'badges', badges: { sessions: 12, changes: 3, agents: 0 } },
    { type: 'showPage', page: 'changes' },
    {
      type: 'changes',
      view: {
        branch: 'fix/parser-off-by-one',
        turns: [],
        files: [
          {
            path: '/work/demo/src/parser.ts', name: 'parser.ts', folder: 'src/', kind: 'modified', stat: { added: 3, removed: 2 }, canUndo: true, byBlock: true, hidden: 0,
            blocks: [
              { id: 'b1', lines: [{ type: 'context', text: 'export function parse(rows: string[]) {' }, { type: 'remove', text: '  for (let i = 1; i < rows.length; i += 1) {' }, { type: 'add', text: '  for (let i = 0; i < rows.length; i += 1) {' }, { type: 'context', text: '    out.push(split(rows[i]));' }] },
              { id: 'b2', lines: [{ type: 'context', text: '  }' }, { type: 'remove', text: '  return out;' }, { type: 'add', text: '  return out.filter(Boolean);' }, { type: 'add', text: '  // Empty rows carry nothing.' }, { type: 'context', text: '}' }] },
            ],
          },
          { path: '/work/demo/test/unit/parser-invariant.test.ts', name: 'parser-invariant.test.ts', folder: 'test/unit/', kind: 'added', stat: { added: 62, removed: 0 }, canUndo: true, byBlock: false, hidden: 0, blocks: [] },
          { path: '/work/demo/vitest-suites.json', name: 'vitest-suites.json', folder: '', kind: 'modified', canUndo: false, byBlock: false, hidden: 0, blocks: [] },
        ],
      },
    },
  ],
  signIn: [
    { type: 'preferences', preferences },
    { type: 'connection', connection: { state: 'auth-required' } },
    { type: 'tabs', tabs: [] },
    { type: 'snapshot', snapshot: null },
  ],
  missing: [
    { type: 'preferences', preferences },
    { type: 'connection', connection: { state: 'missing-binary' } },
    { type: 'tabs', tabs: [] },
    { type: 'snapshot', snapshot: null },
  ],
};
