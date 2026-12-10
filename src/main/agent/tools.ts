import type { AgentMode, GoalState, PlanProposal, Settings, StreamEvent, StreamRequest, TodoItem, TokenUsage } from '@shared/types'
import type { NeutralImage, ToolSpec } from '../providers/adapters/types'
import type { RunPolicy } from './policy'

/**
 * The tool registry.
 *
 * Every capability the agent has — files, shell, web, plugins, the browser
 * extension, computer use, schedules, sub-agents — is a `ToolSource` that
 * registers itself here. The loop asks for the tools that apply to a turn and
 * never needs to know which feature a tool came from, so adding a capability
 * is one new module and one import in `sources.ts`.
 */

export interface ToolResult {
  text: string
  /** Screenshots and other images; saved to disk by the loop and shown in the transcript. */
  images?: NeutralImage[]
  isError?: boolean
  /**
   * What a call that replaces a whole file found there: the file's text, or
   * null when there was none. Kept on the transcript's call so its diff
   * shows what went, not only what came.
   */
  before?: string | null
}

/**
 * State tools share with the loop for the length of one turn — how a tool
 * says "stop here and wait for the user" (a presented plan) or "the goal is
 * done" without the loop special-casing tool names.
 */
export interface TurnState {
  /** Set by present_plan: the loop ends the turn once the round's tools finish. */
  plan?: PlanProposal
  /** Set by goal_complete / goal_blocked. */
  goalResolution?: { status: Extract<GoalState['status'], 'achieved' | 'blocked'>; summary: string }
  /**
   * Set by a worker's sleep: it stops until a wake-up it scheduled. The loop
   * ends the turn once the round's tools finish, and a goal is not sent back
   * to work meanwhile; it resumes when the worker wakes.
   */
  yielded?: { until: number }
  /** The checklist as update_plan last set it this turn (agent/planNudge.ts keeps it current). */
  todos?: TodoItem[]
  /** Anything a tool wants to hand back to the loop that the loop does not interpret. */
  notes: string[]
  /** Tokens spent inside a tool (sub-agents), folded into the turn's usage by the loop. */
  extraUsage?: TokenUsage
  /**
   * Evidence bookkeeping for goal_complete, kept by the loop: the most recent
   * successful change and the most recent call that looked at the result.
   * Numbers are positions in the turn's sequence of tool calls.
   */
  /** How often this turn has run the project's check, and whether it last failed (agent/checks.ts). */
  checks?: { runs: number; failing: boolean }
  evidence?: { seq: number; lastChange?: { seq: number; tool: string }; lastCheck?: number; verifyAsked?: boolean }
}

/** Tools that steer the turn itself; calling them neither changes nor checks anything. */
export const WORKFLOW_TOOLS = new Set(['update_plan', 'present_plan', 'goal_complete', 'goal_blocked', 'wait', 'sleep'])

export interface ToolContext {
  request: StreamRequest
  turn: TurnState
  /** Folder the agent works in. Always set in Work mode. */
  cwd: string
  signal: AbortSignal
  emit: (event: StreamEvent) => void
  /** This call's id, for tool-progress events. */
  toolId: string
  /** 0 for the main agent, 1 inside a swarm sub-agent. */
  depth: number
  readOnly: boolean
  settings: Settings
  /** Streams partial output into the transcript while a slow tool is still running. */
  progress: (output: string) => void
  /**
   * Asks the user to approve something this tool is about to do, beyond the
   * standard gate the loop already applied — e.g. computer use confirming a
   * single click. Resolves false when denied.
   */
  confirm: (title: string, detail: Record<string, unknown>, summary?: string, critical?: boolean, before?: string | null, agent?: string) => Promise<boolean>
  /**
   * The user's settings as they are now, not as the turn began: what may run
   * without asking follows the composer's permission picker mid-turn.
   */
  liveSettings?: () => Settings
  /**
   * The limits this run works under (agent/policy.ts). A tool that starts
   * agents of its own (swarm) hands them on, so a sub-agent can never do
   * more than the run that started it.
   */
  policy?: RunPolicy
}

