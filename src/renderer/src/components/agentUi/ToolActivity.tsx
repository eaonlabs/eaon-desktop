import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type JSX, type KeyboardEvent } from 'react'
import { ArrowRight, Wrench } from 'lucide-react'
import { revealChat, useApp } from '../../state/store'
import { DAYS, MAX_TOOLS, dotLevel, shortCount, toolActivity, type ToolActivityLatest, type ToolActivityRow } from './toolActivityCounts'
import '../../styles/agentUi/toolActivity.css'

/**
 * Settings → Usage's Tool activity card: what the agents in Chat and Code
 * did with their tools over the last two weeks. On the left, the calls made
 * today and in all; on the right, a field of dots, a row per tool and a
 * column per day, today at the right. A dot is lit in its tool's colour, the
 * brighter the busier that tool was that day, each tool measured against its
 * own busiest day so a quiet tool still reads next to a busy one.
 *
 * Pointing at a dot, or walking the field with the arrow keys, says what it
 * holds and fades everything that isn't on its day or its tool. Clicking a
 * dot keeps it picked, and Open then goes to the latest chat behind it;
 * with nothing picked, Open goes to the latest chat of the busiest tool.
 */

/** One step of the dots' entrance wave, and how long each dot takes to land. */
const WAVE_STEP = 16
const WAVE_DOT = 320

/** The oldest days fade toward the left edge, so the eye starts at today. */
const FADE = [0.3, 0.5, 0.7, 0.86]
const fadeOf = (day: number): number => FADE[day] ?? 1

