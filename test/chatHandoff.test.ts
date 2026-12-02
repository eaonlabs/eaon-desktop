import { afterEach, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Notification } from 'electron'
import '../src/main/agent/sources'
import { store } from '../src/main/store'
import { createWorkersService, type WorkersService } from '../src/main/features/workers/service'
import type { RunAgent } from '../src/main/features/workers/runner'
import type { FeatureContext } from '../src/main/features/types'
import { applyHandoffUpdate, handoffNote, handoffText, recentForHandoff } from '@shared/chatHandoff'
import type { Chat, ChatHandoff, ChatHandoffUpdate, ChatMessage, StreamRequest } from '@shared/types'
import type { WorkerDraft } from '@shared/workers'

/**
 * Work handed from a chat to a worker: what the worker is told, the card the
 * chat shows, and the worker's replies coming back to it, the same in every
 * window and once each.
 */

const text = (role: 'user' | 'assistant', words: string, id = `${role}-${words.slice(0, 8)}`): ChatMessage => ({ id, role, parts: [{ type: 'text', text: words }], createdAt: 0 })

const chat = (messages: ChatMessage[]): Chat => ({
  id: 'c1',
  workspaceId: 'work',
  projectId: null,
  title: 'Flaky tests',
  messages,
  createdAt: 0,
  updatedAt: 0,
  archived: false,
  pinned: false,
  unread: false,
  modelId: null,
  effort: 'medium'
})

const handoff = (extra: Partial<ChatHandoff> = {}): ChatHandoff => ({
  id: 'h1',
  workerId: 'w1',
  workerName: 'Nova',
  workerColor: '#3E86C6',
  threadId: 't1',
  task: 'Fix the flaky test',
  state: 'working',
  replies: 0,
  ...extra
})

test('the worker is told the task, where it came from, and the chat so far, most recent last', () => {
  const recent = recentForHandoff([text('user', 'The login test fails one run in ten.'), text('assistant', 'It races the session cookie.'), text('user', 'x'.repeat(4000))])
  assert.match(recent, /^User: The login test fails one run in ten\.\n\nAssistant: It races the session cookie\.\n\nUser: x{1500}…$/)
  const note = handoffNote({ chatTitle: 'Flaky tests', cwd: '/code/app' })
  assert.match(note, /^\(The user handed this to you from a coding session \("Flaky tests"\) in \/code\/app\./)
  assert.match(note, /If it is about that project, work in \/code\/app\.\)$/)
  assert.doesNotMatch(handoffNote({ chatTitle: 'x', cwd: null }), /work in/)
})

