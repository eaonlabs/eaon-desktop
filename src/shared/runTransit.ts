/**
 * Run transit, over time: one command's trip from when it starts to when it
 * lands, built from readings of its output (transitProgress.ts) as they come.
 *
 * What it adds to a single reading is what only time can tell: whether the
 * command has been at it long enough to be worth a card (a quick `npm i` that
 * is done in a second never shows one), how fast it is really going (a rate
 * smoothed over the last stretch, not the tool's jumpy one), so how long is
 * left, whether it has stalled or is waiting for a password, and how it ended.
 *
 * Pure: every function takes the time it is called at and returns a new
 * Transit, so the terminal (components/code/terminal/transits.ts) and a chat
 * command's card (RunTransit's useCommandTransit) drive the same machine, and
 * the unit tests drive it with a fake clock.
 */

import { readProgress, type Reading, EMPTY_READING } from './transitProgress'
import type { TransitPlan } from './transitCommand'

export type TransitState = 'running' | 'paused' | 'done' | 'failed' | 'stopped'

export interface Transit {
  plan: TransitPlan
  startedAt: number
  /** When the output last changed. */
  changedAt: number
  /** When it ended; null while it runs. */
  endedAt: number | null
  state: TransitState
  /** The latest reading of its output. */
  reading: Reading
  /** The fraction shown: never backwards within a leg (see `legs`). */
  fraction: number | null
  /** When `fraction` last moved forward. */
  movedAt: number
  /** Brew fetching one bottle after another, rsync file by file: each new file starts a new leg at 0. */
  legs: number
  /** Recent (time, fraction) points the speed is measured over. */
  history: { t: number; f: number }[]
  /** Progress a second, smoothed; null until it can be told. */
  speed: number | null
  /** Seconds left as of `etaAt`; null when it can't be told. */
  eta: number | null
  etaAt: number
  /** Why it paused: waiting for something typed, suspended, or no progress for a while. */
  pause: 'asking' | 'suspended' | 'stalled' | null
  /** It has been on screen: once shown, a card stays until it lands and lingers (see `transitShown`). */
  shown: boolean
  /** What made it fail, in the tool's words; or the exit code. */
  error: string | null
}

/** A command has to be at it this long before it gets a card. */
export const SHOW_AFTER_MS = 1500
/** A done card stays this long, then gets out of the way. */
export const DONE_LINGER_MS = 4000
/** A failed or stopped one stays longer, until it is read (or the next command starts). */
export const FAILED_LINGER_MS = 12_000
/** Determinate progress that hasn't moved this long is a stall. */
export const STALL_MS = 12_000
/** The window the speed is measured over. */
const SPEED_WINDOW_MS = 12_000
/** Before this much history, a tool's own ETA is trusted over the measured one. */
const OWN_SPEED_AFTER_MS = 3000

export function startTransit(plan: TransitPlan, now: number): Transit {
  return {
    plan,
    startedAt: now,
    changedAt: now,
    endedAt: null,
    state: 'running',
    reading: EMPTY_READING,
    fraction: null,
    movedAt: now,
    legs: 1,
    history: [],
    speed: null,
    eta: null,
    etaAt: now,
    pause: null,
    shown: false,
    error: null
  }
}

/** Whether a reading is something a card can show for this plan: anything for a known tool, a drawn bar for a generic one. */
const worthShowing = (plan: TransitPlan, reading: Reading): boolean => !plan.generic || (reading.barred && reading.fraction !== null)

/**
 * New output: `lines` is everything it has printed so far, as the screen
 * shows it. Returns the transit as it is now.
 */
