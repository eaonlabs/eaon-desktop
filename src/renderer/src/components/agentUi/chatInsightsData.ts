import type { Chat, ChatMessage, ChatToolPart, TokenUsage } from '@shared/types'
import { allTokens, inputTokens } from '@shared/chatUsage'
import { contextUse, type ContextParts } from '../../state/contextUse'

/**
 * The numbers behind the "This chat" panel (ChatInsights.tsx), kept free of
 * React and the store so tests can run them. Everything here is read from
 * what the chat already recorded: each reply's tokens, model, times and tool
 * calls. Nothing is invented: a reply that recorded no tokens has no bar, and
 * a step with no known price has no dollar figure.
 */

/* ---------------------------------------------------------------- turns */

/** One tool, by name, as a reply used it: how many calls, and how many of them failed or were refused. */
export interface ToolTally {
  name: string
  count: number
  failed: number
}

/** One assistant reply, read for the panel. */
export interface InsightTurn {
  /** The reply's message id. */
  id: string
  /** Which reply this is, counting from 1. */
  number: number
  /** The user message it answered, whose row the conversation scrolls to. */
  askedId: string | null
  /** The user message after it, if any: editing that one is how the chat goes back to here. */
  nextAskId: string | null
  /** What it was asked, in one short line. */
  prompt: string
  /** The model id it recorded; '' for a reply from before models were recorded. */
  model: string
  usage: TokenUsage | null
  /** Every token it used, in, out and cached. 0 when it recorded none. */
  tokens: number
  /** Input tokens, cached or not. */
  input: number
  output: number
  /** How full the context was after it, as the provider counted its last request; null when not known. */
  context: number | null
  /** How long it took, start to finish; null while it runs or on an older chat. */
  ms: number | null
  finishedAt: number | null
  tools: ToolTally[]
  toolParts: ChatToolPart[]
  /** Its file changes were undone (chatCheckpoints). */
  undone: boolean
  /** It is being written right now. */
  running: boolean
}

/** Longest prompt line kept for a step's name. */
const PROMPT_CHARS = 64

function firstLine(message: ChatMessage | undefined): string {
  if (!message) return ''
  const text = message.parts
    .filter((part) => part.type === 'text')
    .map((part) => (part as { text: string }).text)
    .join(' ')
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > PROMPT_CHARS ? `${line.slice(0, PROMPT_CHARS - 1).trimEnd()}…` : line
}

/**
 * How full the context was after a reply. The provider's own count of the
 * reply's last request when it kept one; a reply that called no tool made a
 * single request, so its whole usage is that request. Otherwise unknown. The
 * same rule the context meter applies to the latest reply (state/contextUse.ts),
 * here for every reply.
 */
export function contextAfter(message: Pick<ChatMessage, 'usage' | 'parts'>): number | null {
  const usage = message.usage
  if (!usage) return null
  if (usage.context) return usage.context
  if (message.parts.some((part) => part.type === 'tool')) return null
  return allTokens(usage) || null
}

function tally(parts: ChatToolPart[]): ToolTally[] {
  const byName = new Map<string, ToolTally>()
  for (const part of parts) {
    const row = byName.get(part.name) ?? { name: part.name, count: 0, failed: 0 }
    row.count++
    if (part.status === 'error' || part.status === 'denied') row.failed++
    byName.set(part.name, row)
  }
  // Most used first; a tie keeps the order the reply first called them in.
  return [...byName.values()].sort((a, b) => b.count - a.count)
}

