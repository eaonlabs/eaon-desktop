import { test } from 'node:test'
import assert from 'node:assert/strict'

/**
 * The Workers tab's Inbox, apart from its drawing: which work waits on the
 * user, which runs and since when, what finished in the last day, and the
 * store switching between the Inbox and the tab's other pages.
 */

const g = globalThis as unknown as Record<string, unknown>
const threadLoads: string[] = []
g.window = {
  api: {
    workers: {
      thread: async (id: string, threadId: string) => {
        threadLoads.push(`${id}#${threadId}`)
        return { workerId: id, threadId, messages: [], summary: null }
      },
      roomPosts: async () => [],
      markRoomRead: async () => {}
    }
  },
  addEventListener: () => {},
  matchMedia: () => ({ matches: false, addEventListener: () => {} })
}
g.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} }

const NOW = 1_800_000_000_000
const MIN = 60_000
const HOUR = 60 * MIN

/** A worker with nothing going on, and whatever the test sets. */
function worker(fields: Record<string, unknown> = {}): never {
  return {
    id: 'w1',
    name: 'Nova',
    color: '#3E86C6',
    shape: 'blob',
    status: 'idle',
    paused: false,
    activity: '',
    asks: [],
    inbox: [],
    jobs: [],
    watches: [],
    threads: [],
    runningMessageId: null,
    lastRunAt: null,
    lastOutcome: null,
    lastError: null,
    model: null,
    ...fields
  } as never
}

function thread(fields: Record<string, unknown>): Record<string, unknown> {
  return { id: 't1', title: 'Daily research', kind: 'routine', inbox: [], runningMessageId: null, activity: '', lastOutcome: null, lastError: null, updatedAt: 0, model: null, ...fields }
}

function run(fields: Record<string, unknown>): never {
  return {
    id: 'r1',
    workerId: 'w1',
    threadId: 'main',
    trigger: { kind: 'message', label: 'Your message' },
    state: 'completed',
    reason: null,
    queuedAt: NOW - 2 * HOUR,
    startedAt: NOW - 2 * HOUR,
    endedAt: NOW - 2 * HOUR + 4 * MIN + 12_000,
    messageId: null,
    engine: 'native',
    providerId: null,
    modelId: null,
    usage: null,
    billing: null,
    sideEffects: false,
    result: null,
    error: null,
    retryOf: null,
    ...fields
  } as never
}

const ask = (id: string, at: number, extra: Record<string, unknown> = {}) => ({ id, question: `Question ${id}`, options: [], approve: null, at, ...extra })

test('every question waiting on the user is its own card, the longest-waiting first, in the thread it came from', async () => {
  const { buildInbox } = await import('../src/renderer/src/components/agentUi/inboxItems')
  const workers = [
    worker({ asks: [ask('a2', NOW - 2 * MIN)] }),
    worker({
      id: 'w2',
      name: 'Vega',
      // Paused, but its question still waits on the user.
      paused: true,
      threads: [thread({ id: 't9', title: 'Book the flights' })],
      asks: [ask('b1', NOW - 9 * MIN, { threadId: 't9', approve: { tool: 'payment_card', input: {}, summary: 'Pay $412' } })]
    })
  ]
  const { needs, running } = buildInbox({ workers, executions: {}, threads: {}, now: NOW })
  assert.deepEqual(
    needs.map((item) => [item.key, item.title, item.threadId, item.since]),
    [
      ['ask:w2:b1', 'Book the flights', 't9', NOW - 9 * MIN],
      ['ask:w1:a2', 'Nova', 'main', NOW - 2 * MIN]
    ]
  )
  assert.equal(needs[0].ask?.approve?.summary, 'Pay $412')
  assert.equal(running.length, 0, 'a paused worker isn’t running')
})

