import { randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { app, powerSaveBlocker } from 'electron'
import type { GoalState, ModelInfo, Provider, Settings, StreamEvent, StreamRequest, TokenUsage } from '@shared/types'
import { adapterFor, endAgentTurn, getProvider, noteProviderHealth } from '../providers'
import { classifyProviderError, isContextOverflow } from '../providers/errors'
import { compactionProgress, expectedSummaryChars } from '@shared/compaction'
import { targetsPrivateNetwork } from '../netGuard'
import { hideEaonAddress } from '../eaonAddress'
import { findModel } from '@shared/modelSelection'
import { addUsage, callSize, emptyUsage, HEADERS_TIMEOUT_MESSAGE, isHeadersTimeout, ProviderHttpError, type Adapter, type Credentials, type NeutralImage, type NeutralMessage, type NeutralToolResult, type TurnRequest, type TurnResult } from '../providers/adapters/types'
import { credentialAttempts, isAuthError } from '../providers/credentials'
import { contextWindowFor } from '../providers/models'
import { store } from '../store'
import { cancelApprovals, requestApproval, type Approver } from './approvals'
import { cancelQuestions } from './questions'
import { buildHistory, estimateMessages, estimateTokens, prepareAttachments, pruneImages, pruneInFlight, stripImages, transcriptText } from './context'
import { chatSystemPrompt, COMPACTION_PROMPT, workSystemPrompt } from './prompts'
import { CallGuard, MAX_IDLE_ROUNDS } from './guards'
import { openSteps, PLAN_STALE_ROUNDS, planFinishNudge, planReminder } from './planNudge'
import { checkAfterEdits } from './checks'
import { workspaceRoots } from '../localTools'
import { FILE_EDIT_TOOLS } from '@shared/projectChecks'
import { callFacts, decide, USER_DENIED, type RunPolicy, type ToolGate, type TurnOrigin, type UnattendedPolicy } from './policy'
import { capOutput, guidanceFor, isMutating, toolsFor, toSpec, WORKFLOW_TOOLS, type AgentTool, type ToolContext, type ToolQuery, type TurnState } from './tools'

export type { ToolGate, TurnOrigin, UnattendedPolicy } from './policy'
import { redactSecrets } from '../providers/redact'
import { engine as engineAdapter } from '../engines'
import { recordUsage } from '../features/usage/ledger'
import { agentRunSource, trackAgentRun } from '../features/usage/agentRuns'
import { usageSource, withUsageProject } from '../features/usage/attribution'
import { noteProjectRun } from './projectHooks'
import { runEngineChat } from './engineChat'
import type { EngineId } from '@shared/engines'
import { audit, auditIncludesToolInputs } from '../enterprise/audit'
import { clampUnattended } from '../enterprise/policy'
import { forgetGoalPause, markGoalPaused } from './goalPause'
import { isRemote } from '@shared/adeRemote'
import { keepAwakeFor } from '../features/awake'

/**
 * The agent loop — one implementation for every provider and both modes.
 *
 * A turn is: build the transcript to send (trimmed, compacted if needed) →
 * ask the model → run the tools it called → repeat until it answers without
 * calling any. Provider differences live entirely in the adapters; the loop
 * only sees the neutral transcript.
 */

const activeRuns = new Map<string, AbortController>()
/** Runs working toward a goal with an end time: they keep the computer awake whatever the setting says, or sleep would end them early. */
const untilRuns = new Set<string>()
/** Goal runs the user paused: they finish the step in hand and stop instead of continuing. */
const pausedGoals = new Set<string>()

/** Messages whose reply is being written right now, by any window or by a scheduled run. */
export function activeRunIds(): string[] {
  return [...activeRuns.keys()]
}

export function cancelRun(messageId: string): void {
  activeRuns.get(messageId)?.abort()
  activeRuns.delete(messageId)
  cancelApprovals(messageId)
  cancelQuestions(messageId)
}

/**
 * Pauses a running goal. The model call in flight is left to finish — cutting
 * it off would lose work — and the loop stops at its next continuation point.
 */
export function pauseGoal(messageId: string): void {
  if (!activeRuns.has(messageId)) return
  pausedGoals.add(messageId)
  markGoalPaused(messageId)
}

/** Why a goal run must stop before continuing again, or null to keep going. */
export function goalBudgetExceeded(
  settings: Settings,
  startedAt: number,
  usage: TokenUsage,
  now = Date.now(),
  /** A goal given an end time runs until then instead of for `goalMaxMinutes`. */
  until: number | null = null
): string | null {
  const { goalMaxMinutes, goalMaxTokens } = settings.work
  if (until) {
    if (now >= until) return `the end time (${new Date(until).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}) arrived`
  } else if (goalMaxMinutes > 0 && now - startedAt >= goalMaxMinutes * 60_000) return `time limit of ${goalMaxMinutes} min reached`
  if (goalMaxTokens > 0 && usage.input + usage.output >= goalMaxTokens) {
    return `token limit of ${goalMaxTokens.toLocaleString('en-US')} reached`
  }
  return null
}

/**
 * Settings → General → Prevent sleep while running: one blocker held while
 * any run (chat, Work or scheduled) is in progress.
 */
let sleepBlocker: number | null = null
function holdAwake(): void {
  // With the lid closed too, if Settings say so (features/awake).
  keepAwakeFor('chat', activeRuns.size > 0 || untilRuns.size > 0)
  const wanted = untilRuns.size > 0 || (activeRuns.size > 0 && store.getSettings().general.preventSleep)
  if (wanted && sleepBlocker === null) sleepBlocker = powerSaveBlocker.start('prevent-app-suspension')
  else if (!wanted && sleepBlocker !== null) {
    powerSaveBlocker.stop(sleepBlocker)
    sleepBlocker = null
  }
}

export function isRunning(messageId: string): boolean {
  return activeRuns.has(messageId)
}

/** Why a cloud environment's session can't run on one of Eaon's own models. */
export const CLOUD_NEEDS_ENGINE =
  'Sessions in a cloud environment run Codex or Claude Code on that machine, so they keep working while this computer is closed. Pick Codex or Claude in the model menu, then send again.'

/** Where Work mode acts when no project folder has been chosen. */
export async function ensureWorkFolder(requested: string | null, settings: Settings): Promise<string> {
  const folder = requested || settings.work.defaultFolder || join(homedir(), 'Eaon')
  // A project on another machine has no folder here to make.
  if (isRemote(folder)) return folder
  await mkdir(folder, { recursive: true })
  return folder
}

function attachmentsDir(): string {
  const dir = join(app.getPath('userData'), 'attachments')
  mkdirSync(dir, { recursive: true })
  return dir
}

/** Tool images live on disk; the transcript only holds their paths. */
function saveImage(image: NeutralImage): string {
  const ext = image.mime === 'image/png' ? 'png' : image.mime === 'image/webp' ? 'webp' : 'jpg'
  const path = join(attachmentsDir(), `tool-${randomUUID()}.${ext}`)
  writeFileSync(path, Buffer.from(image.data, 'base64'))
  return path
}

const sleep = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        reject(new Error('aborted'))
      },
      { once: true }
    )
  })

