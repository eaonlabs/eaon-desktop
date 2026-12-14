import { test } from 'node:test'
import assert from 'node:assert/strict'
import { RealtimeCall, type CallHost, type OpenCallSocket, type SocketHandlers } from '../src/main/features/voiceCall/session'
import { TerminalLink, SETTLED_MS, NEVER_STARTED_MS, type AgentStatus, type CallTerminal } from '../src/main/features/voiceCall/terminalCall'
import { CALL_PROVIDERS, callLanguage, callSessionUpdate, adeCallInstructions, ADE_CALL_TOOLS, type CallEvent } from '@shared/voiceCall'

/**
 * A voice call from the ADE with the coding agent in a terminal: the voice's
 * brief and tools, the terminal link (typing, reading, keys, noticing the
 * agent stop, the terminal closing) on a fake terminal and clock, and a call
 * whose voice uses those tools through the session.
 */

const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

function fakeTerminal(start: AgentStatus = 'idle') {
  const typed: string[] = []
  const state = { status: start, exists: true, running: true, screen: 'codex> ready', started: 0 }
  const terminal: CallTerminal = {
    status: () => state.status,
    exists: () => state.exists,
    running: () => state.running,
    start: async () => {
      state.started++
      state.running = true
    },
    write: (data) => typed.push(data),
    screen: async (lines) => state.screen.split('\n').slice(-lines).join('\n')
  }
  return { terminal, typed, state }
}

function link(start: AgentStatus = 'idle') {
  const fake = fakeTerminal(start)
  let now = 10_000
  const finished: { id: string; ok: boolean; text: string }[] = []
  const statuses: AgentStatus[] = []
  let gone = 0
  const l = new TerminalLink(
    fake.terminal,
    {
      finished: (id, outcome) => finished.push({ id, ...outcome }),
      status: (s) => statuses.push(s),
      gone: () => gone++
    },
    { sleep: () => Promise.resolve(), now: () => now }
  )
  const pass = (ms: number): void => {
    now += ms
    l.tick()
  }
  return { l, ...fake, finished, statuses, gone: () => gone, pass, advance: (ms: number) => (now += ms) }
}

