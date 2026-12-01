import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { revealChat, useApp } from '../../state/store'
import { useWorkers } from '../workers/workersStore'
import { describeWorker, runningThreads, type Worker } from '@shared/workers'

/**
 * What every agent in the app is doing right now, as one list: chats whose
 * reply is running (and the ones of those waiting on an approval or a
 * question), and workers that are working or have asked something. The top
 * bar's Running pill (RunningNow) shows it; the away card (AwaySummary) keeps
 * what changed in it while nobody was looking.
 */
export type RunState = 'running' | 'needs' | 'failed' | 'done'

type AppState = ReturnType<typeof useApp.getState>

export interface AgentRun {
  /** `chat:<id>` or `worker:<id>`. */
  key: string
  kind: 'chat' | 'worker'
  id: string
  title: string
  detail: string
  state: RunState
}

/** Message id → chat id, for the approvals and questions that name only the message they hold up. */
function chatOfMessage(state: Pick<AppState, 'chats' | 'runs'>, messageId: string): string | null {
  for (const [chatId, running] of Object.entries(state.runs)) if (running === messageId) return chatId
  return state.chats.find((chat) => chat.messages.some((message) => message.id === messageId))?.id ?? null
}

/** Each chat holding up on the user, with what it asks. */
export function chatsNeedingYou(state: Pick<AppState, 'chats' | 'runs' | 'pendingApproval' | 'approvalQueue' | 'pendingQuestions'>): Map<string, string> {
  const out = new Map<string, string>()
  for (const ask of [state.pendingApproval, ...state.approvalQueue]) {
    if (!ask) continue
    const chat = chatOfMessage(state, ask.messageId)
    if (chat && !out.has(chat)) out.set(chat, `Approve: ${ask.summary ?? ask.tool}`)
  }
  for (const question of state.pendingQuestions) {
    const chat = chatOfMessage(state, question.messageId)
    if (chat && !out.has(chat)) out.set(chat, question.questions[0]?.question ? `Asks: ${question.questions[0].question}` : 'Has a question for you')
  }
  return out
}

export const workerIsRunning = (worker: Worker): boolean => !worker.paused && (worker.status === 'working' || runningThreads(worker) > 0)
export const workerNeedsYou = (worker: Worker): boolean => (worker.asks?.length ?? 0) > 0

/** The running and waiting agents, those waiting on the user first. */
export function useAgentRuns(): AgentRun[] {
  const chatState = useApp(
    useShallow((s) => ({
      chats: s.chats,
      runs: s.runs,
      pendingApproval: s.pendingApproval,
      approvalQueue: s.approvalQueue,
      pendingQuestions: s.pendingQuestions
    }))
  )
  const workers = useWorkers((s) => s.workers)
  return useMemo(() => {
    const needs = chatsNeedingYou(chatState)
    const out: AgentRun[] = []
    const chatIds = new Set([...Object.keys(chatState.runs), ...needs.keys()])
    for (const id of chatIds) {
      const chat = chatState.chats.find((c) => c.id === id)
      if (!chat) continue
      const asks = needs.get(id)
      out.push({ key: `chat:${id}`, kind: 'chat', id, title: chat.title || 'New chat', detail: asks ?? 'Writing a reply', state: asks ? 'needs' : 'running' })
    }
    for (const worker of workers) {
      const needsYou = workerNeedsYou(worker)
      if (!needsYou && !workerIsRunning(worker)) continue
      out.push({ key: `worker:${worker.id}`, kind: 'worker', id: worker.id, title: worker.name, detail: describeWorker(worker), state: needsYou ? 'needs' : 'running' })
    }
    return out.sort((a, b) => Number(b.state === 'needs') - Number(a.state === 'needs'))
  }, [chatState, workers])
}

/** Takes the window to an agent: a chat in its tab, a worker in Workers. */
export function openRun(run: Pick<AgentRun, 'kind' | 'id'>): void {
  const app = useApp.getState()
  if (app.view !== 'chat') app.setView('chat')
  if (run.kind === 'chat') return revealChat(run.id)
  app.setTab('workers')
  useWorkers.getState().select(run.id)
}