/**
 * `work`, or a rejection the moment `signal` aborts. Stop must end the turn
 * even when a tool ignores the signal (a hung plugin call, a slow fetch): the
 * tool is left to finish on its own and its result is dropped.
 */
function unlessAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const onAbort = (): void => reject(new Error('aborted'))
    if (signal.aborted) onAbort()
    else signal.addEventListener('abort', onAbort, { once: true })
    work.then(
      (value) => {
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      },
      (error) => {
        signal.removeEventListener('abort', onAbort)
        reject(error)
      }
    )
  })
}

/**
 * Models found to refuse images, by `provider::model`, for the rest of the
 * session: once one rejects a screenshot, every later request (a worker's
 * thread keeps the image forever) leaves images out from the start.
 */
const textOnlyModels = new Set<string>()

/**
 * A provider refusing the request because it carries an image the model
 * can't take: OpenRouter's "No endpoints found that support image input",
 * OpenAI's "image_url is only supported by certain models", and the like.
 */
export function isImageUnsupported(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return (
    /no endpoints? found that supports? image/i.test(message) ||
    /(does not|doesn'?t|do not|cannot|can'?t) (support|accept|handle|process) (image|vision|multimodal)/i.test(message) ||
    /image[\w\s_-]{0,40}(is |are )?(not supported|unsupported|only supported|not enabled|not allowed)/i.test(message) ||
    /(vision|multimodal|image input)[\w\s-]{0,20}(is )?not (supported|available|enabled)/i.test(message) ||
    /unsupported (content|input) type[^.]{0,20}image/i.test(message)
  )
}

/** Whether this turn's model is known not to see images: the catalog says so, or it already refused one. */
function textOnly(params: Pick<LoopParams, 'provider' | 'modelId' | 'model'>): boolean {
  return params.model?.vision === false || textOnlyModels.has(`${params.provider.id}::${params.modelId}`)
}

/** Forgets what the session learned about models refusing images; for tests. */
export function resetTextOnlyModels(): void {
  textOnlyModels.clear()
}

function isRetryable(error: unknown): boolean {
  if (error instanceof ProviderHttpError) return [408, 409, 425, 429, 500, 502, 503, 504, 520, 522, 524, 529].includes(error.status)
  // Claude Code has retried for itself by the time it gives up; again here would start a new session each time.
  // Its process going away mid-reply is the exception: a new one, caught up, carries on.
  if (error instanceof Error && error.name === 'ClaudeAgentError') return (error as { retryable?: boolean }).retryable === true
  const message = error instanceof Error ? `${error.name} ${error.message} ${String((error as { cause?: unknown }).cause ?? '')}` : String(error)
  return /fetch failed|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket hang up|terminated|network|overloaded|Connection error|stream ended before/i.test(message)
}

/** Nothing listening at the address: the connection was refused, wherever in the error's causes that's said. */
function isRefused(error: unknown): boolean {
  let current: unknown = error
  for (let depth = 0; depth < 5 && current; depth++) {
    const { message, code } = (current ?? {}) as { message?: unknown; code?: unknown }
    if (/ECONNREFUSED/.test(`${String(code ?? '')} ${String(message ?? current)}`)) return true
    current = (current as { cause?: unknown }).cause
  }
  return false
}

/** "2 h 10 min" until `until`, for a goal with an end time. */
export function timeLeft(until: number, now = Date.now()): string {
  const minutes = Math.max(0, Math.round((until - now) / 60_000))
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest ? `${hours} h ${rest} min` : `${hours} h`
}

/* ---------------------------------------------------------------- the loop */

/**
 * Something that reached a running agent (`RunOptions.incoming`): what the
 * model reads, and the line the reply shows for it. A message the thread
 * shows on its own (one the user sent mid-turn) needs no line.
 */
export interface Arrival {
  text: string
  note?: string
}

/** How arrivals read to the model when they ride on a tool's result: plainly not part of that result. */
export function arrivalText(arrived: Arrival[]): string {
  return `[This reached you while you worked; it is not part of the result above]\n${arrived.map((a) => a.text).join('\n')}`
}

export interface LoopParams {
  request: StreamRequest
  provider: Provider
  adapter: Adapter
  modelId: string
  model: ModelInfo | undefined
  system: string
  tools: AgentTool[]
  messages: NeutralMessage[]
  cwd: string
  depth: number
  readOnly: boolean
  settings: Settings
  /**
   * Settings as they are now. An interactive turn reads its approval mode
   * here at each call, so switching to full access (or back to asking)
   * applies to the turn already running, not only the next one.
   */
  liveSettings?: () => Settings
  signal: AbortSignal
  emit: (event: StreamEvent) => void
  approver: Approver
  /** Scheduled tasks: see `RunOptions.unattended`. Unset for interactive turns. */
  unattended?: UnattendedPolicy
  /** See `RunOptions.allowOnce`. */
  allowOnce?: (tool: string, input: Record<string, unknown>) => boolean
  /** See `RunOptions.onToolRun`. */
  onToolRun?: (name: string, mutating: boolean) => void
  /** See `RunOptions.incoming`. */
  incoming?: () => Arrival[]
  /** See `RunOptions.toolGate`. */
  toolGate?: ToolGate
  /** See `RunOptions.origin`. */
  origin?: TurnOrigin
  maxRounds: number
  /** Goal mode: the loop sends the agent back to work until it resolves the goal. */
  goal: GoalState | null
  /** Accumulates the run's token usage as it goes, so a caller still has the count when the loop throws. */
  usage?: TokenUsage
  onText: (delta: string) => void
  onReasoning: (delta: string) => void
}

export interface LoopOutcome {
  /** Everything the model said, across rounds. */
  text: string
  /** What it said in its last round that said anything: the turn's answer, without "Writing it." from before its work. */
  answer: string
  usage: TokenUsage
  turn: TurnState
  stopped: 'done' | 'plan' | 'rounds' | 'stuck' | 'goal-limit'
}

/** The longest a request waits before it is tried again. */
const RETRY_WAIT_CAP_MS = 60_000
/** How many cut-off replies one turn carries on from before the next one fails it. */
const MAX_DROPS = 3

/**
 * A reply whose connection failed after some of its text had reached the
 * transcript: the turn goes on from that text instead of failing (`dropped`).
 */
type CallResult = TurnResult | { text: string; calls: []; stop: 'dropped'; usage: TokenUsage; error: unknown }

/**
 * One model request, trying each credential in turn and retrying overloads
 * with a visible status line. A request that failed before any of its text
 * reached the transcript is retried; one that had only been thinking is too
 * (an Opus reply thinks first, and a dropped stream or a mid-reply
 * "overloaded" there used to end the whole turn). With `continueDropped`, one
 * cut off after its text began comes back as `dropped`, for the loop to carry
 * on from; retrying it would repeat the text the user already saw.
 */