export function observe(t: Transit, lines: string[], now: number): Transit {
  if (t.endedAt !== null) return t
  const reading = readProgress(lines, t.plan.tool, { push: t.plan.kind === 'upload' && t.plan.tool === 'git' })
  const changed = !sameReading(reading, t.reading)
  let { fraction, legs, history, movedAt, speed } = t
  if (reading.fraction !== null) {
    const f = reading.fraction
    if (fraction === null || f >= fraction) {
      if (fraction === null || f > fraction) movedAt = now
      fraction = f
    } else if (fraction - f > 0.25 && fraction > 0.5) {
      // Far back after being well along: a new file (brew's next bottle), not a step back.
      legs += 1
      fraction = f
      history = []
      speed = null
      movedAt = now
    }
    history = [...history.filter((p) => now - p.t <= SPEED_WINDOW_MS), { t: now, f: fraction }]
    speed = measureSpeed(history, speed)
  }
  const next: Transit = { ...t, reading, changedAt: changed ? now : t.changedAt, fraction, legs, history, movedAt, speed }
  const shown = t.shown || (now - t.startedAt >= SHOW_AFTER_MS && worthShowing(t.plan, reading))
  return { ...next, ...estimate(next, now), ...pauseOf(next, now), shown, error: reading.error ?? t.error }
}

/** The clock moved without output: a stall shows, and a card that has waited long enough appears. */
export function tick(t: Transit, now: number): Transit {
  if (t.endedAt !== null) return t
  const paused = pauseOf(t, now)
  const shown = t.shown || (now - t.startedAt >= SHOW_AFTER_MS && worthShowing(t.plan, t.reading))
  if (paused.pause === t.pause && paused.state === t.state && shown === t.shown) return t
  return { ...t, ...paused, shown }
}

/**
 * The command ended. `how`: it exited (with `exitCode` when that is known:
 * a chat command's always is, a terminal's isn't), the user stopped it
 * (Ctrl+C), or suspended it (Ctrl+Z), which leaves it paused.
 */
export function settle(t: Transit, now: number, how: 'exited' | 'stopped' | 'suspended', exitCode?: number | null): Transit {
  if (t.endedAt !== null) return t
  // A command that lands before it was worth showing stays unshown, so its card never flashes up.
  const shown = t.shown || (now - t.startedAt >= SHOW_AFTER_MS && worthShowing(t.plan, t.reading))
  if (how === 'suspended') return { ...t, shown, endedAt: now, state: 'paused', pause: 'suspended', eta: null }
  if (how === 'stopped') return { ...t, shown, endedAt: now, state: 'stopped', pause: null, eta: null }
  const failed = (exitCode !== undefined && exitCode !== null && exitCode !== 0) || (t.error !== null && !t.reading.finished)
  return {
    ...t,
    shown,
    endedAt: now,
    state: failed ? 'failed' : 'done',
    pause: null,
    eta: null,
    fraction: failed ? t.fraction : 1,
    error: failed ? (t.error ?? (exitCode ? `Exited with code ${exitCode}` : null)) : null
  }
}

/** Whether the card is on screen at `now`: shown while it runs, and for a while after it lands. */
export function transitShown(t: Transit, now: number): boolean {
  if (!t.shown) return false
  if (t.endedAt === null || t.state === 'paused') return true
  const linger = t.state === 'done' ? DONE_LINGER_MS : FAILED_LINGER_MS
  return now - t.endedAt < linger
}

function sameReading(a: Reading, b: Reading): boolean {
  return (
    a.fraction === b.fraction &&
    a.step === b.step &&
    a.error === b.error &&
    a.asking === b.asking &&
    a.finished === b.finished &&
    a.bytes?.done === b.bytes?.done &&
    a.items?.done === b.items?.done &&
    a.rate === b.rate
  )
}

/** Fraction a second over the window, eased into the last estimate so one burst doesn't swing it. */
function measureSpeed(history: { t: number; f: number }[], previous: number | null): number | null {
  if (history.length < 2) return previous
  const first = history[0]
  const lastPoint = history[history.length - 1]
  const span = (lastPoint.t - first.t) / 1000
  if (span < 1) return previous
  const now = (lastPoint.f - first.f) / span
  if (now <= 0) return previous === null ? null : previous * 0.85
  return previous === null ? now : previous * 0.6 + now * 0.4
}