test('the card goes in once, changes in place, and every window makes the same one', () => {
  const start = chat([text('user', '@Nova fix the flaky test')])
  const working: ChatHandoffUpdate = { chatId: 'c1', messageId: 'm-card', at: 10, handoff: handoff() }
  const once = applyHandoffUpdate([start], working)!
  assert.equal(once[0].messages.length, 2)
  assert.equal(once[0].messages[1].id, 'm-card')
  assert.equal(once[0].messages[1].role, 'assistant')
  assert.equal(handoffText(once[0].messages[1].handoff!), "Handed to Nova (one of the user's workers), who is working on it.")
  assert.equal(applyHandoffUpdate(once, working), null, 'the same update again changes nothing, so nothing is saved')

  const replied: ChatHandoffUpdate = { ...working, at: 20, handoff: handoff({ state: 'replied', reply: 'Fixed: the test now waits for the cookie.', replies: 1 }) }
  const twice = applyHandoffUpdate(once, replied)!
  assert.equal(twice[0].messages.length, 2, 'the card changes where it is')
  const card = twice[0].messages[1]
  assert.equal(card.createdAt, 10, 'it keeps its place in time')
  assert.match((card.parts[0] as { text: string }).text, /^Nova \(one of the user's workers\) replied:\n\nFixed:/, 'the chat’s model reads the reply')
  assert.equal(twice[0].updatedAt, 20)
  assert.equal(applyHandoffUpdate([chat([])].map((c) => ({ ...c, id: 'other' })), replied), null, 'a chat this window doesn’t have is left alone')
})

/* ---------------------------------------------------------------- the service */

let service: WorkersService | null = null
const sent: { channel: string; args: unknown[] }[] = []
const handlers = new Map<string, (...args: unknown[]) => unknown>()

beforeEach(() => {
  store.setJson('workers.json', [])
  store.setJson('worker-chat-handoffs.json', [])
  const settings = store.getSettings()
  store.patchSettings({ work: { ...settings.work, defaultFolder: mkdtempSync(join(tmpdir(), 'eaon-handoff-')) } })
  Notification.supported = false
  sent.length = 0
  handlers.clear()
})

afterEach(async () => {
  service?.stop()
  await service?.engine.whenIdle()
  service = null
  await store.flushWrites()
})

const context = (): FeatureContext =>
  ({
    ipcMain: { handle: (channel: string, handler: (...args: unknown[]) => unknown) => handlers.set(channel, handler), removeHandler: () => {} },
    getWindow: () => null,
    send: (channel: string, ...args: unknown[]) => sent.push({ channel, args }),
    emitStream: () => {}
  }) as unknown as FeatureContext

async function until(check: () => boolean, timeout = 8000): Promise<void> {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeout) throw new Error('timed out waiting')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

test('a chat hands a worker a job in a task thread; each reply there comes back to the chat’s card', async () => {
  const requests: StreamRequest[] = []
  let answer = 'Fixed it: the test now waits for the session cookie.'
  const runAgent: RunAgent = async (request, emit) => {
    requests.push(structuredClone(request))
    emit({ type: 'delta', messageId: request.messageId, text: answer })
    return { text: answer, usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 } }
  }
  service = createWorkersService(context(), { runAgent, startDelayMs: 60_000 })
  service.start()
  service.registerIpc()
  service.engine.start()
  const draft: WorkerDraft = { name: 'Nova', color: '#3E86C6', personality: 'Calm.', purpose: 'Fixes tests', model: { providerId: 'ollama', modelId: 'fake' } }
  const nova = service.engine.save(draft)

  const handOff = handlers.get('workers:hand-off')!
  const started = (await handOff({}, { chatId: 'c1', chatTitle: 'Flaky tests', workerId: nova.id, text: '@Nova fix the flaky login test', cwd: '/code/app', recent: 'User: it fails one run in ten', files: [] })) as ChatHandoffUpdate
  assert.equal(started.handoff.state, 'working')
  assert.equal(started.handoff.workerName, 'Nova')
  const thread = service.engine.list()[0].threads.find((t) => t.id === started.handoff.threadId)
  assert.equal(thread?.title, 'Fix the flaky login test', 'its own task thread, named for the job without the mention')
  assert.deepEqual(sent.at(-1), { channel: 'workers:chat-handoff', args: [started] }, 'the windows put the card in at once')

  await until(() => requests.length === 1)
  await service.engine.whenIdle()
  const woke = requests[0].history.at(-1)!
  const told = woke.parts.map((p) => ('text' in p ? p.text : '')).join('')
  assert.match(told, /@Nova fix the flaky login test\n\(The user handed this to you from a coding session \("Flaky tests"\) in \/code\/app\./)
  assert.match(told, /What was said in that chat before this, most recent last:\nUser: it fails one run in ten/)
  assert.equal(woke.mail?.[0].text, '@Nova fix the flaky login test', 'its thread shows only what the user wrote')
  assert.equal(requests[0].workerThreadId, started.handoff.threadId)

  await until(() => sent.filter((s) => s.channel === 'workers:chat-handoff').length === 2)
  const replied = sent.filter((s) => s.channel === 'workers:chat-handoff').at(-1)!.args[0] as ChatHandoffUpdate
  assert.equal(replied.messageId, started.messageId, 'the same card')
  assert.equal(replied.handoff.state, 'replied')
  assert.equal(replied.handoff.reply, answer)
  assert.equal(replied.handoff.replies, 1)

  // The user writes to the worker in that thread: its next reply updates the card too.
  answer = 'Also added a retry guard.'
  service.engine.send(nova.id, 'Add a guard too', [], { threadId: started.handoff.threadId })
  await until(() => sent.filter((s) => s.channel === 'workers:chat-handoff').length === 3)
  const again = sent.filter((s) => s.channel === 'workers:chat-handoff').at(-1)!.args[0] as ChatHandoffUpdate
  assert.equal(again.handoff.replies, 2)
  assert.equal(again.handoff.reply, 'Also added a retry guard.')

  // A window that opens later catches up from what main kept.
  const kept = (await handlers.get('workers:chat-handoffs')!({})) as ChatHandoffUpdate[]
  assert.deepEqual(kept, [again])

  // Read in the chat, so not news in Workers too.
  assert.equal(service.engine.list()[0].threads.find((t) => t.id === started.handoff.threadId)?.unread, 0)
  await assert.rejects(Promise.resolve().then(() => handOff({}, { chatId: 'c1', workerId: 'gone', text: 'x' })), /no longer exists/)
})
