import { afterEach, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Notification } from 'electron'
import '../src/main/agent/sources'
import type { RunOptions, RunOutcome } from '../src/main/agent/loop'
import { store } from '../src/main/store'
import { secrets } from '../src/main/secrets'
import { createWorkersService, type WorkersService } from '../src/main/features/workers/service'
import type { RunAgent } from '../src/main/features/workers/runner'
import type { FeatureContext } from '../src/main/features/types'
import { MID_TURN_NOTE, readsMidTurn, type WorkerDraft, type WorkerMail } from '@shared/workers'
import type { ChatMessage, ChatToolPart, StreamRequest } from '@shared/types'
import { chunk, sseServer } from './helpers'

/**
 * Writing to a worker while it works: the user's message is read by the turn
 * already running, at its next step, as the Grok app does, rather than
 * queued behind the reply. The thread shows it where it was read, with the
 * rest of the reply after it. Mail that changes what a turn may do (a goal,
 * a colleague's, a chat app's) still waits for a turn of its own.
 */

const WORKERS = 'workers.json'
const MODEL = { providerId: 'ollama', modelId: 'fake-model' }
const usage = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 }

let service: WorkersService | null = null
let root = ''

beforeEach(() => {
  store.setJson(WORKERS, [])
  root = mkdtempSync(join(tmpdir(), 'eaon-midturn-'))
  const settings = store.getSettings()
  store.patchSettings({ work: { ...settings.work, defaultFolder: root } })
  Notification.supported = false
})

afterEach(async () => {
  service?.stop()
  await service?.engine.whenIdle()
  service = null
  await store.flushWrites()
})

async function until(check: () => boolean, timeout = 5000): Promise<void> {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeout) throw new Error('timed out waiting')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

function fakeContext() {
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
    ipcMain: { handle: () => {} },
    getWindow: () => window,
    send: (channel: string, ...args: unknown[]) => sent.push({ channel, payload: structuredClone(args[0]) }),
    emitStream: () => {}
  } as unknown as FeatureContext
  return { ctx, sent }
}

function start(runAgent?: RunAgent) {
  const { ctx, sent } = fakeContext()
  service = createWorkersService(ctx, { ...(runAgent ? { runAgent } : {}), startDelayMs: 60_000, tradingEnabled: () => false })
  service.start()
  service.engine.start()
  return { engine: service.engine, sent }
}

const draft = (name: string, extra: Partial<WorkerDraft> = {}): WorkerDraft => ({
  name,
  color: '#3E86C6',
  personality: 'Calm and plain-spoken.',
  purpose: `${name}'s job`,
  model: MODEL,
  ...extra
})

/** A message's words, without the local time a turn's message opens with. */
const said = (message: ChatMessage): string =>
  message.parts
    .filter((p) => p.type === 'text')
    .map((p) => (p as { text: string }).text)
    .join('')
    .replace(/^\[[A-Z][a-z]{2}, [A-Z][a-z]{2} \d{1,2}, \d{1,2}:\d{2}\s?[AP]M\]\n/, '')

/**
 * A turn that says something, waits until the test lets it go on, reads
 * what came in meanwhile (as the loop does before its next step), and ends.
 * Later turns just answer.
 */
function steppingAgent() {
  const requests: StreamRequest[] = []
  const heard: string[][] = []
  let goOn!: () => void
  const nextStep = new Promise<void>((resolve) => (goOn = resolve))
  const runAgent: RunAgent = async (request, emit, opts: RunOptions): Promise<RunOutcome> => {
    requests.push(structuredClone(request))
    if (requests.length > 1) {
      emit({ type: 'delta', messageId: request.messageId, text: 'Next turn.' })
      emit({ type: 'done', messageId: request.messageId })
      return { text: 'Next turn.', usage }
    }
    emit({ type: 'delta', messageId: request.messageId, text: 'Painting it red.' })
    await nextStep
    heard.push((opts.incoming?.() ?? []).map((arrival) => arrival.text))
    emit({ type: 'delta', messageId: request.messageId, text: 'Blue it is.' })
    emit({ type: 'done', messageId: request.messageId })
    return { text: 'Painting it red.\n\nBlue it is.', answer: 'Blue it is.', usage }
  }
  return { runAgent, requests, heard, goOn }
}

test('a message sent while a worker works is read by that turn at its next step, where it was read in the thread', async () => {
  const agent = steppingAgent()
  const { engine, sent } = start(agent.runAgent)
  const nova = engine.save(draft('Nova'))
  engine.send(nova.id, 'Paint the fence red')
  await until(() => agent.requests.length === 1)
  engine.send(nova.id, 'Actually, make it blue')
  assert.equal(engine.list()[0].inbox.length, 1, 'waiting for the turn’s next step')
  agent.goOn()
  await until(() => engine.list()[0].status !== 'working')
  await engine.whenIdle()

  assert.equal(agent.requests.length, 1, 'read by the turn already running, not a turn of its own')
  assert.equal(agent.heard[0].length, 1)
  assert.match(agent.heard[0][0], /sent this while you were working/)
  assert.match(agent.heard[0][0], /\[From the user\] Actually, make it blue/)

  const messages = engine.getThread(nova.id).messages
  assert.deepEqual(
    messages.map((m) => m.role),
    ['user', 'assistant', 'user', 'assistant']
  )
  assert.equal(said(messages[0]), '[From the user] Paint the fence red')
  assert.equal(said(messages[1]), 'Painting it red.', 'what it said before it read the message')
  assert.ok(said(messages[2]).startsWith(`${MID_TURN_NOTE}\n`), 'kept as the model read it, so the next turn reads the same')
  assert.ok(said(messages[2]).endsWith('\n[From the user] Actually, make it blue'))
  assert.equal(messages[2].mail?.[0].text, 'Actually, make it blue', 'shown as the user’s own bubble')
  assert.equal(said(messages[3]), 'Blue it is.', 'the rest of the reply after it')

  const after = engine.list()[0]
  assert.equal(after.inbox.length, 0)
  assert.equal(after.runningMessageId, null)
  assert.notEqual(after.status, 'working', 'done working')
  assert.equal(after.preview.startsWith('Blue it is.'), true, 'its last words are what it ended on')

  // The window heard of each part as it went in, in order.
  const shown = sent.filter((s) => s.channel === 'workers:message').map((s) => (s.payload as { message: ChatMessage }).message.id)
  const order = messages.map((m) => m.id)
  for (const id of order) assert.ok(shown.includes(id), 'every part reached the window')
  assert.ok(shown.indexOf(order[2]) < shown.lastIndexOf(order[3]))
})

