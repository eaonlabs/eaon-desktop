import { nextRunAfter, WEEKDAYS, type RunStatus, type Schedule, type ScheduledTask } from '@shared/scheduler'
import { buildScheduleRows, type ScheduleRow } from '@shared/schedules'
import type { Worker, WorkerRoutine } from '@shared/workers'

/**
 * The week board's arithmetic, apart from the drawing so a test can check it:
 * which schedules run when over the coming days, which ran recently and how
 * that went, and which have nothing coming at all.
 *
 * It starts from the same rows the All schedules list shows (shared/schedules),
 * so "paused", "done" and "its worker is paused" mean the same thing on both.
 * Every slot after a row's next run is worked out with the scheduler's own
 * `nextRunAfter`, and only for the kinds of schedule where the engine really
 * does step from slot to slot with it. Anything else shows its next run alone
 * rather than a guess at the ones after (see `recurrenceOf`).
 */

/** Where a click on one of its cards goes. */
export type OpenTarget = { kind: 'automation'; taskId: string } | { kind: 'worker'; workerId: string; threadId?: string }

/** One run already made, as the board shows it. */
export interface PastRun {
  at: number
  status: RunStatus
}

/** A schedule with what the board needs beyond its list row. */
export interface ScheduleEntry {
  row: ScheduleRow
  /** Who runs it: "Agent" or "Answer" for an automation (as its form names them), else the worker. */
  source: string
  /** What it does, in a line: the prompt's first line, the routine's task. */
  detail: string | null
  /** An automation's icon follows what it does, as on its card. */
  flavor: 'work' | 'chat' | 'purchase' | 'watch' | null
  /**
   * The rule every slot after `row.nextAt` follows, or null when the board
   * can only honestly show `row.nextAt` itself.
   */
  recurrence: Schedule | null
  /** It repeats, but without a recurrence the board draws only its next run; the card says so. */
  nextOnly: boolean
  /** Runs it has made, newest first. */
  history: PastRun[]
  open: OpenTarget
}

/** One run on the board: planned, or already made. */
export interface PlannedRun {
  entry: ScheduleEntry
  at: number
}

const firstLine = (text: string | undefined | null): string | null => {
  const line = text?.split('\n').find((l) => l.trim())?.trim()
  if (!line) return null
  return line.length > 120 ? `${line.slice(0, 119)}…` : line
}

/**
 * How the runs after the next one follow, decided against what the engines in
 * main actually do after a run:
 *
 * - An automation's daily, weekly, interval or cron schedule: the scheduler
 *   moves `nextRunAt` with `nextRunAfter(schedule, …)` after every slot, and an
 *   interval keeps to its `startAt` grid, so each slot follows from the last.
 * - A one-off automation has only the slot it shows.
 * - Order tracking stops once the order arrives, and a purchase schedule with
 *   a set number of orders stops after its last paid one; neither end is
 *   known here, so only the next run is shown.
 * - A worker's daily routine: `nextRoutineAt` is the next HH:MM, every day,
 *   from when a run ends — the same slot `nextRunAfter` gives for a daily
 *   schedule on every weekday.
 * - A routine every N minutes comes round N minutes after its last run ends,
 *   so later times shift by however long each run takes; one kept to market
 *   hours waits on a trading calendar (holidays included) that lives in main;
 *   a purchase routine counts its orders. Next run only, for all three.
 * - A wake-up a worker set for itself is the worker's to move, repeat or
 *   drop on its next turn. Next run only.
 */
function recurrenceOf(task: ScheduledTask | undefined, routine: WorkerRoutine | undefined): Schedule | null {
  if (task) {
    if (task.schedule.kind === 'once' || task.watch) return null
    if (task.purchase && task.purchase.orders !== null) return null
    return task.schedule
  }
  // A daily time wins over an interval in `nextRoutineAt`, so it does here too.
  if (routine && routine.daily && !routine.marketHours && !routine.purchase) {
    return { kind: 'daily', time: routine.daily, days: WEEKDAYS }
  }
  return null
}

function automationSource(task: ScheduledTask): Pick<ScheduleEntry, 'source' | 'detail' | 'flavor'> {
  if (task.purchase) return { source: 'Purchase', detail: firstLine(task.purchase.item), flavor: 'purchase' }
  if (task.watch) return { source: 'Order tracking', detail: firstLine(task.watch.item), flavor: 'watch' }
  return { source: task.mode === 'chat' ? 'Answer' : 'Agent', detail: firstLine(task.prompt), flavor: task.mode }
}

