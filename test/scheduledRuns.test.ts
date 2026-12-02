import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nextRunAfter, type Schedule, type ScheduledTask, type TaskRun } from '@shared/scheduler'
import type { Worker, WorkerRoutine } from '@shared/workers'
import {
  addDays,
  bandOf,
  buildBoard,
  FOLD_AFTER,
  startOfDay,
  toEntries,
  upcomingRuns
} from '../src/renderer/src/components/agentUi/scheduleWeek'

/**
 * The week board's arithmetic (Scheduled → Week): which runs fall in the
 * coming days, which schedules show only their next run, what lands in "To
 * schedule", and how a day's cards are laid out. Dates are built with the
 * local-time constructor in a week with no daylight-saving change, so the
 * answers hold in any time zone the tests run in.
 */

// Wednesday 10 June 2026, 08:00 local.
const NOW = new Date(2026, 5, 10, 8, 0).getTime()
const at = (day: number, hour: number, minute = 0): number => new Date(2026, 5, day, hour, minute).getTime()
const HOUR = 3_600_000

function task(id: string, schedule: Schedule, over: Partial<ScheduledTask> = {}): ScheduledTask {
  return {
    id,
    name: id,
    prompt: `Do ${id}\nsecond line`,
    schedule,
    mode: 'work',
    model: null,
    cwd: null,
    allowChanges: false,
    enabled: true,
    createdAt: 0,
    updatedAt: 0,
    nextRunAt: nextRunAfter(schedule, NOW),
    lastRunAt: null,
    lastStatus: null,
    history: [],
    ...over
  }
}

function run(startedAt: number, status: TaskRun['status']): TaskRun {
  return { id: `r${startedAt}`, startedAt, finishedAt: status === 'running' ? null : startedAt + 60_000, status, chatId: null, trigger: 'schedule' }
}

function routine(id: string, over: Partial<WorkerRoutine>): WorkerRoutine {
  return { id, name: id, task: `Routine ${id}`, everyMs: null, daily: null, nextAt: NOW + HOUR, runs: [], ...over }
}

function worker(id: string, over: Partial<Worker> = {}): Worker {
  return {
    id,
    name: `Worker ${id}`,
    color: '#3E86C6',
    paused: false,
    routines: [],
    heartbeat: { nextAt: null, everyMs: null, note: '' },
    threads: [],
    ...over
  } as unknown as Worker
}

const runsOf = (list: { entry: { row: { name: string } }; at: number }[], name: string): number[] => list.filter((r) => r.entry.row.name === name).map((r) => r.at)

test('a weekday automation is expanded across the week with the scheduler’s own slots', () => {
  const entries = toEntries([task('digest', { kind: 'daily', time: '09:00', days: [1, 2, 3, 4, 5] })], [], NOW)
  const runs = runsOf(upcomingRuns(entries, NOW, 7), 'digest')
  // Wed, Thu, Fri, then Mon and Tue: the weekend is skipped and the window ends at midnight before next Wednesday.
  assert.deepEqual(runs, [at(10, 9), at(11, 9), at(12, 9), at(15, 9), at(16, 9)])
})

test('interval, weekly and cron schedules follow their own grids; a one-off has only its slot', () => {
  const tasks = [
    task('every6h', { kind: 'interval', every: 6, unit: 'hours', startAt: at(10, 2) }),
    task('weekly', { kind: 'weekly', time: '18:30', day: 5 }),
    task('cron', { kind: 'cron', expr: '0 */8 * * *' }),
    task('once', { kind: 'once', at: at(12, 14) })
  ]
  const runs = upcomingRuns(toEntries(tasks, [], NOW), NOW, 7)
  const sixHourly = runsOf(runs, 'every6h')
  assert.equal(sixHourly[0], at(10, 14), 'the first slot after 08:00 on the 02:00 grid')
  assert.ok(sixHourly.every((t, i) => i === 0 || t - sixHourly[i - 1] === 6 * HOUR), 'six hours apart throughout')
  assert.equal(sixHourly.length, 26, 'from 14:00 today to the 20:00 slot six days later')
  assert.deepEqual(runsOf(runs, 'weekly'), [at(12, 18, 30)])
  assert.deepEqual(runsOf(runs, 'cron').slice(0, 4), [at(10, 16), at(11, 0), at(11, 8), at(11, 16)])
  assert.equal(runsOf(runs, 'cron').length, 1 + 6 * 3, '16:00 today, then three a day')
  assert.deepEqual(runsOf(runs, 'once'), [at(12, 14)])
})

