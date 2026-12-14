import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Crew, type CrewHost, type CrewKind, type CrewPane } from '../src/main/features/voiceCall/crewCall'
import { SETTLED_MS, type AgentStatus, type CallTerminal } from '../src/main/features/voiceCall/terminalCall'
import type { CallCrewTerminal } from '@shared/voiceCall'

/**
 * A call from the ADE with every terminal in a project, on fake terminals and
 * a fake clock: who the voice means by a name, sending to that one, opening
 * new terminals with any CLI (or a shell), closing only its own, hearing
 * when any of them stops, and terminals the user closes dropping out.
 */

const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

const KINDS: CrewKind[] = [
  { id: 'shell', label: 'Shell', installed: true },
  { id: 'claude', label: 'Claude Code', installed: true },
  { id: 'codex', label: 'Codex', installed: true },
  { id: 'gemini', label: 'Gemini CLI', installed: false, installHint: 'npm i -g @google/gemini-cli' }
]

function setup(panes: CrewPane[], focus: string | null = null) {
  let now = 50_000
  const state = new Map<string, { status: AgentStatus; screen: string; typed: string[] }>()
  const add = (pane: CrewPane): void => {
    state.set(pane.id, { status: 'idle', screen: `${pane.name}> ready`, typed: [] })
  }
  panes.forEach(add)
  const opened: { pane: { name: string; agent: string; prompt?: string }; command?: string }[] = []
  const closed: string[] = []
  const host: CrewHost = {
    panes: () => panes,
    kinds: () => KINDS,
    terminal: (id): CallTerminal => ({
      status: () => state.get(id)?.status ?? 'exited',
      exists: () => panes.some((p) => p.id === id),
      running: () => true,
      start: async () => undefined,
      write: (data) => state.get(id)?.typed.push(data),
      screen: async (lines) => (state.get(id)?.screen ?? '').split('\n').slice(-lines).join('\n')
    }),
    open: async (pane, command) => {
      opened.push({ pane, command })
      const id = `p${panes.length + 1}`
      panes.push({ id, name: pane.name, agent: pane.agent })
      add(panes[panes.length - 1])
      return id
    },
    close: (id) => {
      closed.push(id)
      panes.splice(panes.findIndex((p) => p.id === id), 1)
    }
  }
  const finished: { id: string; ok: boolean; text: string }[] = []
  const started: { id: string; task: string }[] = []
  const settled: { name: string; runs: string; text: string }[] = []
  const rosters: { terminals: CallCrewTerminal[]; focus: string | null }[] = []
  const crew = new Crew(
    host,
    {
      finished: (id, outcome) => finished.push({ id, ...outcome }),
      started: (id, task) => started.push({ id, task }),
      settled: (name, runs, text) => settled.push({ name, runs, text }),
      roster: (terminals, f) => rosters.push({ terminals, focus: f })
    },
    focus,
    { sleep: () => Promise.resolve(), now: () => now }
  )
  const pass = (ms: number): void => {
    now += ms
    crew.tick()
  }
  return { crew, panes, state, opened, closed, finished, started, settled, rosters, pass, roster: () => rosters.at(-1)! }
}

const team = (): CrewPane[] => [
  { id: 'p1', name: 'Sarah', agent: 'claude' },
  { id: 'p2', name: 'Ana', agent: 'codex' },
  { id: 'p3', name: 'Nora', agent: 'shell' }
]

test('the voice means a terminal by its name, by what runs in it when only one runs that, or by the start of its name', async () => {
  const s = setup(team(), 'p1')
  await s.crew.load()
  s.crew.send('ana', 'Fix the chip')
  s.crew.send('Codex', 'And the tests')
  s.crew.send('Nor', 'npm test')
  s.crew.send(undefined, 'Now you')
  await settle()
  assert.deepEqual(s.state.get('p2')!.typed.filter((t) => t !== '\r'), ['Fix the chip', 'And the tests'])
  // No name: the one the user last talked to, which by then is Nora.
  assert.deepEqual(s.state.get('p3')!.typed.filter((t) => t !== '\r'), ['npm test', 'Now you'])
  assert.throws(() => s.crew.send('Max', 'hello'), /No terminal called "Max"\. Open now: Sarah \(Claude Code\), Ana \(Codex\), Nora \(Shell\)\./)
})

