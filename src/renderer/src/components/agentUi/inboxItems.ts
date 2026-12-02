import type { ChatMessage } from '@shared/types'
import { MAIN_THREAD, threadKey, type ExecutionState, type Worker, type WorkerAsk, type WorkerExecution, type WorkerThread } from '@shared/workers'
import type { WorkerShape } from '@shared/workerLook'
import { workerIsRunning } from './agentRuns'

/**
 * The Agent Inbox's sorting, apart from its drawing: which of the team's work
 * waits on the user, which is running, and what finished lately, each as one
 * item a card or a row can show. Everything here is read off the Workers
 * store as it is; nothing is guessed. A start time nobody recorded leaves the
 * timer out, and a run whose reply isn't loaded has no tool counts.
 */

export type InboxColumn = 'needs' | 'running' | 'done'
/** How an item's status line reads: waiting on you, working, finished well, failed, or stopped by someone. */
export type InboxTone = 'needs' | 'running' | 'done' | 'failed' | 'stopped'

/** How far back Done looks. */
export const DONE_WINDOW_MS = 24 * 60 * 60_000
/** At most this many finished items, newest first; a routine every five minutes would otherwise fill the column. */
export const MAX_DONE = 30

export interface InboxCounts {
  /** Tool calls in the reply, searches included. */
  calls: number
  /** The calls to a tool with "search" in its name (web_search, codebase_search…). */
  searches: number
}

export interface InboxItem {
  key: string
  column: InboxColumn
  tone: InboxTone
  workerId: string
  workerName: string
  color: string
  shape: WorkerShape
  /** MAIN_THREAD or a side thread's id: where opening the item lands. */
  threadId: string
  /** The thread's title for a side thread, else the worker's name. */
  title: string
  /** The question, what it is doing, or how it ended. */
  detail: string
  /** When the wait or the run began, for a ticking timer; null when nothing recorded it. */
  since: number | null
  /** How long a finished run took; null when it never started or never ended. */
  tookMs: number | null
  /** When it finished, for "2 h ago" on Done. */
  endedAt: number | null
  counts: InboxCounts | null
  /** Tokens a finished run spent, input and output together; null when not reported. */
  tokens: number | null
  ask?: WorkerAsk
  execution?: WorkerExecution
  /** Finished runs of this thread inside the window, this one included. */
  runs: number
}

export interface InboxColumns {
  needs: InboxItem[]
  running: InboxItem[]
  done: InboxItem[]
}

export interface InboxInput {
  workers: Worker[]
  /** The store's run receipts, by worker id; a worker missing here hasn't had its history loaded. */
  executions: Record<string, WorkerExecution[] | undefined>
  /** The store's loaded threads, by threadKey. */
  threads: Record<string, WorkerThread | undefined>
  now: number
}

const FINISHED: ReadonlySet<ExecutionState> = new Set(['completed', 'failed', 'interrupted', 'cancelled'])

/** A run's end as the status line reads it. `missed` never ran, so it isn't finished work and never gets here. */
function toneOf(state: ExecutionState): InboxTone {
  if (state === 'completed') return 'done'
  if (state === 'cancelled') return 'stopped'
  return 'failed'
}

/** The thread's title, or the worker's name for its main thread (and for a thread since deleted). */
function titleOf(worker: Worker, threadId: string): string {
  if (threadId === MAIN_THREAD) return worker.name
  return worker.threads.find((t) => t.id === threadId)?.title || worker.name
}

/** The tool calls in one reply. A namespaced call ("default_api.web_search") counts by its last part. */
export function toolCounts(message: Pick<ChatMessage, 'parts'> | undefined): InboxCounts | null {
  if (!message) return null
  let calls = 0
  let searches = 0
  for (const part of message.parts) {
    if (part.type !== 'tool') continue
    calls += 1
    const name = part.name.split('.').pop() ?? part.name
    if (/search/i.test(name)) searches += 1
  }
  return { calls, searches }
}

function messageIn(threads: InboxInput['threads'], workerId: string, threadId: string, messageId: string | null): ChatMessage | undefined {
  if (!messageId) return undefined
  return threads[threadKey(workerId, threadId)]?.messages.find((m) => m.id === messageId)
}

