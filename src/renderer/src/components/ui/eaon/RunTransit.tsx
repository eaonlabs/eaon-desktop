import { useEffect, useState, type CSSProperties, type JSX, type ReactNode } from 'react'
import { Brain, Container, Download, GitBranch, Hammer, Package, RefreshCw, Upload, X } from '../../icons'
import type { TransitKind, TransitPlan } from '@shared/transitCommand'
import type { TransitView } from '@shared/runTransit'
import './run-transit.css'

/**
 * Run transit: a command carrying something from one place to another,
 * drawn as a trip. The frame says what is being carried ("Installing
 * packages"); the origin and destination sit either side of the route, each a
 * name with the line under it ("registry.npmjs.org", "package.json" →
 * "node_modules", "shop"); the bar under them fills as the output says, with
 * the mark of whoever is carrying it riding at its head; the pill at the end
 * says how long is left, and once it lands, how long it took.
 *
 * Every number on it is read from the command's real output (shared/
 * transitProgress.ts) and smoothed over time (shared/runTransit.ts); when the
 * output gives no numbers, the bar is a calm band rather than a made-up
 * percentage. A light sweeps the bar while it runs; paused, it rests; done, it
 * fills green; failed, it stops red where it got to.
 *
 * Presentational: the terminal (code/terminal/TerminalTransit.tsx) and a
 * chat's command card (agent/StepCards.tsx) own the transit and hand in what
 * to show.
 */

const KIND_ICON: Record<TransitKind, typeof Package> = {
  install: Package,
  download: Download,
  upload: Upload,
  clone: GitBranch,
  sync: RefreshCw,
  image: Container,
  build: Hammer,
  model: Brain
}

export interface RunTransitProps {
  plan: TransitPlan
  view: TransitView
  /** The carrier's mark, riding the head of the bar: the program's, or the agent's. */
  mark?: ReactNode
  /** The one action in the frame's corner ("Show"), when there is something to go to. */
  action?: { label: string; title?: string; onClick: () => void } | null
  /** Hides the card (the command carries on). */
  onDismiss?: () => void
  /**
   * Docked over a terminal, inside a chat's command card, or as one line
   * (`strip`) in a terminal's header when the screen has no room to spare.
   */
  variant?: 'dock' | 'inline' | 'strip'
  className?: string
}

export function RunTransit({ plan, view, mark, action, onDismiss, variant = 'dock', className }: RunTransitProps): JSX.Element {
  const Icon = KIND_ICON[plan.kind]
  const announce = useAnnouncement(view.announce)
  if (variant === 'strip') {
    // One line: the mark, from → to, the bar, how far and how long; the whole trip in the label.
    return (
      <section className={`run-transit${className ? ` ${className}` : ''}`} data-variant="strip" data-state={view.state} data-needs={view.time === 'Needs you' || undefined} aria-label={plan.title} title={`${plan.title} · ${view.status}`}>
        <div className="run-transit__strip">
          <span className="run-transit__strip-mark" aria-hidden>
            {mark ?? <Icon size={12} strokeWidth={2} />}
          </span>
          <span className="run-transit__strip-route">
            <span className="run-transit__strip-from">{plan.from.name}</span>
            <span className="run-transit__strip-arrow" aria-hidden>
              →
            </span>
            <span className="run-transit__strip-to">{plan.to.name}</span>
          </span>
          <Track view={view} />
          <span className="run-transit__pct" aria-hidden>
            {view.percent}
          </span>
          <span className="run-transit__time" aria-hidden>
            {view.time}
          </span>
          {action && (
            <button type="button" className="run-transit__action" title={action.title} onClick={action.onClick}>
              {action.label}
            </button>
          )}
          {onDismiss && (
            <button type="button" className="run-transit__close" aria-label="Hide progress" title="Hide" onClick={onDismiss}>
              <X size={11} strokeWidth={2.2} />
            </button>
          )}
        </div>
        <span className="run-transit__live" aria-live="polite">
          {announce}
        </span>
      </section>
    )
  }
  return (
    <section
      className={`run-transit${className ? ` ${className}` : ''}`}
      data-variant={variant}
      data-state={view.state}
      data-needs={view.time === 'Needs you' || undefined}
      aria-label={plan.title}
    >
      <div className="run-transit__card">
        <header className="run-transit__head">
          <span className="run-transit__icon" aria-hidden>
            <Icon size={13} strokeWidth={2} />
          </span>
          <span className="run-transit__title">{plan.title}</span>
          <code className="run-transit__cmd" title={plan.command}>
            {plan.command}
          </code>
          {action && (
            <button type="button" className="run-transit__action" title={action.title} onClick={action.onClick}>
              {action.label}
            </button>
          )}
          {onDismiss && (
            <button type="button" className="run-transit__close" aria-label="Hide progress" title="Hide" onClick={onDismiss}>
              <X size={12} strokeWidth={2.2} />
            </button>
          )}
        </header>

        <div className="run-transit__route">
          <Place place={plan.from} side="from" />
          <span className="run-transit__path" aria-hidden>
            <i />
          </span>
          <Place place={plan.to} side="to" />
        </div>

        <div className="run-transit__meter">
          <Track view={view} rider={mark} />
          <span className="run-transit__pct" aria-hidden>
            {view.percent}
          </span>
          <span className="run-transit__time" aria-hidden>
            {view.time}
          </span>
        </div>

        <p className="run-transit__status" title={view.status}>
          {view.status}
        </p>
      </div>
      {/* State changes only (started, done, failed), never the percent ticking up. */}
      <span className="run-transit__live" aria-live="polite">
        {announce}
      </span>
    </section>
  )
}

/**
 * The bar: a progressbar whose label says who carries what, where, and how
 * long is left. Filled to the fraction the output gives, or a calm band when
 * it gives none; `rider` is the mark at its head.
 */
function Track({ view, rider }: { view: TransitView; rider?: ReactNode }): JSX.Element {
  const determinate = view.fraction !== null
  const moving = view.state === 'running'
  // The head of the bar, where the mark rides: the band's start while nothing says how far.
  const at = determinate ? view.fraction! : 0
  return (
    <div
      className="run-transit__track"
      role="progressbar"
      aria-label={view.label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={determinate ? Math.floor(view.fraction! * 100) : undefined}
      aria-valuetext={view.label}
      style={{ '--f': at } as CSSProperties}
    >
      {determinate ? <span className={`run-transit__fill${moving ? ' motion' : ''}`} /> : <span className={`run-transit__band${moving ? ' motion' : ''}`} />}
      {rider && (
        <span className="run-transit__rider" aria-hidden>
          {rider}
        </span>
      )}
    </div>
  )
}

function Place({ place, side }: { place: TransitPlan['from']; side: 'from' | 'to' }): JSX.Element {
  return (
    <span className="run-transit__place" data-side={side}>
      <span className="run-transit__name" title={place.name}>
        {place.name}
      </span>
      <span className="run-transit__detail" title={place.detail}>
        {place.detail}
      </span>
    </span>
  )
}

/**
 * What the live region says: each new announcement once, after the card is up,
 * so a screen reader hears "started", then "done", and nothing in between.
 */
function useAnnouncement(text: string): string {
  const [said, setSaid] = useState('')
  useEffect(() => {
    // A beat after it changes, so the region exists before its words do.
    const timer = window.setTimeout(() => setSaid(text), 120)
    return () => window.clearTimeout(timer)
  }, [text])
  return said
}

/** Re-renders every `ms` while `on`: the time pill counting. */
export function useTick(on: boolean, ms = 1000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!on) return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), ms)
    return () => window.clearInterval(timer)
  }, [on, ms])
  return now
}