/** Every schedule the page knows about, with its recurrence, history and where it opens. */
export function toEntries(tasks: ScheduledTask[], workers: Worker[], now: number): ScheduleEntry[] {
  const taskById = new Map(tasks.map((t) => [t.id, t]))
  const workerById = new Map(workers.map((w) => [w.id, w]))
  return buildScheduleRows(tasks, workers, now).map((row): ScheduleEntry => {
    if (row.kind === 'automation') {
      const task = row.automationId ? taskById.get(row.automationId) : undefined
      const recurrence = recurrenceOf(task, undefined)
      return {
        row,
        ...(task ? automationSource(task) : { source: 'Automation', detail: null, flavor: null }),
        recurrence,
        nextOnly: !recurrence && task !== undefined && task.schedule.kind !== 'once',
        history: (task?.history ?? []).map((run) => ({ at: run.startedAt, status: run.status })),
        open: { kind: 'automation', taskId: row.automationId ?? '' }
      }
    }
    const worker = row.workerId ? workerById.get(row.workerId) : undefined
    const routine = row.kind === 'routine' ? (worker?.routines ?? []).find((r) => r.id === row.routineId) : undefined
    // A routine's runs go in a thread of their own; open that one when it is still open.
    const thread = row.kind === 'routine' ? routine?.threadId : row.threadId
    const openThread = thread && (worker?.threads ?? []).some((t) => t.id === thread && !t.closedAt) ? thread : undefined
    const recurrence = recurrenceOf(undefined, routine)
    const beat = row.kind === 'wakeup' ? (row.threadId ? (worker?.threads ?? []).find((t) => t.id === row.threadId)?.heartbeat : worker?.heartbeat) : undefined
    const repeats = routine ? Boolean(routine.everyMs || routine.daily) : Boolean(beat?.everyMs)
    return {
      row,
      source: row.worker?.name ?? 'Worker',
      detail: row.kind === 'routine' ? firstLine(routine?.task) : row.cadence,
      flavor: null,
      recurrence,
      nextOnly: !recurrence && repeats,
      // Routine runs are kept oldest first; the board wants newest first like an automation's.
      history: routine ? [...routine.runs].reverse().map((run) => ({ at: run.at, status: run.ok ? 'succeeded' : 'failed' })) : [],
      open: { kind: 'worker', workerId: row.workerId ?? '', ...(openThread ? { threadId: openThread } : {}) }
    }
  })
}

/** Local midnight of the day `at` falls in. */
export function startOfDay(at: number): number {
  const d = new Date(at)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

/** Local midnight `days` calendar days after the day `at` falls in: a 23- or 25-hour day is still one day. */
export function addDays(at: number, days: number): number {
  const d = new Date(at)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days).getTime()
}

/**
 * The most runs worked out for one schedule. A schedule can fire at most once
 * a minute (cron's finest field, and an interval's smallest unit), so a week
 * of every-minute runs (10,080) fits; the cap only stops a malformed schedule
 * from looping.
 */
export const MAX_RUNS_PER_ENTRY = 7 * 24 * 60

/**
 * Every run due from `from` to the end of the `days`-th calendar day (today
 * counts as the first), soonest first.
 *
 * Each schedule's `nextAt` comes first; with a recurrence, every slot after it
 * follows from `nextRunAfter`, as the scheduler advances it. A `nextAt`
 * already in the past (a slot the engine is about to catch up on) isn't drawn
 * at its old time: the run hasn't happened there, and the engine decides on
 * its own whether a late slot still runs.
 */
export function upcomingRuns(entries: ScheduleEntry[], from: number, days: number): PlannedRun[] {
  const end = addDays(from, days)
  const out: PlannedRun[] = []
  for (const entry of entries) {
    let at = entry.row.nextAt
    for (let count = 0; at !== null && at < end && count < MAX_RUNS_PER_ENTRY; count++) {
      if (at >= from) out.push({ entry, at })
      if (!entry.recurrence) break
      const next = nextRunAfter(entry.recurrence, at)
      // The scheduler's slots always move forward; anything else would loop.
      at = next !== null && next > at ? next : null
    }
  }
  return out.sort((a, b) => a.at - b.at || a.entry.row.name.localeCompare(b.entry.row.name))
}

/** Runs already made in [from, to], newest first per schedule. */
export function pastRuns(entries: ScheduleEntry[], from: number, to: number): (PlannedRun & { status: RunStatus })[] {
  const out: (PlannedRun & { status: RunStatus })[] = []
  for (const entry of entries) for (const run of entry.history) if (run.at >= from && run.at <= to) out.push({ entry, at: run.at, status: run.status })
  return out.sort((a, b) => a.at - b.at || a.entry.row.name.localeCompare(b.entry.row.name))
}

/**
 * The bands down the side of the board, by the hour each starts. Cards stack
 * in time order inside a band instead of sitting at an exact height, so two
 * runs a minute apart never overlap and a busy morning just grows its row.
 */