export interface AgentTool {
  name: string
  description: string
  inputSchema: Record<string, unknown>
  /**
   * Whether a call changes anything outside the conversation — files,
   * commands, clicks, messages sent through a plugin. Mutating calls are
   * blocked in plan mode and go through approval.
   */
  mutating: boolean | ((input: Record<string, unknown>, ctx: ToolContext) => boolean)
  /**
   * Whether a mutating call is risky enough to ask even in "Approve for me".
   * Defaults to false: auto mode then runs it without asking.
   */
  risky?: (input: Record<string, unknown>, ctx: ToolContext) => boolean
  /**
   * The person's own denylist: why this call may never run (the rule that matched), or null.
   * Refused in every mode, for a worker and in the CLI, nothing lifts it.
   */
  denied?: (input: Record<string, unknown>, ctx: ToolContext) => string | null
  /**
   * The person's own ask list: why this call must always ask (the rule that matched), or null.
   * Asked in every approval mode, Full access included; a worker with nobody to ask doesn't run it.
   */
  asks?: (input: Record<string, unknown>, ctx: ToolContext) => string | null
  /**
   * The person's own allowlist: this call is one they have said may run without asking.
   * It never covers what `catastrophic` says can't be undone.
   */
  allowed?: (input: Record<string, unknown>, ctx: ToolContext) => boolean
  /**
   * Whether a call could do lasting damage nobody can undo: wiping a disk,
   * `sudo`, spending money, typing a card number, a plugin action its server
   * marks destructive. An autonomous worker runs risky calls on its own but
   * never these. Defaults to false. May look before it answers (the worker's
   * browser reads a checkout's total), so it can return a promise.
   */
  catastrophic?: (input: Record<string, unknown>, ctx: ToolContext) => boolean | Promise<boolean>
  /**
   * Whether a call spends the user's money (a card payment). Refused in a
   * turn that carries work from a guest or a colleague, whatever else
   * allows it — see agent/policy.ts.
   */
  spends?: (input: Record<string, unknown>, ctx: ToolContext) => boolean
  /**
   * Whether a call hands work to an agent that acts with its own access
   * rather than this run's (creating or writing to workers). Counted as
   * risky; see `DELEGATING` in agent/policy.ts.
   */
  delegates?: (input: Record<string, unknown>, ctx: ToolContext) => boolean
  /**
   * A rule the user set for this call (a plugin tool's own permission in
   * Settings → MCP Servers): `allow` skips the approval question, `block`
   * refuses it. Neither lifts what a tool marks catastrophic; see agent/policy.ts.
   */
  permission?: (input: Record<string, unknown>, ctx: ToolContext) => 'allow' | 'block' | undefined
  /** One-line summary for the approval dialog and the thinking trace. */
  describe?: (input: Record<string, unknown>) => string
  /**
   * For a call that replaces a whole file: what is there now, read before
   * asking so the approval shows what the call takes away. The file's text,
   * null when there is no file, undefined when it can't be told (too big,
   * not text, unreadable).
   */
  replaces?: (input: Record<string, unknown>, ctx: ToolContext) => Promise<string | null | undefined>
  run: (input: Record<string, unknown>, ctx: ToolContext) => Promise<ToolResult | string>
}

export interface ToolQuery {
  mode: AgentMode
  cwd: string | null
  depth: number
  readOnly: boolean
  settings: Settings
  request: StreamRequest
}

export interface ToolSource {
  id: string
  tools: (query: ToolQuery) => AgentTool[]
  /**
   * Optional text appended to the Work system prompt while this source offers
   * tools — how to use them well. Kept short: it is sent on every request.
   */
  guidance?: (query: ToolQuery) => string | null
}

const sources: ToolSource[] = []
/** Which source offered each tool, for policies that depend on where a tool came from. */
const offeredBy = new WeakMap<AgentTool, string>()

export function toolSourceOf(tool: AgentTool): string | undefined {
  return offeredBy.get(tool)
}