test('each running thread is a card; its timer starts at its run receipt, else its reply, else there is none', async () => {
  const { buildInbox } = await import('../src/renderer/src/components/agentUi/inboxItems')
  const busy = worker({
    status: 'working',
    activity: 'Reading the changelog',
    runningMessageId: 'm-main',
    // lastRunAt is the latest start across threads: never used as a timer.
    lastRunAt: NOW - MIN,
    threads: [thread({ id: 't1', runningMessageId: 'm-t1', activity: 'Searching the web' }), thread({ id: 't2', runningMessageId: 'm-t2' })]
  })
  const executions = { w1: [run({ id: 'x', threadId: 't1', state: 'running', startedAt: NOW - 3 * MIN - 42_000, endedAt: null })] }
  const threads = {
    w1: {
      workerId: 'w1',
      messages: [
        {
          id: 'm-main',
          role: 'assistant',
          createdAt: NOW - 10 * MIN,
          parts: [
            { type: 'tool', id: '1', name: 'web_search', input: {}, output: '', status: 'done' },
            { type: 'tool', id: '2', name: 'default_api.codebase_search', input: {}, output: null, status: 'running' },
            { type: 'text', text: 'Looking' },
            { type: 'tool', id: '3', name: 'read_file', input: {}, output: '', status: 'done' }
          ]
        }
      ],
      summary: null
    }
  }
  const { running } = buildInbox({ workers: [busy], executions, threads, now: NOW } as never)
  assert.deepEqual(
    running.map((item) => [item.threadId, item.since, item.detail]),
    [
      ['main', NOW - 10 * MIN, 'Reading the changelog'],
      ['t1', NOW - 3 * MIN - 42_000, 'Searching the web'],
      // Neither a receipt nor a loaded reply: no timer, and last.
      ['t2', null, 'Working…']
    ]
  )
  assert.deepEqual(running[0].counts, { calls: 3, searches: 2 }, 'tool calls counted from the reply being written')
  assert.equal(running[1].counts, null, 'no counts for a reply that isn’t loaded')
})

test('a worker marked working before any reply exists shows as its main thread running, with no timer', async () => {
  const { buildInbox, runningSlots } = await import('../src/renderer/src/components/agentUi/inboxItems')
  const starting = worker({ status: 'working' })
  assert.deepEqual(runningSlots(starting), [{ threadId: 'main', messageId: null, activity: '' }])
  const { running } = buildInbox({ workers: [starting], executions: {}, threads: {}, now: NOW })
  assert.equal(running.length, 1)
  assert.equal(running[0].since, null)
})

test('Done holds the last day’s finished runs, the latest of each thread, newest first, failures with their error', async () => {
  const { buildInbox } = await import('../src/renderer/src/components/agentUi/inboxItems')
  const nova = worker({ threads: [thread({ id: 't1', title: 'Daily research' }), thread({ id: 't2', title: 'Watch the build', runningMessageId: 'm' })], status: 'working' })
  const executions = {
    w1: [
      // Two runs of the routine in the window: one card, counting both.
      run({ id: 'old', threadId: 't1', endedAt: NOW - 5 * HOUR, result: 'Earlier summary' }),
      run({ id: 'new', threadId: 't1', startedAt: NOW - HOUR - 4 * MIN, endedAt: NOW - HOUR, result: 'Found 3 papers', usage: { input: 9000, output: 3400, cacheRead: 0, cacheWrite: 0 } }),
      // Outside the window.
      run({ id: 'stale', threadId: 'main', endedAt: NOW - 25 * HOUR }),
      run({ id: 'fail', threadId: 'main', state: 'failed', endedAt: NOW - 30 * MIN, error: 'Rate limited', reason: 'Retrying in 5 min' }),
      // Never ran, and still waiting: not finished work.
      run({ id: 'skip', threadId: 'main', state: 'missed', endedAt: NOW - MIN }),
      run({ id: 'q', threadId: 'main', state: 'queued', startedAt: null, endedAt: null }),
      // Its thread is running again: left to Running.
      run({ id: 'busy', threadId: 't2', endedAt: NOW - 10 * MIN })
    ]
  }
  const { done } = buildInbox({ workers: [nova], executions, threads: {}, now: NOW })
  assert.deepEqual(
    done.map((item) => [item.execution?.id, item.tone, item.title, item.detail, item.runs]),
    [
      ['fail', 'failed', 'Nova', 'Rate limited', 1],
      ['new', 'done', 'Daily research', 'Found 3 papers', 2]
    ]
  )
  assert.equal(done[1].tookMs, 4 * MIN)
  assert.equal(done[1].tokens, 12_400)
})

test('a stopped run reads as stopped, and a run with nothing to say falls back to what woke it', async () => {
  const { buildInbox } = await import('../src/renderer/src/components/agentUi/inboxItems')
  const executions = { w1: [run({ id: 's', state: 'cancelled', endedAt: NOW - MIN, startedAt: null, trigger: { kind: 'routine', label: 'Routine: Inbox sweep' } })] }
  const { done } = buildInbox({ workers: [worker()], executions, threads: {}, now: NOW })
  assert.equal(done[0].tone, 'stopped')
  assert.equal(done[0].detail, 'Routine: Inbox sweep')
  assert.equal(done[0].tookMs, null, 'never started, so no duration')
})

