import { useMemo, type CSSProperties, type JSX } from 'react'
import { CalendarClock, Hammer, MessagesSquare, PackageSearch, Repeat, ShoppingBag, Timer, type IconComponent } from '../icons'
import type { ScheduledTask } from '@shared/scheduler'
import type { Worker } from '@shared/workers'
import { useWorkers } from '../workers/workersStore'
import { formatWhen, STATUS_LABEL } from '../scheduled/format'
import { openRun } from './agentRuns'
import { BANDS, bandOf, buildBoard, toEntries, type BoardCard, type BoardDay, type OpenTarget, type ScheduleEntry } from './scheduleWeek'
import '../../styles/agentUi/scheduledRuns.css'

/**
 * Scheduled runs as a week board: yesterday's results, then a column for each
 * of the next seven days with every run due in it, in bands down the day
 * (night, morning, afternoon, evening). Today's column is lit, a line marks
 * the time now, and what already ran is dimmed with how it went. A side column
 * holds what has nothing coming (paused, done, or held by a paused worker),
 * with the reason, and what is next scheduled after this week.
 *
 * Clicking a card opens what it belongs to: an automation's editor, or the
 * worker (and the routine's own thread) on the Workers tab.
 */

const clock = (at: number): string => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

/** A band's label, in the user's 12- or 24-hour clock: "7:00 AM" or "07:00". */
const bandLabel = (hour: number): string => new Date(2000, 0, 1, hour).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

const dayName = (at: number): string => new Date(at).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })

function iconFor(entry: ScheduleEntry): IconComponent {
  if (entry.row.kind === 'routine') return Repeat
  if (entry.row.kind === 'wakeup') return Timer
  if (entry.flavor === 'purchase') return ShoppingBag
  if (entry.flavor === 'watch') return PackageSearch
  if (entry.flavor === 'work') return Hammer
  if (entry.flavor === 'chat') return MessagesSquare
  return CalendarClock
}

/** The icon tile: an automation's by what it does, a worker's in the worker's colour. */
function EntryIcon({ entry }: { entry: ScheduleEntry }): JSX.Element {
  const Icon = iconFor(entry)
  const tint = entry.row.worker ? ({ '--sr-tint': entry.row.worker.color } as CSSProperties) : undefined
  return (
    <span className="sr-icon" data-flavor={entry.flavor ?? undefined} data-worker={entry.row.worker ? true : undefined} style={tint} aria-hidden>
      <Icon size={12} strokeWidth={2} />
    </span>
  )
}

/** Goes where the existing pages go for the same thing. */
function useOpen(onOpenAutomation: (taskId: string) => void): (target: OpenTarget) => void {
  return (target) => {
    if (target.kind === 'automation') return onOpenAutomation(target.taskId)
    openRun({ kind: 'worker', id: target.workerId })
    // A routine runs in a thread of its own: show that one rather than the worker's main chat.
    if (target.threadId) useWorkers.getState().selectThread(target.workerId, target.threadId)
  }
}

function cardTime(card: BoardCard): string {
  return card.count > 1 ? `${clock(card.at)} – ${clock(card.last)}` : clock(card.at)
}

function cardLabel(card: BoardCard): string {
  const { row, source } = card.entry
  const day = dayName(card.at)
  if (card.count > 1) {
    const how = card.made ? `${card.count} runs${card.failed ? `, ${card.failed} failed` : ''}` : `${card.count} runs planned`
    return `${row.name}, ${source}: ${how} on ${day}, ${cardTime(card)}`
  }
  if (card.made && card.status) return `${row.name}, ${source}: ${STATUS_LABEL[card.status]} on ${day} at ${clock(card.at)}`
  return `${row.name}, ${source}: runs ${day} at ${clock(card.at)}`
}

function RunCard({ card, onOpen }: { card: BoardCard; onOpen: (target: OpenTarget) => void }): JSX.Element {
  const { entry } = card
  const line = [entry.source, entry.detail].filter(Boolean).join(' · ')
  const running = card.status === 'running'
  return (
    <button
      type="button"
      className="sr-card"
      data-made={(card.made && !running) || undefined}
      data-running={running || undefined}
      data-status={card.status ?? undefined}
      aria-label={cardLabel(card)}
      title={`${entry.row.name}\n${entry.row.cadence}${entry.detail ? `\n${entry.detail}` : ''}`}
      onClick={() => onOpen(entry.open)}
    >
      <span className="sr-card__head">
        <EntryIcon entry={entry} />
        <span className="sr-card__title">{entry.row.name}</span>
      </span>
      {line && <span className="sr-card__line">{line}</span>}
      {/* A folded card's span is too wide for a chip in a narrow column; it gets a line that can wrap. */}
      {card.count > 1 && <span className="sr-card__range">{cardTime(card)}</span>}
      <span className="sr-card__chips">
        {card.count > 1 ? <span className="sr-chip sr-chip--time">{card.count} runs</span> : <span className="sr-chip sr-chip--time">{cardTime(card)}</span>}
        {card.made && card.status && (card.count === 1 || card.failed === 0) && (
          <span className="sr-chip" data-status={card.status}>
            <span className="sched-status__dot" data-status={card.status} aria-hidden />
            {STATUS_LABEL[card.status]}
          </span>
        )}
        {card.made && card.count > 1 && card.failed > 0 && (
          <span className="sr-chip" data-status="failed">
            <span className="sched-status__dot" data-status="failed" aria-hidden />
            {card.failed} failed
          </span>
        )}
        {!card.made && entry.nextOnly && (
          <span className="sr-chip" title={`${entry.row.cadence}. Only the next run is shown: the ones after it are set when each run ends.`}>
            Repeats
          </span>
        )}
      </span>
    </button>
  )
}