/** Seconds left: the tool's own count at first, the measured speed once there is enough of it. */
function estimate(t: Transit, now: number): Pick<Transit, 'eta' | 'etaAt'> {
  const f = t.fraction
  if (f === null) return { eta: null, etaAt: now }
  if (f >= 1) return { eta: 0, etaAt: now }
  const span = t.history.length > 1 ? t.history[t.history.length - 1].t - t.history[0].t : 0
  const r = t.reading
  const told = r.eta ?? (r.rate && r.bytes?.total ? Math.max(0, (r.bytes.total - r.bytes.done) / r.rate) : null)
  const measured = t.speed && t.speed > 0 ? (1 - f) / t.speed : null
  const raw = span >= OWN_SPEED_AFTER_MS ? (measured ?? told) : (told ?? measured)
  if (raw === null || !Number.isFinite(raw)) return { eta: null, etaAt: now }
  // Eased against where the last estimate has counted down to, so the time left doesn't jump about.
  const before = t.eta === null ? null : Math.max(0, t.eta - (now - t.etaAt) / 1000)
  const eased = before === null ? raw : before * 0.65 + raw * 0.35
  return { eta: Math.max(0, eased), etaAt: now }
}

function pauseOf(t: Transit, now: number): Pick<Transit, 'pause' | 'state'> {
  if (t.reading.asking) return { pause: 'asking', state: 'paused' }
  // Only progress that was moving can stall: a step with no numbers is just quiet.
  const stalled = t.fraction !== null && t.fraction < 1 && t.history.length > 1 && now - t.movedAt >= STALL_MS && now - t.changedAt >= STALL_MS
  return stalled ? { pause: 'stalled', state: 'paused' } : { pause: null, state: 'running' }
}

/* ------------------------------------------------------------------ what the card says */

/** "12 KB", "54.3 MB", "1.2 GB". */
export function formatBytes(n: number): string {
  if (n < 1000) return `${Math.round(n)} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = n / 1000
  let unit = 0
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000
    unit++
  }
  return `${value >= 100 ? Math.round(value) : value.toFixed(1).replace(/\.0$/, '')} ${units[unit]}`
}

/** "8s", "1m 05s", "1h 02m". The card's time pill. */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`
  return `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}m`
}

/** Time left, rounded so it reads calmly: to the second under 10s, to 5s under a minute, then minutes. */
export function formatLeft(seconds: number): string {
  if (seconds < 1.5) return 'Almost done'
  if (seconds < 10) return `${Math.ceil(seconds)}s left`
  if (seconds < 60) return `${Math.ceil(seconds / 5) * 5}s left`
  if (seconds < 3600) {
    const minutes = Math.round(seconds / 60)
    return `${minutes} min left`
  }
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.round((seconds % 3600) / 60)
  return minutes > 0 ? `${hours}h ${minutes}m left` : `${hours}h left`
}

/** The same in words, for a screen reader: "about 2 minutes", "40 seconds". */
function spokenLeft(seconds: number): string {
  if (seconds < 1.5) return 'almost done'
  if (seconds < 60) return `about ${Math.ceil(seconds / 5) * 5 || Math.ceil(seconds)} seconds left`
  const minutes = Math.round(seconds / 60)
  return minutes < 60 ? `about ${minutes} minute${minutes === 1 ? '' : 's'} left` : `about ${Math.round(minutes / 6) / 10} hours left`
}

function spokenDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  const m = Math.floor(s / 60)
  const parts = [m > 0 && `${m} minute${m === 1 ? '' : 's'}`, (s % 60 > 0 || m === 0) && `${s % 60} second${s % 60 === 1 ? '' : 's'}`].filter(Boolean)
  return parts.join(' ')
}

export interface TransitView {
  state: TransitState
  /** 0 to 1, or null for the calm indeterminate bar. */
  fraction: number | null
  /** "45%", or "" when it can't be told. */
  percent: string
  /** The time pill: "12s left", "1m 05s" so far, "Took 12s", "Paused". */
  time: string
  /** The line under the bar: what it is doing, with what it has carried. */
  status: string
  /** The progressbar's label: who carries what, where, and how long is left. */
  label: string
  /** What is announced when the state changes (never the percent ticking up). */
  announce: string
}