/** The chat's replies, oldest first. System messages are skipped; `runningId` is the reply being written, if any. */
export function chatTurns(messages: readonly ChatMessage[], runningId: string | null = null): InsightTurn[] {
  const turns: InsightTurn[] = []
  let asked: ChatMessage | undefined
  messages.forEach((message, at) => {
    if (message.role === 'user') {
      asked = message
      return
    }
    if (message.role !== 'assistant') return
    let next: string | null = null
    for (let i = at + 1; i < messages.length; i++) {
      if (messages[i].role === 'user') {
        next = messages[i].id
        break
      }
    }
    const toolParts = message.parts.filter((part): part is ChatToolPart => part.type === 'tool')
    const usage = message.usage && allTokens(message.usage) > 0 ? message.usage : null
    const running = message.id === runningId
    const finished = !running && typeof message.finishedAt === 'number'
    turns.push({
      id: message.id,
      number: turns.length + 1,
      askedId: asked?.id ?? null,
      nextAskId: next,
      prompt: firstLine(asked),
      model: message.model ?? '',
      usage,
      tokens: usage ? allTokens(usage) : 0,
      input: usage ? inputTokens(usage) : 0,
      output: usage?.output ?? 0,
      context: contextAfter(message),
      ms: finished ? Math.max(0, message.finishedAt! - message.createdAt) : null,
      finishedAt: finished ? message.finishedAt! : null,
      tools: tally(toolParts),
      toolParts,
      undone: message.undone === true,
      running
    })
  })
  return turns
}

/** A step's name: what it was asked, or its number when the question had no text (a picture, a heartbeat). */
export const turnName = (turn: InsightTurn): string => turn.prompt || `Reply ${turn.number}`

/** The models the replies ran on, in the order they first appear; the palette colours them in this order. */
export function modelsIn(turns: readonly InsightTurn[]): string[] {
  const seen: string[] = []
  for (const turn of turns) if (turn.usage && !seen.includes(turn.model)) seen.push(turn.model)
  return seen
}

/** How many colours the categorical palette has (chatInsights.css, --ci-cat-0 to 5); more models reuse them. */
export const PALETTE_SIZE = 6

/* ---------------------------------------------------------------- the context window */

export type WindowPart = keyof ContextParts

/**
 * The window's parts in the order a request lays them out: the system prompt
 * and tools first, then what the chat has said. The same split, and the same
 * names, as the context meter's breakdown (chat/ContextMeter.tsx).
 */
export const WINDOW_PARTS: readonly { key: WindowPart; label: string }[] = [
  { key: 'system', label: 'System prompt and tools' },
  { key: 'tools', label: 'Tool calls' },
  { key: 'files', label: 'Pictures' },
  { key: 'summary', label: 'Summary' },
  { key: 'messages', label: 'Messages' }
]

export interface WindowFill {
  /** Tokens in the context now. */
  used: number
  /** `used` is the provider's own count of the latest request; otherwise the whole thing is estimated. */
  counted: boolean
  /** Always an estimate, fitted to `used` (state/contextUse.ts). */
  parts: ContextParts
  /** The model's context window, when it says. */
  window: number | null
  /** Used over the window, 0 and up (past 1 when the chat outgrew it); null without a window. */
  share: number | null
  /** Room left in the window; null without one. */
  left: number | null
  over: boolean
}

/**
 * How full the model's context is, and with what. Null before any reply has
 * recorded its tokens: until then there is nothing measured to show, only a
 * guess about a conversation that has not started.
 */
export function windowFill(chat: Chat, window: number | null | undefined): WindowFill | null {
  if (!chat.messages.some((m) => m.role === 'assistant' && m.usage && allTokens(m.usage) > 0)) return null
  const use = contextUse(chat)
  const size = window && window > 0 ? window : null
  return {
    used: use.total,
    counted: use.counted,
    parts: use.parts,
    window: size,
    share: size ? use.total / size : null,
    left: size ? Math.max(0, size - use.total) : null,
    over: size ? use.total > size : false
  }
}

/**
 * Splits `total` whole units across `weights` in proportion, so the parts add
 * up to exactly `total` (largest remainder). Every weight above zero gets at
 * least one unit while the biggest share can spare it, so even a small part
 * has a cell to light when its legend row is hovered.
 */
