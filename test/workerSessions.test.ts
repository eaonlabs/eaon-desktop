import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Chat, Project } from '@shared/types'
import type { TerminalAgent, TerminalLayout, TerminalPaneSpec } from '@shared/terminals'
import type { AgentTerminalsHost, PaneStatus } from '../src/main/features/terminals/agentTools'
import { MAX_WORKER_TERMINALS, sessionsToolSource, type ChatAskResult, type SessionsHost } from '../src/main/features/workers/sessions'
import { closeSessions } from '../src/main/features/workers/guests'
import { registerToolSource, toolsFor, type AgentTool, type ToolContext, type ToolQuery, type ToolResult } from '../src/main/agent/tools'

/**
 * A worker and the user's coding sessions: it finds the Claude Code terminal
 * and the project chat on a project, reads them, asks one and gets its
 * answer, never cuts into one that's busy, opens a new one only once the
 * existing ones were tried, and closes only what it opened. Run against a
 * stand-in ADE and stand-in chats, with a clock that moves when it waits.
 */

const AGENTS: TerminalAgent[] = [
  { id: 'shell', label: 'Shell', command: null, installed: true },
  { id: 'claude', label: 'Claude Code', command: 'claude', installed: true },
  { id: 'codex', label: 'Codex', command: 'codex', installed: true }
]

const PCB = '/Users/me/Code/pcb-board'
const SITE = '/Users/me/Code/site'

function pane(id: string, name: string, agent: TerminalPaneSpec['agent'], extra: Partial<TerminalPaneSpec> = {}): TerminalPaneSpec {
  return { id, name, agent, ...extra }
}

function chat(id: string, projectId: string | null, title: string, at: number, extra: Partial<Chat> = {}): Chat {
  return {
    id,
    workspaceId: 'w',
    projectId,
    title,
    createdAt: at,
    updatedAt: at,
    archived: false,
    pinned: false,
    unread: false,
    modelId: 'claude-opus',
    effort: 'medium',
    messages: [
      { id: `${id}-u`, role: 'user', parts: [{ type: 'text', text: 'What does the spec say about trace width?' }], createdAt: at },
      {
        id: `${id}-a`,
        role: 'assistant',
        parts: [
          { type: 'reasoning', text: 'secret thinking' },
          { type: 'tool', id: 't1', name: 'read_file', input: { path: 'docs/spec.md' }, output: '…', status: 'done' },
          { type: 'text', text: 'Power traces are 0.5 mm minimum.' }
        ],
        createdAt: at
      }
    ],
    ...extra
  } as Chat
}

