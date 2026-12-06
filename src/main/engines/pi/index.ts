import { execFile } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import type { EngineModel, EngineModels, EngineStatus } from '@shared/engines'
import type { EffortLevel } from '@shared/types'
import { RpcChild, type RpcExit } from '../../features/eaonCode/rpc'
import { spawnSpec } from '../../features/eaonCode/locate'
import { EngineError, type EngineAccess, type EngineAdapter, type EngineErrorKind, type EngineTurnInput, type EngineTurnResult } from '../types'
import { approvalExtension, PI_READ_ONLY_TOOLS } from './extension'
import { PiTurn, type PiUiRequest } from './turn'

/**
 * pi (github.com/earendil-works/pi) as an Eaon engine: the user's own
 * install, with their own providers and sign-ins, driven through the RPC mode
 * its maker documents for IDEs and other apps (docs/cli-integration.md,
 * docs/rpc.md). pi makes every model request itself.
 *
 * Each conversation is one of pi's own sessions, filed where pi files them,
 * so the same conversation opens in pi's terminal (`pi --session <file>`),
 * and the ADE finds it there too. Its process is kept between turns for a
 * while; a later turn on a process that has gone resumes the session file.
 *
 * pi doesn't ask before it runs a tool, so Eaon loads one extension of its
 * own (extension.ts) that puts each call that can change something to Eaon's
 * approval policy. Read-only access starts pi with its read-only tools only.
 */

const STATUS_FRESH_MS = 5 * 60_000
const SESSION_IDLE_MS = 10 * 60_000
const COMMAND_MS = 30_000
const LOGIN_WAIT_MS = 5 * 60_000
const LOGIN_POLL_MS = 3_000
/** An older pi without `agent_settled`: a run that ended without a retry and nothing after it this long is over. */
const SETTLE_GRACE_MS = 1_500

export const PI_INSTALL = 'npm install -g @earendil-works/pi-coding-agent'
export const PI_DOCS = 'https://github.com/earendil-works/pi'

/** Eaon's effort levels as pi's thinking levels (docs/rpc-commands.md set_thinking_level). */
const THINKING: Record<EffortLevel, string> = {
  none: 'off',
  minimal: 'minimal',
  light: 'low',
  medium: 'medium',
  high: 'high',
  'extra-high': 'xhigh',
  ultra: 'max'
}

export interface PiEngineDeps {
  /** The executable for a name, on the user's PATH; null when it isn't there. */
  which: (bin: string) => string | null
  env: () => NodeJS.ProcessEnv
  /** A folder of Eaon's for the approval extension and the checks' empty working folder. */
  dataDir: () => string
  /** Opens the user's terminal running `command`, for pi's own sign-in. */
  openTerminal: (command: string, title: string) => Promise<void>
  now?: () => number
}

/** A model as pi's `get_available_models` reports it (docs/rpc-commands.md, Model object). */
interface PiModel {
  id: string
  name?: string
  provider: string
  reasoning?: boolean
  input?: string[]
}

interface Live {
  rpc: RpcChild
  /** pi's session file: the conversation's id in Eaon. */
  sessionId: string
  model: string | null
  thinking: string | null
  access: EngineAccess
  /** The turn listening now, if any. */
  turn: PiTurn | null
  queue: Promise<unknown>
  idle: ReturnType<typeof setTimeout> | null
  exit: RpcExit | null
}

const EMPTY_USAGE = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }

/** "anthropic/claude-sonnet-5" → { provider: "anthropic", modelId: "claude-sonnet-5" }. */
export function splitModel(id: string): { provider: string; modelId: string } | null {
  const at = id.indexOf('/')
  return at > 0 ? { provider: id.slice(0, at), modelId: id.slice(at + 1) } : null
}

/** pi's models as Eaon's, its current one marked default; the first entry is pi's own choice. */
export function modelsOf(models: PiModel[], current: string | null, retrievedAt: number): EngineModel[] {
  const source = { kind: 'engine-live' as const, retrievedAt }
  const own: EngineModel = { id: '', label: 'Default', description: 'What pi is set to use', efforts: [], defaultEffort: null, vision: null, isDefault: true, source }
  return [
    own,
    ...models.map((m) => {
      const id = `${m.provider}/${m.id}`
      return {
        id,
        label: m.name || m.id,
        description: m.provider,
        efforts: m.reasoning ? (['none', 'minimal', 'light', 'medium', 'high', 'extra-high', 'ultra'] as EffortLevel[]) : [],
        defaultEffort: m.reasoning ? ('medium' as EffortLevel) : null,
        vision: Array.isArray(m.input) ? m.input.includes('image') : null,
        isDefault: id === current,
        source
      }
    })
  ]
}