async function callModel(
  params: LoopParams,
  attempts: Credentials[],
  messages: NeutralMessage[],
  note: (text: string) => void,
  continueDropped = false
): Promise<CallResult> {
  let lastError: unknown
  for (let k = 0; k < attempts.length; k++) {
    for (let retry = 0; retry <= 3; retry++) {
      let streamed = false
      let said = ''
      const turn: TurnRequest = {
        provider: params.provider,
        modelId: params.modelId,
        model: params.model,
        credentials: attempts[k],
        system: params.system,
        messages,
        tools: params.tools.map(toSpec),
        effort: params.request.effort,
        signal: params.signal,
        cacheKey: params.request.chatId,
        agentic: params.request.mode === 'work',
        cwd: params.cwd,
        turnId: params.request.messageId,
        onText: (delta) => {
          streamed = true
          said += delta
          params.onText(delta)
        },
        onReasoning: (delta) => {
          params.onReasoning(delta)
        }
      }
      try {
        return await params.adapter.turn(turn)
      } catch (error) {
        lastError = error
        if (params.signal.aborted) throw error
        // A local model still reading a long prompt after 5 minutes would take
        // as long again on every retry, and it is not "unreachable" either.
        if (params.provider.local && isHeadersTimeout(error)) throw new Error(HEADERS_TIMEOUT_MESSAGE)
        // A local runtime that is not running will not start by itself while
        // we wait; say so now instead of after three backoffs.
        if (params.provider.local && (isRefused(error) || /ECONNREFUSED|fetch failed/i.test(`${error instanceof Error ? error.message : ''} ${String((error as { cause?: unknown })?.cause ?? '')}`))) {
          const where = params.provider.baseUrl.replace(/\/v1\/?$/, '')
          throw new Error(`Couldn't reach ${params.provider.name} at ${where}. Start it and try again.`)
        }
        // The same for a server of the user's own on this computer or the
        // network (a custom provider): it said "The provider is busy" through
        // three retries, about 22 seconds, before saying it wasn't there.
        const refused = isRefused(error)
        if (refused && targetsPrivateNetwork(attempts[k].baseUrl ?? params.provider.baseUrl)) throw error
        if (isAuthError(error) && k < attempts.length - 1) {
          note('That key was rejected — trying the next saved key.')
          break
        }
        // The model can't take images: leave them out, for this request and
        // every later one this session, and ask again at once.
        if (!streamed && isImageUnsupported(error) && stripImages(messages)) {
          textOnlyModels.add(`${params.provider.id}::${params.modelId}`)
          note(`${params.model?.label ?? params.modelId} can't see images, so they were left out. Pick a model that can see images to work from screenshots.`)
          retry--
          continue
        }
        if (streamed && continueDropped && isRetryable(error) && said.trim()) {
          return { text: said, calls: [], stop: 'dropped', usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, error }
        }
        if (!streamed && retry < 3 && isRetryable(error)) {
          const asked = error instanceof ProviderHttpError ? error.retryAfterMs : undefined
          // Told to wait longer than a retry ever waits (a day's limit answers
          // with hours): every retry would be refused too, so say so now
          // instead of after three minutes of "Thinking".
          if (asked !== undefined && asked > RETRY_WAIT_CAP_MS) throw error
          const wait = Math.min(asked ?? [2000, 6000, 15000][retry], RETRY_WAIT_CAP_MS)
          const status = error instanceof ProviderHttpError ? ` (${error.status})` : ''
          const cutOff = error instanceof Error && /stream ended before/.test(error.message)
          const why =
            error instanceof Error && error.name === 'ClaudeAgentError'
              ? 'Claude Code stopped'
              : cutOff
                ? 'The reply was cut off'
                : refused
                  ? `Couldn't connect to ${params.provider.name}`
                  : `The provider is busy${status}`
          note(`${why} — retrying in ${Math.round(wait / 1000)}s.`)
          await sleep(wait, params.signal)
          continue
        }
        throw error
      }
    }
  }
  throw lastError
}

async function runTool(
  params: LoopParams,
  turn: TurnState,
  guard: CallGuard,
  tool: AgentTool | undefined,
  call: { id: string; name: string; input: Record<string, unknown> }
): Promise<NeutralToolResult & { status: 'done' | 'denied' | 'error' }> {
  const { emit, request } = params
  emit({ type: 'tool-call', messageId: request.messageId, toolId: call.id, name: call.name, input: call.input })

  /** Set once the call is known to change something; those, and every refusal, go to the audit log. */
  let changes = false
  /** What a whole-file write found at its path, for the transcript's diff. */
  let replaced: string | null | undefined
  /** `forModel` replaces what the model is sent; the user always sees `output`. */
  const finish = (
    output: string,
    status: 'done' | 'denied' | 'error',
    images: NeutralImage[] = [],
    forModel = output
  ): NeutralToolResult & { status: 'done' | 'denied' | 'error' } => {
    if (changes || status === 'denied') {
      audit(
        'agent.tool',
        {
          tool: call.name,
          status,
          chatId: request.chatId,
          ...(auditIncludesToolInputs() ? { input: call.input } : {})
        },
        { via: params.unattended ? `agent:${params.unattended}` : 'agent', outcome: status === 'denied' ? 'denied' : status === 'error' ? 'failure' : 'success' }
      )
    }
    const paths = images.map(saveImage)
    emit({
      type: 'tool-result',
      messageId: request.messageId,
      toolId: call.id,
      output,
      status,
      ...(paths.length ? { images: paths } : {}),
      ...(replaced !== undefined ? { before: replaced } : {})
    })
    return { id: call.id, name: call.name, output: forModel, status, ...(images.length ? { images } : {}), ...(status === 'error' ? { isError: true } : {}) }
  }

  const refusal = guard.refuse(call.name, call.input)
  if (refusal) return finish(refusal, 'error')

  if (!tool) {
    const names = params.tools.map((t) => t.name).join(', ')
    return finish(`Unknown tool "${call.name}". Available tools: ${names || 'none'}.`, 'error')
  }
  if ('__invalid_json' in call.input) {
    return finish(`Your arguments were not valid JSON: ${String(call.input.__invalid_json).slice(0, 500)}. Re-issue the call with valid JSON.`, 'error')
  }
  const policy: RunPolicy = {
    readOnly: params.readOnly,
    // An organization's policy can hold autonomous runs to `safe` (enterprise/policy.ts).
    unattended: params.unattended ? clampUnattended(params.unattended) : undefined,
    allowOnce: params.allowOnce,
    toolGate: params.toolGate,
    origin: params.origin
  }
  const ctx: ToolContext = {
    request,
    turn,
    cwd: params.cwd,
    signal: params.signal,
    emit,
    toolId: call.id,
    depth: params.depth,
    readOnly: params.readOnly,
    settings: params.settings,
    liveSettings: params.liveSettings,
    progress: (output) => emit({ type: 'tool-progress', messageId: request.messageId, toolId: call.id, output }),
    // A tool's own confirmation is for something it judged serious: unless it
    // says otherwise, full access never answers it on the user's behalf.
    confirm: (title, detail, summary, critical = true, before, agent) => params.approver(title, detail, summary, critical, before, agent),
    policy
  }

  changes = isMutating(tool, call.input, ctx)
  // Every rule about whether this call may run — plan mode, a guest's cap,
  // who the work came from, the unattended policy or the approval mode, and
  // the tool's own risk — is in agent/policy.ts, shared with sub-agents and
  // the CLI. The approval mode is read live: what may run without asking
  // follows the composer's permission picker mid-turn.
  const facts = await callFacts(tool, call.input, ctx, params.settings)
  const approvalMode = (params.liveSettings?.() ?? params.settings).approvalMode
  const decision = decide(tool, call.input, facts, policy, approvalMode)
  if (decision.kind === 'deny') return finish(decision.reason, 'denied')
  // What can't be undone is asked about as critical: full access never
  // answers it on the user's behalf.
  if (decision.kind === 'ask') {
    // A write that replaces a file shows what it takes away, not only what it puts there.
    const before = tool.replaces ? await tool.replaces(call.input, ctx).catch(() => undefined) : undefined
    if (!(await params.approver(call.name, call.input, tool.describe?.(call.input), facts.catastrophic, before))) return finish(USER_DENIED, 'denied')
  }

  const mutating = decision.mutating
  params.onToolRun?.(call.name, mutating)
  let output: string
  let status: 'done' | 'error'
  let images: NeutralImage[] | undefined
  try {
    const result = await unlessAborted(Promise.resolve(tool.run(call.input, ctx)), params.signal)
    const normalized = typeof result === 'string' ? { text: result } : result
    output = capOutput(normalized.text || '(no output)')
    status = normalized.isError ? 'error' : 'done'
    images = normalized.images
    replaced = normalized.before
  } catch (error) {
    if (params.signal.aborted) return finish('Stopped by the user.', 'error')
    // Reported to the model rather than failing the turn: models routinely
    // recover by trying different arguments.
    output = `Error: ${error instanceof Error ? error.message : String(error)}`
    status = 'error'
  }

  // Goal evidence: a change is a successful mutating call; running a command
  // or looking at anything counts as checking — `npm test` is how most work
  // gets checked, and a command's non-zero exit is still a result. A call
  // that failed outright neither changed nor checked anything.
  if (!WORKFLOW_TOOLS.has(call.name) && status === 'done') {
    const evidence = (turn.evidence ??= { seq: 0 })
    evidence.seq++
    if (mutating && call.name !== 'run_command') evidence.lastChange = { seq: evidence.seq, tool: call.name }
    else evidence.lastCheck = evidence.seq
  }

  const note = guard.record(call.name, call.input, status, output, mutating)
  const repeat =
    status === 'done' && !mutating && !images?.length ? guard.dedupe(call.name, call.input, call.id, output, params.messages) : null
  return finish(output, status, images, repeat ?? (note ? output + note : output))
}