function setup(options: { chats?: Chat[]; askChat?: SessionsHost['askChat']; replying?: Set<string> } = {}) {
  let clock = 10_000_000_000
  const layout: TerminalLayout = {
    [PCB]: [pane('p1', 'Ana', 'claude'), pane('p2', 'Bo', 'shell'), pane('p3', 'Cy', 'shell')],
    [SITE]: [pane('s1', 'Dee', 'codex')]
  }
  const status = new Map<string, PaneStatus>()
  const timeline: [number, string, PaneStatus][] = []
  const screens = new Map<string, string>()
  const writes: { paneId: string; data: string; at: number }[] = []
  /** Panes in the layout whose shell hasn't started since Eaon opened. */
  const asleep = new Set<string>()
  const started: string[] = []
  const touched: string[] = []
  const closed: string[] = []
  const opened: { cwd: string; pane: TerminalPaneSpec }[] = []
  const terminals: AgentTerminalsHost = {
    layout: () => layout,
    agents: () => AGENTS,
    status: (id) => {
      if (asleep.has(id)) return 'stopped'
      for (const [at, paneId, next] of timeline) if (paneId === id && clock >= at) status.set(id, next)
      return status.get(id) ?? 'idle'
    },
    task: () => null,
    running: (id) => !asleep.has(id),
    start: async (id) => {
      asleep.delete(id)
      started.push(id)
    },
    write: (paneId, data) => void writes.push({ paneId, data, at: clock }),
    snapshot: (paneId) => ({ data: screens.get(paneId) ?? '', cols: 200, rows: 40 }),
    async open(cwd, p) {
      layout[cwd] = [...(layout[cwd] ?? []), p]
      opened.push({ cwd, pane: p })
    },
    close(cwd, paneId) {
      layout[cwd] = (layout[cwd] ?? []).filter((p) => p.id !== paneId)
      closed.push(paneId)
    },
    touched: (paneId, by, what) => void touched.push(`${what}:${paneId}<-${by}`),
    sleep: async (ms) => {
      clock += ms
    },
    now: () => clock
  }
  const projects: Project[] = [
    { id: 'proj-pcb', workspaceId: 'w', name: 'PCB board', instructions: '', createdAt: 0, folder: PCB },
    { id: 'proj-none', workspaceId: 'w', name: 'No folder', instructions: '', createdAt: 0, folder: null }
  ]
  const chats = options.chats ?? [
    chat('c1', 'proj-pcb', 'Board spec', clock - 3_600_000),
    chat('c-old', 'proj-pcb', 'Old idea', clock - 40 * 86_400_000),
    chat('c-arch', 'proj-pcb', 'Archived', clock, { archived: true }),
    chat('c-plain', null, 'Plain chat', clock),
    chat('c-nofolder', 'proj-none', 'No folder chat', clock)
  ]
  const asks: { chatId: string; text: string }[] = []
  const host: SessionsHost = {
    terminals,
    agentIn: (id) => (id === 'p3' ? 'claude' : null),
    chats: () => chats,
    projects: () => projects,
    replying: (c) => options.replying?.has(c.id) ?? false,
    askChat:
      options.askChat ??
      (async (chatId, text): Promise<ChatAskResult> => {
        asks.push({ chatId, text })
        return { ok: true, text: 'Yes: 0.5 mm power traces, per section 3.' }
      }),
    workerName: (id) => (id === 'nova' ? 'Nova' : null),
    sleep: async (ms) => {
      clock += ms
    },
    now: () => clock
  }
  const source = sessionsToolSource(host)
  const tools = (depth = 0, workerId: string | null = 'nova'): AgentTool[] =>
    source.tools({ mode: 'work', cwd: '/w', depth, readOnly: false, settings: {} as never, request: { workerId } as never } as ToolQuery)
  const call = async (name: string, input: Record<string, unknown>, workerId = 'nova'): Promise<{ text: string; error: boolean }> => {
    const tool = tools(0, workerId).find((t) => t.name === name)
    assert.ok(tool, `offers ${name}`)
    const ctx = { request: { workerId }, signal: new AbortController().signal, progress: () => undefined } as unknown as ToolContext
    const out = await tool.run(input, ctx)
    return typeof out === 'string' ? { text: out, error: false } : { text: (out as ToolResult).text, error: Boolean((out as ToolResult).isError) }
  }
  return { host, layout, status, timeline, screens, writes, touched, closed, opened, asks, asleep, started, tools, call, at: () => clock }
}

test('a worker sees the coding agents in the ADE and the project chats, not shells or plain chats', async () => {
  const s = setup()
  const { text } = await s.call('list_sessions', {})
  assert.match(text, /terminal:p1 "Ana": Claude Code in .*pcb-board, idle/)
  // A plain shell that's running `claude` (the session watch saw it) is a session; one that isn't, isn't.
  assert.match(text, /terminal:p3 "Cy": Claude Code/)
  assert.doesNotMatch(text, /"Bo"/)
  assert.match(text, /terminal:s1 "Dee": Codex/)
  assert.match(text, /chat:c1 "Board spec": project chat in .*pcb-board/)
  for (const gone of ['Old idea', 'Archived', 'Plain chat', 'No folder chat']) assert.doesNotMatch(text, new RegExp(gone))
  // `all` brings back the old one; `project` keeps one project's.
  assert.match((await s.call('list_sessions', { all: true })).text, /Old idea/)
  const pcb = (await s.call('list_sessions', { project: 'pcb' })).text
  assert.match(pcb, /Ana/)
  assert.doesNotMatch(pcb, /Dee/)
})