/** What kind of failure pi's words describe, so the UI offers the right fix. */
export function classifyMessage(message: string): EngineErrorKind {
  if (/no api key|api key|unauthori[sz]ed|\b401\b|not logged in|log ?in|credentials|expired token|invalid.*token/i.test(message)) return 'signed-out'
  if (/rate.?limit|\b429\b|quota|too many requests|usage limit/i.test(message)) return 'rate-limited'
  if (/ENOTFOUND|ECONNRESET|ECONNREFUSED|ETIMEDOUT|network|fetch failed|socket hang up/i.test(message)) return 'network'
  if (/model.*not found|unknown model|no model/i.test(message)) return 'model-unavailable'
  return 'other'
}

export class PiEngine implements EngineAdapter {
  readonly id = 'pi' as const
  private status: EngineStatus | null = null
  private models: EngineModels | null = null
  private probed: { models: PiModel[]; current: string | null; at: number } | null = null
  private readonly live = new Map<string, Live>()
  private readonly running = new Set<RpcChild>()
  private readonly listeners = new Set<(status: EngineStatus) => void>()
  private login_: { cancelled: boolean } | null = null

  constructor(private readonly deps: PiEngineDeps) {}

  private now(): number {
    return this.deps.now?.() ?? Date.now()
  }

  private path(): string | null {
    return this.deps.which('pi')
  }

  private extension(): string {
    return approvalExtension(this.deps.dataDir())
  }

  /** Starts pi's RPC mode; `onRecord` hears every event and extension request. */
  private start(command: string, cwd: string, args: string[], onRecord: (record: Record<string, unknown>) => void, onExit: (exit: RpcExit) => void = () => {}): RpcChild {
    const rpc = new RpcChild({
      command,
      args: ['--mode', 'rpc', ...args],
      cwd,
      env: { ...this.deps.env(), EAON_PI_APPROVALS: '1' },
      label: 'pi',
      onEvent: (event) => onRecord(event as Record<string, unknown>),
      onExit: (exit) => {
        this.running.delete(rpc)
        onExit(exit)
      }
    })
    this.running.add(rpc)
    return rpc
  }

  private base(path: string | null): EngineStatus {
    return {
      id: this.id,
      name: 'pi',
      installed: path !== null,
      path,
      foundIn: path ? 'PATH' : null,
      version: null,
      latestVersion: null,
      updateAvailable: false,
      outdated: false,
      minVersion: null,
      updateHint: PI_INSTALL,
      auth: { state: 'unknown', method: null, plan: null },
      error: null,
      checkedAt: this.now()
    }
  }

  /** Asks pi which models it can use, from an empty folder, keeping nothing. */
  private async probe(path: string): Promise<{ models: PiModel[]; current: string | null }> {
    const dir = this.deps.dataDir()
    const empty = `${dir}/check`
    mkdirSync(empty, { recursive: true })
    const rpc = this.start(path, empty, ['--no-session'], () => {})
    try {
      const listed = await rpc.request<{ models?: PiModel[] }>({ type: 'get_available_models' }, COMMAND_MS)
      const state = await rpc.request<{ model?: PiModel }>({ type: 'get_state' }, COMMAND_MS).catch(() => ({}) as { model?: PiModel })
      const models = (listed?.models ?? []).filter((m) => m && typeof m.id === 'string' && typeof m.provider === 'string')
      const current = state.model ? `${state.model.provider}/${state.model.id}` : null
      this.probed = { models, current, at: this.now() }
      return { models, current }
    } finally {
      await rpc.stop(1500)
    }
  }