const plural = (n: number, word: string): string => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`
const longDay = (start: number): string => new Date(start).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
const callsText = (n: number): string => (n === 0 ? 'No calls' : plural(n, 'call'))
/** Six tool colours in rank order; "Other" is always the neutral one. */
const colorOf = (row: ToolActivityRow, index: number): string => (row.other ? 'var(--ta-other)' : `var(--ta-${index + 1})`)

/** A point on the field: a tool's row, and a day, or no day when only the row is meant (the legend). */
interface Spot {
  row: number
  day: number | null
}

/** Today's start moves on at midnight, so a page left open overnight shows the new day. */
function useToday(): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const next = new Date(now)
    next.setHours(24, 0, 1, 0)
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(1000, next.getTime() - Date.now()))
    return () => window.clearTimeout(timer)
  }, [now])
  return now
}

export function ToolActivity(): JSX.Element {
  const chats = useApp((s) => s.chats)
  const now = useToday()
  const data = useMemo(() => toolActivity(chats, now), [chats, now])
  const { rows, days } = data
  const id = useId()
  const openButton = useRef<HTMLButtonElement>(null)

  // What the pointer is over, and what was clicked or reached by keyboard.
  // The pointer wins while it is on the field; the pick stays when it leaves.
  const [hover, setHover] = useState<Spot | null>(null)
  const [pick, setPick] = useState<{ row: number; day: number } | null>(null)
  // The rows can change under a pick (a tool overtakes another), so a spot past the last row is no spot.
  const valid = <T extends Spot>(spot: T | null): T | null => (spot && spot.row < rows.length ? spot : null)
  const picked = valid(pick)
  const shown = valid(hover) ?? picked

  // The dots come in as a diagonal wave the first time the field shows, and
  // only then; with reduced motion the stylesheet drops the wave.
  const hasField = data.total > 0
  const [wave, setWave] = useState(true)
  useEffect(() => {
    if (!hasField || !wave) return
    // Long enough for the farthest dot on the tallest field (every tool row and "Other").
    const timer = window.setTimeout(() => setWave(false), (MAX_TOOLS + 1 + DAYS) * WAVE_STEP + WAVE_DOT)
    return () => window.clearTimeout(timer)
  }, [hasField, wave])

  // Open's destination: the picked dot's latest chat, else that tool's latest, else the busiest tool's.
  const target: ToolActivityLatest | null = picked ? (rows[picked.row].latest[picked.day] ?? rows[picked.row].last) : (rows[0]?.last ?? null)
  const targetChat = target ? chats.find((c) => c.id === target.chatId) : undefined

  /**
   * A step from the pick, kept inside the field. With nothing picked yet an
   * arrow lands on today in the busiest tool's row; Home and End (`jump`)
   * go straight to their end of that row.
   */
  const move = (event: KeyboardEvent, step: (at: { row: number; day: number }) => { row: number; day: number }, jump = false): void => {
    event.preventDefault()
    setHover(null)
    setPick((current) => {
      const at = valid(current)
      const start = { row: 0, day: DAYS - 1 }
      const next = at ? step(at) : jump ? step(start) : start
      return { row: Math.max(0, Math.min(rows.length - 1, next.row)), day: Math.max(0, Math.min(DAYS - 1, next.day)) }
    })
  }
  const onKey = (event: KeyboardEvent<HTMLDivElement>): void => {
    switch (event.key) {
      case 'ArrowRight':
        return move(event, (at) => ({ ...at, day: at.day + 1 }))
      case 'ArrowLeft':
        return move(event, (at) => ({ ...at, day: at.day - 1 }))
      case 'ArrowDown':
        return move(event, (at) => ({ ...at, row: at.row + 1 }))
      case 'ArrowUp':
        return move(event, (at) => ({ ...at, row: at.row - 1 }))
      case 'Home':
        return move(event, (at) => ({ ...at, day: 0 }), true)
      case 'End':
        return move(event, (at) => ({ ...at, day: DAYS - 1 }), true)
      case 'Enter': {
        const chat = picked ? rows[picked.row].latest[picked.day] : null
        if (!chat) return
        event.preventDefault()
        revealChat(chat.chatId)
        return
      }
      case 'Escape':
        // Only a pick is let go here; with none, Escape goes on to whatever closes the page.
        if (!picked) return
        event.preventDefault()
        event.stopPropagation()
        setPick(null)
        return
    }
  }

  return (
    <section className="tool-activity" aria-labelledby={`${id}-title`}>
      <header className="tool-activity__head">
        <span className="tool-activity__icon" aria-hidden="true">
          <Wrench size={13} strokeWidth={2} />
        </span>
        <div className="tool-activity__titles">
          <span className="tool-activity__title" id={`${id}-title`}>
            Tool activity
          </span>
          <span className="tool-activity__sub">Chat and Code, last {DAYS} days</span>
        </div>
        {targetChat && (
          <button
            ref={openButton}
            type="button"
            className="btn btn--ghost tool-activity__open"
            title={`Open “${targetChat.title}”`}
            aria-label={`Open the chat “${targetChat.title}”`}
            onClick={() => revealChat(targetChat.id)}
          >
            Open <ArrowRight size={12} strokeWidth={2} />
          </button>
        )}
      </header>

      {!hasField ? (
        <p className="tool-activity__empty">No tool calls in the last {DAYS} days. When an agent reads files or runs commands in a chat, its days fill in here.</p>
      ) : (
        <div className="tool-activity__body">
          <div className="tool-activity__summary">
            <span className="tool-activity__today">Today · {data.today.toLocaleString()}</span>
            <div className="tool-activity__total">
              {shortCount(data.total)} <span>{data.total === 1 ? 'call' : 'calls'}</span>
            </div>
            <div className="tool-activity__meta">
              {DAYS} days · {plural(data.tools, 'tool')}
            </div>
          </div>

          <div className="tool-activity__plot">
            {/* Each row's tool beside it, with its two weeks' calls. Pointing at one picks out its row. */}
            <ul className="tool-activity__legend" aria-hidden="true" onPointerLeave={() => setHover(null)}>
              {rows.map((row, r) => (
                <li
                  key={row.key}
                  data-dim={(shown && shown.row !== r) || undefined}
                  style={{ '--tool': colorOf(row, r) } as CSSProperties}
                  onPointerEnter={() => setHover({ row: r, day: null })}
                >
                  <span className="tool-activity__swatch" />
                  <span className="tool-activity__name">{row.label}</span>
                  <span className="tool-activity__count">{shortCount(row.total)}</span>
                </li>
              ))}
            </ul>
            <div
              role="grid"
              tabIndex={0}
              className="tool-activity__field"
              aria-label="Tool calls by day, a row per tool, today last. Arrow keys move between days and tools."
              aria-activedescendant={picked ? `${id}-${picked.row}-${picked.day}` : undefined}
              data-wave={wave || undefined}
              onKeyDown={onKey}
              onPointerLeave={() => setHover(null)}
              onBlur={(event) => {
                // Moving on to Open keeps the pick, so Open still goes to that dot's chat.
                if (event.relatedTarget !== openButton.current) setPick(null)
              }}
            >
              {rows.map((row, r) => (
                <div key={row.key} role="row" className="tool-activity__row" style={{ '--tool': colorOf(row, r) } as CSSProperties}>
                  <span role="rowheader" className="tool-activity__sr">
                    {row.label}, {plural(row.total, 'call')} in {DAYS} days
                  </span>
                  {row.counts.map((count, d) => {
                    const lit = !shown || shown.row === r || shown.day === d
                    const here = shown !== null && shown.row === r && shown.day === d
                    const isPick = picked !== null && picked.row === r && picked.day === d
                    return (
                      <span
                        key={days[d]}
                        id={`${id}-${r}-${d}`}
                        role="gridcell"
                        aria-selected={isPick}
                        aria-label={`${row.label}, ${longDay(days[d])}: ${callsText(count)}`}
                        className="tool-activity__cell"
                        data-dim={!lit || undefined}
                        data-here={here || undefined}
                        onPointerEnter={() => setHover({ row: r, day: d })}
                        onClick={() => setPick(isPick ? null : { row: r, day: d })}
                      >
                        <span
                          className="tool-activity__dot"
                          data-used={count > 0 || undefined}
                          data-peak={(count > 0 && count === row.peak) || undefined}
                          style={{ '--level': dotLevel(count, row.peak), '--fade': fadeOf(d), '--wave': r + d } as CSSProperties}
                        />
                        {here && (
                          <span
                            className="tool-activity__tip"
                            // Under the dot on the top rows, where above it would cover the card's header.
                            data-below={r < 2 || undefined}
                            data-edge={d < 3 ? 'start' : d > DAYS - 4 ? 'end' : undefined}
                            aria-hidden="true"
                          >
                            <strong>{row.label}</strong>
                            <span>
                              {longDay(days[d])} · {callsText(count)}
                            </span>
                          </span>
                        )}
                      </span>
                    )
                  })}
                </div>
              ))}
            </div>
            {/* Every other day, counted back from today so today always has its date. */}
            <div className="tool-activity__days" aria-hidden="true">
              {days.map((start, d) => (
                <span key={start} data-today={d === DAYS - 1 || undefined} data-on={shown?.day === d || undefined}>
                  {(DAYS - 1 - d) % 2 === 0 || shown?.day === d ? new Date(start).getDate() : ''}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
