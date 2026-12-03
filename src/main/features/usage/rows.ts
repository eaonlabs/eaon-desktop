import {
  TOKN_TOOL,
  type Billing,
  type CliUsageTool,
  type UsageActivity,
  type UsageAgents,
  type UsageCounts,
  type UsageDay,
  type UsageCustomRange,
  type UsageModelRow,
  type UsageProjectRow,
  type UsageSource,
  type UsageSourceRow,
  type UsageSpan,
  type UsageTool,
  type UsageToolRow,
  type UsageTotals
} from '@shared/usage'
import type { AgentRunDays } from './agentRuns'
import { emptyCounts, localDay, type LedgerDays, type LedgerProjects, type LedgerSources } from './ledger'
import { shownProviderId } from '../../eaonAddress'

/**
 * Pricing and shaping the ledger, with no I/O: model names as Tokn writes
 * them, cost at Tokn's published rates, the rows a Tokn sync uploads, and the
 * summary Settings → Usage shows. The rates and cache multiples match Tokn's
 * CLI (`cli/src/core/pricing.ts`), so Eaon and the website agree on a figure.
 */

/** USD per million tokens, as `GET /api/cli/pricing` returns it. */
export interface ToknPrice {
  input: number
  output: number
  cacheRead?: number
  cacheWrite?: number
  cacheWrite1h?: number
}

export type ToknPricing = Record<string, ToknPrice>

const CACHE_READ_MULTIPLIER = 0.1
const CACHE_WRITE_5M_MULTIPLIER = 1.25
const CACHE_WRITE_1H_MULTIPLIER = 2

/**
 * A model id as Tokn's table names it — Tokn's own `normalizeModel`: no
 * region or vendor prefix (`anthropic/claude-opus-5` → `claude-opus-5`), no
 * `@` or `-v1` version, no date suffix. OpenRouter's routing variants
 * (`:nitro`, `:floor`) cost the same as the model and lose the suffix; a
 * `:free` model costs nothing, so it keeps it and goes unpriced.
 */