  async detect(options: { force?: boolean } = {}): Promise<EngineStatus> {
    if (!options.force && this.status && this.now() - this.status.checkedAt < STATUS_FRESH_MS) return this.status
    const path = this.path()
    const status = this.base(path)
    if (!path) return (this.status = status)
    status.version = (await runText(path, ['--version'], this.deps.env())).trim().split(/\s+/).pop() || null
    try {
      const { models, current } = await this.probe(path)
      // pi lists the models it has credentials for: none means nothing is signed in yet.
      if (models.length === 0) {
        status.auth = { state: 'signed-out', method: null, plan: null }
      } else {
        const providers = [...new Set(models.map((m) => m.provider))]
        const lead = current ? splitModel(current)?.provider : providers[0]
        status.auth = { state: 'signed-in', method: providers.length > 1 ? `${lead} and ${providers.length - 1} more` : (lead ?? null), plan: null }
      }
    } catch (error) {
      status.error = describe(error)
    }
    return (this.status = status)
  }

  async listModels(options: { force?: boolean } = {}): Promise<EngineModels> {
    if (!options.force && this.models && this.now() - (this.models.retrievedAt ?? 0) < STATUS_FRESH_MS) return this.models
    const path = this.path()
    const at = this.now()
    let found = this.probed && this.now() - this.probed.at < STATUS_FRESH_MS ? this.probed : null
    if (!found && path) {
      try {
        await this.probe(path)
        found = this.probed
      } catch {
        found = null
      }
    }
    return (this.models = {
      engine: this.id,
      models: modelsOf(found?.models ?? [], found?.current ?? null, at),
      retrievedAt: at,
      staleBecause: found ? null : 'pi didn’t list its models.',
      ...(found && found.models.length === 0 ? { note: 'pi has no models yet. Sign in to a provider in pi with /login.' } : {})
    })
  }

  /** pi signs in in its own terminal (`/login`); Eaon opens it and waits until pi lists a model. */
  async login(): Promise<void> {
    const path = this.path()
    if (!path) throw new Error(`pi isn’t installed. Install it with ${PI_INSTALL}.`)
    const attempt = { cancelled: false }
    this.login_ = attempt
    try {
      await this.deps.openTerminal('pi', 'Sign in to pi: type /login')
      const until = this.now() + LOGIN_WAIT_MS
      while (this.now() < until) {
        await new Promise((resolve) => setTimeout(resolve, LOGIN_POLL_MS))
        if (attempt.cancelled) throw new Error('Sign-in cancelled.')
        const status = await this.detect({ force: true })
        if (status.auth.state === 'signed-in') {
          this.models = null
          for (const listener of this.listeners) listener(status)
          return
        }
      }
      throw new Error('pi isn’t signed in yet. Type /login in pi’s terminal, then check again.')
    } finally {
      if (this.login_ === attempt) this.login_ = null
    }
  }

  async cancelLogin(): Promise<void> {
    if (this.login_) this.login_.cancelled = true
  }

