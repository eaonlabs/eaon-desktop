import { create } from 'zustand'
import { useApp } from '../../state/store'
import { useWorkers } from '../workers/workersStore'
import { describeWorker, type Worker } from '@shared/workers'
import { chatsNeedingYou, workerIsRunning, workerNeedsYou, type RunState } from './agentRuns'

/**
 * What the agents did while the window wasn't in front: each chat or worker
 * that finished, failed or started waiting on the user, noted as it happens
 * while the window is in the background. Coming back after a while (AWAY_MS)
 * with something noted puts it on the away card (AwaySummary); a quick look
 * elsewhere doesn't.
 */
export interface AwayItem {
  key: string
  kind: 'chat' | 'worker'
  id: string
  title: string
  detail: string
  state: Exclude<RunState, 'running'>
  at: number
}

export interface AwaySummaryData {
  since: number
  until: number
  items: AwayItem[]
}

interface AwayState {
  /** When the window went to the background; null while it's in front. */
  leftAt: number | null
  noted: Record<string, AwayItem>
  summary: AwaySummaryData | null
  dismiss: () => void
}

export const useAway = create<AwayState>((set) => ({
  leftAt: null,
  noted: {},
  summary: null,
  dismiss: () => set({ summary: null })
}))

/** How long away counts as away: five minutes, or what a check set for this window (sessionStorage `eaon.awayAfterMs`). */
function awayMs(): number {
  try {
    const set = Number(sessionStorage.getItem('eaon.awayAfterMs'))
    if (Number.isFinite(set) && set >= 0 && sessionStorage.getItem('eaon.awayAfterMs') !== null) return set
  } catch {
    /* no storage: the default */
  }
  return 5 * 60_000
}

/** Waiting on the user outranks a failure, and a failure a finished run, whatever came last. */
const RANK: Record<AwayItem['state'], number> = { needs: 3, failed: 2, done: 1 }

function note(item: Omit<AwayItem, 'at'>): void {
  const { leftAt, noted } = useAway.getState()
  if (leftAt === null) return
  const was = noted[item.key]
  if (was && RANK[was.state] > RANK[item.state]) return
  useAway.setState({ noted: { ...noted, [item.key]: { ...item, at: Date.now() } } })
}

/** A finished reply's first line, to say what came of it. */
function replyLine(chatId: string): { failed: boolean; line: string } {
  const chat = useApp.getState().chats.find((c) => c.id === chatId)
  const last = [...(chat?.messages ?? [])].reverse().find((m) => m.role === 'assistant')
  if (!last) return { failed: false, line: 'Finished' }
  if (last.error) return { failed: true, line: last.error.split('\n')[0] }
  if (last.stopped) return { failed: false, line: 'Stopped' }
  const text = last.parts.map((part) => (part.type === 'text' ? part.text : '')).join(' ').replace(/[#*_`>]/g, '').replace(/\s+/g, ' ').trim()
  return { failed: false, line: text ? (text.length > 90 ? `${text.slice(0, 88)}…` : text) : 'Finished' }
}

const isAway = (): boolean => document.visibilityState === 'hidden' || !document.hasFocus()

let watching = false

/** Starts noting, once for the window. */
export function watchAway(): void {
  if (watching) return
  watching = true

  const leave = (): void => {
    if (useAway.getState().leftAt !== null) return
    useAway.setState({ leftAt: Date.now(), noted: {} })
  }
  const back = (): void => {
    const { leftAt, noted } = useAway.getState()
    if (leftAt === null) return
    const until = Date.now()
    const items = Object.values(noted).sort((a, b) => RANK[b.state] - RANK[a.state] || b.at - a.at)
    useAway.setState({ leftAt: null, noted: {}, ...(items.length > 0 && until - leftAt >= awayMs() ? { summary: { since: leftAt, until, items } } : {}) })
  }
  window.addEventListener('blur', leave)
  // Back is the window taking the keyboard again; shown again without it (another app in front), it waits for that.
  window.addEventListener('focus', back)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') leave()
    else if (document.hasFocus()) back()
  })
  if (isAway()) leave()

  useApp.subscribe((state, prev) => {
    if (useAway.getState().leftAt === null) return
    if (state.runs !== prev.runs) {
      for (const chatId of Object.keys(prev.runs)) {
        if (chatId in state.runs) continue
        const chat = state.chats.find((c) => c.id === chatId)
        if (!chat) continue
        const { failed, line } = replyLine(chatId)
        note({ key: `chat:${chatId}`, kind: 'chat', id: chatId, title: chat.title || 'New chat', detail: failed ? `Failed: ${line}` : line, state: failed ? 'failed' : 'done' })
      }
    }
    if (state.pendingApproval !== prev.pendingApproval || state.approvalQueue !== prev.approvalQueue || state.pendingQuestions !== prev.pendingQuestions) {
      const before = chatsNeedingYou(prev)
      for (const [chatId, asks] of chatsNeedingYou(state)) {
        if (before.has(chatId)) continue
        const chat = state.chats.find((c) => c.id === chatId)
        if (chat) note({ key: `chat:${chatId}`, kind: 'chat', id: chatId, title: chat.title || 'New chat', detail: asks, state: 'needs' })
      }
    }
  })

  useWorkers.subscribe((state, prev) => {
    if (useAway.getState().leftAt === null || state.workers === prev.workers) return
    const before = new Map<string, Worker>(prev.workers.map((w) => [w.id, w]))
    for (const worker of state.workers) {
      const was = before.get(worker.id)
      if (!was) continue
      const base = { key: `worker:${worker.id}`, kind: 'worker' as const, id: worker.id, title: worker.name }
      if (workerNeedsYou(worker) && !workerNeedsYou(was)) note({ ...base, detail: describeWorker(worker), state: 'needs' })
      else if (worker.status === 'failed' && was.status !== 'failed') note({ ...base, detail: describeWorker(worker), state: 'failed' })
      else if (workerIsRunning(was) && !workerIsRunning(worker)) note({ ...base, detail: worker.activity || 'Finished its work', state: 'done' })
    }
  })
}
