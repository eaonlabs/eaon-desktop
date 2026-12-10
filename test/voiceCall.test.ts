import { afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { WebSocketServer, type WebSocket as ServerSocket } from 'ws'
import { store } from '../src/main/store'
import { secrets } from '../src/main/secrets'
import { RealtimeCall, cutAt, type CallHost, type OpenCallSocket, type SocketHandlers } from '../src/main/features/voiceCall/session'
import { createWorkersService, type WorkersService } from '../src/main/features/workers/service'
import type { RunAgent } from '../src/main/features/workers/runner'
import type { FeatureContext } from '../src/main/features/types'
import {
  CALL_PROVIDERS,
  callInstructions,
  callLanguage,
  callSessionPatch,
  callSessionUpdate,
  callSettings,
  callTranscriptText,
  formatCallDuration,
  pickCallProvider,
  workerVoiceId,
  type CallEvent,
  type VoiceCallLine,
  type VoiceCallRecord
} from '@shared/voiceCall'

/**
 * Voice chat with a worker: the session each provider is sent, a whole call
 * driven through a fake socket (greeting, transcript, a task handed to the
 * worker and reported back, the user cutting in, hanging up), the record the
 * thread keeps, and one real WebSocket round trip against a local server.
 */

const xai = CALL_PROVIDERS.find((p) => p.id === 'xai')!
const openai = CALL_PROVIDERS.find((p) => p.id === 'openai')!

/* ------------------------------------------------------------- sessions */

test('each provider gets its own session shape: xAI keeps voice and turns at the top, OpenAI nests them under audio', () => {
  const options = { instructions: 'Be Scout.', voice: 'ara', speed: 1.1, language: 'es-MX' }
  const grok = callSessionUpdate('xai', options) as { type: string; session: Record<string, any> }
  assert.equal(grok.type, 'session.update')
  assert.equal(grok.session.voice, 'ara')
  assert.equal(grok.session.instructions, 'Be Scout.')
  assert.deepEqual(grok.session.turn_detection, { type: 'server_vad' })
  assert.deepEqual(grok.session.audio.input.format, { type: 'audio/pcm', rate: 24000 })
  assert.equal(grok.session.audio.input.transcription.language_hint, 'es-MX')
  assert.equal(grok.session.audio.output.speed, 1.1)
  assert.equal(grok.session.audio.output.voice, undefined)
  assert.deepEqual(
    grok.session.tools.map((t: { name: string }) => t.name),
    ['start_task', 'check_work', 'remember', 'end_call']
  )

  const gpt = callSessionUpdate('openai', { ...options, voice: 'marin' }) as { session: Record<string, any> }
  assert.equal(gpt.session.type, 'realtime')
  assert.deepEqual(gpt.session.output_modalities, ['audio'])
  assert.equal(gpt.session.voice, undefined)
  assert.equal(gpt.session.audio.output.voice, 'marin')
  assert.equal(gpt.session.audio.input.turn_detection.type, 'semantic_vad')
  assert.equal(gpt.session.audio.input.turn_detection.interrupt_response, true)
  // OpenAI's transcription takes the bare language.
  assert.equal(gpt.session.audio.input.transcription.language, 'es')
  assert.equal(gpt.session.tool_choice, 'auto')

  const auto = callSessionUpdate('xai', { ...options, language: 'auto' }) as { session: Record<string, any> }
  assert.equal(auto.session.audio.input.transcription.language_hint, undefined)

  // A speed change mid-call touches only the speed.
  const patch = callSessionPatch('openai', { speed: 1.35 }) as { session: Record<string, any> }
  assert.deepEqual(patch.session, { type: 'realtime', audio: { output: { speed: 1.35 } } })
})

test('the provider a call uses, settings kept in range, and a voice per worker that holds still', () => {
  const settings = callSettings({ speed: 9, language: 'klingon', providerId: 'nope' as never })
  assert.equal(settings.speed, 1.5)
  assert.equal(settings.language, 'auto')
  assert.equal(settings.providerId, null)

  assert.equal(pickCallProvider(settings, () => false), null)
  assert.equal(pickCallProvider(settings, (id) => id === 'openai'), 'openai')
  assert.equal(pickCallProvider(settings, () => true), 'xai', 'automatic prefers Grok Voice')
  assert.equal(pickCallProvider({ ...settings, providerId: 'openai' }, (id) => id === 'xai'), null, 'a picked provider without a key is not swapped for another')

  const first = workerVoiceId(settings, 'xai', 'w1')
  assert.equal(workerVoiceId(settings, 'xai', 'w1'), first, 'the same worker keeps the same voice')
  assert.ok(xai && first.length > 0)
  const picked = { ...settings, voices: { 'xai:w1': 'zagan' } }
  assert.equal(workerVoiceId(picked, 'xai', 'w1'), 'zagan')
  assert.notEqual(workerVoiceId(picked, 'openai', 'w1'), 'zagan', 'voices are per provider')
})

test('the record reads as a transcript for the worker, and times read as minutes and seconds', () => {
  assert.equal(formatCallDuration(2_000), '00:02')
  assert.equal(formatCallDuration(68_400), '01:08')
  assert.equal(formatCallDuration(3_723_000), '1:02:03')
  const text = callTranscriptText({
    durationMs: 68_000,
    lines: [
      { id: 'a', role: 'worker', text: 'Hey, what are we shipping?', at: 1 },
      { id: 'b', role: 'user', text: 'The launch post.', at: 2 },
      { id: 'c', role: 'worker', text: 'On it, I will', at: 3, cut: true }
    ],
    tasks: ['Draft the launch post']
  })
  assert.match(text, /voice call between the user and you just ended \(01:08\)/)
  assert.match(text, /^You: Hey, what are we shipping\?$/m)
  assert.match(text, /^User: The launch post\.$/m)
  assert.match(text, /^You: On it, I will —$/m)
  assert.match(text, /started on: "Draft the launch post"/)
  assert.match(callTranscriptText({ durationMs: 0, lines: [], tasks: [] }), /Nothing was said/)

  assert.equal(cutAt('one two three four five six', 0.5), 'one two three')
  assert.equal(cutAt('short', 1), 'short')
})

test('the voice’s brief carries the worker, its memory and how a call goes', () => {
  const text = callInstructions({
    worker: { name: 'Scout', personality: 'Dry and quick.', purpose: 'Keep the feed moving.', goal: 'Ship the post', notes: '- Likes short replies', activity: 'reading mentions', status: 'working' },
    now: Date.UTC(2026, 11, 9, 21, 34),
    recent: 'User: make it then',
    language: callLanguage('fr'),
    earlier: [{ id: '1', role: 'user', text: 'Hey', at: 1 }]
  })
  assert.match(text, /You are Scout/)
  assert.match(text, /Personality: Dry and quick\./)
  assert.match(text, /Likes short replies/)
  assert.match(text, /working self is busy: reading mentions/)
  assert.match(text, /call start_task/)
  assert.match(text, /Speak French\./)
  assert.match(text, /User: make it then/)
  assert.match(text, /Earlier on this call:\nUser: Hey/)
})

/* -------------------------------------------------------- a whole call */

interface FakeSocket {
  url: string
  headers: Record<string, string>
  sent: Record<string, any>[]
  handlers: SocketHandlers
  closed: boolean
  /** The server says something. */
  say: (event: Record<string, unknown>) => void
}

function fakeNetwork() {
  const sockets: FakeSocket[] = []
  const open: OpenCallSocket = (url, headers, handlers) => {
    const socket: FakeSocket = {
      url,
      headers,
      sent: [],
      handlers,
      closed: false,
      say: (event) => handlers.message(JSON.stringify(event))
    }
    sockets.push(socket)
    return {
      send: (data) => socket.sent.push(JSON.parse(data)),
      close: () => {
        socket.closed = true
      }
    }
  }
  return { sockets, open }
}

function fakeHost(overrides: Partial<CallHost> = {}) {
  const events: CallEvent[] = []
  const records: VoiceCallRecord[] = []
  const tasks: { task: string; context: string }[] = []
  let clock = 1_000
  const host: CallHost = {
    instructions: (earlier: VoiceCallLine[]) => `be Scout${earlier.length ? ` | earlier: ${earlier.map((l) => l.text).join(' / ')}` : ''}`,
    startTask: (task, context) => {
      tasks.push({ task, context })
      return `mail-${tasks.length}`
    },
    checkWork: () => 'Working now: drafting.',
    remember: (note) => `Saved ${note}`,
    record: (record) => {
      records.push(record)
      return 'record-1'
    },
    emit: (event) => events.push(event),
    now: () => (clock += 100),
    ...overrides
  }
  return { host, events, records, tasks }
}

const pcm = (bytes: number): string => Buffer.alloc(bytes, 1).toString('base64')

test('a call: set up, greeted, talked to, a task handed over and reported back, cut off mid-sentence, then hung up and kept', () => {
  const net = fakeNetwork()
  const { host, events, records, tasks } = fakeHost()
  const call = new RealtimeCall({ id: 'c1', provider: xai, model: 'grok-voice-latest', key: 'xai-key', voice: 'ara', speed: 1, language: 'auto', open: net.open, host })
  call.start()

  const socket = net.sockets[0]
  assert.equal(socket.url, 'wss://api.x.ai/v1/realtime?model=grok-voice-latest')
  assert.equal(socket.headers.Authorization, 'Bearer xai-key')

  // Audio before the session is set up goes nowhere.
  call.appendAudio(new Uint8Array([1, 2]))
  socket.handlers.open()
  assert.equal(socket.sent.length, 1)
  assert.equal(socket.sent[0].type, 'session.update')
  assert.equal(socket.sent[0].session.voice, 'ara')

  // Set up: connected, and the voice says hello first.
  socket.say({ type: 'session.updated' })
  assert.ok(events.some((e) => e.kind === 'connected'))
  assert.deepEqual(
    socket.sent.slice(1).map((e) => e.type),
    ['conversation.item.create', 'response.create']
  )
  assert.match(socket.sent[1].item.content[0].text, /call just connected/)

  socket.say({ type: 'response.created' })
  socket.say({ type: 'response.output_audio.delta', item_id: 'w1', delta: pcm(4800) })
  socket.say({ type: 'response.output_audio_transcript.delta', item_id: 'w1', delta: 'Hey, ' })
  socket.say({ type: 'response.output_audio_transcript.done', item_id: 'w1', transcript: 'Hey, what are we shipping?' })
  socket.say({ type: 'response.done', response: { status: 'completed' } })
  const audio = events.find((e) => e.kind === 'audio') as Extract<CallEvent, { kind: 'audio' }>
  assert.equal(audio.itemId, 'w1')
  assert.equal(audio.pcm.byteLength, 4800)

  // Microphone audio now goes up as base64 PCM.
  call.appendAudio(new Uint8Array([1, 2, 3, 4]))
  assert.deepEqual(socket.sent.at(-1), { type: 'input_audio_buffer.append', audio: Buffer.from([1, 2, 3, 4]).toString('base64') })

  // The user talks; their words land on a line of their own.
  socket.say({ type: 'input_audio_buffer.speech_started', item_id: 'u1' })
  assert.ok(events.some((e) => e.kind === 'user-speaking'))
  socket.say({ type: 'input_audio_buffer.speech_stopped', item_id: 'u1' })
  socket.say({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'u1', transcript: 'Draft the launch post for Thursday.' })

  // The voice hands the work to the worker mid-reply; it carries on only once that reply is done.
  socket.say({ type: 'response.created' })
  const sentBefore = socket.sent.length
  socket.say({ type: 'response.function_call_arguments.done', call_id: 'fc1', name: 'start_task', arguments: JSON.stringify({ task: 'Draft the launch post for Thursday' }) })
  assert.equal(tasks.length, 1)
  assert.equal(tasks[0].task, 'Draft the launch post for Thursday')
  assert.match(tasks[0].context, /You: Hey, what are we shipping\?\nUser: Draft the launch post for Thursday\./)
  const output = socket.sent[sentBefore]
  assert.equal(output.type, 'conversation.item.create')
  assert.equal(output.item.type, 'function_call_output')
  assert.equal(output.item.call_id, 'fc1')
  assert.equal(JSON.parse(output.item.output).ok, true)
  assert.equal(socket.sent.length, sentBefore + 1, 'no new response while one is still running')
  socket.say({ type: 'response.done', response: { status: 'completed' } })
  assert.equal(socket.sent.at(-1)!.type, 'response.create')
  assert.ok(events.some((e) => e.kind === 'task' && e.status === 'started'))

  // The worker's turn ends: the voice is told, and asked to say how it went.
  socket.say({ type: 'response.created' })
  const speaking = socket.sent.length
  call.taskFinished('mail-1', { ok: true, text: 'Drafted it; it is in reach-draft.md.' })
  assert.equal(socket.sent.length, speaking, 'waits for the voice to finish speaking')
  socket.say({ type: 'response.done', response: { status: 'completed' } })
  const note = socket.sent.at(-2)!
  assert.equal(note.item.role, 'user')
  assert.match(note.item.content[0].text, /is done\. What it reported: Drafted it/)
  assert.equal(socket.sent.at(-1)!.type, 'response.create')
  call.taskFinished('mail-1', { ok: true, text: 'again' })
  assert.equal(events.filter((e) => e.kind === 'task' && e.status === 'done').length, 1, 'a task is reported once')

  // The user cuts the next reply off halfway through what was sent.
  socket.say({ type: 'response.created' })
  socket.say({ type: 'response.output_audio.delta', item_id: 'w2', delta: pcm(48_000) })
  socket.say({ type: 'response.output_audio_transcript.delta', item_id: 'w2', delta: 'It is saved in your folder and ready for you to read' })
  call.truncate('w2', 500)
  const truncate = socket.sent.at(-1)!
  assert.deepEqual(truncate, { type: 'conversation.item.truncate', item_id: 'w2', content_index: 0, audio_end_ms: 500 })
  socket.say({ type: 'response.output_audio_transcript.done', item_id: 'w2', transcript: 'It is saved in your folder and ready for you to read' })

  // They say goodbye; the voice hangs up once its goodbye has been said.
  socket.say({ type: 'response.function_call_arguments.done', call_id: 'fc2', name: 'end_call', arguments: '{}' })
  socket.say({ type: 'response.done', response: { status: 'completed' } })
  assert.ok(events.some((e) => e.kind === 'hangup'))
  assert.notEqual(socket.sent.at(-1)!.type, 'response.create', 'nothing more to say after goodbye')

  assert.equal(call.end(), 'record-1')
  assert.equal(call.end(), null, 'ending twice keeps one record')
  assert.ok(socket.closed)
  assert.equal(records.length, 1)
  const record = records[0]
  assert.equal(record.providerId, 'xai')
  assert.equal(record.voice, 'ara')
  assert.deepEqual(record.tasks, ['Draft the launch post for Thursday'])
  assert.ok(record.durationMs > 0)
  assert.deepEqual(
    record.lines.map((l) => [l.role, l.text, l.cut ?? false]),
    [
      ['worker', 'Hey, what are we shipping?', false],
      ['user', 'Draft the launch post for Thursday.', false],
      ['worker', 'It is saved in your folder', true]
    ]
  )
  assert.deepEqual(events.at(-1), { callId: 'c1', kind: 'ended', recordId: 'record-1' })
})

test('a call the provider refuses before it starts ends at once, and a new voice moves the call to a new session that remembers it', () => {
  const net = fakeNetwork()
  const refused = fakeHost()
  const bad = new RealtimeCall({ id: 'c2', provider: openai, model: 'nope', key: 'k', voice: 'marin', speed: 1, language: 'auto', open: net.open, host: refused.host })
  bad.start()
  net.sockets[0].handlers.open()
  net.sockets[0].say({ type: 'error', error: { message: 'Model not found' } })
  assert.ok(refused.events.some((e) => e.kind === 'error' && e.fatal && e.message === 'Model not found'))
  assert.equal(refused.records.length, 0, 'a call that never connected keeps no record')
  assert.ok(refused.events.some((e) => e.kind === 'ended'))

  const { host, events } = fakeHost()
  const call = new RealtimeCall({ id: 'c3', provider: openai, model: 'gpt-realtime-2.1', key: 'k', voice: 'marin', speed: 1, language: 'auto', open: net.open, host })
  call.start()
  const first = net.sockets[1]
  assert.equal(first.url, 'wss://api.openai.com/v1/realtime?model=gpt-realtime-2.1')
  first.handlers.open()
  first.say({ type: 'session.updated' })
  first.say({ type: 'input_audio_buffer.speech_started', item_id: 'u1' })
  first.say({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'u1', transcript: 'Hey' })

  call.update({ voice: 'cedar' })
  assert.ok(first.closed)
  const second = net.sockets[2]
  second.handlers.open()
  assert.equal(second.sent[0].session.audio.output.voice, 'cedar')
  assert.match(second.sent[0].session.instructions, /earlier: Hey/)
  // The old socket closing is not the call ending.
  first.handlers.close(null)
  assert.ok(!events.some((e) => e.kind === 'ended'))
  second.say({ type: 'session.updated' })
  assert.ok(events.some((e) => e.kind === 'voice' && e.voice === 'cedar'))
  assert.match(second.sent.at(-2)!.item.content[0].text, /switched your voice/)
  assert.equal(events.filter((e) => e.kind === 'connected').length, 1)

  // A dropped socket ends the call and keeps what was said.
  second.handlers.close('The call to OpenAI dropped.')
  assert.ok(events.some((e) => e.kind === 'error' && e.fatal))
  assert.ok(events.some((e) => e.kind === 'ended' && e.recordId === 'record-1'))
})

/* --------------------------------------------------- the worker's side */

let service: WorkersService | null = null

afterEach(async () => {
  service?.stop()
  await service?.engine.whenIdle()
  service = null
  await store.flushWrites()
})

function fakeContext() {
  const handlers = new Map<string, (...args: unknown[]) => unknown>()
  const listeners = new Map<string, (...args: unknown[]) => unknown>()
  const sent: { channel: string; payload: unknown }[] = []
  const window = {
    isFocused: () => false,
    isDestroyed: () => false,
    isMinimized: () => false,
    show() {},
    focus() {},
    restore() {},
    webContents: { isLoading: () => false, once() {} }
  }
  const ctx = {
    ipcMain: {
      handle: (channel: string, handler: (...args: unknown[]) => unknown) => handlers.set(channel, handler),
      on: (channel: string, handler: (...args: unknown[]) => unknown) => listeners.set(channel, handler)
    },
    getWindow: () => window,
    getWindows: () => [window],
    send: (channel: string, ...args: unknown[]) => sent.push({ channel, payload: args[0] }),
    emitStream: () => {}
  } as unknown as FeatureContext
  return { ctx, handlers, listeners, sent }
}

const usage = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 }

