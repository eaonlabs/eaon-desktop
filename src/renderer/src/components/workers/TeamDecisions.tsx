import { useEffect, useMemo, useRef, useState, type JSX } from 'react'
import { relativeTime, type Worker, type WorkerAsk } from '@shared/workers'
import { DecisionInbox, type Decision } from '../ui/affect/decision-inbox-clean'
import { notify } from '../Notice'
import { WANTS } from './WorkerAutonomy'

/**
 * Everything the team is waiting on that one click answers, over the team's
 * cards: each worker's approvals (Allow / Deny) and its two-answer questions,
 * as affectUI's Decision Inbox. The full card, with the breakdown and a note,
 * is still at the foot of the worker's own thread; a question that wants
 * typing or several picks is answered only there.
 */

/** How long an answered row stays after its worker drops the ask: the inbox's own confirm-and-fold. */
const FOLD_MS = 1600

interface Entry {
  decision: Decision
  worker: Worker
  ask: WorkerAsk
}

/** Plain text for the detail line: no Markdown marks, one line, short. */
function plain(text: string): string {
  const line = text.replace(/[`*_#>[\]]/g, '').replace(/\s+/g, ' ').trim()
  return line.length > 140 ? `${line.slice(0, 140).trimEnd()}…` : line
}

function entries(workers: Worker[]): Entry[] {
  const out: Entry[] = []
  for (const worker of workers) {
    for (const ask of worker.asks ?? []) {
      const id = `${worker.id}:${ask.id}`
      const when = relativeTime(ask.at)
      if (ask.approve) {
        const name = ask.approve.tool.split('.').pop() ?? ask.approve.tool
        const wants = WANTS[name]
        out.push({
          worker,
          ask,
          decision: {
            id,
            title: wants ? `${worker.name} wants to ${wants}` : `${worker.name} needs your OK`,
            detail: [plain(ask.approve.summary || ask.question), when].filter(Boolean).join(' · '),
            primary: 'Allow',
            secondary: 'Deny'
          }
        })
      } else if (!ask.multiple && ask.options.length === 2) {
        out.push({
          worker,
          ask,
          decision: { id, title: `${worker.name}: ${plain(ask.question)}`, detail: `Asked ${when}`, primary: ask.options[0], secondary: ask.options[1] }
        })
      }
    }
  }
  // The rows past the third start folded, so a busy team's inbox stays a quick read.
  return out.map((entry, index) => (index < 3 ? entry : { ...entry, decision: { ...entry.decision, collapsed: true } }))
}

export function TeamDecisions({ workers }: { workers: Worker[] }): JSX.Element | null {
  const live = useMemo(() => entries(workers), [workers])
  // Rows answered here, kept for the fold after the ask leaves the worker.
  const [kept, setKept] = useState<Entry[]>([])
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>())
  useEffect(() => () => timers.current.forEach(clearTimeout), [])

  const shown = useMemo(() => {
    const ids = new Set(live.map((entry) => entry.decision.id))
    return [...live, ...kept.filter((entry) => !ids.has(entry.decision.id))]
  }, [live, kept])

  if (shown.length === 0) return null

  const decide = (decision: Decision, answer: 'primary' | 'secondary'): void => {
    const entry = shown.find((e) => e.decision.id === decision.id)
    if (!entry) return
    setKept((current) => [...current.filter((e) => e.decision.id !== decision.id), entry])
    const timer = setTimeout(() => {
      timers.current.delete(timer)
      setKept((current) => current.filter((e) => e.decision.id !== decision.id))
    }, FOLD_MS)
    timers.current.add(timer)
    const value = entry.ask.approve ? { approved: answer === 'primary' } : { text: answer === 'primary' ? decision.primary : decision.secondary }
    window.api.workers.answer(entry.worker.id, entry.ask.id, value).catch((failure: unknown) => {
      const message = failure instanceof Error ? failure.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(failure)
      notify(/already answered/i.test(message) ? 'That was already answered somewhere else.' : `Couldn’t answer ${entry.worker.name}: ${message}`, 'error')
    })
  }

  return (
    <div className="team__decisions">
      <DecisionInbox decisions={shown.map((entry) => entry.decision)} onDecide={decide} />
    </div>
  )
}