test('run history is fetched only for workers with something on the board', async () => {
  const { workersToLoad } = await import('../src/renderer/src/components/agentUi/inboxItems')
  const ids = workersToLoad(
    [
      worker({ id: 'asks', asks: [ask('a', NOW)] }),
      worker({ id: 'runs', status: 'working' }),
      worker({ id: 'recent', lastOutcome: { at: NOW - 3 * HOUR, ok: true } }),
      worker({ id: 'thread', threads: [thread({ updatedAt: NOW - HOUR })] }),
      worker({ id: 'quiet', lastRunAt: NOW - 3 * 24 * HOUR, lastOutcome: { at: NOW - 3 * 24 * HOUR, ok: true } }),
      worker({ id: 'paused', paused: true, status: 'working' })
    ],
    NOW
  )
  assert.deepEqual(ids, ['asks', 'runs', 'recent', 'thread'])
})

test('the steps before a question are its thread’s last runs', async () => {
  const { stepsBefore } = await import('../src/renderer/src/components/agentUi/inboxItems')
  const runs = [run({ id: '1', threadId: 't1' }), run({ id: '2' }), run({ id: '3', threadId: 't1' }), run({ id: '4', threadId: 't1', state: 'queued' }), run({ id: '5', threadId: 't1' }), run({ id: '6', threadId: 't1' })]
  assert.deepEqual(stepsBefore(runs, 't1').map((r: { id: string }) => r.id), ['3', '5', '6'])
  assert.deepEqual(stepsBefore(undefined, 't1'), [])
})

test('timers stay short, previews drop Markdown, and the badge counts every question', async () => {
  const { elapsed, plainText, waitingCount, toolCounts } = await import('../src/renderer/src/components/agentUi/inboxItems')
  assert.equal(elapsed(0), '0s')
  assert.equal(elapsed(42_400), '42s')
  assert.equal(elapsed(6 * MIN + 14_000), '6m 14s')
  assert.equal(elapsed(3 * MIN + 4_000), '3m 04s')
  assert.equal(elapsed(HOUR + 8 * MIN), '1h 08m')
  assert.equal(elapsed(50 * HOUR), '2d 2h')
  assert.equal(elapsed(-5), '0s', 'a clock a little behind never shows a negative wait')

  assert.equal(plainText('## Which **branch** should I `merge`?\n\n- see [the PR](https://x.test/1)'), 'Which branch should I merge? see the PR')
  assert.equal(plainText('Rename run_command_x to snake_case?'), 'Rename run_command_x to snake_case?', 'snake_case names keep their underscores')
  assert.equal(plainText('2 * 3 * 4'), '2 * 3 * 4')

  assert.equal(waitingCount([{ asks: [ask('a', 1), ask('b', 2)] }, { asks: [] }, { asks: [ask('c', 3)] }] as never), 3)
  assert.equal(toolCounts(undefined), null)
  assert.deepEqual(toolCounts({ parts: [{ type: 'text', text: 'hi' }] } as never), { calls: 0, searches: 0 })
})

test('the Inbox is one of the Workers tab’s pages: opening it closes the others, and theirs close it', async () => {
  const { useWorkers } = await import('../src/renderer/src/components/workers/workersStore')
  const s = useWorkers.getState
  s().setVaultOpen(true)
  s().setInboxOpen(true)
  assert.deepEqual([s().inboxOpen, s().vaultOpen, s().selectedId, s().creating], [true, false, null, false])

  // Opening a worker from a card leaves the Inbox.
  s().select('w1')
  assert.equal(s().inboxOpen, false)
  assert.equal(s().selectedId, 'w1')
  assert.ok(threadLoads.includes('w1#main'), 'opening the worker loads its thread as before')

  for (const leave of [() => s().select(null), () => s().setVaultOpen(true), () => s().selectRoom('r1')]) {
    s().setInboxOpen(true)
    leave()
    assert.equal(s().inboxOpen, false)
  }

  // New worker is a dialog over whatever page is open, the Inbox too.
  for (const create of [() => s().setCreating(true), () => s().openEditor(null)]) {
    s().setInboxOpen(true)
    create()
    assert.deepEqual([s().inboxOpen, s().creating], [true, true])
    s().setCreating(false)
  }

  // Closing it on purpose leaves the rest as they were.
  s().select(null)
  s().setInboxOpen(true)
  s().setInboxOpen(false)
  assert.deepEqual([s().inboxOpen, s().selectedId], [false, null])
})
