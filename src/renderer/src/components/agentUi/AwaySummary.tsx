import { useEffect, useState, type JSX } from 'react'
import { Check, CircleAlert, X } from 'lucide-react'
import { revealChat, useApp } from '../../state/store'
import { openRun } from './agentRuns'
import { useAway, type AwayItem } from './awayLog'

/**
 * "While you were away": what the agents did while the window was in the
 * background, once the user is back (awayLog.ts decides when). What waits on
 * them first, then what failed, then what finished, each with the one thing
 * to do about it: Decide, Retry or Open. The first five show; the rest fold.
 */
const SHOWN = 5

function lasted(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000))
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  return minutes % 60 ? `${hours}h ${minutes % 60}m` : `${hours}h`
}

/** Runs a failed chat's last reply again, in its own tab. */
function retry(chatId: string): void {
  revealChat(chatId)
  const app = useApp.getState()
  const last = [...(app.chats.find((c) => c.id === chatId)?.messages ?? [])].reverse().find((m) => m.role === 'assistant')
  if (last) app.retryReply(last.id)
}

export function AwaySummary(): JSX.Element | null {
  const { summary, dismiss } = useAway()
  const [all, setAll] = useState(false)
  const [handled, setHandled] = useState<Set<string>>(new Set())

  useEffect(() => {
    setAll(false)
    setHandled(new Set())
  }, [summary])

  if (!summary) return null
  const count = (state: AwayItem['state']): number => summary.items.filter((item) => item.state === state).length
  const counts = [
    { state: 'needs', n: count('needs'), text: (n: number) => `${n} need${n === 1 ? 's' : ''} you` },
    { state: 'failed', n: count('failed'), text: (n: number) => `${n} failed` },
    { state: 'done', n: count('done'), text: (n: number) => `${n} done` }
  ].filter((c) => c.n > 0)
  const rows = all ? summary.items : summary.items.slice(0, SHOWN)
  const act = (item: AwayItem): void => {
    setHandled((was) => new Set(was).add(item.key))
    if (item.state === 'failed' && item.kind === 'chat') retry(item.id)
    else openRun(item)
  }

  return (
    <section className="away-card" aria-label="While you were away">
      <header className="away-card__head">
        <span className="away-card__title">
          While you were away <span className="away-card__time">· {lasted(summary.until - summary.since)}</span>
        </span>
        <span className="away-card__counts">
          {counts.map((c) => (
            <span key={c.state} className="away-card__count">
              <span className="away-card__dot" data-state={c.state} aria-hidden />
              {c.text(c.n)}
            </span>
          ))}
        </span>
        <button type="button" className="icon-btn away-card__close" aria-label="Dismiss" title="Dismiss" onClick={dismiss}>
          <X size={14} strokeWidth={1.9} />
        </button>
      </header>
      <ul className="away-card__rows">
        {rows.map((item) => (
          <li key={item.key} className="away-row" data-state={item.state} data-handled={handled.has(item.key) || undefined}>
            <span className="away-row__icon" aria-hidden>
              {item.state === 'needs' ? <span className="away-row__ring" /> : item.state === 'failed' ? <CircleAlert size={15} strokeWidth={2} /> : <Check size={13} strokeWidth={2.6} />}
            </span>
            <span className="away-row__text">
              <span className="away-row__title">{item.title}</span>
              <span className="away-row__detail">{item.detail}</span>
            </span>
            <button type="button" className={`btn btn--sm${item.state === 'needs' ? '' : ' btn--ghost'}`} onClick={() => act(item)}>
              {item.state === 'needs' ? 'Decide' : item.state === 'failed' && item.kind === 'chat' ? 'Retry' : 'Open'}
            </button>
          </li>
        ))}
      </ul>
      {summary.items.length > SHOWN && (
        <button type="button" className="away-card__more" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show ${summary.items.length - SHOWN} more`}
        </button>
      )}
    </section>
  )
}