  subscribe(listener: (status: EngineStatus) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private signedOut(): void {
    if (!this.status) return
    this.status = { ...this.status, auth: { state: 'signed-out', method: null, plan: null }, checkedAt: this.now() }
    for (const listener of this.listeners) listener(this.status)
  }

  /** The session's process: the warm one (its model and effort brought up to date), or a new one on the session file. */
  private async open(input: EngineTurnInput, path: string): Promise<{ live: Live; replaced: boolean }> {
    const model = input.model || null
    const thinking = input.effort ? THINKING[input.effort] : null
    const warm = input.sessionId ? this.live.get(input.sessionId) : undefined
    if (warm && warm.rpc.running && warm.access === input.access) {
      if (model && warm.model !== model) {
        const pick = splitModel(model)
        if (pick) await warm.rpc.request({ type: 'set_model', ...pick }, COMMAND_MS)
        warm.model = model
      }
      if (thinking && warm.thinking !== thinking) {
        await warm.rpc.request({ type: 'set_thinking_level', level: thinking }, COMMAND_MS).catch(() => undefined)
        warm.thinking = thinking
      }
      return { live: warm, replaced: false }
    }
    if (warm) this.close(warm)
    // A session file that has gone (deleted, or another computer's) starts a new conversation.
    const resume = input.sessionId && existsSync(input.sessionId) ? input.sessionId : null
    const replaced = Boolean(input.sessionId && !resume)
    const args = [
      '-e',
      this.extension(),
      ...(resume ? ['--session', resume] : []),
      ...(model ? ['--model', model] : []),
      ...(thinking ? ['--thinking', thinking] : []),
      ...(input.access === 'read-only' ? ['--tools', PI_READ_ONLY_TOOLS.join(',')] : [])
    ]
    const holder: { live: Live | null } = { live: null }
    const rpc = this.start(
      path,
      input.cwd,
      args,
      (record) => {
        const turn = holder.live?.turn
        if (!turn) return
        if (record.type === 'extension_ui_request') void turn.uiRequest(record as unknown as PiUiRequest)
        else turn.event(record)
      },
      (exit) => {
        if (holder.live) holder.live.exit = exit
      }
    )
    try {
      const state = await rpc.request<{ sessionFile?: string; sessionId?: string }>({ type: 'get_state' }, COMMAND_MS)
      const sessionId = state?.sessionFile || resume || state?.sessionId
      if (!sessionId) throw new EngineError('engine-crashed', 'pi didn’t say which session it opened.')
      const live: Live = { rpc, sessionId, model, thinking, access: input.access, turn: null, queue: Promise.resolve(), idle: null, exit: null }
      holder.live = live
      this.live.set(sessionId, live)
      return { live, replaced }
    } catch (error) {
      await rpc.stop(1000)
      throw error
    }
  }

  private close(live: Live): void {
    if (live.idle) clearTimeout(live.idle)
    this.live.delete(live.sessionId)
    void live.rpc.stop(3000)
  }

  async runTurn(input: EngineTurnInput): Promise<EngineTurnResult> {
    const failed = (error: unknown, sessionId: string | null, rpcExit?: RpcExit | null): EngineTurnResult => {
      const kind = classify(error, rpcExit)
      if (kind === 'signed-out') this.signedOut()
      return {
        sessionId,
        text: '',
        usage: EMPTY_USAGE,
        cancelled: false,
        error: kind === 'signed-out' ? 'pi isn’t signed in to a provider for this model. Sign in in pi with /login, or pick another model.' : describe(error, rpcExit),
        errorKind: kind,
        errorDetail: [error instanceof Error ? error.message : String(error), rpcExit?.stderr].filter(Boolean).join('\n'),
        sideEffects: false,
        billing: 'unknown'
      }
    }
    const path = this.path()
    if (!path) return failed(new EngineError('not-installed', `pi isn’t installed. Install it with ${PI_INSTALL}.`), input.sessionId)
    let opened: { live: Live; replaced: boolean }
    try {
      opened = await this.open(input, path)
    } catch (error) {
      return failed(error, input.sessionId)
    }
    const { live, replaced } = opened
    if (live.idle) clearTimeout(live.idle)
    const run = live.queue.then(() => this.prompt(live, input, replaced || !input.sessionId))
    live.queue = run.catch(() => undefined)
    const result = await run.catch((error: unknown) => failed(error, live.sessionId, live.exit))
    if (live.rpc.running) {
      live.idle = setTimeout(() => this.close(live), SESSION_IDLE_MS)
      live.idle.unref?.()
    } else {
      this.close(live)
    }
    const notices = [replaced ? 'pi no longer had this conversation, so it started a new one.' : null, result.notice ?? null].filter((n): n is string => Boolean(n))
    return { ...result, ...(replaced ? { sessionReplaced: true } : {}), ...(notices.length ? { notice: notices.join(' ') } : {}) }
  }

  private async prompt(live: Live, input: EngineTurnInput, fresh: boolean): Promise<EngineTurnResult> {
    const { rpc, sessionId } = live
    const turn = new PiTurn(input.messageId, input.emit, input.approve, (record) => rpc.write(record))
    live.turn = turn
    // An older pi ends a run with `agent_end` only: settled once nothing follows it for a moment.
    let grace: ReturnType<typeof setTimeout> | null = null
    const listen = turn.event.bind(turn)
    turn.event = (record) => {
      if (record.type === 'agent_start' && grace) clearTimeout(grace)
      if (record.type === 'agent_end' && record.willRetry !== true) {
        if (grace) clearTimeout(grace)
        grace = setTimeout(() => {
          if (!turn.settled) listen({ type: 'agent_settled', aborted: turn.aborted })
        }, SETTLE_GRACE_MS)
      }
      listen(record)
    }
    let cancelled = false
    const onAbort = (): void => {
      cancelled = true
      turn.cancelPending()
      void rpc
        .request({ type: 'clear_queue' }, COMMAND_MS)
        .catch(() => undefined)
        .then(() => rpc.request({ type: 'abort' }, 60_000))
        .catch(() => undefined)
    }
    const exited = new Promise<never>((_, reject) => {
      const check = setInterval(() => {
        if (!rpc.running) {
          clearInterval(check)
          reject(new EngineError('engine-crashed', 'pi stopped unexpectedly.', live.exit?.stderr))
        }
      }, 250)
      void turn.whenSettled().then(() => clearInterval(check))
    })
    exited.catch(() => undefined)
    if (input.signal.aborted) onAbort()
    else input.signal.addEventListener('abort', onAbort, { once: true })
    try {
      // The user's project instructions or worker role, at the start of a conversation: their words, not a system prompt of Eaon's.
      const lead = fresh && input.instructions.trim() ? `${input.instructions.trim()}\n\n---\n\n` : ''
      const images = (await Promise.all(input.images.map(imageBlock))).filter((b): b is NonNullable<typeof b> => b !== null)
      const accepted = await rpc.request<{ disposition?: string }>(
        { type: 'prompt', message: `${lead}${input.text}`, ...(images.length ? { images } : {}) },
        0
      )
      // A slash command pi handled itself: no run follows.
      if (accepted?.disposition !== 'handled') await Promise.race([turn.whenSettled(), exited])
      const result: EngineTurnResult = {
        sessionId,
        text: turn.text,
        usage: turn.usage,
        cancelled: cancelled || turn.aborted,
        sideEffects: turn.sideEffects,
        billing: 'unknown',
        ...(turn.truncated ? { notice: 'pi stopped at the model’s limit for one reply.' } : {})
      }
      if (turn.error && !result.cancelled) {
        const kind = classifyMessage(turn.error)
        if (kind === 'signed-out') this.signedOut()
        return { ...result, error: `pi: ${turn.error}`, errorKind: kind, errorDetail: turn.error }
      }
      return result
    } catch (error) {
      if (cancelled) return { sessionId, text: turn.text, usage: turn.usage, cancelled: true, sideEffects: turn.sideEffects, billing: 'unknown' }
      throw error
    } finally {
      if (grace) clearTimeout(grace)
      input.signal.removeEventListener('abort', onAbort)
      live.turn = null
    }
  }

  async steer(sessionId: string, text: string): Promise<boolean> {
    const live = this.live.get(sessionId)
    if (!live?.turn || !live.rpc.running) return false
    try {
      await live.rpc.request({ type: 'steer', message: text }, COMMAND_MS)
      return true
    } catch {
      return false
    }
  }

  async dispose(): Promise<void> {
    for (const live of this.live.values()) if (live.idle) clearTimeout(live.idle)
    this.live.clear()
    await Promise.allSettled([...this.running].map((rpc) => rpc.stop(3000)))
  }
}

/** An image the user attached, as pi's image block; skipped when it can't be read. */
async function imageBlock(path: string): Promise<{ type: 'image'; mimeType: string; data: string } | null> {
  const ext = path.toLowerCase().split('.').pop() ?? ''
  const mimeType = ext === 'png' ? 'image/png' : ext === 'gif' ? 'image/gif' : ext === 'webp' ? 'image/webp' : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : null
  if (!mimeType) return null
  try {
    return { type: 'image', mimeType, data: (await readFile(path)).toString('base64') }
  } catch {
    return null
  }
}

function classify(error: unknown, exit?: RpcExit | null): EngineErrorKind {
  if (error instanceof EngineError) return error.kind
  if (exit && /ENOENT|not found/i.test(exit.stderr)) return 'not-installed'
  const message = error instanceof Error ? error.message : String(error)
  if (/did not answer/.test(message)) return 'engine-crashed'
  if (/exited|was stopped|not running/.test(message)) return 'engine-crashed'
  return classifyMessage(message)
}

function describe(error: unknown, exit?: RpcExit | null): string {
  if (error instanceof EngineError) return error.message
  if (exit && !exit.expected) return 'pi stopped unexpectedly.'
  const message = error instanceof Error ? error.message : String(error)
  return message.startsWith('pi') ? message : `pi: ${message}`
}

/** A command's output; empty when it fails. `.cmd` shims need a shell on Windows. */
function runText(command: string, args: string[], env: NodeJS.ProcessEnv): Promise<string> {
  const spec = spawnSpec(command, args)
  return new Promise((resolve) => {
    execFile(spec.command, spec.args, { env, shell: spec.shell, timeout: 15_000, windowsHide: true }, (error, stdout) => resolve(error ? '' : String(stdout ?? '')))
  })
}