test('only runs inside the window are drawn: a stale next run and anything past the last day are left out', () => {
  const stale = task('stale', { kind: 'daily', time: '07:00', days: [0, 1, 2, 3, 4, 5, 6] }, { nextRunAt: at(10, 7) })
  const far = task('far', { kind: 'once', at: at(20, 9) }, { nextRunAt: at(20, 9) })
  const edge = task('edge', { kind: 'once', at: at(17, 0) }, { nextRunAt: at(17, 0) })
  const runs = upcomingRuns(toEntries([stale, far, edge], [], NOW), NOW, 7)
  // 07:00 today already passed and hasn't run; the board starts with tomorrow's.
  assert.deepEqual(runsOf(runs, 'stale'), [at(11, 7), at(12, 7), at(13, 7), at(14, 7), at(15, 7), at(16, 7)])
  assert.deepEqual(runsOf(runs, 'far'), [])
  assert.deepEqual(runsOf(runs, 'edge'), [], 'midnight after the seventh day is outside')
})

test('schedules whose later runs aren’t known show their next run alone, and say they repeat', () => {
  const tasks = [
    task('watch', { kind: 'interval', every: 2, unit: 'hours' }, { watch: { purchaseId: 'p', orderId: 'o', merchant: 'm', site: null, item: 'Beans', placedAt: 0 } }),
    task('buy3', { kind: 'interval', every: 24, unit: 'hours' }, {
      purchase: { item: 'Beans', site: 'shop.com', merchant: 'Shop', maxAmount: 20, currency: 'USD', notes: '', orders: 3, track: false }
    })
  ]
  const workers = [
    worker('w1', {
      routines: [
        routine('everyHalfHour', { everyMs: 30 * 60_000, nextAt: NOW + 10 * 60_000 }),
        routine('market', { daily: '10:00', marketHours: true, nextAt: at(10, 10) }),
        routine('morning', { daily: '09:15', nextAt: at(10, 9, 15) })
      ],
      heartbeat: { nextAt: NOW + 5 * 60_000, everyMs: 15 * 60_000, note: 'Check the build' }
    })
  ]
  const entries = toEntries(tasks, workers, NOW)
  const runs = upcomingRuns(entries, NOW, 7)
  for (const name of ['watch', 'buy3', 'everyHalfHour', 'market', 'Check the build']) {
    assert.equal(runsOf(runs, name).length, 1, `${name}: next run only`)
    assert.equal(entries.find((e) => e.row.name === name)?.nextOnly, true, `${name} says it repeats`)
  }
  // A daily routine comes round at the same clock time every day, as nextRoutineAt has it.
  assert.deepEqual(
    runsOf(runs, 'morning'),
    [10, 11, 12, 13, 14, 15, 16].map((d) => at(d, 9, 15))
  )
  assert.equal(entries.find((e) => e.row.name === 'morning')?.nextOnly, false)
})

test('paused, finished and held schedules go to To schedule with their reason; later ones are listed apart', () => {
  const tasks = [
    task('paused', { kind: 'daily', time: '09:00', days: [1] }, { enabled: false, nextRunAt: null }),
    task('done', { kind: 'once', at: at(9, 9) }, { enabled: false, nextRunAt: null, lastRunAt: at(9, 9) }),
    task('nextMonth', { kind: 'once', at: new Date(2026, 6, 20, 9).getTime() })
  ]
  const workers = [worker('held', { name: 'Ada', paused: true, routines: [routine('nightly', { daily: '23:00', nextAt: at(10, 23) })] })]
  const board = buildBoard(toEntries(tasks, workers, NOW), NOW)
  const reasons = Object.fromEntries(board.toSchedule.map((e) => [e.row.name, e.row.nextNote]))
  assert.deepEqual(reasons, { done: 'Done', nightly: 'Ada is paused', paused: 'Paused' })
  assert.deepEqual(
    board.later.map((l) => [l.entry.row.name, l.at]),
    [['nextMonth', new Date(2026, 6, 20, 9).getTime()]]
  )
  assert.equal(board.upcoming, 0)
})

test('the board runs from yesterday through six days ahead, with what ran dimmed into its day and band', () => {
  const history = [run(at(10, 7, 30), 'running'), run(at(9, 9), 'failed'), run(at(8, 9), 'succeeded')]
  const t = task('digest', { kind: 'daily', time: '09:00', days: [0, 1, 2, 3, 4, 5, 6] }, { history })
  const board = buildBoard(toEntries([t], [], NOW), NOW)
  assert.equal(board.days.length, 8)
  assert.equal(board.from, startOfDay(at(9, 12)))
  assert.equal(board.to, startOfDay(at(17, 12)))
  const [yesterday, today] = board.days
  assert.equal(yesterday.past, true)
  assert.equal(today.today, true)
  // Yesterday's failed 09:00 run, in the morning band; the run from two days ago is off the board.
  const morning = bandOf(at(9, 9))
  assert.deepEqual(
    yesterday.bands[morning].map((c) => [c.made, c.status]),
    [[true, 'failed']]
  )
  // Today: the run going now (started 07:30) and the 09:00 still to come, both in the morning band.
  const todays = today.bands.flat()
  assert.deepEqual(
    todays.map((c) => [c.at, c.made, c.status]),
    [
      [at(10, 7, 30), true, 'running'],
      [at(10, 9), false, null]
    ]
  )
  assert.equal(board.upcoming, 7)
})