/** The red line at the time now, between what ran and what is to come. */
function NowLine({ now }: { now: number }): JSX.Element {
  return (
    <div className="sr-now" role="separator" aria-label={`Now, ${clock(now)}`}>
      <span className="sr-now__time">{clock(now)}</span>
    </div>
  )
}

function DayCells({ day, column, now, onOpen }: { day: BoardDay; column: number; now: number; onOpen: (target: OpenTarget) => void }): JSX.Element {
  const date = new Date(day.start)
  const nowBand = day.today ? bandOf(now) : -1
  const headId = `sr-day-${day.start}`
  return (
    <div className="sr-day" role="group" aria-labelledby={headId} data-today={day.today || undefined} data-past={day.past || undefined}>
      <div id={headId} className="sr-day__head" style={{ gridColumn: column, gridRow: 1 }} aria-label={day.today ? `Today, ${dayName(day.start)}` : dayName(day.start)}>
        <span className="sr-day__weekday">{date.toLocaleDateString([], { weekday: 'short' })}</span>
        <span className="sr-day__date">{date.getDate()}</span>
        {day.today && <span className="sr-day__today">Today</span>}
      </div>
      {day.bands.map((cards, band) => {
        // Today, the line goes in the band that holds the time now: runs made sit above it, runs to come below.
        const before = band === nowBand ? cards.filter((c) => c.made) : cards
        const after = band === nowBand ? cards.filter((c) => !c.made) : []
        return (
          <div key={band} className="sr-cell" style={{ gridColumn: column, gridRow: band + 2 }} data-last={band === BANDS.length - 1 || undefined}>
            {before.map((card) => (
              <RunCard key={card.key} card={card} onOpen={onOpen} />
            ))}
            {band === nowBand && <NowLine now={now} />}
            {after.map((card) => (
              <RunCard key={card.key} card={card} onOpen={onOpen} />
            ))}
          </div>
        )
      })}
    </div>
  )
}

function SideItem({ entry, note, onOpen }: { entry: ScheduleEntry; note: string; onOpen: (target: OpenTarget) => void }): JSX.Element {
  return (
    <button type="button" className="sr-side__item" title={`${entry.row.name}\n${entry.row.cadence}`} onClick={() => onOpen(entry.open)}>
      <span className="sr-card__head">
        <EntryIcon entry={entry} />
        <span className="sr-card__title">{entry.row.name}</span>
      </span>
      <span className="sr-card__line">{entry.source}</span>
      <span className="sr-side__note">{note}</span>
    </button>
  )
}

export function ScheduledRuns({
  tasks,
  workers,
  now,
  onOpenAutomation
}: {
  tasks: ScheduledTask[]
  /** Empty shows automations only, as the Automations view does. */
  workers: Worker[]
  now: number
  onOpenAutomation: (taskId: string) => void
}): JSX.Element {
  const board = useMemo(() => buildBoard(toEntries(tasks, workers, now), now), [tasks, workers, now])
  const onOpen = useOpen(onOpenAutomation)
  const range = `${new Date(board.from).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })} – ${new Date(board.to - 1).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}`
  const style = { '--sr-days': board.days.length } as CSSProperties

  return (
    <section className="card sr-board" aria-label="Scheduled runs this week">
      <header className="sr-board__head">
        <div>
          <h2 className="sr-board__title">This week</h2>
          <p className="sr-board__sub">{range} · yesterday’s results, then every run due in the next seven days</p>
        </div>
        <span className="sr-board__count">{board.upcoming === 0 ? 'No runs ahead' : `${board.upcoming} ${board.upcoming === 1 ? 'run' : 'runs'} ahead`}</span>
      </header>

      <div className="sr-board__scroll" tabIndex={0} role="region" aria-label="Week board, scrolls sideways">
        <div className="sr-grid" style={style} data-side-empty={(board.toSchedule.length === 0 && board.later.length === 0) || undefined}>
          <div className="sr-gutter sr-gutter--head" style={{ gridColumn: 1, gridRow: 1 }} aria-hidden />
          {BANDS.map((hour, band) => (
            <div key={hour} className="sr-gutter" style={{ gridColumn: 1, gridRow: band + 2 }} data-last={band === BANDS.length - 1 || undefined} aria-hidden>
              {bandLabel(hour)}
            </div>
          ))}

          <div className="sr-side__head" style={{ gridColumn: 2, gridRow: 1 }}>
            To schedule <span className="sr-side__count">{board.toSchedule.length}</span>
          </div>
          <div className="sr-side" style={{ gridColumn: 2, gridRow: `2 / span ${BANDS.length}` }} role="list" aria-label="To schedule">
            {board.toSchedule.length === 0 && <p className="sr-side__empty">Nothing paused or waiting.</p>}
            {board.toSchedule.map((entry) => (
              <div key={entry.row.key} role="listitem">
                <SideItem entry={entry} note={entry.row.nextNote ?? 'Not scheduled'} onOpen={onOpen} />
              </div>
            ))}
            {board.later.length > 0 && (
              <>
                <div className="sr-side__sub">After this week</div>
                {board.later.map(({ entry, at }) => (
                  <div key={entry.row.key} role="listitem">
                    <SideItem entry={entry} note={formatWhen(at, now)} onOpen={onOpen} />
                  </div>
                ))}
              </>
            )}
          </div>

          {board.days.map((day, i) => (
            <DayCells key={day.start} day={day} column={i + 3} now={now} onOpen={onOpen} />
          ))}
        </div>
      </div>
    </section>
  )
}