test('with no name and nobody to fall back on, it asks which; with none open, it says to open one', async () => {
  const s = setup(team())
  await s.crew.load()
  assert.throws(() => s.crew.send(undefined, 'hi'), /Say which terminal: Sarah \(Claude Code\), Ana \(Codex\), Nora \(Shell\)\./)
  const empty = setup([])
  await empty.crew.load()
  assert.throws(() => empty.crew.send('Sarah', 'hi'), /No terminal is open in this project\. Open one with open_terminal\./)
  assert.match(await empty.crew.status(), /No terminal is open in this project yet/)
})

test('two terminals running the same CLI need a name', async () => {
  const s = setup([...team(), { id: 'p4', name: 'Leo', agent: 'claude' }])
  await s.crew.load()
  assert.throws(() => s.crew.send('claude code', 'hi'), /More than one terminal runs Claude Code: Sarah, Leo\. Say which\./)
})

test('what a terminal was sent is reported under its own id when it stops, and the card sees it work and who the user is with', async () => {
  const s = setup(team(), 'p1')
  await s.crew.load()
  const a = s.crew.send('Ana', 'Fix the chip')
  const b = s.crew.send('Sarah', 'Write the docs')
  assert.notEqual(a, b)
  assert.equal(s.crew.taskTerminal(a), 'Ana')
  assert.equal(s.crew.taskRuns(a), 'Codex')
  assert.equal(s.roster().focus, 'p1', 'the last one sent to is the one the user is with')
  s.state.get('p2')!.status = 'working'
  s.pass(500)
  assert.equal(s.roster().terminals.find((t) => t.name === 'Ana')!.status, 'working')
  assert.equal(s.roster().terminals.find((t) => t.name === 'Ana')!.task, 'Fix the chip')
  s.state.get('p2')!.status = 'idle'
  s.state.get('p2')!.screen = '• Moved the chip'
  s.pass(500)
  s.pass(SETTLED_MS)
  await settle()
  assert.equal(s.finished.length, 1)
  assert.equal(s.finished[0].id, a)
  assert.match(s.finished[0].text, /Moved the chip/)
  assert.equal(s.roster().terminals.find((t) => t.name === 'Ana')!.task, null)
})

test('a task is reported as sent to the CLI it went to, even when the terminal reads as a shell by the time it stops', async () => {
  const s = setup(team(), 'p1')
  await s.crew.load()
  const a = s.crew.send('Ana', 'Fix the chip')
  s.panes[1] = { ...s.panes[1], agent: 'shell' }
  s.pass(500)
  assert.equal(s.roster().terminals.find((t) => t.name === 'Ana')!.runs, 'Shell', 'the card shows what runs now')
  assert.equal(s.crew.taskRuns(a), 'Codex')
})

test('it opens any installed CLI with its task on its command line, a shell with its command, under a free name', async () => {
  const s = setup(team())
  await s.crew.load()
  const codex = JSON.parse(await s.crew.open('codex', 'Review the diff', undefined))
  assert.equal(codex.ok, true)
  assert.equal(codex.runs, 'Codex')
  assert.equal(s.opened[0].pane.agent, 'codex')
  assert.equal(s.opened[0].pane.prompt, 'Review the diff')
  assert.equal(s.opened[0].command, undefined)
  assert.ok(!['Sarah', 'Ana', 'Nora'].includes(codex.terminal), 'a name nobody has')
  // Followed like work it sent: the call is told it started, and hears when it stops.
  assert.deepEqual(s.started.map((x) => x.task), ['Review the diff'])
  assert.equal(s.crew.taskTerminal(s.started[0].id), codex.terminal)
  assert.equal(s.roster().focus, s.panes.at(-1)!.id, 'the new one is the one the user is with')

  const shell = JSON.parse(await s.crew.open('a shell', 'npm run build', 'Builder'))
  assert.equal(shell.terminal, 'Builder')
  assert.equal(s.opened[1].pane.agent, 'shell')
  assert.equal(s.opened[1].pane.prompt, undefined)
  assert.equal(s.opened[1].command, 'npm run build')

  const plain = JSON.parse(await s.crew.open('Claude', undefined, undefined))
  assert.equal(plain.runs, 'Claude Code', 'the start of its name is enough')
  assert.match(plain.note, /send_to_agent/)
})