async function until(check: () => boolean, timeout = 5000): Promise<void> {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeout) throw new Error('timed out waiting')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

test('a task from a call wakes the worker with the call’s context; the call’s record joins the thread without waking it', async () => {
  const root = mkdtempSync(join(tmpdir(), 'eaon-call-'))
  const settings = store.getSettings()
  store.patchSettings({ work: { ...settings.work, defaultFolder: root } })
  store.setJson('workers.json', [])
  const requests: string[] = []
  const runAgent: RunAgent = async (request, emit) => {
    const last = request.history[request.history.length - 1]
    requests.push(last.parts.map((p) => (p.type === 'text' ? p.text : '')).join(''))
    emit({ type: 'delta', messageId: request.messageId, text: 'Drafted it.' })
    emit({ type: 'done', messageId: request.messageId })
    return { text: 'Drafted it.', usage }
  }
  const { ctx } = fakeContext()
  service = createWorkersService(ctx, { runAgent, startDelayMs: 60_000 })
  service.start()
  service.engine.start()
  const engine = service.engine
  const worker = engine.save({ name: 'Scout', color: '#E04E9B', personality: 'Dry.', purpose: 'Posts', model: { providerId: 'ollama', modelId: 'fake' } })

  const ended: string[] = []
  engine.observe({ turnEnded: (_w, turn) => ended.push(...turn.mail.filter((m) => m.call?.id === 'call-1').map((m) => m.id)) })
  const mailId = engine.callTask(worker.id, { callId: 'call-1', task: 'Draft the launch post', context: 'User: draft it\nYou: On it.' })
  await until(() => ended.includes(mailId))
  assert.match(requests[0], /\[From the user, on a voice call with you right now/)
  assert.match(requests[0], /Draft the launch post/)
  assert.match(requests[0], /What had been said on the call when it was handed over:\nUser: draft it\nYou: On it\./)

  const before = requests.length
  const message = engine.recordCall(worker.id, {
    id: 'r1',
    startedAt: Date.now() - 68_000,
    durationMs: 68_000,
    providerId: 'xai',
    voice: 'ara',
    lines: [{ id: 'a', role: 'user', text: 'Hey', at: 1 }],
    tasks: ['Draft the launch post']
  })
  assert.equal(message.call?.voice, 'ara')
  assert.match(message.parts[0].type === 'text' ? message.parts[0].text : '', /\(01:08\)/)
  await new Promise((resolve) => setTimeout(resolve, 80))
  assert.equal(requests.length, before, 'keeping the record runs no turn')
  assert.equal(engine.getThread(worker.id).messages.at(-1)?.call?.id, 'r1')

  engine.rateCall(worker.id, message.id, 'up')
  assert.equal(engine.getThread(worker.id).messages.at(-1)?.call?.rating, 'up')
  assert.throws(() => engine.rateCall(worker.id, 'missing', 'down'), /no longer in the thread/)
})

test('over a real socket: the key and model reach the server, audio flows both ways, and hanging up keeps the call in the thread', async () => {
  const root = mkdtempSync(join(tmpdir(), 'eaon-call-'))
  const settings = store.getSettings()
  store.patchSettings({ work: { ...settings.work, defaultFolder: root }, voice: { ...settings.voice, call: callSettings({ providerId: 'xai' }) } })
  store.setJson('workers.json', [])
  secrets.set('xai', 'xai-test-key')

  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 })
  await new Promise<void>((resolve) => server.once('listening', () => resolve()))
  const port = (server.address() as { port: number }).port
  const seen: { url: string; auth: string; events: Record<string, any>[] } = { url: '', auth: '', events: [] }
  server.on('connection', (socket: ServerSocket, request) => {
    seen.url = request.url ?? ''
    seen.auth = String(request.headers.authorization ?? '')
    socket.on('message', (data) => {
      const event = JSON.parse(String(data))
      seen.events.push(event)
      if (event.type === 'session.update') socket.send(JSON.stringify({ type: 'session.updated', session: {} }))
      if (event.type === 'response.create') {
        socket.send(JSON.stringify({ type: 'response.created' }))
        socket.send(JSON.stringify({ type: 'response.output_audio.delta', item_id: 'w1', delta: Buffer.alloc(960).toString('base64') }))
        socket.send(JSON.stringify({ type: 'response.output_audio_transcript.done', item_id: 'w1', transcript: 'Hey, it’s Scout.' }))
        socket.send(JSON.stringify({ type: 'response.done', response: { status: 'completed' } }))
      }
    })
  })
  process.env.EAON_VOICE_REALTIME_URL = `ws://127.0.0.1:${port}/v1/realtime`

  const { ctx, handlers, listeners, sent } = fakeContext()
  const { workersFeature } = await import('../src/main/features/workers')
  const { voiceCallFeature } = await import('../src/main/features/voiceCall')
  await workersFeature.register(ctx)
  await voiceCallFeature.register(ctx)
  const workers = (await import('../src/main/features/workers')).workersService()!
  const worker = workers.engine.save({ name: 'Scout', color: '#E04E9B', personality: 'Dry.', purpose: 'Posts', model: { providerId: 'ollama', modelId: 'fake' } })

  try {
    const status = (await handlers.get('call:status')!({})) as { providerId: string; linked: string[] }
    assert.equal(status.providerId, 'xai')
    const started = (await handlers.get('call:start')!({ sender: null }, worker.id)) as { ok: boolean; callId: string; voice: string }
    assert.equal(started.ok, true)
    const events = (): CallEvent[] => sent.filter((s) => s.channel === 'call:event').map((s) => s.payload as CallEvent)
    await until(() => events().some((e) => e.kind === 'line'))
    assert.equal(seen.auth, 'Bearer xai-test-key')
    assert.equal(seen.url, '/v1/realtime?model=grok-voice-latest')
    assert.equal(seen.events[0].type, 'session.update')
    assert.equal(seen.events[0].session.voice, started.voice)
    assert.match(seen.events[0].session.instructions, /You are Scout/)
    const audio = events().find((e) => e.kind === 'audio') as Extract<CallEvent, { kind: 'audio' }>
    assert.equal(audio.pcm.byteLength, 960)

    listeners.get('call:audio')!({}, started.callId, new Uint8Array([9, 9, 9, 9]))
    await until(() => seen.events.some((e) => e.type === 'input_audio_buffer.append'))
    assert.equal(seen.events.find((e) => e.type === 'input_audio_buffer.append')!.audio, Buffer.from([9, 9, 9, 9]).toString('base64'))

    const recordId = await handlers.get('call:end')!({}, started.callId)
    assert.equal(typeof recordId, 'string')
    const kept = workers.engine.getThread(worker.id).messages.find((m) => m.id === recordId)
    assert.equal(kept?.call?.lines[0]?.text, 'Hey, it’s Scout.')
    assert.ok(events().some((e) => e.kind === 'ended'))

    // With no key, a call says how to link one instead of failing quietly.
    secrets.clear('xai')
    const refused = (await handlers.get('call:start')!({ sender: null }, worker.id)) as { ok: boolean; reason: string; error: string }
    assert.equal(refused.ok, false)
    assert.equal(refused.reason, 'no-key')
    assert.match(refused.error, /Settings → Voice/)
  } finally {
    voiceCallFeature.dispose?.()
    workersFeature.dispose?.()
    delete process.env.EAON_VOICE_REALTIME_URL
    secrets.clear('xai')
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})
