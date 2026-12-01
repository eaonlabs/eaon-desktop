import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Chat, ChatMessage, ChatToolPart, TokenUsage } from '@shared/types'

/**
 * The "This chat" panel's numbers (components/agentUi/chatInsightsData.ts):
 * replies read into steps, the context window split into cells, the context
 * after each reply against its line, the cost waterfall, and the checkpoints.
 */

const g = globalThis as unknown as Record<string, unknown>
g.window = {
  api: {},
  addEventListener: () => {},
  matchMedia: () => ({ matches: false, addEventListener: () => {} })
}

const data = (): Promise<typeof import('../src/renderer/src/components/agentUi/chatInsightsData')> => import('../src/renderer/src/components/agentUi/chatInsightsData')

const usage = (input: number, output: number, extra: Partial<TokenUsage> = {}): TokenUsage => ({ input, output, cacheRead: 0, cacheWrite: 0, ...extra })
const tool = (name: string, status: ChatToolPart['status'] = 'done', input: Record<string, unknown> = {}): ChatToolPart => ({ type: 'tool', id: `${name}-${Math.random()}`, name, input, output: 'ok', status })
const user = (id: string, text: string, createdAt = 0): ChatMessage => ({ id, role: 'user', parts: [{ type: 'text', text }], createdAt })
const reply = (id: string, fields: Partial<ChatMessage> = {}): ChatMessage => ({ id, role: 'assistant', parts: [{ type: 'text', text: 'Done.' }], createdAt: 1_000, ...fields })
const chatOf = (messages: ChatMessage[], extra: Partial<Chat> = {}): Chat => ({
  id: 'c1',
  workspaceId: 'w1',
  projectId: null,
  title: 'Test chat',
  messages,
  createdAt: 0,
  updatedAt: 0,
  archived: false,
  pinned: false,
  unread: false,
  modelId: null,
  effort: 'medium',
  ...extra
})

test('replies become steps: what was asked, the model, tokens, time, tools by name, and the message after', async () => {
  const { chatTurns, turnName } = await data()
  const long = 'Refactor the billing module so refunds are handled in one place and add tests for the partial-refund path'
  const messages: ChatMessage[] = [
    user('u1', long),
    reply('a1', {
      model: 'model-a',
      usage: usage(1000, 200, { cacheRead: 3000 }),
      createdAt: 1_000,
      finishedAt: 31_000,
      parts: [tool('read_file'), tool('read_file', 'error'), tool('edit_file'), { type: 'text', text: 'Done.' }]
    }),
    { id: 's1', role: 'system', parts: [{ type: 'text', text: 'note' }], createdAt: 40_000 },
    user('u2', '   second\n  question  '),
    reply('a2', { model: 'model-b', usage: usage(500, 50, { context: 9000 }), createdAt: 50_000, finishedAt: 52_500 }),
    reply('a3', { model: 'model-b', createdAt: 60_000 })
  ]
  const turns = chatTurns(messages, 'a3')
  assert.equal(turns.length, 3, 'one step per reply; the system note is skipped')

  const [first, second, third] = turns
  assert.equal(first.number, 1)
  assert.equal(first.askedId, 'u1')
  assert.equal(first.nextAskId, 'u2', 'the next user message, past the system note')
  assert.ok(first.prompt.length <= 64 && first.prompt.endsWith('…'), 'a long prompt is cut to one short line')
  assert.equal(first.model, 'model-a')
  assert.equal(first.tokens, 4200, 'in, out and cached')
  assert.equal(first.input, 4000)
  assert.equal(first.output, 200)
  assert.equal(first.ms, 30_000)
  assert.equal(first.context, null, 'a reply that called tools and kept no count: unknown')
  assert.deepEqual(first.tools, [
    { name: 'read_file', count: 2, failed: 1 },
    { name: 'edit_file', count: 1, failed: 0 }
  ])

  assert.equal(second.prompt, 'second question', 'whitespace folded')
  assert.equal(second.context, 9000, 'the provider’s count of its last request')
  assert.equal(second.nextAskId, null)

  assert.equal(third.running, true)
  assert.equal(third.usage, null)
  assert.equal(third.ms, null, 'no time while it runs')
  assert.equal(turnName({ ...third, prompt: '' }), 'Reply 3', 'a question with no text is named by its number')
})

