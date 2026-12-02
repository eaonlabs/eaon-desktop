import { useEffect, useState, type JSX } from 'react'
import { Check, CircleAlert, X } from 'lucide-react'
import { revealChat, useApp } from '../../state/store'
import { openRun } from './agentRuns'
import { useAway, type AwayItem, type AwaySummaryData } from './awayLog'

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

const clock = (at: number): string => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

/** Bins across the time away, and the curve's size in its own units (the SVG scales to the card). */
const BINS = 32
const W = 400
const H = 44

/**
 * When things happened while the user was gone: a soft curve of how much
 * happened when, with a dot at each item's moment in its state's colour, the
 * time they left at the left and the time they came back at the right.
 */
export function awayCurve(items: Pick<AwayItem, 'at'>[], since: number, until: number): { path: string; area: string; dot: (at: number) => { x: number; y: number } } {
  const span = Math.max(1, until - since)
  const counts = new Array<number>(BINS).fill(0)
  for (const item of items) counts[Math.min(BINS - 1, Math.max(0, Math.floor(((item.at - since) / span) * BINS)))]++
  // A light blur over the bins, so single events read as gentle bumps rather than spikes.
  const soft = counts.map((_, i) => (counts[i - 1] ?? 0) * 0.25 + counts[i] * 0.5 + (counts[i + 1] ?? 0) * 0.25)
  const peak = Math.max(...soft, 0.0001)
  const points = soft.map((v, i) => ({ x: (i / (BINS - 1)) * W, y: H - 4 - (v / peak) * (H - 12) }))
  // A smooth line through the points: each segment a curve whose handles sit halfway along.
  const path = points.reduce((d, p, i) => {
    if (i === 0) return `M${p.x.toFixed(1)},${p.y.toFixed(1)}`
    const prev = points[i - 1]
    const mid = (prev.x + p.x) / 2
    return `${d} C${mid.toFixed(1)},${prev.y.toFixed(1)} ${mid.toFixed(1)},${p.y.toFixed(1)} ${p.x.toFixed(1)},${p.y.toFixed(1)}`
  }, '')
  const yAt = (x: number): number => {
    const f = (x / W) * (BINS - 1)
    const a = points[Math.floor(f)]
    const b = points[Math.min(BINS - 1, Math.ceil(f))]
    return a.y + (b.y - a.y) * (f - Math.floor(f))
  }
  return {
    path,
    area: `${path} L${W},${H} L0,${H} Z`,
    dot: (at) => {
      const x = Math.min(W, Math.max(0, ((at - since) / span) * W))
      return { x, y: yAt(x) }
    }
  }
}

function AwayCurve({ summary }: { summary: AwaySummaryData }): JSX.Element {
  const { path, area, dot } = awayCurve(summary.items, summary.since, summary.until)
  return (
    <div className="away-curve" aria-hidden>
      <div className="away-curve__plot">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="away-curve__svg">
          <path d={area} className="away-curve__area" />
          <path d={path} className="away-curve__line" vectorEffect="non-scaling-stroke" />
        </svg>
        {summary.items.map((item) => {
          const { x, y } = dot(item.at)
          return <span key={item.key} className="away-curve__dot" data-state={item.state} style={{ left: `${(x / W) * 100}%`, top: `${(y / H) * 100}%` }} title={`${item.title} · ${clock(item.at)}`} />
        })}
      </div>
      <div className="away-curve__hours">
        <span>{clock(summary.since)}</span>
        <span>{clock(summary.until)}</span>
      </div>
    </div>
  )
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
      {summary.items.length > 1 && <AwayCurve summary={summary} />}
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
