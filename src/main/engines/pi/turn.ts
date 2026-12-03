import type { StreamEvent, TokenUsage } from '@shared/types'
import type { EngineApprovalRequest } from '../types'
import { APPROVAL_TITLE, PI_READ_ONLY_TOOLS } from './extension'

/**
 * One pi prompt, as the transcript draws it: pi's session events
 * (docs/json.md) become the same events Eaon's own loop and the other engines
 * send, and its approval questions (extension.ts) go to Eaon's policy.
 */

/** How much of a tool's output to keep in the transcript. */
const OUTPUT_LIMIT = 20_000

type Rec = Record<string, unknown>
const rec = (value: unknown): Rec => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Rec) : {})
const str = (value: unknown): string | undefined => (typeof value === 'string' && value.length > 0 ? value : undefined)
const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0)

const READ_ONLY = new Set<string>(PI_READ_ONLY_TOOLS)

/** A pi tool call as one of Eaon's, so the work rows read "Read 2 files and ran a command". */
export function toolOf(toolName: string, args: unknown): { name: string; input: Record<string, unknown>; summary: string; mutating: boolean } {
  const a = rec(args)
  const path = str(a.path)
  const mutating = !READ_ONLY.has(toolName)
  switch (toolName) {
    case 'bash': {
      const command = str(a.command) ?? ''
      return { name: 'run_command', input: { command }, summary: command, mutating }
    }
    case 'read':
      return { name: 'read_file', input: { path: path ?? '', ...(a.offset !== undefined ? { offset: a.offset } : {}), ...(a.limit !== undefined ? { limit: a.limit } : {}) }, summary: path ?? 'a file', mutating }
    case 'write':
      return { name: 'write_file', input: { path: path ?? '', content: typeof a.content === 'string' ? a.content : '' }, summary: path ?? 'a file', mutating }
    case 'edit': {
      // One edit or several: the card shows the first change, and the count.
      const edits = Array.isArray(a.edits) ? a.edits.map(rec) : [{ oldText: a.oldText, newText: a.newText }]
      const first = edits[0] ?? {}
      return {
        name: 'edit_file',
        input: { path: path ?? '', old_text: str(first.oldText) ?? '', new_text: typeof first.newText === 'string' ? first.newText : '', ...(edits.length > 1 ? { edits: edits.length } : {}) },
        summary: path ?? 'a file',
        mutating
      }
    }
    case 'grep':
      return { name: 'grep', input: { pattern: str(a.pattern) ?? '', ...(path ? { path } : {}) }, summary: str(a.pattern) ?? 'a search', mutating }
    case 'find':
      return { name: 'find_files', input: { pattern: str(a.pattern) ?? '', ...(path ? { path } : {}) }, summary: str(a.pattern) ?? 'files', mutating }
    case 'ls':
      return { name: 'list_dir', input: { path: path ?? '.' }, summary: path ?? 'the folder', mutating }
    default:
      // An extension's or MCP tool: its own name, its own arguments.
      return { name: toolName || 'tool', input: a, summary: toolName || 'a tool', mutating }
  }
}

/** A tool result's text (pi results are `{ content: [{type:'text', text}], details }`). */
function resultText(result: unknown): string {
  const r = rec(result)
  const parts: string[] = []
  if (Array.isArray(r.content)) {
    for (const block of r.content) {
      const b = rec(block)
      if (b.type === 'text' && typeof b.text === 'string') parts.push(b.text)
    }
  } else if (typeof result === 'string') {
    parts.push(result)
  }
  const joined = parts.join('\n')
  return joined.length > OUTPUT_LIMIT ? `${joined.slice(0, OUTPUT_LIMIT)}\n…` : joined
}

/** The text blocks of an assistant message. */
function messageText(message: Rec): string {
  if (!Array.isArray(message.content)) return typeof message.content === 'string' ? message.content : ''
  return message.content
    .map(rec)
    .filter((b) => b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text as string)
    .join('')
}

export interface PiUiRequest {
  id: string
  method: string
  title?: string
  message?: string
}

export class PiTurn {
  /** Every word the agent wrote this turn, as it streamed. */
  private streamed = ''
  /** The last assistant message's own text: the answer. */
  private answer = ''
  /** A call that changes something ran. */
  sideEffects = false
  usage: TokenUsage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
  /** The provider's error on the last assistant message, when it ended in one. */
  error: string | null = null
  /** The run ended because it was stopped. */
  aborted = false
  /** The reply stopped at the model's output limit. */
  truncated = false
  /** pi has no more automatic work for this prompt. */
  settled = false
  private readonly denied = new Set<string>()
  private readonly waiting = new Set<() => void>()
  private readonly onSettled: Array<() => void> = []

  constructor(
    private readonly messageId: string,
    private readonly emit: (event: StreamEvent) => void,
    private readonly approve: (request: EngineApprovalRequest) => Promise<boolean>,
    /** Answers an extension dialog (`extension_ui_response`). */
    private readonly respond: (record: Rec) => void
  ) {}