test('the context after a reply: its own count, a one-request reply’s whole usage, else unknown', async () => {
  const { contextAfter } = await data()
  assert.equal(contextAfter({ usage: usage(10, 5, { context: 777 }), parts: [tool('read_file')] }), 777)
  assert.equal(contextAfter({ usage: usage(100, 20, { cacheRead: 50, cacheWrite: 30 }), parts: [] }), 200)
  assert.equal(contextAfter({ usage: usage(100, 20), parts: [tool('read_file')] }), null)
  assert.equal(contextAfter({ usage: undefined, parts: [] }), null)
})

test('apportion splits whole units exactly, and every part present gets a cell', async () => {
  const { apportion } = await data()
  assert.deepEqual(apportion([1, 1, 1], 10).reduce((a, b) => a + b, 0), 10)
  assert.deepEqual(apportion([50, 30, 20], 10), [5, 3, 2])
  const tiny = apportion([1000, 1, 0], 20)
  assert.equal(tiny.reduce((a, b) => a + b, 0), 20)
  assert.equal(tiny[1], 1, 'a sliver still gets one cell')
  assert.equal(tiny[2], 0, 'nothing gets none')
  assert.deepEqual(apportion([0, 0], 5), [0, 0])
  assert.deepEqual(apportion([3, 4], 0), [0, 0])
})

test('the window as cells: used slices in request order, then free; outgrown or unknown fills them all', async () => {
  const { windowCells } = await data()
  const parts = { system: 20_000, tools: 30_000, files: 0, summary: 0, messages: 50_000 }
  const base = { used: 100_000, counted: true, parts, share: 0.5, left: 100_000, over: false }
  const cells = windowCells({ ...base, window: 200_000 }, 200)
  assert.equal(cells.length, 200)
  assert.equal(cells.filter((c) => c !== 'free').length, 100, 'half the window, half the cells')
  assert.equal(cells.filter((c) => c === 'system').length, 20)
  assert.equal(cells.filter((c) => c === 'tools').length, 30)
  assert.equal(cells.filter((c) => c === 'messages').length, 50)
  assert.equal(cells[0], 'system', 'the system prompt comes first, as in a request')
  assert.equal(cells[199], 'free')

  const over = windowCells({ ...base, window: 50_000, over: true }, 200)
  assert.equal(over.filter((c) => c === 'free').length, 0, 'a chat past its window fills every cell')
  const unknown = windowCells({ ...base, window: null, share: null, left: null }, 200)
  assert.equal(unknown.filter((c) => c === 'free').length, 0)
})

test('the window fill: nothing before a reply reports tokens; then the counted total and room left', async () => {
  const { windowFill } = await data()
  assert.equal(windowFill(chatOf([user('u1', 'hi'), reply('a1')]), 200_000), null, 'no usage yet: an empty state, not a guess')

  const chat = chatOf([user('u1', 'hello there'), reply('a1', { usage: usage(30_000, 1000, { context: 150_000 }) })])
  const fill = windowFill(chat, 200_000)!
  assert.equal(fill.used, 150_000)
  assert.equal(fill.counted, true)
  assert.equal(fill.share, 0.75)
  assert.equal(fill.left, 50_000)
  assert.equal(fill.over, false)
  const sum = fill.parts.system + fill.parts.tools + fill.parts.files + fill.parts.summary + fill.parts.messages
  assert.ok(Math.abs(sum - 150_000) < 1, 'the estimated parts are fitted to the counted total')

  const noWindow = windowFill(chat, undefined)!
  assert.equal(noWindow.window, null)
  assert.equal(noWindow.share, null)
  assert.equal(noWindow.left, null)
})