/** A registered source by id, so another front end (the CLI) can wrap it before replacing it. */
export function getToolSource(id: string): ToolSource | undefined {
  return sources.find((s) => s.id === id)
}

export function registerToolSource(source: ToolSource): void {
  const existing = sources.findIndex((s) => s.id === source.id)
  if (existing === -1) sources.push(source)
  else sources[existing] = source
}

/**
 * Which sources a worker's turn may be offered: the user's own browsers and
 * computer only to the workers the user switched them on for
 * (shared/workers.ts WorkerControl; set by workers/service.ts). Chats and
 * scheduled runs aren't workers' and aren't held back.
 */
let workerSourceFilter: ((workerId: string, sourceId: string) => boolean) | null = null

export function setWorkerSourceFilter(filter: ((workerId: string, sourceId: string) => boolean) | null): void {
  workerSourceFilter = filter
}

const sourceAllowed = (query: ToolQuery, source: ToolSource): boolean => {
  const workerId = query.request.workerId
  return !workerId || !workerSourceFilter || workerSourceFilter(workerId, source.id)
}

/**
 * Names providers accept are `^[a-zA-Z0-9_-]{1,64}$`; MCP servers are not
 * bound by that and routinely use dots and slashes.
 */
export function safeToolName(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9_-]/g, '_')
  return cleaned.length <= 64 ? cleaned : `${cleaned.slice(0, 55)}_${hash(cleaned)}`
}

function hash(text: string): string {
  let h = 0
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0
  return (h >>> 0).toString(36).slice(0, 8)
}

/**
 * Tools for one turn, deduplicated by name and in a stable order. The order
 * matters for cost: the tool list is the head of every cached prompt prefix,
 * so the same set must serialise identically from one request to the next.
 */
export function toolsFor(query: ToolQuery): AgentTool[] {
  const seen = new Set<string>()
  const out: AgentTool[] = []
  for (const source of sources) {
    if (!sourceAllowed(query, source)) continue
    let offered: AgentTool[]
    try {
      offered = source.tools(query)
    } catch (error) {
      console.error(`[tools] source ${source.id} failed:`, error)
      continue
    }
    for (const tool of offered) {
      if (seen.has(tool.name)) continue
      // Plan mode withholds tools that can only change things rather than
      // offering them and refusing every call: cheaper, and the model does not
      // waste rounds trying them. Tools whose effect depends on their input
      // (run_command, plugin calls, the browser) stay and are checked per call.
      if (query.readOnly && tool.mutating === true) continue
      seen.add(tool.name)
      offeredBy.set(tool, source.id)
      out.push(tool)
    }
  }
  return out
}

/**
 * Each source's guidance, for the sources that offer this run a tool. With
 * `offer` (a run held to a few tools, like a trading check), a source counts
 * only if one of its offered tools passes: guidance about tools the model
 * can't call costs tokens on every request and invites calls that fail.
 */
export function guidanceFor(query: ToolQuery, offer?: (name: string) => boolean): string[] {
  const out: string[] = []
  for (const source of sources) {
    if (!sourceAllowed(query, source)) continue
    try {
      const text = source.guidance?.(query)
      if (text && source.tools(query).some((tool) => !offer || offer(tool.name))) out.push(text)
    } catch {
      /* a broken source must not take the prompt down with it */
    }
  }
  return out
}

export function toSpec(tool: AgentTool): ToolSpec {
  return { name: tool.name, description: tool.description, inputSchema: tool.inputSchema }
}

export function isMutating(tool: AgentTool, input: Record<string, unknown>, ctx: ToolContext): boolean {
  return typeof tool.mutating === 'function' ? tool.mutating(input, ctx) : tool.mutating
}

/** Keeps a tool result's head and tail, which is where errors and summaries live. */
export function capOutput(text: string, limit = 16_000): string {
  if (text.length <= limit) return text
  const head = Math.floor(limit * 0.7)
  const tail = limit - head
  return `${text.slice(0, head)}\n\n…[${(text.length - limit).toLocaleString()} characters omitted]…\n\n${text.slice(-tail)}`
}