/**
 * The threads of a worker running a turn now, each with the message being
 * written. A worker marked working with no running message anywhere (the
 * moment between a turn starting and its reply existing) counts as its main
 * thread running, with no message yet.
 */
export function runningSlots(worker: Worker): { threadId: string; messageId: string | null; activity: string }[] {
  if (!workerIsRunning(worker)) return []
  const out: { threadId: string; messageId: string | null; activity: string }[] = []
  if (worker.runningMessageId) out.push({ threadId: MAIN_THREAD, messageId: worker.runningMessageId, activity: worker.activity })
  for (const info of worker.threads ?? []) {
    if (info.runningMessageId) out.push({ threadId: info.id, messageId: info.runningMessageId, activity: info.activity })
  }
  if (out.length === 0) out.push({ threadId: MAIN_THREAD, messageId: null, activity: worker.activity })
  return out
}

/**
 * When a running thread's turn began: its receipt's start while one is
 * running there, else the reply's own creation time when that thread is
 * loaded (the reply is made as the turn starts). Null when neither is at
 * hand; `worker.lastRunAt` is not used, since it is the latest start across
 * all of a worker's threads and would put the wrong time on all but one.
 */
export function runStartedAt(input: Pick<InboxInput, 'executions' | 'threads'>, workerId: string, threadId: string, messageId: string | null): number | null {
  const runs = input.executions[workerId]
  if (runs) {
    for (let i = runs.length - 1; i >= 0; i--) {
      const run = runs[i]
      if (run.threadId === threadId && run.state === 'running' && run.startedAt !== null) return run.startedAt
    }
  }
  return messageIn(input.threads, workerId, threadId, messageId)?.createdAt ?? null
}

/** Every question waiting on the user: one item per ask, the longest-waiting first. */
function needsItems(input: InboxInput): InboxItem[] {
  const out: InboxItem[] = []
  for (const worker of input.workers) {
    for (const ask of worker.asks ?? []) {
      const threadId = ask.threadId ?? MAIN_THREAD
      out.push({
        key: `ask:${worker.id}:${ask.id}`,
        column: 'needs',
        tone: 'needs',
        workerId: worker.id,
        workerName: worker.name,
        color: worker.color,
        shape: worker.shape,
        threadId,
        title: titleOf(worker, threadId),
        detail: ask.question,
        since: ask.at,
        tookMs: null,
        endedAt: null,
        counts: null,
        tokens: null,
        ask,
        runs: 0
      })
    }
  }
  return out.sort((a, b) => (a.since ?? 0) - (b.since ?? 0))
}

/** One item per thread running a turn now, the longest-running first; those with no known start go last. */
function runningItems(input: InboxInput): InboxItem[] {
  const out: InboxItem[] = []
  for (const worker of input.workers) {
    for (const slot of runningSlots(worker)) {
      const message = messageIn(input.threads, worker.id, slot.threadId, slot.messageId)
      out.push({
        key: `run:${worker.id}:${slot.threadId}`,
        column: 'running',
        tone: 'running',
        workerId: worker.id,
        workerName: worker.name,
        color: worker.color,
        shape: worker.shape,
        threadId: slot.threadId,
        title: titleOf(worker, slot.threadId),
        detail: slot.activity || 'Working…',
        since: runStartedAt(input, worker.id, slot.threadId, slot.messageId),
        tookMs: null,
        endedAt: null,
        counts: toolCounts(message),
        tokens: null,
        runs: 0
      })
    }
  }
  return out.sort((a, b) => (a.since ?? Infinity) - (b.since ?? Infinity))
}

/**
 * Work that finished inside the window, from the run receipts that are
 * loaded: the latest run of each thread, newest first, with how many runs
 * that thread finished in the window. A thread running again right now is
 * left to Running rather than shown twice.
 */