test('context per reply: the line is the summarize point when that is on, the window when it is off', async () => {
  const { chatTurns, contextBudget } = await data()
  const turns = chatTurns([
    user('u1', 'a'),
    reply('a1', { model: 'm', usage: usage(10, 1, { context: 40_000 }) }),
    user('u2', 'b'),
    reply('a2', { model: 'm', usage: usage(10, 1, { context: 150_000 }) }),
    user('u3', 'c'),
    reply('a3', { model: 'm', usage: usage(10, 1), parts: [tool('read_file')] }),
    user('u4', 'd'),
    reply('a4', { model: 'm' })
  ])
  const summarize = contextBudget(turns, 200_000, 0.7)
  assert.equal(summarize.bars.length, 3, 'a reply with no tokens has no bar')
  assert.equal(summarize.limit, 140_000)
  assert.equal(summarize.limitKind, 'summarize')
  assert.equal(summarize.over, 1)
  assert.equal(summarize.bars[2].value, null, 'unreported: a stub, not a zero')
  assert.equal(summarize.average, 95_000, 'the average is over the reported ones only')
  assert.equal(summarize.top, 200_000)

  const window = contextBudget(turns, 200_000, null)
  assert.equal(window.limit, 200_000)
  assert.equal(window.limitKind, 'window')
  assert.equal(window.over, 0)

  const unknown = contextBudget(turns, undefined, 0.7)
  assert.equal(unknown.limit, null)
  assert.equal(unknown.limitKind, null)
  assert.ok(unknown.top >= 150_000)
})

test('the waterfall: each bar starts where the last ended; an unpriced reply adds nothing to the dollar axis', async () => {
  const { chatTurns, waterfall, runTotals } = await data()
  const turns = chatTurns([
    user('u1', 'a'),
    reply('a1', { model: 'priced', usage: usage(1000, 100) }),
    user('u2', 'b'),
    reply('a2', { model: 'local', usage: usage(5000, 500) }),
    user('u3', 'c'),
    reply('a3', { model: 'priced', usage: usage(2000, 200) }),
    user('u4', 'd'),
    reply('a4', { model: 'priced' })
  ])
  const costs = { a1: 0.02, a2: null, a3: 0.05 }

  const dollars = waterfall(turns, costs, 'cost')
  assert.equal(dollars.steps.length, 3)
  assert.deepEqual(
    dollars.steps.map((s) => [s.start, s.amount]),
    [
      [0, 0.02],
      [0.02, 0],
      [0.02, 0.05]
    ]
  )
  assert.ok(Math.abs(dollars.total - 0.07) < 1e-9)
  assert.equal(dollars.top, 'a3')
  assert.equal(dollars.steps[1].cost, null)

  const tokens = waterfall(turns, costs, 'tokens')
  assert.deepEqual(
    tokens.steps.map((s) => s.start),
    [0, 1100, 6600]
  )
  assert.equal(tokens.top, 'a2', 'by tokens the local model’s reply is the biggest')

  const totals = runTotals(turns, costs)
  assert.equal(totals.tokens, 8800)
  assert.equal(totals.input, 8000)
  assert.equal(totals.output, 800)
  assert.ok(Math.abs(totals.cost! - 0.07) < 1e-9)
  assert.equal(totals.unpriced, 1)
  assert.equal(runTotals(turns, {}).cost, null, 'no price known at all: no dollar figure')
})

test('checkpoints: in a coding chat only replies that changed files; elsewhere every finished reply', async () => {
  const { chatTurns, checkpoints } = await data()
  const turns = chatTurns(
    [user('u1', 'a'), reply('a1', { finishedAt: 2000 }), user('u2', 'b'), reply('a2', { finishedAt: 3000 }), user('u3', 'c'), reply('a3')],
    'a3'
  )
  const coding = checkpoints(turns, { a1: 0, a2: 4 }, true)
  assert.deepEqual(
    coding.map((p) => [p.turn.id, p.files]),
    [['a2', 4]]
  )
  const plain = checkpoints(turns, {}, false)
  assert.deepEqual(
    plain.map((p) => p.turn.id),
    ['a1', 'a2'],
    'the reply still running is not a point to go back to'
  )
})

test('times and dollars read short and never as nothing', async () => {
  const { clock, dollars } = await data()
  assert.equal(clock(30_000), '0:30')
  assert.equal(clock(65_400), '1:05')
  assert.equal(clock(3_725_000), '1:02:05')
  assert.equal(clock(-5), '0:00')
  assert.equal(dollars(12.4), '$12.40')
  assert.equal(dollars(0.08), '$0.08')
  assert.equal(dollars(0.0042), '$0.004')
  assert.equal(dollars(0.0000003), '<$0.001')
  assert.equal(dollars(0), '$0.00')
})