  get text(): string {
    return this.answer || this.streamed
  }

  /** Resolves once pi says it has settled (`agent_settled`). */
  whenSettled(): Promise<void> {
    if (this.settled) return Promise.resolve()
    return new Promise((resolve) => this.onSettled.push(resolve))
  }

  event(record: Rec): void {
    switch (record.type) {
      case 'message_update': {
        const update = rec(record.assistantMessageEvent)
        const delta = typeof update.delta === 'string' ? update.delta : ''
        if (!delta) return
        if (update.type === 'text_delta') {
          this.streamed += delta
          this.emit({ type: 'delta', messageId: this.messageId, text: delta })
        } else if (update.type === 'thinking_delta') {
          this.emit({ type: 'reasoning', messageId: this.messageId, text: delta })
        }
        return
      }
      case 'message_end': {
        const message = rec(record.message)
        if (message.role !== 'assistant') return
        const usage = rec(message.usage)
        this.usage = {
          input: this.usage.input + num(usage.input),
          output: this.usage.output + num(usage.output),
          cacheRead: this.usage.cacheRead + num(usage.cacheRead),
          cacheWrite: this.usage.cacheWrite + num(usage.cacheWrite),
          context: num(usage.totalTokens) || undefined
        }
        const text = messageText(message)
        if (text.trim()) this.answer = text
        if (message.stopReason === 'error') this.error = str(message.errorMessage) ?? 'The model returned an error.'
        else this.error = null
        if (message.stopReason === 'aborted') this.aborted = true
        if (message.stopReason === 'length') this.truncated = true
        return
      }
      case 'tool_execution_start': {
        const id = str(record.toolCallId)
        if (!id) return
        const { name, input } = toolOf(String(record.toolName ?? ''), record.args)
        this.emit({ type: 'tool-call', messageId: this.messageId, toolId: id, name, input })
        return
      }
      case 'tool_execution_update': {
        const id = str(record.toolCallId)
        const output = resultText(record.partialResult)
        if (id && output) this.emit({ type: 'tool-progress', messageId: this.messageId, toolId: id, output })
        return
      }
      case 'tool_execution_end': {
        const id = str(record.toolCallId)
        if (!id) return
        const failed = record.isError === true
        const status = this.denied.has(id) ? 'denied' : failed ? 'error' : 'done'
        if (status === 'done' && toolOf(String(record.toolName ?? ''), record.args).mutating) this.sideEffects = true
        this.emit({ type: 'tool-result', messageId: this.messageId, toolId: id, output: resultText(record.result), status })
        return
      }
      case 'auto_retry_start':
        this.emit({ type: 'notice', messageId: this.messageId, text: `pi is trying again (${num(record.attempt)} of ${num(record.maxAttempts)})${str(record.errorMessage) ? `: ${record.errorMessage}` : ''}` })
        return
      case 'compaction_start':
        this.emit({ type: 'notice', messageId: this.messageId, text: 'pi is summarizing the conversation to make room' })
        return
      case 'agent_settled':
        this.settled = true
        if (record.aborted === true) this.aborted = true
        for (const resolve of this.onSettled.splice(0)) resolve()
        return
      default:
      // Turns, queues, session names and anything newer: nothing the transcript draws.
    }
  }

  /**
   * An extension's question. Eaon's own (extension.ts) goes to the approval
   * policy; any other dialog is declined, since nobody is at a terminal to
   * answer it. Notifications need no answer.
   */
  async uiRequest(request: PiUiRequest): Promise<void> {
    const dialog = ['select', 'confirm', 'input', 'editor'].includes(request.method)
    if (!dialog) return
    if (request.method !== 'confirm' || request.title !== APPROVAL_TITLE) {
      this.respond({ type: 'extension_ui_response', id: request.id, cancelled: true })
      return
    }
    let call: Rec = {}
    try {
      call = rec(JSON.parse(request.message ?? '{}'))
    } catch {
      /* answered below as a refusal */
    }
    const toolCallId = str(call.toolCallId)
    const { name, input, summary, mutating } = toolOf(String(call.toolName ?? ''), call.input)
    let cancel = (): void => {}
    const allowed = await new Promise<boolean>((resolve) => {
      cancel = (): void => resolve(false)
      this.waiting.add(cancel)
      this.approve({ tool: name, input, summary, mutating }).then(
        (yes) => resolve(yes === true),
        () => resolve(false)
      )
    }).finally(() => this.waiting.delete(cancel))
    if (!allowed && toolCallId) this.denied.add(toolCallId)
    this.respond({ type: 'extension_ui_response', id: request.id, confirmed: allowed })
  }

  /** The turn was stopped: every approval still waiting is answered no. */
  cancelPending(): void {
    for (const cancel of [...this.waiting]) cancel()
    this.waiting.clear()
  }
}