test('a schedule that runs many times a day folds into one card per day', () => {
  const t = task('poll', { kind: 'interval', every: 15, unit: 'minutes', startAt: at(10, 8, 15) })
  const board = buildBoard(toEntries([t], [], NOW), NOW)
  const today = board.days.find((d) => d.today)!.bands.flat()
  assert.equal(today.length, 1)
  assert.equal(today[0].count, 63, '08:15 to 23:45 every quarter hour')
  assert.equal(today[0].at, at(10, 8, 15))
  assert.equal(today[0].last, at(10, 23, 45))
  const tomorrow = board.days[2].bands.flat()
  assert.equal(tomorrow.length, 1)
  assert.equal(tomorrow[0].count, 96)
  assert.equal(board.upcoming, 63 + 96 * 6)

  // A few runs a day stay separate cards.
  const few = task('few', { kind: 'daily', time: '09:00', days: [0, 1, 2, 3, 4, 5, 6] })
  const fewBoard = buildBoard(toEntries([few], [], NOW), NOW)
  assert.ok(fewBoard.days.every((d) => d.bands.flat().every((c) => c.count === 1)))
  assert.ok(FOLD_AFTER >= 4, 'a run every six hours is still four separate cards')
})

test('made runs fold too, keeping count of the failures', () => {
  const history: TaskRun[] = []
  for (let h = 0; h < 8; h++) history.unshift(run(at(9, 10 + h), h % 3 === 0 ? 'failed' : 'succeeded'))
  const t = task('hourly', { kind: 'interval', every: 1, unit: 'hours', startAt: at(10, 9) }, { history })
  const yesterday = buildBoard(toEntries([t], [], NOW), NOW).days[0].bands.flat()
  assert.equal(yesterday.length, 1)
  assert.equal(yesterday[0].count, 8)
  assert.equal(yesterday[0].failed, 3)
  assert.equal(yesterday[0].made, true)
})

test('a click goes to the automation, or to the worker and the routine’s own thread while it is open', () => {
  const workers = [
    worker('w1', {
      routines: [routine('open', { daily: '09:00', threadId: 't1' }), routine('closed', { daily: '10:00', threadId: 't2' })],
      threads: [
        { id: 't1', closedAt: null, heartbeat: { nextAt: null, everyMs: null, note: '' } },
        { id: 't2', closedAt: at(1, 9), heartbeat: { nextAt: null, everyMs: null, note: '' } }
      ] as unknown as Worker['threads']
    })
  ]
  const entries = toEntries([task('a', { kind: 'once', at: at(11, 9) })], workers, NOW)
  const open = Object.fromEntries(entries.map((e) => [e.row.name, e.open]))
  assert.deepEqual(open.a, { kind: 'automation', taskId: 'a' })
  assert.deepEqual(open.open, { kind: 'worker', workerId: 'w1', threadId: 't1' })
  assert.deepEqual(open.closed, { kind: 'worker', workerId: 'w1' })
  // What a card says under its name: who runs it and what it does.
  const byName = Object.fromEntries(entries.map((e) => [e.row.name, e]))
  assert.equal(byName.a.source, 'Agent')
  assert.equal(byName.a.detail, 'Do a')
  assert.equal(byName.open.source, 'Worker w1')
  assert.equal(byName.open.detail, 'Routine open')
})

test('days are calendar days, so a daylight-saving week still has seven of them', () => {
  // Whatever the zone, adding days lands on local midnight of each following date.
  const start = startOfDay(new Date(2026, 2, 5, 12).getTime())
  for (let i = 0; i <= 10; i++) {
    const d = new Date(addDays(start, i))
    assert.equal(d.getHours(), 0)
    assert.equal(d.getDate(), new Date(2026, 2, 5 + i).getDate())
  }
  assert.equal(bandOf(at(10, 6, 59)), 0)
  assert.equal(bandOf(at(10, 7)), 1)
  assert.equal(bandOf(at(10, 12)), 2)
  assert.equal(bandOf(at(10, 23, 59)), 3)
})