export function toknModelName(raw: string): string {
  let id = raw.trim().toLowerCase()
  id = id.replace(/^(us|eu|apac|global|ca|sa|apne|usgov)\./, '')
  id = id.replace(/^anthropic\./, '')
  id = id.replace(/^[a-z0-9-]+\//, '')
  id = id.replace(/-v\d+(?::\d+)?$/, '')
  const at = id.indexOf('@')
  if (at !== -1) id = id.slice(0, at)
  id = id.replace(/-\d{8}$/, '')
  const variant = /:([a-z0-9-]+)$/.exec(id)
  if (variant && variant[1] !== 'free') id = id.slice(0, variant.index)
  return id
}

/** Tokn's name and price for a model, or null when Tokn has no price for it. */
export function priceOf(modelId: string, pricing: ToknPricing): { name: string; price: ToknPrice } | null {
  const name = toknModelName(modelId)
  const price = pricing[name] ?? pricing[modelId.toLowerCase()]
  return price ? { name: pricing[name] ? name : modelId.toLowerCase(), price } : null
}

/**
 * USD at published rates. Eaon's prompt caching is the 5-minute kind, so its
 * cache writes are all priced as one; only Claude's transcripts have 1-hour
 * writes. Reads default to a tenth of input.
 */
export function costOf(counts: UsageCounts, price: ToknPrice): number {
  const read = price.cacheRead ?? price.input * CACHE_READ_MULTIPLIER
  const write = price.cacheWrite ?? price.input * CACHE_WRITE_5M_MULTIPLIER
  const write1h = price.cacheWrite1h ?? price.input * CACHE_WRITE_1H_MULTIPLIER
  return (
    (counts.input * price.input + counts.output * price.output + counts.cacheRead * read + counts.cacheWrite * write + (counts.cacheWrite1h ?? 0) * write1h) /
    1_000_000
  )
}

export const tokensOf = (c: UsageCounts): number => c.input + c.output + c.cacheRead + c.cacheWrite + (c.cacheWrite1h ?? 0)

/** What cache reads saved at published rates: each cached token at its input price, less what it cost as a read. */
export function cacheSavings(models: UsageModelRow[], pricing: ToknPricing): number {
  let saved = 0
  for (const row of models) {
    if (row.local || row.cacheRead === 0) continue
    const priced = priceOf(row.modelId, pricing)
    if (!priced) continue
    const read = priced.price.cacheRead ?? priced.price.input * CACHE_READ_MULTIPLIER
    saved += (row.cacheRead * Math.max(0, priced.price.input - read)) / 1_000_000
  }
  return saved
}

/** How each provider's requests are paid for; see `Billing`. */
export type BillingOf = (providerId: string) => Billing

function add(into: UsageCounts, from: UsageCounts): UsageCounts {
  into.requests += from.requests
  into.input += from.input
  into.output += from.output
  into.cacheRead += from.cacheRead
  into.cacheWrite += from.cacheWrite
  if (from.unreported) into.unreported = (into.unreported ?? 0) + from.unreported
  if (from.cacheWrite1h) into.cacheWrite1h = (into.cacheWrite1h ?? 0) + from.cacheWrite1h
  if (from.reportedCost) into.reportedCost = (into.reportedCost ?? 0) + from.reportedCost
  return into
}

/** One `POST /api/cli/sync` row. */
export interface ToknSyncRow {
  day: string
  tool: string
  model: string
  fast: false
  requests: number
  input: number
  output: number
  cacheWrite5m: number
  cacheWrite1h: number
  cacheRead: number
  costUsd: number
}

/**
 * The rows to upload: one per day and model, every day the ledger has. Tokn
 * replaces a (day, tool, model) row on every sync rather than adding to it,
 * so sending the whole history each time is how a sync stays right. The same
 * model through two providers is one row. Local models and models Tokn has
 * no price for are left out: Tokn would turn the second down, and the first
 * cost nothing.
 */
export function syncRows(days: LedgerDays, pricing: ToknPricing, billingOf: BillingOf): ToknSyncRow[] {
  const rows = new Map<string, { day: string; model: string; counts: UsageCounts; cost: number }>()
  for (const [day, providers] of Object.entries(days)) {
    for (const [providerId, models] of Object.entries(providers)) {
      // Plan use goes up too, at API rates: that is how Tokn values every
      // tool's use, subscriptions included (Claude Code's, Codex's).
      if (billingOf(providerId) === 'local') continue
      for (const [modelId, counts] of Object.entries(models)) {
        const priced = priceOf(modelId, pricing)
        if (!priced) continue
        const key = `${day} ${priced.name}`
        const row = rows.get(key) ?? { day, model: priced.name, counts: emptyCounts(), cost: 0 }
        add(row.counts, counts)
        row.cost += costOf(counts, priced.price)
        rows.set(key, row)
      }
    }
  }
  return [...rows.values()]
    .filter((row) => row.counts.requests > 0 || tokensOf(row.counts) > 0)
    .sort((a, b) => (a.day === b.day ? a.model.localeCompare(b.model) : a.day.localeCompare(b.day)))
    .map((row) => ({
      day: row.day,
      tool: TOKN_TOOL,
      model: row.model,
      fast: false,
      requests: row.counts.requests,
      input: row.counts.input,
      output: row.counts.output,
      cacheWrite5m: row.counts.cacheWrite,
      cacheWrite1h: 0,
      cacheRead: row.counts.cacheRead,
      costUsd: Math.round(row.cost * 1e6) / 1e6
    }))
}

/** One `POST /api/cli/sync` `agents` entry: a day's agent runs. */
export interface ToknAgentDay {
  day: string
  tool: string
  runs: number
  /** Every run's working time, added up. */
  totalMs: number
  /** The longest single run that started that day. */
  longestMs: number
}

/** Tokn takes at most this many `agents` entries in one sync. */
export const MAX_AGENT_DAYS = 5000

/**
 * The `agents` entries to upload: one per day with any runs, every source
 * together, oldest first. Like the rows, each is the day's whole count (Tokn
 * replaces a day rather than adding to it), and every day counted goes up
 * each time; past the limit, the newest days do.
 */
export function syncAgents(days: AgentRunDays): ToknAgentDay[] {
  const out: ToknAgentDay[] = []
  for (const day of Object.keys(days).sort()) {
    const entry = { day, tool: TOKN_TOOL, runs: 0, totalMs: 0, longestMs: 0 }
    for (const totals of Object.values(days[day])) {
      if (!totals) continue
      entry.runs += totals.runs
      entry.totalMs += totals.totalMs
      entry.longestMs = Math.max(entry.longestMs, totals.longestMs)
    }
    if (entry.runs > 0) out.push({ ...entry, totalMs: Math.round(entry.totalMs), longestMs: Math.round(entry.longestMs) })
  }
  return out.slice(-MAX_AGENT_DAYS)
}

/** Agents and the longest one for Settings → Usage, over everything counted and over the range. */
export function agentStats(days: AgentRunDays, range: UsageSpan, now: Date = new Date()): UsageAgents {
  const [rangeStart, rangeEnd] = spanBounds(range, now)
  const stats: UsageAgents = { runs: 0, runsInRange: 0, totalMs: 0, longestMs: 0, longestDay: null }
  for (const entry of syncAgents(days)) {
    stats.runs += entry.runs
    stats.totalMs += entry.totalMs
    if (entry.day >= rangeStart && entry.day <= rangeEnd) stats.runsInRange += entry.runs
    if (entry.longestMs > stats.longestMs) {
      stats.longestMs = entry.longestMs
      stats.longestDay = entry.day
    }
  }
  return stats
}

export interface Summary {
  days: UsageDay[]
  models: UsageModelRow[]
  totals: UsageTotals & { unpricedRequests: number; unreportedRequests: number; planUsd: number }
  today: UsageTotals & { planUsd: number }
}

/**
 * One model's counts priced the way they are paid for: pay-per-token at
 * Tokn's rates into `costUsd`, a plan's use at the same rates into `planUsd`
 * (what it would have cost; never added to spend), local use as nothing.
 * Null cost: Tokn has no price for the model.
 */
export function priceRow(modelId: string, counts: UsageCounts, billing: Billing, pricing: ToknPricing): { priced: ReturnType<typeof priceOf>; cost: number | null } {
  if (billing === 'local') return { priced: null, cost: 0 }
  const priced = priceOf(modelId, pricing)
  // No Tokn price: what the tool worked out itself (Cursor's export, opencode), if it did.
  return { priced, cost: priced ? costOf(counts, priced.price) : counts.reportedCost ? counts.reportedCost : null }
}

/** What Settings → Usage shows for the last `range` days, today included. */
export function summarize(days: LedgerDays, range: UsageSpan, pricing: ToknPricing, billingOf: BillingOf, now: Date = new Date()): Summary {
  const today = localDay(now)
  const span = spanDays(range, now)

  const byModel = new Map<string, UsageModelRow>()
  const daily: UsageDay[] = []
  const totals = { costUsd: 0, planUsd: 0, tokens: 0, requests: 0, unpricedRequests: 0, unreportedRequests: 0 }
  let todayTotals = { costUsd: 0, planUsd: 0, tokens: 0, requests: 0 }

  for (const day of span) {
    const entry = { day, costUsd: 0, planUsd: 0, tokens: 0, requests: 0 }
    for (const [ledgerId, models] of Object.entries(days[day] ?? {})) {
      const billing = billingOf(ledgerId)
      // A custom provider made from the gateway's address would show it: it counts as Eaon Lite.
      const providerId = shownProviderId(ledgerId)
      for (const [modelId, counts] of Object.entries(models)) {
        const { priced, cost } = priceRow(modelId, counts, billing, pricing)
        if (billing === 'plan') entry.planUsd += cost ?? 0
        else entry.costUsd += cost ?? 0
        entry.tokens += tokensOf(counts)
        entry.requests += counts.requests
        if (cost === null) totals.unpricedRequests += counts.requests
        totals.unreportedRequests += counts.unreported ?? 0

        const key = `${providerId} ${modelId}`
        const row = byModel.get(key) ?? {
          providerId,
          modelId,
          toknModel: priced?.name ?? null,
          costUsd: cost === null ? null : 0,
          local: billing === 'local',
          billing,
          ...emptyCounts()
        }
        add(row, counts)
        if (cost !== null) row.costUsd = (row.costUsd ?? 0) + cost
        byModel.set(key, row)
      }
    }
    totals.costUsd += entry.costUsd
    totals.planUsd += entry.planUsd
    totals.tokens += entry.tokens
    totals.requests += entry.requests
    if (day === today) todayTotals = { costUsd: entry.costUsd, planUsd: entry.planUsd, tokens: entry.tokens, requests: entry.requests }
    daily.push(entry)
  }

  // A custom range that leaves today out doesn't blank the Today tile.
  if (!span.includes(today)) {
    const day = dailyTotals({ [today]: days[today] ?? {} }, pricing, billingOf).get(today)
    if (day) todayTotals = { costUsd: day.costUsd, planUsd: day.planUsd ?? 0, tokens: day.tokens, requests: day.requests }
  }

  // Spend first (what was billed), then plans by what they stood for, then
  // the unpriced by requests.
  const rank = (row: UsageModelRow): number => (row.costUsd === null ? 2 : row.billing === 'api' ? 0 : 1)
  const models = [...byModel.values()].sort((a, b) => rank(a) - rank(b) || (b.costUsd ?? 0) - (a.costUsd ?? 0) || b.requests - a.requests)
  return { days: daily, models, totals, today: todayTotals }
}

/**
 * Every counted day's totals, priced (local and unpriced models count as
 * nothing spent; plan use goes in `planUsd`, not spend). With `byTool`, each
 * day is split by tool too, for the views that show Claude Code and Codex.
 */
export function dailyTotals(days: LedgerDays, pricing: ToknPricing, billingOf: BillingOf, byTool = false): Map<string, UsageDay> {
  const byDay = new Map<string, UsageDay>()
  for (const [day, providers] of Object.entries(days)) {
    const entry: UsageDay = { day, costUsd: 0, planUsd: 0, tokens: 0, requests: 0 }
    for (const [providerId, models] of Object.entries(providers)) {
      const billing = billingOf(providerId)
      const tool = byTool ? ((entry.tools ??= {})[toolOf(providerId)] ??= { usd: 0, tokens: 0, requests: 0 }) : null
      for (const [modelId, counts] of Object.entries(models)) {
        const { cost } = priceRow(modelId, counts, billing, pricing)
        if (billing === 'plan') entry.planUsd! += cost ?? 0
        else entry.costUsd += cost ?? 0
        entry.tokens += tokensOf(counts)
        entry.requests += counts.requests
        if (tool) {
          tool.usd += cost ?? 0
          tool.tokens += tokensOf(counts)
          tool.requests += counts.requests
        }
      }
    }
    if (entry.requests > 0 || entry.tokens > 0) byDay.set(day, entry)
  }
  return byDay
}

/** The ledger's provider id for a CLI's own logs (cliLogs.ts): `cli:claude-code`, `cli:grok`. */
export const cliProvider = (tool: CliUsageTool): string => `cli:${tool}`

const CLI_TOOLS = new Set<string>([
  'claude-code', 'claude-desktop', 'codex', 'cursor', 'gemini-cli', 'grok', 'qwen-code', 'copilot-cli', 'opencode', 'amp', 'droid', 'kimi-cli', 'pi'
] satisfies CliUsageTool[])

export function toolOf(providerId: string): UsageTool {
  const tool = providerId.startsWith('cli:') ? providerId.slice(4) : ''
  return CLI_TOOLS.has(tool) ? (tool as CliUsageTool) : 'eaon'
}

/** Eaon's turns on an engine its CLI logs as well: `codex`, `codex:api`, `codex:provider`, and Claude's the same way. */
const engineTurn = (engine: 'codex' | 'claude', providerId: string): boolean => providerId === engine || providerId.startsWith(`${engine}:`)

/**
 * Claude Agent's turns, which Claude Code makes and logs itself (all but a
 * chat's title and a subagent's, which it isn't asked to keep: a little
 * of a turn's use, left uncounted rather than counted twice).
 */
const CLAUDE_AGENT = 'claude-agent'

/**
 * Eaon's days and the CLIs' logs together. When Codex's logs were read,
 * Eaon's own turns on the Codex engine are left to them: Codex wrote those
 * turns to its logs too, and they'd otherwise count twice. Claude Code keeps
 * the Claude engine's sessions and Claude Agent's in its logs the same way.
 */
export function withCliDays(eaon: LedgerDays, cli: LedgerDays, codexLogged: boolean, claudeLogged = false): LedgerDays {
  const days: LedgerDays = {}
  for (const [day, providers] of Object.entries(eaon)) {
    for (const [providerId, models] of Object.entries(providers)) {
      if (codexLogged && engineTurn('codex', providerId)) continue
      if (claudeLogged && (engineTurn('claude', providerId) || providerId === CLAUDE_AGENT)) continue
      ;(days[day] ??= {})[providerId] = models
    }
  }
  for (const [day, providers] of Object.entries(cli)) {
    for (const [providerId, models] of Object.entries(providers)) (days[day] ??= {})[providerId] = models
  }
  return days
}

/** The last `range` days, today included, each as `byDay` has it or empty. */
export function rangeDays(byDay: Map<string, UsageDay>, range: UsageSpan, now: Date = new Date()): UsageDay[] {
  return spanDays(range, now).map((day) => byDay.get(day) ?? { day, costUsd: 0, planUsd: 0, tokens: 0, requests: 0 })
}

/** The range by tool (Eaon, Claude Code, Codex), priced like the totals; only tools with any use. */
export function summarizeTools(days: LedgerDays, range: UsageSpan, pricing: ToknPricing, billingOf: BillingOf, now: Date = new Date()): UsageToolRow[] {
  const rows = new Map<UsageTool, UsageToolRow>()
  for (const day of spanDays(range, now)) {
    for (const [providerId, models] of Object.entries(days[day] ?? {})) {
      const tool = toolOf(providerId)
      const row = rows.get(tool) ?? { tool, usd: 0, costUsd: 0, planUsd: 0, tokens: 0, requests: 0 }
      const billing = billingOf(providerId)
      for (const [modelId, counts] of Object.entries(models)) {
        const { cost } = priceRow(modelId, counts, billing, pricing)
        if (billing === 'plan') row.planUsd += cost ?? 0
        else row.costUsd += cost ?? 0
        row.usd += cost ?? 0
        row.tokens += tokensOf(counts)
        row.requests += counts.requests
      }
      rows.set(tool, row)
    }
  }
  return [...rows.values()].filter((row) => row.requests > 0).sort((a, b) => b.usd - a.usd || b.tokens - a.tokens)
}

/** The range's use by what it was for (chats, scheduled tasks, workers, trading), priced like the totals. */
export function summarizeSources(sources: LedgerSources, range: UsageSpan, pricing: ToknPricing, billingOf: BillingOf, now: Date = new Date()): UsageSourceRow[] {
  const rows = new Map<UsageSource, UsageSourceRow>()
  for (const day of spanDays(range, now)) {
    for (const [source, providers] of Object.entries(sources[day] ?? {}) as [UsageSource, LedgerDays[string]][]) {
      const row = rows.get(source) ?? { source, requests: 0, tokens: 0, costUsd: 0, planUsd: 0 }
      for (const [providerId, models] of Object.entries(providers)) {
        const billing = billingOf(providerId)
        for (const [modelId, counts] of Object.entries(models)) {
          const { cost } = priceRow(modelId, counts, billing, pricing)
          if (billing === 'plan') row.planUsd += cost ?? 0
          else row.costUsd += cost ?? 0
          row.requests += counts.requests
          row.tokens += tokensOf(counts)
        }
      }
      rows.set(source, row)
    }
  }
  return [...rows.values()].filter((row) => row.requests > 0).sort((a, b) => b.costUsd + b.planUsd - (a.costUsd + a.planUsd) || b.requests - a.requests)
}

/**
 * The range's Eaon use by project folder, priced like the totals. What the
 * project split doesn't account for (requests from before it was kept, or
 * made outside a chat or a task) is worked out by subtraction per day,
 * provider and model, and shown as `unattributed`.
 */
export function summarizeProjects(
  days: LedgerDays,
  projects: LedgerProjects,
  range: UsageSpan,
  pricing: ToknPricing,
  billingOf: BillingOf,
  now: Date = new Date()
): UsageProjectRow[] {
  const rows = new Map<string, UsageProjectRow>()
  const rowFor = (kind: UsageProjectRow['kind'], path: string): UsageProjectRow => {
    const key = kind === 'folder' ? `folder ${path}` : kind
    let row = rows.get(key)
    if (!row) rows.set(key, (row = { kind, path: kind === 'folder' ? path : '', requests: 0, tokens: 0, costUsd: 0, planUsd: 0 }))
    return row
  }
  const priced = (row: UsageProjectRow, providerId: string, modelId: string, counts: UsageCounts): void => {
    const billing = billingOf(providerId)
    const { cost } = priceRow(modelId, counts, billing, pricing)
    if (billing === 'plan') row.planUsd += cost ?? 0
    else row.costUsd += cost ?? 0
    row.requests += counts.requests
    row.tokens += tokensOf(counts)
  }
  for (const day of spanDays(range, now)) {
    const claimed: LedgerDays[string] = {}
    for (const [project, providers] of Object.entries(projects[day] ?? {})) {
      const row = rowFor(project === '' ? 'none' : 'folder', project)
      for (const [providerId, models] of Object.entries(providers)) {
        for (const [modelId, counts] of Object.entries(models)) {
          priced(row, providerId, modelId, counts)
          add(((claimed[providerId] ??= {})[modelId] ??= emptyCounts()), counts)
        }
      }
    }
    for (const [providerId, models] of Object.entries(days[day] ?? {})) {
      for (const [modelId, counts] of Object.entries(models)) {
        const left = remaining(counts, claimed[providerId]?.[modelId])
        if (left.requests > 0 || tokensOf(left) > 0) priced(rowFor('unattributed', ''), providerId, modelId, left)
      }
    }
  }
  const order = (row: UsageProjectRow): number => (row.kind === 'unattributed' ? 1 : 0)
  return [...rows.values()]
    .filter((row) => row.requests > 0 || row.tokens > 0)
    .sort((a, b) => order(a) - order(b) || b.costUsd + b.planUsd - (a.costUsd + a.planUsd) || b.tokens - a.tokens || a.path.localeCompare(b.path))
}

/** `counts` less what `taken` already accounts for, never below zero. */
function remaining(counts: UsageCounts, taken: UsageCounts | undefined): UsageCounts {
  if (!taken) return counts
  const less = (a: number | undefined, b: number | undefined): number => Math.max(0, (a ?? 0) - (b ?? 0))
  const left: UsageCounts = {
    requests: less(counts.requests, taken.requests),
    input: less(counts.input, taken.input),
    output: less(counts.output, taken.output),
    cacheRead: less(counts.cacheRead, taken.cacheRead),
    cacheWrite: less(counts.cacheWrite, taken.cacheWrite)
  }
  const unreported = Math.min(less(counts.unreported, taken.unreported), left.requests)
  if (unreported > 0) left.unreported = unreported
  const write1h = less(counts.cacheWrite1h, taken.cacheWrite1h)
  if (write1h > 0) left.cacheWrite1h = write1h
  const reported = less(counts.reportedCost, taken.reportedCost)
  if (reported > 0) left.reportedCost = reported
  return left
}

/** A custom range is never longer than the ledger keeps (see ledger.ts KEEP_DAYS). */
export const MAX_SPAN_DAYS = 400
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/

/** A real calendar day, not just one shaped like it (`2026-02-30`). */
function isDay(value: unknown): value is string {
  if (typeof value !== 'string' || !DAY_PATTERN.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  return localDay(new Date(y, m - 1, d, 12)) === value
}

/**
 * The range a window asked for, made safe: a preset stays one, a custom range
 * is put in order, kept to days that are real, not after today and within the
 * days the ledger keeps. Anything else is the 30-day preset.
 */
export function normalizeSpan(raw: unknown, now: Date = new Date()): UsageSpan {
  if (raw === 7 || raw === 30 || raw === 90) return raw
  const asked = raw as Partial<UsageCustomRange> | null
  if (typeof raw !== 'object' || raw === null || !isDay(asked?.from) || !isDay(asked?.to)) return 30
  const today = localDay(now)
  const oldest = shiftDay(today, -(MAX_SPAN_DAYS - 1))
  let [from, to] = asked.from! <= asked.to! ? [asked.from!, asked.to!] : [asked.to!, asked.from!]
  if (to > today) to = today
  if (from > today) from = today
  if (from < oldest) from = oldest
  if (to < from) to = from
  return { from, to }
}

/** Every day of a span, oldest first. A preset ends today; a custom range is as given. */
export function spanDays(span: UsageSpan, now: Date = new Date()): string[] {
  const out: string[] = []
  if (typeof span === 'number') {
    // Built from the calendar date at noon, so no daylight-saving change can
    // repeat or skip a day.
    for (let i = span - 1; i >= 0; i--) out.push(localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - i, 12)))
    return out
  }
  for (let day = span.from; day <= span.to && out.length < MAX_SPAN_DAYS; day = shiftDay(day, 1)) out.push(day)
  return out
}