test('a goal, or a colleague’s mail, sent mid-turn still waits for a turn of its own', async () => {
  const agent = steppingAgent()
  const { engine } = start(agent.runAgent)
  const nova = engine.save(draft('Nova'))
  const orion = engine.save(draft('Orion'))
  engine.send(nova.id, 'Paint the fence red')
  await until(() => agent.requests.length === 1)
  engine.send(nova.id, 'Repaint the whole house', [], { goal: true })
  // Orion @mentioned in the user's message to it: Nova gets a copy, from Orion's thread.
  engine.send(orion.id, '@Nova can you help with this?')
  agent.goOn()
  await until(() => agent.requests.length >= 2)
  await engine.whenIdle()

  assert.deepEqual(agent.heard[0], [], 'nothing taken by the running turn')
  const novaRuns = agent.requests.filter((r) => r.workerId === nova.id)
  assert.ok(novaRuns.length >= 2, 'its own turn afterwards')
  const goalTurn = novaRuns[1].history.at(-1)!
  assert.match(said(goalTurn), /set as your goal\] Repaint the whole house/)
})

test('which messages are read mid-turn, and on which engines', () => {
  const plain: WorkerMail = { id: 'm', from: 'user', fromName: 'You', text: 'make it blue', files: [], at: 0 }
  assert.equal(readsMidTurn(plain, 'native'), true)
  assert.equal(readsMidTurn(plain, undefined), true, 'a worker saved before engines had one')
  assert.equal(readsMidTurn(plain, 'codex'), false, 'Codex runs a turn of its own')
  assert.equal(readsMidTurn(plain, 'claude'), false)
  assert.equal(readsMidTurn({ ...plain, goal: true }, 'native'), false)
  assert.equal(readsMidTurn({ ...plain, from: 'w2', fromName: 'Orion' }, 'native'), false)
  assert.equal(readsMidTurn({ ...plain, channel: { kind: 'discord', chatId: 'c', chatName: 'x', isGroup: false } as WorkerMail['channel'] }, 'native'), false)
  assert.equal(readsMidTurn({ ...plain, answer: { question: 'Which colour?' } }, 'native'), false)
  assert.equal(readsMidTurn({ ...plain, room: { id: 'r', name: 'Team' } }, 'native'), false)
})

test('real loop: a message sent while a tool runs is read with its result, and the reply goes on from it', async () => {
  let engine!: WorkersService['engine']
  let novaId = ''
  const { url, server, requests } = await sseServer((body) => {
    const toolTurns = (body.messages as { role: string }[]).filter((m) => m.role === 'tool').length
    if (toolTurns === 0) {
      // The user writes while the worker is busy with its first step.
      engine.send(novaId, 'Actually, make it blue')
      return [chunk({ tool_calls: [{ index: 0, id: 'l1', function: { name: 'list_workers', arguments: '{}' } }] }), chunk({}, 'tool_calls'), '[DONE]']
    }
    return [chunk({ content: 'Blue it is.' }), chunk({}, 'stop'), '[DONE]']
  })
  try {
    store.saveProviderConfig({
      fake: { name: 'Fake', kind: 'openai-compatible', baseUrl: url, enabled: true, models: [{ id: 'fake-1', label: 'Fake 1', providerId: 'fake' }] }
    })
    secrets.set('fake', 'test-key')
    // No runAgent: the real loop, its tools and its policy.
    engine = start().engine
    const nova = engine.save(draft('Nova', { model: { providerId: 'fake', modelId: 'fake-1' } }))
    novaId = nova.id
    engine.send(nova.id, 'Paint the fence red')
    await until(() => requests.length >= 2 && engine.list()[0]?.status !== 'working', 10_000)
    await engine.whenIdle()

    assert.equal(requests.length, 2, 'one turn: no turn of its own for the message')
    const last = (requests[1].messages as { role: string; content: unknown }[]).at(-1)!
    assert.equal(last.role, 'tool')
    assert.match(JSON.stringify(last.content), /sent this while you were working[\s\S]*Actually, make it blue/)

    const messages = engine.getThread(nova.id).messages
    assert.deepEqual(
      messages.map((m) => m.role),
      ['user', 'assistant', 'user', 'assistant']
    )
    const call = messages[1].parts.find((p): p is ChatToolPart => p.type === 'tool')
    assert.equal(call?.name, 'list_workers')
    assert.equal(call?.status, 'done', 'the step it was on finished in its own part')
    assert.ok(said(messages[2]).startsWith(`${MID_TURN_NOTE}\n`))
    assert.ok(said(messages[2]).endsWith('\n[From the user] Actually, make it blue'))
    assert.equal(said(messages[3]), 'Blue it is.')
    assert.equal(engine.list()[0].inbox.length, 0)
    assert.notEqual(engine.list()[0].status, 'working', 'done working')
  } finally {
    server.close()
  }
})
