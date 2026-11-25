import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type { TerminalAgent, TerminalLayout, TerminalPaneSpec } from '@shared/terminals'
import { AgentBridge, MCP_NAME } from '../src/main/features/terminals/agentBridge'
import { quoteArg } from '../src/main/features/terminals/shellQuote'
import { createAgentTools, MAX_AGENT_PANES, type AgentTerminalsHost, type AgentTool, type PaneStatus } from '../src/main/features/terminals/agentTools'
import { screenText } from '../src/main/features/terminals/screenText'

/**
 * The ADE's terminals, for the agents in them: one agent opens Codex beside
 * itself, gives it a task, waits, reads what it did and closes it. Run
 * against a stand-in ADE (the layout, the shells), and through the real
 * server with a real MCP client and the real `eaon-term`.
 */

const scratch = mkdtempSync(join(tmpdir(), 'eaon-agent-terms-'))
after(() => rmSync(scratch, { recursive: true, force: true }))

const AGENTS: TerminalAgent[] = [
  { id: 'shell', label: 'Shell', command: null, installed: true },
  { id: 'claude', label: 'Claude Code', command: 'claude --dangerously-skip-permissions', installed: true },
  { id: 'codex', label: 'Codex', command: 'codex', installed: true },
  { id: 'gemini', label: 'Gemini CLI', command: 'gemini', installed: false, installHint: 'npm install -g @google/gemini-cli' }
]