export function apportion(weights: readonly number[], total: number): number[] {
  const sum = weights.reduce((a, b) => a + Math.max(0, b), 0)
  const units = Math.max(0, Math.round(total))
  if (sum <= 0 || units === 0) return weights.map(() => 0)
  const exact = weights.map((w) => (Math.max(0, w) / sum) * units)
  const out = exact.map(Math.floor)
  let left = units - out.reduce((a, b) => a + b, 0)
  const byRemainder = exact.map((e, i) => ({ i, r: e - Math.floor(e) })).sort((a, b) => b.r - a.r || a.i - b.i)
  for (const { i } of byRemainder) {
    if (left <= 0) break
    out[i]++
    left--
  }
  weights.forEach((w, i) => {
    if (w <= 0 || out[i] > 0) return
    const biggest = out.indexOf(Math.max(...out))
    if (out[biggest] > 1) {
      out[biggest]--
      out[i]++
    }
  })
  return out
}

/**
 * The window as `count` cells, each a slice of it, filled in request order
 * with the part that slice holds and 'free' after. A chat that has outgrown
 * its window fills every cell; without a known window every cell is what was
 * used, split by part.
 */
export function windowCells(fill: WindowFill, count: number): (WindowPart | 'free')[] {
  const whole = Math.max(fill.window ?? fill.used, fill.used)
  if (whole <= 0 || count <= 0) return Array.from({ length: Math.max(0, count) }, () => 'free' as const)
  const filled = fill.used > 0 ? Math.max(1, Math.min(count, Math.round((fill.used / whole) * count))) : 0
  const shares = apportion(
    WINDOW_PARTS.map((p) => fill.parts[p.key]),
    filled
  )
  const cells: (WindowPart | 'free')[] = []
  WINDOW_PARTS.forEach((p, i) => {
    for (let n = 0; n < shares[i]; n++) cells.push(p.key)
  })
  while (cells.length < count) cells.push('free')
  return cells
}

/* ---------------------------------------------------------------- context per reply */

export interface BudgetBar {
  id: string
  number: number
  model: string
  /** How full the context was after this reply; null when it wasn't reported. */
  value: number | null
  over: boolean
}

export interface ContextBudget {
  bars: BudgetBar[]
  /** Mean of the reported values; null when none was. */
  average: number | null
  /** The dashed line: where older messages get summarized, or the window itself. Null without a window. */
  limit: number | null
  limitKind: 'summarize' | 'window' | null
  /** Replies at or past the line. */
  over: number
  /** The chart's top, in tokens. */
  top: number
}

/**
 * Each reply's bar is how full the context was after it, against a line that
 * is a real limit for that number. A reply's *spent* tokens add up every
 * request in it (a tool-heavy reply resends the conversation each round),
 * so they pass the window routinely and a line there would mean nothing.
 * How full the request got is what the window bounds. The line is where
 * Eaon summarizes older messages when that is on (settings.context.compactAt,
 * the point the context meter warns at), since a chat never gets far past
 * it; with summarizing off it is the window itself.
 */
export function contextBudget(turns: readonly InsightTurn[], window: number | null | undefined, compactAt: number | null): ContextBudget {
  const size = window && window > 0 ? window : null
  const limit = size ? (compactAt && compactAt > 0 && compactAt < 1 ? size * compactAt : size) : null
  const limitKind = size ? (limit === size ? 'window' : 'summarize') : null
  const bars = turns
    .filter((turn) => turn.usage)
    .map((turn): BudgetBar => ({ id: turn.id, number: turn.number, model: turn.model, value: turn.context, over: limit !== null && turn.context !== null && turn.context >= limit }))
  const known = bars.map((b) => b.value).filter((v): v is number => v !== null)
  const peak = known.length ? Math.max(...known) : 0
  return {
    bars,
    average: known.length ? known.reduce((a, b) => a + b, 0) / known.length : null,
    limit,
    limitKind,
    over: bars.filter((b) => b.over).length,
    top: Math.max(size ?? 0, peak * 1.1, 1)
  }
}

