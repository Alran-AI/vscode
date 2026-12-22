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

export const STATES = {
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