/**
 * True when a reply's ending is a plan for work it has not done: the last
 * stretch says what it will do next and asks the user nothing.
 */
export function announcesIntent(text: string): boolean {
  const tail = text.trim().slice(-280)
  if (!tail || /\?\s*$/.test(tail)) return false
  if (WAITS_ON_USER.test(text.trim().slice(-700))) return false
  return /\b(I'll|I will|I'm going to|Let me|Next,? I|Now I'll|I need to|I should)\b|(^|\n)\s*(Steps?|Plan):|(^|\n)\s*1\.\s+(Create|Make|Write|Add|Run|Check|Open|Build)/i.test(tail)
}

/**
 * A reply that ends waiting on the user ("once you approve it, I'll post
 * it", "I'll check the thread every three hours", "let me know") hasn't left
 * work undone. Nudged to go ahead, a worker took the nudge for the user's
 * yes: it posted publicly, and replied to an email, before anyone approved.
 */
const WAITS_ON_USER =
  /\b(once|when|after|if|until) you(?:'ve|'re|'d| have| are| had)?\b|\byour (ok|okay|approval|go-ahead|answer|reply|sign-in|confirmation|decision|say-so)\b|\bapproval (request|card)\b|\b(let me know|just say|tell me|reply with|waiting (for|on) (you|your))\b|\b(I'll|I will|and will|then)\s+(check (back|again|in)\b|check\b[^.\n]*\b(every|daily|hourly|later|tomorrow|tonight)\b|keep (an eye|watching|checking)|watch\b|let you know|tell you|report back|ping you|wait\b)/i

/**
 * The nudge after a reply that announced work and stopped. It says plainly
 * it is Eaon's and not the user's, so it can't stand in for an answer the
 * reply was waiting for.
 */
export const GO_AHEAD_NUDGE =
  "[Eaon, not the user] Your reply says what you'll do next, but you stopped without doing it. If it needs nothing from the user, do it now with your tools, then report back. If you are waiting for the user (an answer, an approval, a sign-in), end your turn instead: this message is not their answer."

export async function runLoop(params: LoopParams): Promise<LoopOutcome> {
  const { messages, signal, request, emit } = params
  const turn: TurnState = { notes: [] }
  const guard = new CallGuard()
  const usage = params.usage ?? emptyUsage()
  const attempts = await credentialAttempts(params.provider)
  const window = contextWindowFor(params.provider, params.modelId, params.model)
  const toolsByName = new Map(params.tools.map((tool) => [tool.name, tool]))
  /**
   * Call ids already in the transcript. Some runtimes number calls per
   * response ("call_0") or derive the id from the call, so a call repeated
   * later repeats its id — and its result then landed on the earlier call's
   * card while its own stayed "running", and was replayed as interrupted.
   */
  const callIds = new Set(messages.flatMap((m) => (m.role === 'assistant' ? m.calls.map((c) => c.id) : [])))
  /** Where this turn's own messages begin, after the history it was given. */
  const turnStart = messages.length
  // Kept in the turn's thoughts, and said in the conversation at once: while
  // the turn runs its newest thought only reads "Thinking", so a retry's wait
  // ("The provider is busy (429) — retrying in 60s.") showed only afterwards.
  const note = (text: string): void => {
    params.onReasoning(`\n${text}\n`)
    if (params.depth === 0) emit({ type: 'notice', messageId: request.messageId, text })
  }
  let text = ''
  let answer = ''
  let goalIterations = 0
  let emptyNudges = 0
  /** Replies cut off by a dropped connection that the turn went on from. */
  let drops = 0
  let announcedNudged = false
  let planNudged = false
  let roundsSincePlan = 0
  let goal = params.goal
  const startedAt = Date.now()
  // A goal with an end time is bounded by that time, not by how often it was sent back.
  const goalIterationsLeft = (): boolean => Boolean(goal?.until) || goalIterations < params.settings.work.goalMaxIterations
  /** Why an active goal run must stop now, or null. A pause or spent budget is honoured between rounds, not only when the model stops. */
  const goalStop = (atContinuation: boolean): string | null =>
    pausedGoals.has(request.messageId)
      ? 'paused by you'
      : atContinuation && !goalIterationsLeft()
        ? `continuation limit of ${params.settings.work.goalMaxIterations} reached`
        : goalBudgetExceeded(params.settings, startedAt, usage, Date.now(), goal?.until ?? null)
  const pauseGoalRun = (reason: string): LoopOutcome => {
    const byUser = pausedGoals.has(request.messageId)
    // A worker's goal outlives the turn: its engine starts the next one (or
    // pauses it there), so only this turn ends, and the goal stays active.
    const turnOnly = Boolean(request.workerId) && !byUser
    note(byUser ? 'Goal paused.' : turnOnly ? `Ending this turn: ${reason}.` : `Goal paused: ${reason}. Resume it to keep going.`)
    emit({
      type: 'goal',
      messageId: request.messageId,
      chatId: request.chatId,
      goal: { ...goal!, status: turnOnly ? 'active' : 'paused', ...(byUser || turnOnly ? {} : { summary: reason }) }
    })
    return { text, answer, usage, turn, stopped: 'goal-limit' }
  }
  const goalActive = (): boolean => params.depth === 0 && goal?.status === 'active' && !turn.goalResolution && !turn.yielded && !signal.aborted

  for (let round = 0; round < params.maxRounds; round++) {
    if (round > 0 && goalActive()) {
      const reason = goalStop(false)
      if (reason) return pauseGoalRun(reason)
    }
    // Providers that cannot clear stale tool output server-side get it pruned
    // here, in large batches, once the transcript nears the window.
    if (round > 0 && !params.adapter.managesContext) {
      pruneInFlight(messages, Math.floor(window * 0.55))
      pruneImages(messages)
    }

    if (textOnly(params)) stripImages(messages)
    const result = await callModel(params, attempts, messages, note, drops < MAX_DROPS)
    addUsage(usage, result.usage)
    if (result.stop === 'dropped') {
      // What it said stays (the user saw it); it goes on from there.
      drops++
      text = text && result.text ? `${text}\n\n${result.text}` : text + result.text
      note('The connection dropped mid-reply. Picking up where it stopped.')
      messages.push({ role: 'assistant', text: result.text, calls: [] })
      messages.push({
        role: 'user',
        text: 'The connection dropped while you were replying, so your reply above was cut off and any tool call you were making was not run. Carry on from where it stopped, without repeating what you already said.'
      })
      continue
    }
    // How full the context is now: this call's own size, not the turn's sum.
    usage.context = callSize(result.usage)
    if (params.depth === 0) emit({ type: 'usage', messageId: request.messageId, usage: { ...usage } })

    if (result.stop === 'refusal') throw new Error(result.refusal ?? 'The model declined this request.')
    // Each call's reply is its own paragraph, so a turn that spoke, used a
    // tool and spoke again does not read as one run-on sentence.
    text = text && result.text ? `${text}\n\n${result.text}` : text + result.text
    if (result.text.trim()) answer = result.text

    if (result.stop === 'max_tokens') {
      // A call cut off mid-way may have truncated arguments; never run it.
      messages.push({ role: 'assistant', text: result.text || '(output cut off)', calls: [] })
      // A final answer cut off after tool work stands as the answer; breaking
      // out of the loop here used to report it as the round limit.
      if (result.calls.length === 0 && round > 0) return { text, answer, usage, turn, stopped: 'done' }
      messages.push({
        role: 'user',
        text: 'Your last reply hit the output limit and was cut off, so any tool call in it was not run. Continue, and split large files into several smaller write_file/edit_file calls.'
      })
      continue
    }

    // A reply that is only thinking — no text, no call — is a stall, not an
    // answer: smaller models plan the next step in their reasoning and then
    // stop. Treating it as "done" ended turns silently with nothing shown.
    // Nudge them to act, twice at most, without recording the empty turn.
    if (result.calls.length === 0 && !result.text.trim() && emptyNudges < 2 && !signal.aborted) {
      emptyNudges++
      messages.push({
        role: 'user',
        text: 'You only thought about it and did not act. Do the next step now: call a tool, or give your final answer.'
      })
      continue
    }

    for (const call of result.calls) {
      if (!call.id || callIds.has(call.id)) call.id = `${call.id || 'call'}_${randomUUID().slice(0, 8)}`
      callIds.add(call.id)
    }
    messages.push({ role: 'assistant', text: result.text, calls: result.calls, ...(result.replay ? { replay: result.replay } : {}) })

    // About to stop, but the user answered something meanwhile: it acts on
    // that now rather than in a turn of its own after this one.
    if (result.calls.length === 0 && params.depth === 0 && !signal.aborted) {
      const arrived = params.incoming?.() ?? []
      if (arrived.length > 0) {
        for (const a of arrived) if (a.note) note(a.note)
        messages.push({ role: 'user', text: arrived.map((a) => a.text).join('\n') })
        continue
      }
    }

    // The other stall: a Work reply that ends by announcing what it will do
    // ("Steps: 1. Create…", "I'll now write the file") and then stops. Once
    // per turn, and only when the reply is not a question for the user.
    if (
      result.calls.length === 0 &&
      params.request.mode === 'work' &&
      params.depth === 0 &&
      !announcedNudged &&
      !signal.aborted &&
      // A turn that put a question to the user is waiting on them, whatever its last words say.
      !messages.slice(turnStart).some((m) => m.role === 'assistant' && m.calls.some((c) => /(^|[._])ask_user$/.test(c.name))) &&
      announcesIntent(result.text)
    ) {
      announcedNudged = true
      messages.push({ role: 'user', text: GO_AHEAD_NUDGE })
      continue
    }

    // Stopping with the checklist still showing open steps: once per turn, the
    // agent marks what it finished, so the pinned plan matches the work.
    if (result.calls.length === 0 && params.depth === 0 && params.request.mode === 'work' && !planNudged && !signal.aborted && openSteps(turn.todos).length > 0) {
      planNudged = true
      messages.push({ role: 'user', text: planFinishNudge(turn.todos!) })
      continue
    }

    if (result.calls.length === 0) {
      // Goal mode: stopping is not the same as finishing.
      if (goalActive() && goal) {
        const stopReason = goalStop(true)
        if (!stopReason) {
          goalIterations++
          goal = { ...goal, iterations: goal.iterations + 1 }
          emit({ type: 'goal', messageId: request.messageId, chatId: request.chatId, goal })
          const left = goal.until ? timeLeft(goal.until) : null
          note(left ? `Continuing toward the goal (${left} left).` : `Continuing toward the goal (${goalIterations}/${params.settings.work.goalMaxIterations}).`)
          messages.push({
            role: 'user',
            text: left
              ? `Keep going toward the goal; you have ${left} left. Take the next concrete step, or call ${request.workerId ? 'sleep' : 'wait'} if you are waiting for something to happen. If it is achieved and verified, call goal_complete; if you are blocked, call goal_blocked.`
              : request.workerId
                ? // A worker waits by sleeping: the turn ends and it wakes when it said.
                  'Keep going toward the goal. Take the next concrete step, or call sleep if you are waiting for something to happen. If it is achieved and verified, call goal_complete; if you are blocked, call goal_blocked.'
                : 'Keep going toward the goal. Take the next concrete step. If it is achieved and verified, call goal_complete; if you are blocked, call goal_blocked.'
          })
          continue
        }
        return pauseGoalRun(stopReason)
      }
      return { text, answer, usage, turn, stopped: 'done' }
    }

    // Read-only calls run together; anything that changes state runs in the
    // order the model asked for it.
    const tools = result.calls.map((call) => toolsByName.get(call.name))
    const allReadOnly = tools.every((tool, i) => tool && !isMutating(tool, result.calls[i].input, { settings: params.settings, cwd: params.cwd } as ToolContext))
    const results: NeutralToolResult[] = []
    if (allReadOnly && result.calls.length > 1) {
      results.push(...(await Promise.all(result.calls.map((call, i) => runTool(params, turn, guard, tools[i], call)))))
    } else {
      for (let i = 0; i < result.calls.length; i++) {
        if (signal.aborted) break
        results.push(await runTool(params, turn, guard, tools[i], result.calls[i]))
      }
    }
    if (signal.aborted) throw new Error('aborted')
    // A plan left untouched for several rounds while steps are open: a reminder rides on the round's last result.
    roundsSincePlan = result.calls.some((c) => c.name === 'update_plan') ? 0 : roundsSincePlan + 1
    if (params.depth === 0 && roundsSincePlan >= PLAN_STALE_ROUNDS && openSteps(turn.todos).length > 0 && results.length > 0) {
      const last = results[results.length - 1]
      results[results.length - 1] = { ...last, output: last.output + planReminder(turn.todos!) }
      roundsSincePlan = 0
    }
    // Files were edited this round: the project's own check runs, and what it says when it fails goes back with the results.
    if (params.depth === 0 && params.cwd && !isRemote(params.cwd) && results.length > 0 && result.calls.some((c, i) => FILE_EDIT_TOOLS.has(c.name) && !results[i]?.isError)) {
      const checked = await checkAfterEdits(params.cwd, params.liveSettings?.() ?? params.settings, (turn.checks ??= { runs: 0, failing: false }), signal)
      if (checked) {
        const last = results[results.length - 1]
        results[results.length - 1] = { ...last, output: last.output + checked.text }
        note(checked.failed ? 'The checks found problems in the edits; the agent is fixing them.' : 'The checks pass now.')
      }
    }
    // The user answered a question while these tools ran: it rides on the
    // last result, so the agent reads it before its next step.
    if (params.depth === 0 && results.length > 0) {
      const arrived = params.incoming?.() ?? []
      if (arrived.length > 0) {
        for (const a of arrived) if (a.note) note(a.note)
        const last = results[results.length - 1]
        results[results.length - 1] = { ...last, output: `${last.output}\n\n${arrivalText(arrived)}` }
      }
    }
    messages.push({ role: 'tool', results })
    if (turn.extraUsage) {
      addUsage(usage, turn.extraUsage)
      turn.extraUsage = undefined
      if (params.depth === 0) emit({ type: 'usage', messageId: request.messageId, usage: { ...usage } })
    }

    if (turn.goalResolution && goal) {
      goal = { ...goal, status: turn.goalResolution.status, summary: turn.goalResolution.summary }
      emit({ type: 'goal', messageId: request.messageId, chatId: request.chatId, goal })
    }
    // A presented plan ends the turn: the user decides what happens next.
    if (turn.plan) return { text, answer, usage, turn, stopped: 'plan' }
    // So does a worker going to sleep: it wakes when it scheduled.
    if (turn.yielded) return { text, answer, usage, turn, stopped: 'done' }
    // Going round in circles: many rounds that changed nothing and learned nothing new.
    if (guard.endRound() >= MAX_IDLE_ROUNDS) {
      if (goalActive()) return pauseGoalRun(`no progress in the last ${MAX_IDLE_ROUNDS} steps`)
      if (params.depth === 0) {
        const tail = `\n\n_Stopped: the last ${MAX_IDLE_ROUNDS} steps changed nothing and only repeated earlier ones for the same results, so it looks stuck. Say "continue" to keep going, or say what to try instead._`
        params.onText(tail)
        text += tail
      }
      return { text, answer, usage, turn, stopped: 'stuck' }
    }
  }

  if (params.depth === 0) {
    // Chat's own small limit isn't the setting's, so only Work points at it.
    const raise = request.mode === 'work' ? ', or raise the limit in Settings → Code index' : ''
    const tail = `\n\n_Stopped after ${params.maxRounds} tool rounds. Say "continue" to keep going${raise}._`
    params.onText(tail)
    text += tail
  }
  return { text, answer, usage, turn, stopped: 'rounds' }
}

/* -------------------------------------------------------------- compaction */

/**
 * Replaces everything before the current request with a summary once the
 * conversation nears the model's window.
 *
 * "Simple compaction": the summary plus the new user message is the whole
 * next request. Keeping some recent turns verbatim alongside a summary is
 * tempting, but newer Claude models bind thinking to the full prefix it was
 * produced under and reject replayed turns whose prefix changed — and a
 * summary with a clean restart is what those models are trained to continue
 * from anyway.
 */
async function compact(
  params: Omit<LoopParams, 'system' | 'tools' | 'messages' | 'maxRounds' | 'goal'>,
  messages: NeutralMessage[],
  window: number,
  usage: TokenUsage,
  onProgress: (progress: number) => void = () => {}
): Promise<string> {
  const attempts = await credentialAttempts(params.provider)
  const transcript = transcriptText(messages, Math.floor(window * 0.5 * 3.6))
  // Told in whole percents, and only forwards: a tick while the model reads,
  // and each arriving piece of the summary (shared/compaction.ts).
  const expected = expectedSummaryChars(transcript.length)
  const started = Date.now()
  let written = 0
  let told = -1
  const report = (): void => {
    const percent = Math.floor(compactionProgress(Date.now() - started, written, expected) * 100)
    if (percent > told) {
      told = percent
      onProgress(percent / 100)
    }
  }
  report()
  const ticker = setInterval(report, 250)
  try {
    const result = await callModel(
      {
        ...params,
        system: COMPACTION_PROMPT,
        tools: [],
        messages: [],
        maxRounds: 1,
        goal: null,
        onText: (delta: string) => {
          written += delta.length
          report()
        },
        onReasoning: () => {}
      } as LoopParams,
      attempts,
      [{ role: 'user', text: `${transcript}\n\n---\nWrite the summary now.` }],
      () => {}
    )
    // The summary request reads up to half the window; it is part of what the turn cost.
    addUsage(usage, result.usage)
    return result.text.trim()
  } finally {
    clearInterval(ticker)
  }
}

/* ------------------------------------------------------------- entry point */

export interface RunOptions {
  /** Headless runs (scheduled tasks) answer approvals themselves. */
  approver?: Approver
  signal?: AbortSignal
  /** Set by scheduled tasks; decides mutating calls without asking anyone. */
  unattended?: UnattendedPolicy
  /**
   * For an unattended run: the user approved this exact call in advance (a
   * worker's answered ask_user). Consulted only where the call would be
   * refused; true spends that approval.
   */
  allowOnce?: (tool: string, input: Record<string, unknown>) => boolean
  /**
   * Told as each tool is about to run (after any approval), and whether the
   * call changes things outside the conversation. A worker's run records it,
   * so a run cut off by a crash is never replayed if it may already have acted.
   */
  onToolRun?: (name: string, mutating: boolean) => void
  /**
   * What reached the agent while it worked and shouldn't wait for the next
   * turn: a worker's question the user just answered. Read after each step's
   * tools run, riding on that step's last result, and once more before the
   * turn would end, so the agent acts on it in this turn. Whatever it takes
   * is gone from the caller's side; the top-level agent only.
   */
  incoming?: () => Arrival[]
  /**
   * Refuses a tool call outright, whatever it is: a reason for the model, or
   * null to let the usual rules decide. A worker answering a guest in a chat
   * app uses it to hold the turn to what that guest may do.
   */
  toolGate?: ToolGate
  /**
   * Who the turn's work came from. A worker's turn that carries a guest's
   * message, or work a colleague handed over, sets it so nothing in the turn
   * can spend the user's money. Unset means the user.
   */
  origin?: TurnOrigin
  /**
   * Which tools to offer at all. A run that may only use a few (a trading
   * session) leaves the rest out of the request: the gate still refuses them,
   * but their schemas would cost tokens on every call and tempt the model.
   */
  offer?: (name: string) => boolean
}

export interface RunOutcome {
  text: string
  /** The last round's words, when Eaon's own loop ran: what a status line should sum up. */
  answer?: string
  error?: string
  usage: TokenUsage
  /** Stopped before it finished — Stop, Emergency Stop, or the caller's own signal. */
  cancelled?: boolean
}

/** Each chat's own conversation on an agent engine (a Codex thread), so the next message continues it. */
const ENGINE_SESSIONS = 'chat-engine-sessions.json'
type EngineSessions = Record<string, Partial<Record<EngineId, string>>>

/**
 * A Chat turn on an agent engine (Codex) rather than Eaon's own loop. It is
 * registered as a run like any other, so Stop, "which reply is being
 * written" and the approval dialog behave the same; see agent/engineChat.ts.
 */
async function runOnEngine(request: StreamRequest, engineId: EngineId, emit: (event: StreamEvent) => void, options: RunOptions): Promise<RunOutcome> {
  const controller = new AbortController()
  const forwardAbort = (): void => controller.abort()
  if (options.signal?.aborted) controller.abort()
  else options.signal?.addEventListener('abort', forwardAbort, { once: true })
  controller.signal.addEventListener('abort', () => (cancelApprovals(request.messageId), cancelQuestions(request.messageId)), { once: true })
  activeRuns.set(request.messageId, controller)
  holdAwake()
  try {
    const settings = store.getSettings()
    // Codex and Claude Code start on the other machine (engines/remote.ts); the others run only here.
    if ((request.cloud || (request.cwd && isRemote(request.cwd))) && !engineAdapter(engineId)?.remote) {
      throw new Error('This agent runs only on this computer, so it can’t work on another machine. Pick Codex, Claude or one of Eaon’s providers for this chat.')
    }
    const cwd = await ensureWorkFolder(request.cwd, settings)
    const outcome = await runEngineChat(
      { request, engine: engineId, cwd, settings, signal: controller.signal, emit },
      {
        adapter: (id) => engineAdapter(id),
        session: (chatId, id) => store.getJson<EngineSessions>(ENGINE_SESSIONS, {})[chatId]?.[id] ?? null,
        saveSession: (chatId, id, sessionId) => {
          const all = store.getJson<EngineSessions>(ENGINE_SESSIONS, {})
          const mine = { ...all[chatId] }
          if (sessionId) mine[id] = sessionId
          else delete mine[id]
          all[chatId] = mine
          store.setJson(ENGINE_SESSIONS, all)
        },
        ask: (tool, input, summary) => (controller.signal.aborted ? Promise.resolve(false) : requestApproval(request.messageId, tool, input, emit, summary)),
        record: (account, model, used) => recordUsage(account, model, used, new Date(), 'chat')
      }
    )
    return { text: outcome.text, usage: outcome.usage, ...(outcome.error ? { error: outcome.error } : {}), ...(controller.signal.aborted ? { cancelled: true } : {}) }
  } finally {
    options.signal?.removeEventListener('abort', forwardAbort)
    activeRuns.delete(request.messageId)
    holdAwake()
  }
}

/**
 * One run: a turn on Eaon's own loop, or on an agent engine. A Work task, a
 * worker's turn or a scheduled task that called a tool, and a Chat turn on an
 * engine that did, are counted as agent runs for Settings → Usage and the
 * Tokn profiles (features/usage/agentRuns.ts).
 */
export async function runAgent(request: StreamRequest, emit: (event: StreamEvent) => void, options: RunOptions = {}): Promise<RunOutcome> {
  const onEngine = Boolean(request.engine && request.engine !== 'native')
  if (request.rawSystem === undefined) noteProjectRun(request.cwd)
  const run = trackAgentRun(request.rawSystem !== undefined ? null : agentRunSource(request.mode, onEngine, usageSource()), emit)
  // Every request this run makes (the loop, sub-agents, compaction) is counted for the run's project folder.
  const go = (): Promise<RunOutcome> => (onEngine ? runOnEngine(request, request.engine as EngineId, run.emit, options) : runOwnLoop(request, run.emit, options))
  try {
    return await (request.rawSystem !== undefined ? go() : withUsageProject(request.cwd ?? '', go))
  } finally {
    run.finish()
  }
}

async function runOwnLoop(request: StreamRequest, emit: (event: StreamEvent) => void, options: RunOptions): Promise<RunOutcome> {
  const usage = emptyUsage()
  // A session in a cloud environment runs its agent there; Eaon's own loop would run here, and stop with this computer.
  if (request.cloud) {
    const error = CLOUD_NEEDS_ENGINE
    emit({ type: 'error', messageId: request.messageId, error })
    return { text: '', error, usage }
  }
  const provider = getProvider(request.providerId)
  if (!provider) {
    const error = `Unknown provider "${request.providerId}"`
    emit({ type: 'error', messageId: request.messageId, error })
    return { text: '', error, usage }
  }

  const controller = new AbortController()
  const forwardAbort = (): void => controller.abort()
  if (options.signal?.aborted) controller.abort()
  else options.signal?.addEventListener('abort', forwardAbort, { once: true })
  // However the run is stopped, nothing may stay parked on an approval.
  controller.signal.addEventListener('abort', () => (cancelApprovals(request.messageId), cancelQuestions(request.messageId)), { once: true })
  activeRuns.set(request.messageId, controller)
  if (request.goal?.status === 'active' && request.goal.until) untilRuns.add(request.messageId)
  holdAwake()
  let text = ''
  // Whether a tool has been called this turn: a turn sent again after
  // compacting must not run a call twice.
  let called = false
  const emitTurn = (event: StreamEvent): void => {
    if (event.type === 'tool-call') called = true
    emit(event)
  }

  try {
    // Stopped while the run was being set up: end it here, as cancelled.
    if (controller.signal.aborted) throw new Error('aborted')
    const settings = store.getSettings()
    const raw = request.rawSystem !== undefined
    const mode = request.mode
    const cwd = mode === 'work' && !raw ? await ensureWorkFolder(request.cwd, settings) : ''
    const readOnly = mode === 'work' && (request.work.plan || Boolean(request.work.ask))
    const query: ToolQuery = { mode, cwd: cwd || null, depth: 0, readOnly, settings, request }
    // Ask has no plan to present: the tool isn't offered, so a model can't end its answer on one.
    const asking = mode === 'work' && Boolean(request.work.ask) && !request.work.plan
    const offered = raw ? [] : toolsFor(query).filter((tool) => !(asking && tool.name === 'present_plan'))
    const tools = options.offer ? offered.filter((tool) => options.offer!(tool.name)) : offered
    const system = raw
      ? (request.rawSystem ?? '')
      : mode === 'chat'
        ? chatSystemPrompt(request.projectInstructions, tools.some((t) => t.name === 'web_search'))
        : workSystemPrompt({
            cwd,
            projectInstructions: request.projectInstructions,
            guidance: guidanceFor(query, options.offer),
            swarm: request.work.swarm && !readOnly,
            plan: Boolean(request.work.plan),
            extraRoots: workspaceRoots(cwd),
            ask: Boolean(request.work.ask),
            goal: request.goal,
            autonomy: settings.approvalMode === 'full' && !options.unattended,
            // A worker speaks as itself rather than as the generic agent.
            ...(request.persona ? { roleBrief: request.persona } : {})
          })

    // By id or by an alias folded into it (a dated snapshot chosen before it was folded).
    const model = findModel(provider.models, request.modelId)
    const window = contextWindowFor(provider, request.modelId, model)
    await prepareAttachments(request.history)
    const built = buildHistory(request.history, request.summary, settings.context.keepFullToolTurns)
    let messages = built.messages

    const base = {
      request,
      provider,
      adapter: adapterFor(provider),
      modelId: request.modelId,
      model,
      cwd,
      depth: 0,
      readOnly,
      settings,
      signal: controller.signal,
      emit: emitTurn,
      // A tool still finishing after Stop (see unlessAborted) may ask late;
      // the answer is no, and the dialog is never shown.
      // Interactive turns follow the permission picker as it changes; a
      // scheduled run keeps the policy it started with.
      ...(options.unattended ? {} : { liveSettings: () => store.getSettings() }),
      approver:
        options.approver ??
        ((tool: string, input: Record<string, unknown>, summary?: string, critical?: boolean, before?: string | null, agent?: string) =>
          controller.signal.aborted ? Promise.resolve(false) : requestApproval(request.messageId, tool, input, emit, summary, critical, before, agent)),
      unattended: options.unattended,
      allowOnce: options.allowOnce,
      onToolRun: options.onToolRun,
      incoming: options.incoming,
      toolGate: options.toolGate,
      origin: options.origin,
      onText: (delta: string) => {
        text += delta
        emit({ type: 'delta', messageId: request.messageId, text: delta })
      },
      onReasoning: (delta: string) => emit({ type: 'reasoning', messageId: request.messageId, text: delta })
    }

    // A worker's thread never ends, so it always compacts whatever the chat
    // setting says — otherwise it would outgrow the model and stop.
    const mayCompact = !raw && (settings.context.autoCompact || Boolean(request.workerId))
    let compacted = false
    /**
     * Replaces everything before the newest message with a summary, telling
     * the strip above the message box how far it has got. A summary that
     * fails leaves the conversation as it was; the turn goes on without it.
     */
    const compactNow = async (): Promise<boolean> => {
      const last = messages[messages.length - 1]
      const older = messages.slice(0, -1)
      const throughMessageId = built.sourceIds[built.sourceIds.length - 2]
      const covered = Math.max(1, request.history.length - 1)
      const tell = (progress: number, state: 'running' | 'done' | 'failed'): void =>
        emit({ type: 'compacting', messageId: request.messageId, chatId: request.chatId, progress, state, covered })
      let summary = ''
      try {
        summary = await compact(base, older, window, usage, (progress) => tell(progress, 'running'))
      } catch (error) {
        if (controller.signal.aborted) throw error
      }
      if (!summary) {
        tell(0, 'failed')
        return false
      }
      tell(1, 'done')
      if (throughMessageId && throughMessageId !== 'summary' && throughMessageId !== 'placeholder') {
        emit({ type: 'compacted', messageId: request.messageId, chatId: request.chatId, summary, throughMessageId })
      }
      messages = [{ role: 'user', text: `Summary of the conversation so far:\n${summary}` }, last]
      compacted = true
      return true
    }

    // Compact before sending when this request would crowd the window.
    const overhead = estimateTokens(system) + estimateTokens(JSON.stringify(tools.map(toSpec)))
    if (mayCompact && messages.length >= 6 && overhead + estimateMessages(messages) > window * settings.context.compactAt) await compactNow()

    // A goal with an end time is bounded by that time; the usual round cap would end it hours early.
    const runsUntil = request.goal?.status === 'active' && request.goal.until && request.goal.until > Date.now()
    // 0 is no limit: the reply goes on until it is done, or stuck (runLoop).
    const steps = settings.codeIndex.maxToolRounds
    const maxRounds = raw ? 1 : mode === 'chat' ? 8 : runsUntil || steps === 0 ? 10_000 : Math.min(Math.max(steps || 40, 1), 1_000)
    // The loop adds into `usage` as it goes, so a stopped or failed run still reports what it spent.
    let outcome: LoopOutcome
    try {
      outcome = await runLoop({ ...base, system, tools, messages, maxRounds, goal: request.goal, usage })
    } catch (error) {
      // Eaon's count is an estimate: when the model says the request is too
      // long before any of the turn has happened, summarise and send it once more.
      if (!mayCompact || compacted || text || called || controller.signal.aborted || messages.length < 2 || !isContextOverflow(error)) throw error
      if (!(await compactNow())) throw error
      outcome = await runLoop({ ...base, system, tools, messages, maxRounds, goal: request.goal, usage })
    }
    // The provider answered: a failed check from before (a key since fixed) no longer applies.
    if (provider.health && !provider.health.ok) noteProviderHealth(provider.id, null)
    emit({ type: 'done', messageId: request.messageId })
    return { text: outcome.text || text, ...(outcome.answer ? { answer: outcome.answer } : {}), usage, ...(controller.signal.aborted ? { cancelled: true } : {}) }
  } catch (error) {
    if (controller.signal.aborted) {
      emit({ type: 'done', messageId: request.messageId })
      return { text, usage, cancelled: true }
    }
    // A provider failure becomes what to do about it ("Your ChatGPT session
    // expired. Sign in again."), with the raw words kept for Copy details;
    // anything else keeps its own message. The issue goes along either way:
    // an unrecognised failure (a context-length 400, say) still needs its
    // Copy details and Try again under the error.
    const issue = classifyProviderError(error, provider)
    const message = issue.kind === 'other' ? hideEaonAddress(redactSecrets(error instanceof Error ? error.message : String(error))) : issue.message
    noteProviderHealth(provider.id, issue)
    emit({ type: 'error', messageId: request.messageId, error: message, issue })
    return { text, error: message, usage }
  } finally {
    options.signal?.removeEventListener('abort', forwardAbort)
    // A session still waiting on one of this turn's calls (Claude Agent's, after a Stop, a plan or a worker's sleep) is let go.
    endAgentTurn(request.messageId)
    activeRuns.delete(request.messageId)
    untilRuns.delete(request.messageId)
    pausedGoals.delete(request.messageId)
    forgetGoalPause(request.messageId)
    holdAwake()
  }
}