test('it says when a CLI is missing or unknown, or the name is taken, and opens nothing', async () => {
  const s = setup(team())
  await s.crew.load()
  assert.match(JSON.parse(await s.crew.open('gemini', 'x', undefined)).error, /Gemini CLI isn't installed on this computer\. npm i -g @google\/gemini-cli/)
  assert.match(JSON.parse(await s.crew.open('cursor', 'x', undefined)).error, /Nothing here called "cursor"\. You can open Claude Code, Codex, or a shell\./)
  assert.match(JSON.parse(await s.crew.open('codex', 'x', 'ana')).error, /already called ana/)
  assert.equal(s.opened.length, 0)
})

test('it closes only terminals the call opened', async () => {
  const s = setup(team())
  await s.crew.load()
  const opened = JSON.parse(await s.crew.open('shell', undefined, 'Temp'))
  assert.match(JSON.parse(s.crew.closeTerminal('Sarah')).error, /Sarah was opened by the user, so it stays open/)
  assert.equal(JSON.parse(s.crew.closeTerminal(opened.terminal)).ok, true)
  assert.equal(s.closed.length, 1)
  assert.ok(!s.roster().terminals.some((t) => t.name === 'Temp'))
})

test('work the call didn\'t send is passed on once it has run a while and stopped; a blip is not', async () => {
  const s = setup(team())
  await s.crew.load()
  s.pass(500)
  // A blip: working for a moment (a prompt redrawing), then quiet.
  s.state.get('p1')!.status = 'working'
  s.pass(500)
  s.state.get('p1')!.status = 'idle'
  s.pass(500)
  s.pass(SETTLED_MS)
  await settle()
  assert.equal(s.settled.length, 0)
  // Real work the user typed to it.
  s.state.get('p1')!.status = 'working'
  s.pass(500)
  s.pass(8000)
  s.state.get('p1')!.status = 'idle'
  s.state.get('p1')!.screen = 'Done: 3 files changed'
  s.pass(500)
  s.pass(SETTLED_MS)
  await settle()
  assert.equal(s.settled.length, 1)
  assert.equal(s.settled[0].name, 'Sarah')
  assert.equal(s.settled[0].runs, 'Claude Code')
  assert.match(s.settled[0].text, /3 files changed/)
})

test('a terminal the user closes drops off the call, which goes on; one they open joins it', async () => {
  const s = setup(team(), 'p2')
  await s.crew.load()
  s.panes.splice(1, 1)
  s.pass(500)
  assert.deepEqual(s.roster().terminals.map((t) => t.name), ['Sarah', 'Nora'])
  assert.equal(s.roster().focus, null, 'the one the user was with is gone')
  s.panes.push({ id: 'p9', name: 'Iris', agent: 'codex' })
  s.state.set('p9', { status: 'idle', screen: '', typed: [] })
  s.pass(500)
  assert.deepEqual(s.roster().terminals.map((t) => t.name), ['Sarah', 'Nora', 'Iris'])
})

test('team status gives a line for each terminal: working or not, what it was sent, and its last line', async () => {
  const s = setup(team(), 'p1')
  await s.crew.load()
  s.crew.send('Ana', 'Fix the chip')
  s.state.get('p2')!.status = 'working'
  s.state.get('p2')!.screen = 'Reading files\nEditing Chip.tsx'
  s.pass(500)
  const status = JSON.parse(await s.crew.status()).status as string
  assert.match(status, /Sarah \(Claude Code\): not working\. Last line: Sarah> ready/)
  assert.match(status, /Ana \(Codex, the one the user is with\): working on "Fix the chip"\. Last line: Editing Chip\.tsx/)
  assert.match(status, /Nora \(Shell\): not working/)
})