test('reading a session shows a terminal’s screen, or a chat’s words and steps without its thinking', async () => {
  const s = setup()
  s.screens.set('p1', 'line one\r\nThe spec is in docs/spec.md\r\n')
  assert.match((await s.call('read_session', { session: 'terminal:p1' })).text, /The spec is in docs\/spec\.md/)
  assert.match((await s.call('read_session', { session: 'Ana' })).text, /Claude Code "Ana"/)
  const read = (await s.call('read_session', { session: 'chat:c1' })).text
  assert.match(read, /User: What does the spec say/)
  assert.match(read, /\[read_file docs\/spec\.md\]/)
  assert.match(read, /Power traces are 0\.5 mm minimum/)
  assert.doesNotMatch(read, /secret thinking/)
  const missing = await s.call('read_session', { session: 'nope' })
  assert.equal(missing.error, true)
})

test('asking a terminal types the question under the worker’s name, waits for the agent, and returns its answer', async () => {
  const s = setup()
  const start = s.at()
  s.timeline.push([start + 1000, 'p1', 'working'], [start + 6000, 'p1', 'idle'])
  s.screens.set('p1', "old stuff\r\n> [From Nova, one of the user's Eaon workers] Is the layout right?\r\n  Yes, it matches the spec.\r\n")
  const out = await s.call('ask_session', { session: 'terminal:p1', message: 'Is the layout\nright?' })
  assert.equal(out.error, false)
  assert.deepEqual(
    s.writes.map((w) => w.data),
    ["[From Nova, one of the user's Eaon workers] Is the layout right?", '\r']
  )
  assert.deepEqual(s.started, [], 'a running terminal isn’t restarted')
  assert.ok(s.touched.includes('typed:p1<-worker:nova'))
  assert.match(out.text, /"Ana" \(Claude Code\) answered/)
  assert.match(out.text, /Yes, it matches the spec/)
  assert.doesNotMatch(out.text, /old stuff/)
})

test('a terminal not started since Eaon opened is started, and its agent gets to come up before the question', async () => {
  const s = setup()
  s.asleep.add('p1')
  const start = s.at()
  // Once started, its agent boots (busy), then sits at its prompt.
  s.timeline.push([start, 'p1', 'idle'], [start + 500, 'p1', 'working'], [start + 4000, 'p1', 'idle'])
  const listed = (await s.call('list_sessions', { project: 'pcb' })).text
  assert.match(listed, /"Ana": Claude Code in .*not started since Eaon opened \(asking starts it\)/)
  await s.call('ask_session', { session: 'Ana', message: 'Which spec revision is current?', wait_seconds: 30 })
  assert.deepEqual(s.started, ['p1'])
  assert.ok(s.writes[0].at >= start + 4000 + 2500, 'typed only once the agent had settled')
})

test('a busy session is never interrupted', async () => {
  const s = setup()
  s.status.set('p1', 'working')
  const out = await s.call('ask_session', { session: 'terminal:p1', message: 'Quick question' })
  assert.equal(out.error, true)
  assert.match(out.text, /busy/)
  assert.equal(s.writes.length, 0)

  const replying = setup({ replying: new Set(['c1']) })
  const chatOut = await replying.call('ask_session', { session: 'chat:c1', message: 'Quick question' })
  assert.equal(chatOut.error, true)
  assert.equal(replying.asks.length, 0)
})

test('asking a project chat sends the question into it and returns the reply', async () => {
  const s = setup()
  const out = await s.call('ask_session', { session: 'chat:c1', message: 'Is 0.3 mm fine for the power rail?' })
  assert.equal(out.error, false)
  assert.equal(s.asks.length, 1)
  assert.equal(s.asks[0].chatId, 'c1')
  assert.equal(s.asks[0].text, "[From Nova, one of the user's Eaon workers] Is 0.3 mm fine for the power rail?")
  assert.match(out.text, /0\.5 mm power traces/)

  const failing = setup({ askChat: async () => ({ ok: false, error: 'window closed' }) })
  const failed = await failing.call('ask_session', { session: 'chat:c1', message: 'Anything?' })
  assert.equal(failed.error, true)
  assert.match(failed.text, /window closed/)
})