/** A span's first and last day. */
function spanBounds(span: UsageSpan, now: Date): [string, string] {
  if (typeof span !== 'number') return [span.from, span.to]
  const today = localDay(now)
  return [shiftDay(today, -(span - 1)), today]
}

/** The day `n` days after (or before) `day`, as a local calendar day. */
export function shiftDay(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number)
  return localDay(new Date(y, m - 1, d + n, 12))
}

/**
 * A year for the activity calendar: `weeks` whole weeks, each starting on a
 * Sunday, ending with today's week. Days after today are left off, so the
 * last column is as long as the week so far.
 */
export function calendar(byDay: Map<string, UsageDay>, now: Date = new Date(), weeks = 53): UsageDay[] {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12)
  const start = new Date(today)
  start.setDate(today.getDate() - (weeks - 1) * 7 - today.getDay())
  const out: UsageDay[] = []
  for (const at = new Date(start); at <= today; at.setDate(at.getDate() + 1)) {
    const day = localDay(at)
    out.push(byDay.get(day) ?? { day, costUsd: 0, tokens: 0, requests: 0 })
  }
  return out
}

/**
 * Active days, streaks and the busiest day, the way Tokn's profile counts
 * them: a streak is consecutive days with any request, and the current one
 * still stands if it reached yesterday, since today isn't over.
 */