export const BANDS = [0, 7, 12, 17] as const

export function bandOf(at: number): number {
  const hour = new Date(at).getHours()
  let band = 0
  for (let i = 0; i < BANDS.length; i++) if (hour >= BANDS[i]) band = i
  return band
}

/**
 * More runs than this of one schedule in one day fold into a single card
 * ("96 runs, 12:00 AM – 11:45 PM"): an every-15-minutes automation would
 * otherwise bury everything else that day.
 */
export const FOLD_AFTER = 4

/** One card: a run, or several runs of one schedule on one day folded together. */
export interface BoardCard {
  key: string
  entry: ScheduleEntry
  /** The first run the card stands for. */
  at: number
  /** The last run it stands for; equal to `at` for a single run. */
  last: number
  count: number
  /** Already made (or running now), rather than planned. */
  made: boolean
  /** How a made run went; for a folded card, the latest one's. */
  status: RunStatus | null
  /** For a folded card of made runs: how many failed. */
  failed: number
}

export interface BoardDay {
  start: number
  end: number
  today: boolean
  /** The whole day is behind us. */
  past: boolean
  /** Cards per band (BANDS), in time order. */
  bands: BoardCard[][]
}

export interface Board {
  days: BoardDay[]
  /** Paused, done, or held by a paused worker: nothing coming. */
  toSchedule: ScheduleEntry[]
  /** Scheduled, but past the last day on the board. */
  later: PlannedRun[]
  /** Runs still to come on the board. */
  upcoming: number
  from: number
  to: number
}

/** How much of the calendar the board covers: yesterday for recent results, then a week from today. */
export const BOARD_PAST_DAYS = 1
export const BOARD_DAYS = 7

function fold(runs: { entry: ScheduleEntry; at: number; status: RunStatus | null }[], made: boolean, day: number): BoardCard[] {
  const byEntry = new Map<string, typeof runs>()
  for (const run of runs) byEntry.set(run.entry.row.key, [...(byEntry.get(run.entry.row.key) ?? []), run])
  const cards: BoardCard[] = []
  for (const [key, list] of byEntry) {
    const one = (run: (typeof runs)[number]): BoardCard => ({
      key: `${made ? 'made' : 'next'}:${key}:${run.at}`,
      entry: run.entry,
      at: run.at,
      last: run.at,
      count: 1,
      made,
      status: run.status,
      failed: run.status === 'failed' ? 1 : 0
    })
    // A run going now stays its own card: it is the one thing on the board that is live.
    const running = list.filter((r) => r.status === 'running')
    const rest = list.filter((r) => r.status !== 'running')
    cards.push(...running.map(one))
    if (rest.length > FOLD_AFTER) {
      cards.push({
        key: `${made ? 'made' : 'next'}:${key}:day${day}`,
        entry: rest[0].entry,
        at: rest[0].at,
        last: rest[rest.length - 1].at,
        count: rest.length,
        made,
        status: rest[rest.length - 1].status,
        failed: rest.filter((r) => r.status === 'failed').length
      })
    } else cards.push(...rest.map(one))
  }
  return cards.sort((a, b) => a.at - b.at || a.entry.row.name.localeCompare(b.entry.row.name))
}

/** The board for `now`: its days, each day's cards by band, and what has nothing coming. */
export function buildBoard(entries: ScheduleEntry[], now: number, pastDays = BOARD_PAST_DAYS, days = BOARD_DAYS): Board {
  const today = startOfDay(now)
  const from = addDays(today, -pastDays)
  const to = addDays(today, days)
  const coming = upcomingRuns(entries, now, days)
  const made = pastRuns(entries, from, now)
  const out: BoardDay[] = []
  for (let i = -pastDays; i < days; i++) {
    const start = addDays(today, i)
    const end = addDays(today, i + 1)
    const inDay = <T extends { at: number }>(list: T[]): T[] => list.filter((r) => r.at >= start && r.at < end)
    const cards = [
      ...fold(inDay(made), true, i),
      ...fold(
        inDay(coming).map((r) => ({ ...r, status: null })),
        false,
        i
      )
    ].sort((a, b) => a.at - b.at || a.entry.row.name.localeCompare(b.entry.row.name))
    const bands: BoardCard[][] = BANDS.map(() => [])
    for (const card of cards) bands[bandOf(card.at)].push(card)
    out.push({ start, end, today: i === 0, past: i < 0, bands })
  }
  return {
    days: out,
    toSchedule: entries.filter((e) => e.row.nextAt === null),
    later: entries.filter((e) => e.row.nextAt !== null && e.row.nextAt >= to).map((entry) => ({ entry, at: entry.row.nextAt! })),
    upcoming: coming.length,
    from,
    to
  }
}