/** What the card shows at `now`. */
export function transitView(t: Transit, now: number): TransitView {
  const { plan, reading } = t
  const fraction = t.state === 'done' ? 1 : t.fraction
  const percent = fraction === null ? '' : `${Math.floor(fraction * 100)}%`
  const elapsed = ((t.endedAt ?? now) - t.startedAt) / 1000
  const left = t.eta === null ? null : Math.max(0, t.eta - (now - t.etaAt) / 1000)

  let time: string
  let spokenTime: string
  if (t.state === 'done') {
    time = `Took ${formatDuration(elapsed)}`
    spokenTime = `took ${spokenDuration(elapsed)}`
  } else if (t.state === 'failed') {
    time = `After ${formatDuration(elapsed)}`
    spokenTime = `failed after ${spokenDuration(elapsed)}`
  } else if (t.state === 'stopped') {
    time = 'Stopped'
    spokenTime = `stopped after ${spokenDuration(elapsed)}`
  } else if (t.state === 'paused') {
    time = t.pause === 'asking' ? 'Needs you' : t.pause === 'suspended' ? 'Suspended' : 'Stalled'
    spokenTime = t.pause === 'asking' ? 'waiting for you' : t.pause === 'suspended' ? 'suspended' : 'no progress for a while'
  } else if (left !== null && fraction !== null && fraction > 0.01) {
    time = formatLeft(left)
    spokenTime = spokenLeft(left)
  } else {
    time = formatDuration(elapsed)
    spokenTime = `running for ${spokenDuration(elapsed)}, time left unknown`
  }

  // The line under the bar: what it is doing, then what it has carried.
  const amounts: string[] = []
  if (reading.bytes && reading.bytes.done > 0) amounts.push(reading.bytes.total ? `${formatBytes(reading.bytes.done)} of ${formatBytes(reading.bytes.total)}` : formatBytes(reading.bytes.done))
  else if (reading.items && reading.items.total > 0) amounts.push(`${reading.items.done} of ${reading.items.total} ${reading.items.noun}`)
  if (reading.rate && t.state === 'running') amounts.push(`${formatBytes(reading.rate)}/s`)
  const doing =
    t.state === 'failed'
      ? (t.error ?? 'Failed')
      : t.state === 'stopped'
        ? 'Stopped before it finished'
        : t.state === 'done'
          ? doneLine(t)
          : t.pause === 'asking'
            ? (reading.asking ?? 'Waiting for you')
            : t.pause === 'suspended'
              ? 'Suspended: fg picks it up again'
              : (reading.step ?? KIND_DOING[plan.kind])
  const status = [doing, ...(t.state === 'running' || t.state === 'paused' ? amounts : [])].filter(Boolean).join(' · ')

  const what = plan.title.charAt(0).toLowerCase() + plan.title.slice(1)
  const label = `${plan.tool}: ${what}, from ${plan.from.name} to ${plan.to.name}${percent && t.state !== 'done' ? `, ${percent}` : ''}, ${spokenTime}`
  const announce =
    t.state === 'done'
      ? `${plan.title} done, ${spokenTime}`
      : t.state === 'failed'
        ? `${plan.title} failed${t.error ? `: ${t.error}` : ''}`
        : t.state === 'stopped'
          ? `${plan.title} stopped`
          : t.state === 'paused'
            ? `${plan.title} ${spokenTime}`
            : `${plan.title} started`
  return { state: t.state, fraction, percent, time, status, label, announce }
}

/** What a trip is doing when its output names no step of its own. */
const KIND_DOING: Record<TransitPlan['kind'], string> = {
  install: 'Installing',
  download: 'Downloading',
  upload: 'Uploading',
  clone: 'Cloning',
  sync: 'Syncing',
  image: 'Moving layers',
  build: 'Building',
  model: 'Downloading'
}

/** What a finished trip says it carried: "54.3 MB", "12 of 12 layers", or that it arrived. */
function doneLine(t: Transit): string {
  const r = t.reading
  if (r.bytes?.total) return `${formatBytes(r.bytes.total)} carried`
  if (r.bytes && r.bytes.done > 0) return `${formatBytes(r.bytes.done)} carried`
  if (r.items && r.items.total > 0) return `${r.items.total} ${r.items.noun}`
  return `Arrived in ${t.plan.to.name}`
}
