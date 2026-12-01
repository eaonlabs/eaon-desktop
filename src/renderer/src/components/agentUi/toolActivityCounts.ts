import type { Chat } from '@shared/types'
import { stepKind, type StepKind } from '../chat/workLog'

/**
 * The counting behind the Tool activity card in Settings → Usage: how many
 * tool calls the agents made in Chat and Code, per tool and per local
 * calendar day, over the last two weeks. Kept free of React so the test
 * harness can run it.
 *
 * Calls are grouped the way Chat's work log groups them (chat/workLog.ts's
 * `stepKind`), so `read_file` and Claude's `Read` are one row, "Read files",
 * and every command, whichever engine ran it, is "Ran commands". A tool that
 * table doesn't name gets a row of its own, under its own name.
 *
 * Not named toolActivity.ts: on a case-insensitive disk (macOS's default)
 * `./toolActivity` would find the card, ToolActivity.tsx, instead.
 */

export const DAYS = 14
/** Rows drawn one per tool; past this many, the quietest are summed into "Other". */
export const MAX_TOOLS = 6

/** Where to go for a dot: the latest chat that made that call, and when. */
export interface ToolActivityLatest {
  chatId: string
  at: number
}

export interface ToolActivityRow {
  /** `kind:<StepKind>` for the work log's kinds, `tool:<name>` for the rest, `other` for the sum. */
  key: string
  label: string
  /** Calls per day, oldest first; the last one is today. */
  counts: number[]
  total: number
  /** The row's busiest day, so each tool is shaded against itself and a quiet one still reads. */
  peak: number
  /** The latest chat to make the call, per day (null where there was none). */
  latest: (ToolActivityLatest | null)[]
  /** The latest chat over the whole two weeks. */
  last: ToolActivityLatest | null
  other: boolean
}

export interface ToolActivityData {
  /** The start of each day (local midnight), oldest first. */
  days: number[]
  rows: ToolActivityRow[]
  /** Every call in the two weeks. */
  total: number
  /** Calls today. */
  today: number
  /** How many tools were used, before the quietest were folded into "Other". */
  tools: number
}

/** The work log's kinds as row names: its line's wording ("Ran 2 commands") without the count. */
const KIND_LABEL: Record<Exclude<StepKind, 'other'>, string> = {
  read: 'Read files',
  list: 'Listed folders',
  search: 'Searched the code',
  web: 'Searched the web',
  page: 'Read web pages',
  edit: 'Changed files',
  command: 'Ran commands',
  skill: 'Used skills',
  browser: 'Used the browser',
  computer: 'Used the computer',
  agent: 'Ran agents'
}

/** An MCP server's tool goes by the tool's own name ("mcp__eaon__chats" → "chats"), as Claude's engine already names it. */
const shortName = (name: string): string => (name.startsWith('mcp__') ? name.split('__').slice(2).join('__') || name : name)

/** A tool name as words: "message_worker" → "Message worker". */
export function humanToolName(name: string): string {
  const words = shortName(name)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[_\-\s]+/)
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : name
}

/** The row a call is counted in, and what the row is called. */
export function toolRowOf(name: string): { key: string; label: string } {
  const kind = stepKind(name)
  if (kind !== 'other') return { key: `kind:${kind}`, label: KIND_LABEL[kind] }
  const short = shortName(name)
  return { key: `tool:${short}`, label: humanToolName(short) }
}

/** Local midnight at the start of the day `offset` days from the one `at` falls in. setDate keeps a DST day 23 or 25 hours long. */
function dayStart(at: number, offset = 0): number {
  const date = new Date(at)
  date.setHours(0, 0, 0, 0)
  date.setDate(date.getDate() + offset)
  return date.getTime()
}

/** The local days the card covers: today and the thirteen before it. */
export function windowDays(now: number): number[] {
  return Array.from({ length: DAYS }, (_, i) => dayStart(now, i - (DAYS - 1)))
}

interface Cell {
  label: string
  counts: number[]
  latest: (ToolActivityLatest | null)[]
}

/**
 * One chat's calls in the window, by row. Remembered against the chat object
 * and the window: the store replaces a chat's object only when the chat
 * changes, so while a reply streams in, only that chat is counted again.
 */
const perChat = new WeakMap<Chat, { from: number; cells: Map<string, Cell> }>()