test('the voice of the ADE knows the project, the branch, every terminal, who the user is with and what that one shows', () => {
  const text = adeCallInstructions({
    project: 'eaon-desktop',
    branch: 'voice-call',
    terminals: [
      { name: 'Ana', runs: 'Codex', shell: false, working: true },
      { name: 'Leo', runs: 'Claude Code', shell: false, working: false },
      { name: 'Nora', runs: 'Shell', shell: true, working: false }
    ],
    focus: 'Ana',
    screen: '› Fixed the composer chip\n  2 files changed',
    openable: ['Claude Code', 'Codex', 'OpenCode'],
    now: Date.UTC(2026, 11, 12, 21, 0),
    language: callLanguage('auto'),
    earlier: [{ id: '1', role: 'user', text: 'Make the chip line up', at: 1 }]
  })
  assert.match(text, /You are the voice of the user's Eaon ADE, in the project eaon-desktop, on the branch voice-call/)
  assert.match(text, /The terminals open now: Ana \(Codex, working\); Leo \(Claude Code\); Nora \(a shell\)\. The user was last with Ana\./)
  assert.match(text, /open a new terminal running any of: Claude Code, Codex, OpenCode, or a plain shell/)
  assert.match(text, /calls the terminals by name/)
  assert.match(text, /call open_terminal/)
  assert.match(text, /team_status/)
  assert.match(text, /What Ana shows right now \(its last lines\):\n› Fixed the composer chip/)
  assert.match(text, /Earlier on this call:\nUser: Make the chip line up/)
  assert.match(text, /Reply in the language the user speaks/)
  assert.doesNotMatch(text, /\n\n\n/)
})

test('with no terminal open, the voice knows to open one first', () => {
  const text = adeCallInstructions({ project: 'site', branch: null, terminals: [], focus: null, screen: '', openable: ['Codex'], now: 0, language: callLanguage('auto') })
  assert.match(text, /No terminal is open yet\./)
  assert.match(text, /or no terminal is open, call open_terminal/)
  assert.doesNotMatch(text, /shows right now/)
})

test("a call from the ADE sets the voice up with the ADE's tools, not a worker's", () => {
  const options = { instructions: 'x', voice: 'ara', speed: 1, language: 'auto', tools: ADE_CALL_TOOLS }
  const names = (session: { session: { tools: { name: string }[] } }): string[] => session.session.tools.map((t) => t.name)
  const all = ['send_to_agent', 'open_terminal', 'team_status', 'read_screen', 'press_keys', 'close_terminal', 'end_call']
  assert.deepEqual(names(callSessionUpdate('xai', options) as never), all)
  assert.deepEqual(names(callSessionUpdate('openai', options) as never), all)
})

test('a message is typed into the terminal as one line, then Enter on its own; the agent working then going quiet reports it with the screen', async () => {
  const t = link()
  const id = t.l.send('Make the chip\nline up with the plus button')
  await settle()
  assert.deepEqual(t.typed, ['Make the chip line up with the plus button', '\r'])

  t.pass(500)
  t.state.status = 'working'
  t.pass(500)
  t.pass(4000)
  assert.equal(t.finished.length, 0, 'still working')
  t.state.status = 'idle'
  t.state.screen = '• Moved the chip\n  1 file changed'
  // The first quiet tick starts the count.
  t.pass(500)
  t.pass(SETTLED_MS - 100)
  assert.equal(t.finished.length, 0, 'a pause between steps is not the end')
  t.pass(200)
  await settle()
  assert.equal(t.finished.length, 1)
  assert.equal(t.finished[0].id, id)
  assert.equal(t.finished[0].ok, true)
  assert.match(t.finished[0].text, /Its screen ends with:\n• Moved the chip\n {2}1 file changed/)
  assert.deepEqual(t.statuses, ['idle', 'working', 'idle'])
})

test('sent but it never starts (a prompt, an error): whatever it shows is the answer, after a while', async () => {
  const t = link()
  t.l.send('run the tests')
  t.state.screen = 'Do you want to run npm test?\n› 1. Yes\n  2. No'
  t.pass(SETTLED_MS + 100)
  await settle()
  assert.equal(t.finished.length, 0, 'it may just be slow to start')
  t.pass(NEVER_STARTED_MS)
  await settle()
  assert.equal(t.finished.length, 1)
  assert.match(t.finished[0].text, /Do you want to run npm test\?/)
})

test('two messages while it works end together, reported once with the screen by the later one', async () => {
  const t = link('working')
  const first = t.l.send('add a test')
  t.pass(500)
  const second = t.l.send('and run it')
  t.pass(500)
  t.state.status = 'idle'
  t.pass(500)
  t.pass(SETTLED_MS)
  await settle()
  assert.deepEqual(
    t.finished.map((f) => f.id),
    [first, second]
  )
  assert.match(t.finished[0].text, /together with the next message/)
  assert.match(t.finished[1].text, /Its screen ends with/)
})

test('keys: a digit, y or n, or a named key; anything else is refused, and nothing is typed', async () => {
  const t = link()
  assert.deepEqual(JSON.parse(t.l.press(['1'])), { ok: true, pressed: ['1'] })
  assert.deepEqual(JSON.parse(t.l.press(['down', 'Enter'])), { ok: true, pressed: ['down', 'Enter'] })
  assert.deepEqual(JSON.parse(t.l.press('escape')), { ok: true, pressed: ['escape'] })
  await settle()
  assert.deepEqual(t.typed, ['1', '\x1b[B', '\r', '\x1b'])
  const refused = JSON.parse(t.l.press(['rm -rf']))
  assert.equal(refused.ok, false)
  assert.match(refused.error, /No key "rm -rf"/)
  assert.equal(JSON.parse(t.l.press([])).ok, false)
  await settle()
  assert.equal(t.typed.length, 4)
})

test('a terminal not started yet is started before the message is typed; a closed one refuses and ends the call once', async () => {
  const t = link('stopped')
  t.state.running = false
  t.l.send('hello')
  await settle()
  assert.equal(t.state.started, 1)
  assert.deepEqual(t.typed, ['hello', '\r'])

  t.state.exists = false
  t.pass(500)
  t.pass(500)
  assert.equal(t.gone(), 1)
  assert.throws(() => t.l.send('more'), /closed/)
  assert.equal(JSON.parse(t.l.press(['1'])).ok, false)
})

test('reading the screen says whether it is working, then its last lines', async () => {
  const t = link('working')
  t.state.screen = 'Editing Composer.tsx'
  assert.equal(await t.l.check(), 'The agent is working. Its screen ends with:\nEditing Composer.tsx')
  t.state.status = 'idle'
  t.state.screen = ''
  assert.equal(await t.l.check(), 'The agent is not working right now.')
})

/* ----------------------------------------------- through a whole session */

function fakeNetwork() {
  const sockets: { sent: Record<string, any>[]; handlers: SocketHandlers; say: (e: Record<string, unknown>) => void }[] = []
  const open: OpenCallSocket = (_url, _headers, handlers) => {
    const socket = { sent: [] as Record<string, any>[], handlers, say: (e: Record<string, unknown>) => handlers.message(JSON.stringify(e)) }
    sockets.push(socket)
    return { send: (data) => socket.sent.push(JSON.parse(data)), close: () => undefined }
  }
  return { sockets, open }
}

test('the voice sends to the agent, reads its screen (answered once read), presses keys, and is told in the terminal\'s words when it stops', async () => {
  const net = fakeNetwork()
  const events: CallEvent[] = []
  const sent: string[] = []
  const pressed: unknown[] = []
  let readScreen: (text: string) => void = () => undefined
  const host: CallHost = {
    instructions: () => 'be Codex',
    startTask: (task, _context, args) => {
      sent.push(`${String(args.terminal ?? '')}:${task}`)
      return `t${sent.length}`
    },
    checkWork: () => new Promise<string>((resolve) => (readScreen = resolve)),
    remember: () => 'Nothing is kept.',
    tool: (name, args) => (name === 'press_keys' ? (pressed.push(args.keys), JSON.stringify({ ok: true })) : null),
    taskNote: (task, ok, result) => `(Codex ${ok ? 'stopped working on' : 'stopped before finishing'} "${task}". ${result})`,
    record: () => null,
    emit: (event) => events.push(event),
    now: () => 1
  }
  const call = new RealtimeCall({
    id: 'c1',
    provider: CALL_PROVIDERS[0],
    model: 'm',
    key: 'k',
    voice: 'ara',
    speed: 1,
    language: 'auto',
    open: net.open,
    host,
    tools: ADE_CALL_TOOLS
  })
  call.start()
  const socket = net.sockets[0]
  socket.handlers.open()
  assert.deepEqual(
    socket.sent[0].session.tools.map((t: { name: string }) => t.name),
    ['send_to_agent', 'open_terminal', 'team_status', 'read_screen', 'press_keys', 'close_terminal', 'end_call']
  )
  socket.say({ type: 'session.updated' })
  socket.say({ type: 'response.done', response: { status: 'completed' } })

  // send_to_agent: typed in, the voice told it's on its way.
  const before = socket.sent.length
  socket.say({ type: 'response.created' })
  socket.say({ type: 'response.function_call_arguments.done', call_id: 'f1', name: 'send_to_agent', arguments: JSON.stringify({ terminal: 'Ana', message: 'Line the chip up' }) })
  assert.deepEqual(sent, ['Ana:Line the chip up'], 'the terminal it named goes to the host')
  assert.equal(socket.sent[before].item.type, 'function_call_output')
  assert.equal(JSON.parse(socket.sent[before].item.output).ok, true)
  assert.ok(events.some((e) => e.kind === 'task' && e.status === 'started'))
  socket.say({ type: 'response.done', response: { status: 'completed' } })
  assert.equal(socket.sent.at(-1)!.type, 'response.create')

  // read_screen: answered when the screen has been read, which can be after the reply ended.
  socket.say({ type: 'response.created' })
  socket.say({ type: 'response.function_call_arguments.done', call_id: 'f2', name: 'read_screen', arguments: '{}' })
  socket.say({ type: 'response.done', response: { status: 'completed' } })
  const waiting = socket.sent.length
  readScreen('The agent is working.')
  await settle()
  assert.equal(socket.sent[waiting].item.call_id, 'f2')
  assert.equal(JSON.parse(socket.sent[waiting].item.output).status, 'The agent is working.')
  assert.equal(socket.sent[waiting + 1].type, 'response.create', 'the voice carries on')
  socket.say({ type: 'response.done', response: { status: 'completed' } })

  // press_keys: the host's own tool.
  socket.say({ type: 'response.created' })
  socket.say({ type: 'response.function_call_arguments.done', call_id: 'f3', name: 'press_keys', arguments: JSON.stringify({ keys: ['1'] }) })
  assert.deepEqual(pressed, [['1']])
  socket.say({ type: 'response.done', response: { status: 'completed' } })
  socket.say({ type: 'response.done', response: { status: 'completed' } })

  // The agent stopped: the voice hears it in the terminal's words.
  call.taskFinished('t1', { ok: true, text: 'Its screen ends with:\n• Moved the chip' })
  const note = socket.sent.filter((e) => e.type === 'conversation.item.create' && e.item.type === 'message').at(-1)!
  assert.match(note.item.content[0].text, /^\(Codex stopped working on "Line the chip up"\. Its screen ends with:\n• Moved the chip\)$/)
  assert.ok(events.some((e) => e.kind === 'task' && e.status === 'done'))
  call.end()
})