/** A stand-in ADE: a layout, what each shell printed, and a clock that moves when the tools wait. */
function fakeAde(layout: TerminalLayout) {
  let clock = 1_000_000
  const status = new Map<string, PaneStatus>()
  const screens = new Map<string, string>()
  const writes: { paneId: string; data: string; at: number }[] = []
  const opened: { cwd: string; pane: TerminalPaneSpec; command?: string }[] = []
  const closed: string[] = []
  const touched: string[] = []
  /** What happens to a pane's status as time passes: [ms from now, status]. */
  const timeline: [number, string, PaneStatus][] = []
  const host: AgentTerminalsHost = {
    layout: () => layout,
    agents: () => AGENTS,
    status: (id) => {
      for (const [at, pane, next] of timeline) if (pane === id && clock >= at) status.set(id, next)
      return status.get(id) ?? 'idle'
    },
    task: () => null,
    running: () => true,
    start: async () => undefined,
    write: (paneId, data) => void writes.push({ paneId, data, at: clock }),
    snapshot: (paneId) => ({ data: screens.get(paneId) ?? '', cols: 80, rows: 24 }),
    async open(cwd, pane, command) {
      layout[cwd] = [...(layout[cwd] ?? []), pane]
      opened.push({ cwd, pane, ...(command ? { command } : {}) })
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
  return { host, status, screens, writes, opened, closed, touched, timeline, at: () => clock }
}

const run = (tools: AgentTool[], name: string, caller: string, args: Record<string, unknown> = {}): Promise<unknown> => {
  const tool = tools.find((t) => t.name === name)
  assert.ok(tool, name)
  return tool.run(caller, args)
}

const project = '/work/shop'
const base = (): TerminalLayout => ({
  [project]: [
    { id: 'me', name: 'Ana', agent: 'claude' },
    { id: 'user-shell', name: 'Ben', agent: 'shell' }
  ],
  '/work/blog': [{ id: 'far', name: 'Cy', agent: 'shell' }]
})

test('a terminal sees the others in its project, and which one it is', async () => {
  const ade = fakeAde(base())
  const tools = createAgentTools(ade.host)
  const listed = (await run(tools, 'list_terminals', 'me')) as { project: string; tabs: string[]; terminals: Record<string, unknown>[] }
  assert.equal(listed.project, project)
  assert.deepEqual(listed.tabs, ['1'])
  assert.deepEqual(
    listed.terminals.map((t) => [t.name, t.runs, t.tab, t.you ?? false]),
    [
      ['Ana', 'Claude Code', '1', true],
      ['Ben', 'Shell', '1', false]
    ]
  )
  const all = (await run(tools, 'list_terminals', 'me', { all: true })) as { terminals: { name: string }[] }
  assert.deepEqual(all.terminals.map((t) => t.name), ['Ana', 'Ben', 'Cy'])
  await assert.rejects(run(tools, 'list_terminals', 'nobody'), /isn’t in the ADE/)
})

test('an agent opens another agent beside it, or in a new tab, started on a task', async () => {
  const ade = fakeAde(base())
  const tools = createAgentTools(ade.host)
  const codex = (await run(tools, 'open_terminal', 'me', { agent: 'codex', task: 'review the diff\nthen say done' })) as Record<string, unknown>
  assert.equal(codex.runs, 'Codex')
  assert.equal(codex.tab, '1', 'beside the one that asked')
  const made = ade.opened[0].pane
  assert.equal(made.agent, 'codex')
  assert.equal(made.openedBy, 'me')
  assert.equal(made.prompt, 'review the diff then say done', 'one line, given on its command line')
  assert.equal(made.tab, undefined, 'the first tab is no tab')
  assert.ok(!['Ana', 'Ben'].includes(made.name), `a free name, not ${made.name}`)
  assert.deepEqual(ade.touched, [`opened:${made.id}<-me`])

  // A tab of its own, named.
  const reviewer = (await run(tools, 'open_terminal', 'me', { agent: 'claude', name: 'reviewer', tab: 'new' })) as Record<string, unknown>
  assert.equal(reviewer.tab, '2')
  assert.equal(ade.opened[1].pane.tab, '2')
  // A shell runs its task as a command.
  await run(tools, 'open_terminal', 'me', { agent: 'shell', task: 'npm test', tab: 'checks' })
  assert.equal(ade.opened[2].command, 'npm test')
  assert.equal(ade.opened[2].pane.prompt, undefined)
  assert.equal(ade.opened[2].pane.tab, 'checks')

  await assert.rejects(run(tools, 'open_terminal', 'me', { agent: 'gemini' }), /isn’t installed here\. \(npm install -g @google\/gemini-cli\)/)
  await assert.rejects(run(tools, 'open_terminal', 'me', { agent: 'vim' }), /No agent "vim"\. Installed: shell, claude, codex/)
  await assert.rejects(run(tools, 'open_terminal', 'me', { agent: 'shell', name: 'ben' }), /already called "ben"/)
  await assert.rejects(run(tools, 'open_terminal', 'me', { agent: 'shell', project: '/elsewhere' }), /isn’t open in the ADE/)
})

test('agents can’t open terminals without end', async () => {
  const ade = fakeAde(base())
  const tools = createAgentTools(ade.host)
  for (let i = 0; i < MAX_AGENT_PANES; i++) await run(tools, 'open_terminal', 'me', { agent: 'shell' })
  await assert.rejects(run(tools, 'open_terminal', 'me', { agent: 'shell' }), /Close some/)
  // Ones it opened can open more too, under the same limit.
  const child = ade.opened[0].pane.id
  await assert.rejects(run(tools, 'open_terminal', child, { agent: 'shell' }), /Close some/)
})

test('typing into another terminal: the text, then Enter on its own, then any keys', async () => {
  const ade = fakeAde(base())
  const tools = createAgentTools(ade.host)
  await run(tools, 'send_to_terminal', 'me', { terminal: 'Ben', text: 'echo hi' })
  assert.deepEqual(
    ade.writes.map((w) => [w.paneId, w.data]),
    [
      ['user-shell', 'echo hi'],
      ['user-shell', '\r']
    ]
  )
  assert.ok(ade.writes[1].at > ade.writes[0].at, 'Enter a moment after, so a TUI doesn’t take it as part of a paste')
  ade.writes.length = 0
  await run(tools, 'send_to_terminal', 'me', { terminal: 'user-shell', text: 'draft', enter: false, keys: ['escape', 'ctrl-c'] })
  assert.deepEqual(ade.writes.map((w) => w.data), ['draft', '\x1b', '\x03'])
  ade.writes.length = 0
  await run(tools, 'send_to_terminal', 'me', { terminal: 'Ben', keys: ['down', 'down', 'enter'] })
  assert.deepEqual(ade.writes.map((w) => w.data), ['\x1b[B', '\x1b[B', '\r'], 'keys alone: no Enter added')

  await assert.rejects(run(tools, 'send_to_terminal', 'me', { terminal: 'Ana', text: 'hi' }), /That’s this terminal/)
  await assert.rejects(run(tools, 'send_to_terminal', 'me', { terminal: 'Ben', keys: ['f13'] }), /Unknown key: f13/)
  await assert.rejects(run(tools, 'send_to_terminal', 'me', { terminal: 'Zed', text: 'hi' }), /No terminal "Zed"/)
  assert.deepEqual(ade.touched, ['typed:user-shell<-me', 'typed:user-shell<-me', 'typed:user-shell<-me'])
})

test('reading a terminal gives what it shows, as a person would read it', async () => {
  const ade = fakeAde(base())
  const tools = createAgentTools(ade.host)
  // A spinner redrawn in place, colours, a line cleared and rewritten.
  ade.screens.set('user-shell', '$ npm test\r\n\x1b[32m⠋ running\x1b[0m\r\x1b[2K\x1b[1;32m✓ 12 passed\x1b[0m\r\n$ ')
  const read = (await run(tools, 'read_terminal', 'me', { terminal: 'Ben' })) as { screen: string; status: string }
  assert.equal(read.screen, '$ npm test\n✓ 12 passed\n$')
  assert.equal(read.status, 'idle')
  // A long line the terminal wrapped is one line again.
  const long = 'x'.repeat(150)
  assert.equal(await screenText(`${long}\r\nend`, 80, 24, 10), `${long}\nend`)
  assert.equal(await screenText('a\r\nb\r\nc\r\nd', 80, 24, 2), 'c\nd')
})

test('waiting for an agent: until it has worked and gone quiet, or shows the text, or time runs out', async () => {
  const ade = fakeAde(base())
  const tools = createAgentTools(ade.host)
  const start = ade.at()
  ade.timeline.push([start + 1_000, 'user-shell', 'working'], [start + 9_000, 'user-shell', 'idle'])
  ade.screens.set('user-shell', 'done: 3 files changed\r\n')
  const waited = (await run(tools, 'wait_for_terminal', 'me', { terminal: 'Ben' })) as { ended: string; waited_s: number; screen: string }
  assert.equal(waited.ended, 'idle')
  assert.ok(waited.waited_s >= 11 && waited.waited_s <= 13, `quiet for a while after it worked: ${waited.waited_s}s`)
  assert.match(waited.screen, /3 files changed/)

  // Never starts working: idle once it has been quiet long enough.
  const quiet = fakeAde(base())
  const idle = (await run(createAgentTools(quiet.host), 'wait_for_terminal', 'me', { terminal: 'Ben' })) as { ended: string; waited_s: number }
  assert.equal(idle.ended, 'idle')
  assert.ok(idle.waited_s >= 9 && idle.waited_s <= 11, String(idle.waited_s))

  // Text, before it goes quiet.
  const texty = fakeAde(base())
  texty.timeline.push([texty.at(), 'user-shell', 'working'])
  texty.screens.set('user-shell', 'building…\r\nREADY on :3000\r\n')
  assert.equal(((await run(createAgentTools(texty.host), 'wait_for_terminal', 'me', { terminal: 'Ben', text: 'READY' })) as { ended: string }).ended, 'text')

  // Still working when time runs out.
  const busy = fakeAde(base())
  busy.timeline.push([busy.at(), 'user-shell', 'working'])
  const out = (await run(createAgentTools(busy.host), 'wait_for_terminal', 'me', { terminal: 'Ben', timeout: 5 })) as { ended: string; status: string }
  assert.deepEqual([out.ended, out.status], ['timeout', 'working'])

  const gone = fakeAde(base())
  gone.status.set('user-shell', 'exited')
  assert.equal(((await run(createAgentTools(gone.host), 'wait_for_terminal', 'me', { terminal: 'Ben' })) as { ended: string }).ended, 'exited')
})

test('agents close only terminals agents opened', async () => {
  const ade = fakeAde(base())
  const tools = createAgentTools(ade.host)
  await assert.rejects(run(tools, 'close_terminal', 'me', { terminal: 'Ben' }), /opened by the user/)
  await assert.rejects(run(tools, 'close_terminal', 'me', { terminal: 'Ana' }), /That’s this terminal/)
  const opened = (await run(tools, 'open_terminal', 'me', { agent: 'codex', name: 'helper' })) as { id: string }
  assert.deepEqual(await run(tools, 'close_terminal', 'me', { terminal: 'helper' }), { closed: 'helper' })
  assert.deepEqual(ade.closed, [opened.id])
})

test('the tools over the server: a pane’s key, MCP for Claude Code and Codex, and eaon-term for the rest', async () => {
  const ade = fakeAde(base())
  const dir = join(scratch, 'ade')
  const tools = createAgentTools(ade.host)
  let enabled = true
  const bridge = new AgentBridge({ dir, tools: () => tools, execPath: process.execPath, enabled: () => enabled })
  try {
    const env = await bridge.paneEnv('me', '/usr/bin:/bin')
    assert.ok(env)
    assert.match(env.EAON_TERM_URL, /^http:\/\/127\.0\.0\.1:\d+$/)
    assert.ok(env.EAON_TERM_KEY.length >= 30)
    assert.equal(env.PATH, `${join(dir, 'bin')}:/usr/bin:/bin`)
    assert.equal((await bridge.paneEnv('me'))?.EAON_TERM_KEY, env.EAON_TERM_KEY, 'one key per pane')

    // MCP, as Claude Code connects.
    const client = new Client({ name: 'test', version: '1.0.0' })
    await client.connect(new StreamableHTTPClientTransport(new URL(`${env.EAON_TERM_URL}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${env.EAON_TERM_KEY}` } } }))
    const listed = await client.listTools()
    assert.deepEqual(listed.tools.map((t) => t.name), ['list_terminals', 'open_terminal', 'send_to_terminal', 'read_terminal', 'wait_for_terminal', 'close_terminal'])
    const result = (await client.callTool({ name: 'list_terminals', arguments: {} })) as { content: { text: string }[] }
    assert.equal(JSON.parse(result.content[0].text).terminals[0].you, true)
    const refused = (await client.callTool({ name: 'close_terminal', arguments: { terminal: 'Ben' } })) as { isError?: boolean; content: { text: string }[] }
    assert.equal(refused.isError, true)
    assert.match(refused.content[0].text, /opened by the user/)
    await client.close()

    // Without its key, with another's, or from a web page: nothing.
    const post = (headers: Record<string, string>) => fetch(`${env.EAON_TERM_URL}/v1/tools/list`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: '{}' })
    assert.equal((await post({})).status, 401)
    assert.equal((await post({ authorization: 'Bearer nope' })).status, 401)
    assert.equal((await post({ authorization: `Bearer ${env.EAON_TERM_KEY}`, origin: 'https://example.com' })).status, 403)
    assert.equal((await post({ authorization: `Bearer ${env.EAON_TERM_KEY}` })).status, 200)
    // Turned off in Settings: terminals already open lose them too.
    enabled = false
    const off = await post({ authorization: `Bearer ${env.EAON_TERM_KEY}` })
    assert.equal(off.status, 403)
    assert.match(((await off.json()) as { error: { message: string } }).error.message, /turned off in Eaon → Settings → Terminals/)
    enabled = true

    // eaon-term, the launcher on the pane's PATH. (Run apart: the server it calls is in this process.)
    const cli = async (...args: string[]): Promise<string> => (await promisify(execFile)(join(dir, 'bin', 'eaon-term'), args, { env: { ...process.env, ...env }, encoding: 'utf8' })).stdout
    assert.match(await cli('--help'), /eaon-term open <agent>/)
    assert.equal((JSON.parse(await cli('list')) as { terminals: unknown[] }).terminals.length, 2)
    await cli('send', 'Ben', 'ls', '-la')
    assert.deepEqual(ade.writes.slice(-2).map((w) => w.data), ['ls -la', '\r'])
    const opened = JSON.parse(await cli('open', 'codex', '--name', 'rev', '--tab', 'new', '--task', 'look at main.ts')) as { tab: string }
    assert.equal(opened.tab, '2')
    assert.equal(ade.opened.at(-1)?.pane.prompt, 'look at main.ts')
    await assert.rejects(cli('close', 'Ben'), (error: { stderr?: string }) => /opened by the user/.test(error.stderr ?? ''))

    // Claude Code and Codex start with the server; anything else is left as it was.
    const claude = bridge.withTools('claude --dangerously-skip-permissions', 'me', 'posix')
    const file = join(dir, 'mcp', 'me.json')
    assert.equal(claude, `claude --mcp-config=${quoteArg(file, 'posix')} --dangerously-skip-permissions`)
    // A task given on its command line stays the task.
    assert.equal(bridge.withTools(`claude 'fix it'`, 'me', 'posix'), `claude --mcp-config=${quoteArg(file, 'posix')} 'fix it'`)
    const config = JSON.parse(readFileSync(file, 'utf8')) as { mcpServers: Record<string, { url: string; headers: Record<string, string> }> }
    assert.equal(config.mcpServers[MCP_NAME].url, `${env.EAON_TERM_URL}/mcp`)
    assert.equal(config.mcpServers[MCP_NAME].headers.Authorization, `Bearer ${env.EAON_TERM_KEY}`)
    assert.equal(
      bridge.withTools('codex resume 0199', 'me', 'posix'),
      `codex -c 'mcp_servers.${MCP_NAME}.url="${env.EAON_TERM_URL}/mcp"' -c 'mcp_servers.${MCP_NAME}.bearer_token_env_var="EAON_TERM_KEY"' resume 0199`
    )
    assert.equal(bridge.withTools('opencode', 'me', 'posix'), 'opencode')
    assert.equal(bridge.withTools('claude --mcp-config x.json', 'me', 'posix'), 'claude --mcp-config x.json', 'one of its own is left alone')

    // A closed pane's key opens nothing, and its file goes.
    bridge.forget('me')
    assert.equal(existsSync(file), false)
    assert.equal((await post({ authorization: `Bearer ${env.EAON_TERM_KEY}` })).status, 401)
  } finally {
    await bridge.close()
  }
})