function countChat(chat: Chat, days: number[]): Map<string, Cell> {
  const from = days[0]
  const cached = perChat.get(chat)
  if (cached && cached.from === from) return cached.cells
  const until = dayStart(days[DAYS - 1], 1)
  const cells = new Map<string, Cell>()
  // Messages are kept in the order they were written, so the walk from the
  // newest stops at the first one older than the window.
  for (let m = chat.messages.length - 1; m >= 0; m--) {
    const message = chat.messages[m]
    const at = message.createdAt
    if (!Number.isFinite(at)) continue
    if (at < from) break
    // A clock that jumped ahead wrote a message "tomorrow": it is no day on the card.
    if (at >= until) continue
    let day = DAYS - 1
    while (day > 0 && at < days[day]) day--
    for (const part of message.parts) {
      // A refused call never ran; one still running, or one that failed, was still made.
      if (part.type !== 'tool' || part.status === 'denied') continue
      const { key, label } = toolRowOf(part.name)
      let cell = cells.get(key)
      if (!cell) {
        cell = { label, counts: new Array<number>(DAYS).fill(0), latest: new Array<ToolActivityLatest | null>(DAYS).fill(null) }
        cells.set(key, cell)
      }
      cell.counts[day]++
      const seen = cell.latest[day]
      if (!seen || at > seen.at) cell.latest[day] = { chatId: chat.id, at }
    }
  }
  perChat.set(chat, { from, cells })
  return cells
}

const later = (a: ToolActivityLatest | null, b: ToolActivityLatest | null): ToolActivityLatest | null => (!a ? b : !b ? a : b.at > a.at ? b : a)

function rowOf(key: string, label: string, counts: number[], latest: (ToolActivityLatest | null)[], other = false): ToolActivityRow {
  return {
    key,
    label,
    counts,
    total: counts.reduce((sum, n) => sum + n, 0),
    peak: Math.max(0, ...counts),
    latest,
    last: latest.reduce<ToolActivityLatest | null>(later, null),
    other
  }
}

/**
 * Every chat's tool calls over the last 14 days, a row per tool, busiest
 * first; past six tools, the rest are summed as "Other".
 *
 * Archived chats count: archiving tidies the sidebar, and the work in them
 * was still done, so leaving them out would make the history change when
 * someone cleans up. Temporary chats don't: they are never kept, so they
 * would be counted only for as long as one stays open. Workers' threads
 * aren't in the store (they load when one is opened) and aren't counted.
 */
export function toolActivity(chats: readonly Chat[], now: number = Date.now()): ToolActivityData {
  const days = windowDays(now)
  const merged = new Map<string, Cell>()
  for (const chat of chats) {
    if (chat.temporary) continue
    for (const [key, cell] of countChat(chat, days)) {
      const into = merged.get(key)
      if (!into) {
        merged.set(key, { label: cell.label, counts: [...cell.counts], latest: [...cell.latest] })
        continue
      }
      for (let d = 0; d < DAYS; d++) {
        into.counts[d] += cell.counts[d]
        into.latest[d] = later(into.latest[d], cell.latest[d])
      }
    }
  }

  // Busiest first; a tie goes by name so the order doesn't shuffle between renders.
  const all = [...merged].map(([key, cell]) => rowOf(key, cell.label, cell.counts, cell.latest)).sort((a, b) => b.total - a.total || a.label.localeCompare(b.label))
  let rows = all
  if (all.length > MAX_TOOLS) {
    const rest = all.slice(MAX_TOOLS)
    const counts = Array.from({ length: DAYS }, (_, d) => rest.reduce((sum, row) => sum + row.counts[d], 0))
    const latest = Array.from({ length: DAYS }, (_, d) => rest.reduce<ToolActivityLatest | null>((best, row) => later(best, row.latest[d]), null))
    rows = [...all.slice(0, MAX_TOOLS), rowOf('other', 'Other', counts, latest, true)]
  }
  const total = all.reduce((sum, row) => sum + row.total, 0)
  const today = all.reduce((sum, row) => sum + row.counts[DAYS - 1], 0)
  return { days, rows, total, today, tools: all.length }
}

/**
 * How lit a dot is, 0 for a day the tool wasn't used and from 0.32 up to 1 on
 * its own busiest day. The curve lifts the quiet days, so a day with a few
 * calls next to one with hundreds still reads as used rather than as nothing.
 */
export function dotLevel(count: number, peak: number): number {
  if (count <= 0 || peak <= 0) return 0
  return 0.32 + 0.68 * Math.min(1, count / peak) ** 0.6
}

/** A count as the card's big number: "1,782", then "12.3k", "128k", "1.29M". */
export function shortCount(n: number): string {
  const value = Math.max(0, Math.round(n))
  if (value < 10_000) return value.toLocaleString()
  // Three figures at most, without a trailing ".0".
  const short = (x: number): string => String(Number(x.toPrecision(3)))
  if (value < 999_500) return `${short(value / 1000)}k`
  if (value < 999_500_000) return `${short(value / 1e6)}M`
  return `${short(value / 1e9)}B`
}