test('a new session opens only once the project’s own sessions were tried, and with a reason', async () => {
  const s = setup()
  const ask = { project: PCB, task: 'Check the board against the spec', why: 'Ana could not open the KiCad file' }
  // No reason.
  assert.match((await s.call('open_session', { ...ask, why: '' })).text, /why/)
  // Not open in the ADE.
  const elsewhere = await s.call('open_session', { ...ask, project: '/Users/me/nowhere' })
  assert.equal(elsewhere.error, true)
  // The project has free sessions nobody asked yet: ask them first.
  const first = await s.call('open_session', ask)
  assert.equal(first.error, true)
  assert.match(first.text, /ask_session one of them first/)
  assert.equal(s.opened.length, 0)

  // Once one was asked, a new one may open: marked as the worker's, and started on the task under its name.
  await s.call('ask_session', { session: 'chat:c1', message: 'Can you open the KiCad file?' })
  const opened = await s.call('open_session', ask)
  assert.equal(opened.error, false, opened.text)
  assert.equal(s.opened.length, 1)
  assert.equal(s.opened[0].cwd, PCB)
  assert.equal(s.opened[0].pane.agent, 'claude')
  assert.equal(s.opened[0].pane.openedBy, 'worker:nova')
  assert.equal(s.opened[0].pane.prompt, "[From Nova, one of the user's Eaon workers] Check the board against the spec")
  assert.ok(s.touched.some((t) => t.startsWith('opened:') && t.endsWith('<-worker:nova')))

  // A worker keeps at most a couple open at once.
  for (let i = s.opened.length; i < MAX_WORKER_TERMINALS; i++) await s.call('open_session', ask)
  assert.equal(s.opened.length, MAX_WORKER_TERMINALS)
  const over = await s.call('open_session', ask)
  assert.equal(over.error, true)
  assert.match(over.text, /already have/)
})

test('a worker closes only the sessions it opened', async () => {
  const s = setup()
  assert.equal((await s.call('close_session', { session: 'terminal:p1' })).error, true)
  assert.equal(s.closed.length, 0)
  s.layout[PCB].push(pane('mine', 'Eve', 'claude', { openedBy: 'worker:nova' }))
  assert.equal((await s.call('close_session', { session: 'terminal:mine' }, 'other')).error, true)
  assert.equal((await s.call('close_session', { session: 'terminal:mine' })).error, false)
  assert.deepEqual(s.closed, ['mine'])
})

test('only a worker’s own turn drives sessions; its sub-agents may only look', () => {
  const s = setup()
  assert.deepEqual(
    s.tools(0).map((t) => t.name),
    ['list_sessions', 'read_session', 'ask_session', 'open_session', 'close_session']
  )
  assert.deepEqual(
    s.tools(1).map((t) => t.name),
    ['list_sessions', 'read_session']
  )
  assert.deepEqual(s.tools(0, null), [])
  // Driving one counts as a change, so a look-only worker can't.
  for (const name of ['ask_session', 'open_session', 'close_session']) assert.equal(s.tools(0).find((t) => t.name === name)?.mutating, true)
})

test('a guest’s turn can’t reach the user’s sessions, at any level', () => {
  const s = setup()
  registerToolSource(sessionsToolSource(s.host))
  const query = { mode: 'work', cwd: '/w', depth: 0, readOnly: false, settings: { work: {} } as never, request: { workerId: 'nova', work: {} } as never } as ToolQuery
  const offered = toolsFor(query).filter((t) => ['list_sessions', 'ask_session'].includes(t.name))
  assert.equal(offered.length, 2)
  const gate = closeSessions(undefined)
  for (const tool of offered) assert.match(gate(tool, {}) ?? '', /coding sessions are the user's alone/)
  // Everything else is left to the guest's own gate.
  const other = { name: 'web_search' } as AgentTool
  assert.equal(gate(other, {}), null)
  assert.equal(
    closeSessions(() => 'held back')(other, {}),
    'held back'
  )
})
