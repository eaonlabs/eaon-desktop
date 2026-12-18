import { test } from 'node:test'
import assert from 'node:assert/strict'
import { RealtimeCall, type CallHost, type OpenCallSocket, type SocketHandlers } from '../src/main/features/voiceCall/session'
import { CALL_PROVIDERS, callLanguage, callSessionUpdate, chatCallInstructions, CHAT_CALL_TOOLS, type CallEvent } from '@shared/voiceCall'

/**
 * A voice call from a chat: the voice's brief and tools, and a call whose
 * voice hands messages over, checks on the chat (answered when the host has
 * it), stops a reply and hears the agent's reply, through the session.
 */

const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

test('the voice of a chat knows the chat, its project and the latest of it, and sends work into the chat', () => {
  const text = chatCallInstructions({
    title: 'Add refunds',
    project: 'tally',
    recent: 'User: Where do refunds go?\nAgent: In the payments page.',
    now: Date.UTC(2026, 11, 18, 21, 0),
    language: callLanguage('auto'),
    earlier: [{ id: 'i1', role: 'user', text: 'Can you hear me?', at: 1 }]
  })
  assert.match(text, /in the chat "Add refunds" in the project tally, where the agent reads and changes the code/)
  assert.match(text, /call start_task with a clear, complete message/)
  assert.match(text, /stop_reply stops its reply/)
  assert.match(text, /The latest of the chat, for context \(oldest first\):\nUser: Where do refunds go\?\nAgent: In the payments page\./)
  assert.match(text, /Earlier on this call:\nUser: Can you hear me\?/)
  assert.match(text, /Reply in the language the user speaks/)
  assert.doesNotMatch(text, /terminal/i, 'nothing of the ADE')

  // A chat in no project, with nothing in it yet, in a language picked.
  const plain = chatCallInstructions({ title: 'New chat', project: null, recent: '', now: 0, language: callLanguage('fr') })
  assert.match(plain, /in the chat "New chat"\. The user is on a live voice call/)
  assert.doesNotMatch(plain, /latest of the chat/)
  assert.match(plain, /- Speak French\.$/)
})

test("a call from a chat sets the voice up with the chat's tools, not a worker's", () => {
  const options = { instructions: 'x', voice: 'ara', speed: 1, language: 'auto', tools: CHAT_CALL_TOOLS }
  const names = (session: { session: { tools: { name: string }[] } }): string[] => session.session.tools.map((t) => t.name)
  const all = ['start_task', 'check_work', 'stop_reply', 'end_call']
  assert.deepEqual(names(callSessionUpdate('xai', options) as never), all)
  assert.deepEqual(names(callSessionUpdate('openai', options) as never), all)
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

test('the voice sends into the chat, checks on it (answered once known), stops a reply, and is told the reply in the chat’s words', async () => {
  const net = fakeNetwork()
  const events: CallEvent[] = []
  const sent: string[] = []
  const tools: string[] = []
  let answerCheck: (text: string) => void = () => undefined
  const host: CallHost = {
    instructions: () => 'be the chat',
    startTask: (task) => {
      sent.push(task)
      return `t${sent.length}`
    },
    checkWork: () => new Promise<string>((resolve) => (answerCheck = resolve)),
    remember: () => 'Nothing is kept.',
    tool: (name) => (name === 'stop_reply' ? (tools.push(name), JSON.stringify({ ok: true, note: 'Stopped.' })) : null),
    taskNote: (task, ok, result) => `(The agent ${ok ? 'replied to' : "didn't finish"} "${task}". ${result})`,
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
    tools: CHAT_CALL_TOOLS
  })
  call.start()
  const socket = net.sockets[0]
  socket.handlers.open()
  assert.deepEqual(
    socket.sent[0].session.tools.map((t: { name: string }) => t.name),
    ['start_task', 'check_work', 'stop_reply', 'end_call']
  )
  socket.say({ type: 'session.updated' })
  socket.say({ type: 'response.done', response: { status: 'completed' } })

  // start_task: handed to the host, the voice told it's on its way.
  const before = socket.sent.length
  socket.say({ type: 'response.created' })
  socket.say({ type: 'response.function_call_arguments.done', call_id: 'f1', name: 'start_task', arguments: JSON.stringify({ task: 'Add a refund button' }) })
  assert.deepEqual(sent, ['Add a refund button'])
  assert.equal(socket.sent[before].item.type, 'function_call_output')
  assert.equal(JSON.parse(socket.sent[before].item.output).ok, true)
  assert.ok(events.some((e) => e.kind === 'task' && e.status === 'started' && e.task === 'Add a refund button'))
  socket.say({ type: 'response.done', response: { status: 'completed' } })
  assert.equal(socket.sent.at(-1)!.type, 'response.create')

  // An empty task is turned away, not sent.
  socket.say({ type: 'response.created' })
  socket.say({ type: 'response.function_call_arguments.done', call_id: 'f0', name: 'start_task', arguments: JSON.stringify({ task: '  ' }) })
  assert.deepEqual(sent, ['Add a refund button'])
  assert.equal(JSON.parse(socket.sent.find((e) => e.item?.call_id === 'f0')!.item.output).ok, false)
  socket.say({ type: 'response.done', response: { status: 'completed' } })

  // check_work: answered when the host has it, which can be after the reply ended.
  socket.say({ type: 'response.created' })
  socket.say({ type: 'response.function_call_arguments.done', call_id: 'f2', name: 'check_work', arguments: '{}' })
  socket.say({ type: 'response.done', response: { status: 'completed' } })
  const waiting = socket.sent.length
  answerCheck('Working on a reply right now.')
  await settle()
  assert.equal(socket.sent[waiting].item.call_id, 'f2')
  assert.equal(JSON.parse(socket.sent[waiting].item.output).status, 'Working on a reply right now.')
  assert.equal(socket.sent[waiting + 1].type, 'response.create', 'the voice carries on')
  socket.say({ type: 'response.done', response: { status: 'completed' } })

  // stop_reply: the host's own tool.
  socket.say({ type: 'response.created' })
  socket.say({ type: 'response.function_call_arguments.done', call_id: 'f3', name: 'stop_reply', arguments: '{}' })
  assert.deepEqual(tools, ['stop_reply'])
  socket.say({ type: 'response.done', response: { status: 'completed' } })
  socket.say({ type: 'response.done', response: { status: 'completed' } })

  // The tools of the ADE's old calls aren't there.
  socket.say({ type: 'response.created' })
  socket.say({ type: 'response.function_call_arguments.done', call_id: 'f4', name: 'send_to_agent', arguments: JSON.stringify({ message: 'x' }) })
  assert.deepEqual(sent, ['Add a refund button'])
  assert.match(JSON.parse(socket.sent.find((e) => e.item?.call_id === 'f4')!.item.output).error, /There is no send_to_agent tool/)
  socket.say({ type: 'response.done', response: { status: 'completed' } })
  socket.say({ type: 'response.done', response: { status: 'completed' } })

  // The agent replied: the voice hears it in the chat's words.
  call.taskFinished('t1', { ok: true, text: 'Added the button to the payments page.' })
  const note = socket.sent.filter((e) => e.type === 'conversation.item.create' && e.item.type === 'message').at(-1)!
  assert.equal(note.item.content[0].text, '(The agent replied to "Add a refund button". Added the button to the payments page.)')
  assert.ok(events.some((e) => e.kind === 'task' && e.status === 'done'))
  call.end()
})