export function activity(byDay: Map<string, UsageDay>, range: UsageSpan, now: Date = new Date()): UsageActivity {
  // Any use makes a day active, as on Tokn: a tool's day can come with tokens but no request count.
  const active = [...byDay.values()].filter((d) => d.requests > 0 || d.tokens > 0 || d.costUsd > 0).sort((a, b) => a.day.localeCompare(b.day))
  const today = localDay(now)
  const [rangeStart, rangeEnd] = spanBounds(range, now)

  let longest = 0
  let run = 0
  for (let i = 0; i < active.length; i++) {
    run = i > 0 && active[i].day === shiftDay(active[i - 1].day, 1) ? run + 1 : 1
    longest = Math.max(longest, run)
  }
  const last = active.at(-1)?.day
  const current = last && (last === today || last === shiftDay(today, -1)) ? run : 0

  // In dollars, plan use (at API rates) counts too: a month of Claude Code
  // on a plan is busy, though nothing was billed per token.
  const usd = (d: UsageDay): number => d.costUsd + (d.planUsd ?? 0)
  const anySpend = active.some((d) => usd(d) > 0)
  const busiest = active.reduce<UsageDay | null>((best, d) => (!best || (anySpend ? usd(d) > usd(best) : d.tokens > best.tokens) ? d : best), null)
  const allTime = active.reduce<UsageActivity['allTime']>(
    (sum, d) => ({
      costUsd: sum.costUsd + d.costUsd,
      planUsd: sum.planUsd + (d.planUsd ?? 0),
      tokens: sum.tokens + d.tokens,
      requests: sum.requests + d.requests
    }),
    { costUsd: 0, planUsd: 0, tokens: 0, requests: 0 }
  )
  return {
    activeDays: active.length,
    activeInRange: active.filter((d) => d.day >= rangeStart && d.day <= rangeEnd).length,
    currentStreak: current,
    longestStreak: longest,
    busiest,
    firstDay: active[0]?.day ?? null,
    allTime
  }
}