function doneItems(input: InboxInput, running: ReadonlySet<string>, windowMs: number): InboxItem[] {
  const since = input.now - windowMs
  const latest = new Map<string, { worker: Worker; run: WorkerExecution; runs: number }>()
  for (const worker of input.workers) {
    for (const run of input.executions[worker.id] ?? []) {
      if (!FINISHED.has(run.state) || run.endedAt === null || run.endedAt < since) continue
      const key = `${worker.id}:${run.threadId}`
      if (running.has(key)) continue
      const seen = latest.get(key)
      if (!seen) latest.set(key, { worker, run, runs: 1 })
      else latest.set(key, { worker, run: run.endedAt >= (seen.run.endedAt ?? 0) ? run : seen.run, runs: seen.runs + 1 })
    }
  }
  const out: InboxItem[] = []
  for (const [key, { worker, run, runs }] of latest) {
    const tone = toneOf(run.state)
    const usage = run.usage ? run.usage.input + run.usage.output : 0
    out.push({
      key: `done:${key}`,
      column: 'done',
      tone,
      workerId: worker.id,
      workerName: worker.name,
      color: worker.color,
      shape: worker.shape,
      threadId: run.threadId,
      title: titleOf(worker, run.threadId),
      // A failure leads with what went wrong; a finished run with what it ended on.
      detail: (tone === 'failed' ? (run.error ?? run.reason) : (run.result ?? run.reason)) || run.trigger.label,
      since: null,
      tookMs: run.startedAt !== null && run.endedAt !== null ? Math.max(0, run.endedAt - run.startedAt) : null,
      endedAt: run.endedAt,
      counts: toolCounts(messageIn(input.threads, worker.id, run.threadId, run.messageId)),
      tokens: usage > 0 ? usage : null,
      execution: run,
      runs
    })
  }
  return out.sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0)).slice(0, MAX_DONE)
}

/** The three columns, built from what the Workers store holds right now. */
export function buildInbox(input: InboxInput, windowMs: number = DONE_WINDOW_MS): InboxColumns {
  const running = runningItems(input)
  const busy = new Set(running.map((item) => `${item.workerId}:${item.threadId}`))
  return { needs: needsItems(input), running, done: doneItems(input, busy, windowMs) }
}

/**
 * The workers whose run receipts the board needs: anyone waiting on the
 * user (for the steps before the question), anyone running (for when the run
 * began), and anyone that started or finished a turn inside the window (for
 * Done). The rest have nothing to show, so their history isn't fetched.
 */
export function workersToLoad(workers: Worker[], now: number, windowMs: number = DONE_WINDOW_MS): string[] {
  const since = now - windowMs
  const recent = (at: number | null | undefined): boolean => typeof at === 'number' && at >= since
  return workers
    .filter(
      (worker) =>
        (worker.asks?.length ?? 0) > 0 ||
        workerIsRunning(worker) ||
        recent(worker.lastRunAt) ||
        recent(worker.lastOutcome?.at) ||
        (worker.threads ?? []).some((t) => recent(t.lastOutcome?.at) || recent(t.updatedAt))
    )
    .map((worker) => worker.id)
}

/** The runs of the thread an ask came from, latest last, for the steps leading up to it. */
export function stepsBefore(runs: WorkerExecution[] | undefined, threadId: string, limit = 3): WorkerExecution[] {
  if (!runs) return []
  return runs.filter((run) => run.threadId === threadId && run.state !== 'queued').slice(-limit)
}

/** "6m 14s", "42s", "1h 08m", "2d 3h": a timer that stays short. */
export function elapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ${String(seconds % 60).padStart(2, '0')}s`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ${String(minutes % 60).padStart(2, '0')}m`
  return `${Math.floor(hours / 24)}d ${hours % 24}h`
}

/**
 * A model-written line as plain words for a two-line preview: Markdown's
 * marks (emphasis, code ticks, headings, list bullets, links) taken off and
 * the lines run together. The full text, Markdown and all, is in the thread.
 */
export function plainText(markdown: string): string {
  return markdown
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}(#{1,6}\s+|>\s?|[-*+]\s+|\d+[.)]\s+)/gm, '')
    // Underscores are left alone: in a worker's questions they are far more often snake_case names than emphasis.
    .replace(/(\*\*|\*|~~|`+)(?=\S)([\s\S]*?\S)\1/g, '$2')
    .replace(/\s+/g, ' ')
    .trim()
}

/** How many asks wait on the user across the team: the sidebar entry's badge. */
export function waitingCount(workers: Pick<Worker, 'asks'>[]): number {
  return workers.reduce((n, worker) => n + (worker.asks?.length ?? 0), 0)
}