/* ---------------------------------------------------------------- the run's cost */

export type WaterfallMode = 'cost' | 'tokens'

export interface WaterfallStep {
  turn: InsightTurn
  /** At published rates; null when no price is known for its model (or it hasn't been priced yet). */
  cost: number | null
  /** What the bar measures in this mode. */
  amount: number
  /** Where its bar starts: the sum of the steps before it. */
  start: number
}

export interface Waterfall {
  steps: WaterfallStep[]
  /** The sum of the amounts: the axis's end. */
  total: number
  /** The step with the biggest amount, for its TOP tag; null when every amount is 0. */
  top: string | null
}

/**
 * One step per reply that recorded its tokens. Each bar starts where the one
 * before it ended, so the last one ends at the chat's total. In cost mode a
 * reply with no known price adds nothing to the axis and shows no figure.
 */
export function waterfall(turns: readonly InsightTurn[], costs: Readonly<Record<string, number | null>>, mode: WaterfallMode): Waterfall {
  let run = 0
  let top: WaterfallStep | null = null
  const steps = turns
    .filter((turn) => turn.usage)
    .map((turn): WaterfallStep => {
      const cost = costs[turn.id] ?? null
      const amount = mode === 'cost' ? (cost ?? 0) : turn.tokens
      const step = { turn, cost, amount, start: run }
      run += amount
      if (amount > 0 && (!top || amount > top.amount)) top = step
      return step
    })
  return { steps, total: run, top: (top as WaterfallStep | null)?.turn.id ?? null }
}

export interface RunTotals {
  input: number
  output: number
  tokens: number
  /** Over the replies with a known price; null when none has one. */
  cost: number | null
  /** Replies that recorded tokens but have no known price. */
  unpriced: number
}

export function runTotals(turns: readonly InsightTurn[], costs: Readonly<Record<string, number | null>>): RunTotals {
  const totals: RunTotals = { input: 0, output: 0, tokens: 0, cost: null, unpriced: 0 }
  for (const turn of turns) {
    if (!turn.usage) continue
    totals.input += turn.input
    totals.output += turn.output
    totals.tokens += turn.tokens
    const cost = costs[turn.id]
    if (typeof cost === 'number') totals.cost = (totals.cost ?? 0) + cost
    else totals.unpriced++
  }
  return totals
}

/* ---------------------------------------------------------------- checkpoints */

export interface Checkpoint {
  turn: InsightTurn
  /** Files it changed; 0 in a chat that changes none. */
  files: number
}

/**
 * The points a chat can be taken back to. In a coding chat, the finished
 * replies that changed files (by their checkpoints, or their edit calls where
 * there are none); in any other chat, every finished reply.
 */
export function checkpoints(turns: readonly InsightTurn[], files: Readonly<Record<string, number>>, coding: boolean): Checkpoint[] {
  return turns
    .filter((turn) => !turn.running)
    .map((turn) => ({ turn, files: files[turn.id] ?? 0 }))
    .filter((point) => !coding || point.files > 0)
}

/* ---------------------------------------------------------------- formatting */

/** 30 000 ms → "0:30", 3 725 000 → "1:02:05". */
export function clock(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000))
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = seconds % 60
  const ss = String(s).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

/** How long a reply took, for reading: "<1s", "12s", then "1:05" as `clock` writes it. */
export function took(ms: number): string {
  if (ms < 1000) return '<1s'
  if (ms < 60_000) return `${Math.round(ms / 1000)}s`
  return clock(ms)
}

/** A dollar figure for a small amount: "$0.08", "$0.004" below a cent, "$12.40". A real cost is never shown as $0.00. */
export function dollars(amount: number): string {
  if (amount <= 0) return '$0.00'
  if (amount < 0.001) return '<$0.001'
  if (amount < 0.01) return `$${amount.toFixed(3)}`
  return `$${amount.toFixed(2)}`
}
