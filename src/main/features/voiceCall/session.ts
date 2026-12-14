import { randomUUID } from 'node:crypto'
import {
  CALL_SAMPLE_RATE,
  callSessionPatch,
  callSessionUpdate,
  type CallEvent,
  type CallProvider,
  type VoiceCallLine,
  type VoiceCallRecord
} from '@shared/voiceCall'

/**
 * One voice call on a realtime speech-to-speech socket: the OpenAI Realtime
 * event protocol, which xAI's Grok Voice speaks too. This keeps the
 * transcript, answers the voice's function calls, tells the voice when a task
 * it handed over is done, and builds the record the thread keeps.
 *
 * Nothing here touches Electron or the network directly: the socket and the
 * worker come in as interfaces, so tests drive a whole call with fakes.
 */

/** The little of a WebSocket a call needs. */
export interface CallSocket {
  send(data: string): void
  close(): void
}

export interface SocketHandlers {
  open: () => void
  message: (data: string) => void
  /** The socket is gone. `error` says why when it wasn't a clean close. */
  close: (error: string | null) => void
}

export type OpenCallSocket = (url: string, headers: Record<string, string>, handlers: SocketHandlers) => CallSocket

/**
 * The other side of a call, as the feature wires it: a worker's engine, or
 * the ADE's terminals (voiceCall/crewCall.ts).
 */
export interface CallHost {
  /** The voice's instructions, built fresh (memory may have changed), with what was said earlier when restarting. */
  instructions(earlier: VoiceCallLine[]): string
  /**
   * Hands a task over (start_task, or send_to_agent with the terminal it's
   * for in `args`); returns the id taskFinished is later called with.
   */
  startTask(task: string, context: string, args: Record<string, unknown>): string
  /** check_work, or read_screen for the terminal in `args` (a terminal's screen is read asynchronously). */
  checkWork(args: Record<string, unknown>): string | Promise<string>
  remember(note: string): string
  record(record: VoiceCallRecord): string | null
  emit(event: CallEvent): void
  now(): number
  /** A tool of this host's own (press_keys, open_terminal…); its JSON output, or null for one it doesn't have. */
  tool?(name: string, args: Record<string, unknown>): string | Promise<string> | null
  /** What the voice is told when a task ends, in place of the worker's note. */
  taskNote?(task: string, ok: boolean, result: string, taskId: string): string
  /** Which terminal a task went to, for the card. */
  taskTerminal?(taskId: string): string | undefined
}

export interface CallOptions {
  id: string
  provider: CallProvider
  model: string
  key: string
  /** The socket URL; the provider's unless overridden for a local test server. */
  url?: string
  voice: string
  speed: number
  language: string
  open: OpenCallSocket
  host: CallHost
  /** The voice's tools: a worker's unless the call names others. */
  tools?: readonly unknown[]
}

interface ServerEvent {
  type?: string
  item_id?: string
  call_id?: string
  name?: string
  arguments?: string
  delta?: string
  transcript?: string
  text?: string
  error?: { message?: string; code?: string; type?: string } | string
  message?: string
  response?: { status?: string; status_details?: { reason?: string; error?: { message?: string } } }
}

/** Bytes per millisecond of PCM16 mono at the call's rate. */
const BYTES_PER_MS = (CALL_SAMPLE_RATE * 2) / 1000

/** A tool result is a JSON string; keep it small, it is read by a voice model. */
const output = (value: Record<string, unknown>): string => JSON.stringify(value)

export class RealtimeCall {
  readonly id: string
  private socket: CallSocket | null = null
  private readonly lines: VoiceCallLine[] = []
  private readonly tasks: { mailId: string; task: string; done: boolean }[] = []
  /** Assistant audio received per item, to know how much the user heard before cutting in. */
  private readonly audioBytes = new Map<string, number>()
  /** Things to tell the voice once it is not mid-reply (a finished task). */
  private readonly pending: string[] = []
  private connectedAt: number | null = null
  private configured = false
  private responding = false
  private userSpeaking = false
  /** A function call was answered; the voice needs a new response to carry on. */
  private followUp = false
  private hangupAfterResponse = false
  private ended = false
  private muted = false
  /** Set while a new socket replaces the old (a new voice); the old one's close is not the end. */
  private restarting = false
  private greet = true
  private voiceChangedTo: string | null = null

  constructor(private readonly options: CallOptions) {
    this.id = options.id
  }

  get voice(): string {
    return this.options.voice
  }

  start(): void {
    this.connect()
  }

  private connect(): void {
    const { provider, model, key } = this.options
    const base = this.options.url ?? provider.url
    const url = `${base}${base.includes('?') ? '&' : '?'}model=${encodeURIComponent(model)}`
    this.configured = false
    this.responding = false
    // A new session hears nobody yet; a flag left from the old one would hold back what the voice has to say.
    this.userSpeaking = false
    let socket: CallSocket | null = null
    socket = this.options.open(url, { Authorization: `Bearer ${key}` }, {
      open: () => {
        if (socket !== this.socket) return
        this.configure()
      },
      message: (data) => {
        if (socket !== this.socket) return
        this.handle(data)
      },
      close: (error) => {
        if (socket !== this.socket || this.ended) return
        this.socket = null
        this.options.host.emit({ callId: this.id, kind: 'error', message: error ?? 'The call dropped.', fatal: true })
        this.end()
      }
    })
    this.socket = socket
  }

  private send(event: Record<string, unknown>): void {
    try {
      this.socket?.send(JSON.stringify(event))
    } catch {
      /* the close handler reports a dead socket */
    }
  }

  private configure(): void {
    const instructions = this.options.host.instructions(this.restarting || this.lines.length > 0 ? this.lines : [])
    this.send(
      callSessionUpdate(this.options.provider.id, {
        instructions,
        voice: this.options.voice,
        speed: this.options.speed,
        language: this.options.language,
        ...(this.options.tools ? { tools: this.options.tools } : {})
      })
    )
  }

  /** A line of microphone audio: PCM16 mono at 24 kHz. */
  appendAudio(pcm: Uint8Array): void {
    if (!this.configured || this.muted || this.ended || pcm.byteLength === 0) return
    this.send({ type: 'input_audio_buffer.append', audio: Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength).toString('base64') })
  }

  setMuted(muted: boolean): void {
    if (this.muted === muted) return
    this.muted = muted
    // Half a word left in the buffer would otherwise be heard as a turn.
    if (muted && this.configured) this.send({ type: 'input_audio_buffer.clear' })
  }

  /** Speed and language apply from the next reply; a new voice needs a new session. */
  update(patch: { speed?: number; language?: string; voice?: string }): void {
    if (this.ended) return
    if (patch.voice && patch.voice !== this.options.voice) {
      this.options.voice = patch.voice
      this.restart(patch.voice)
      return
    }
    const change: { speed?: number; language?: string; instructions?: string } = {}
    if (typeof patch.speed === 'number' && patch.speed !== this.options.speed) {
      this.options.speed = patch.speed
      change.speed = patch.speed
    }
    if (typeof patch.language === 'string' && patch.language !== this.options.language) {
      this.options.language = patch.language
      change.language = patch.language
      change.instructions = this.options.host.instructions(this.lines)
    }
    if (Object.keys(change).length > 0 && this.configured) this.send(callSessionPatch(this.options.provider.id, change))
  }

  /**
   * A voice can't change once a session has spoken, so the call moves to a
   * new session that is told what was said so far, and says a line in the
   * new voice.
   */
  private restart(voice: string): void {
    this.restarting = true
    this.voiceChangedTo = voice
    const old = this.socket
    this.socket = null
    try {
      old?.close()
    } catch {
      /* already gone */
    }
    this.pending.length = 0
    this.followUp = false
    this.connect()
  }

  /**
   * The user talked over the voice: the renderer stopped playback after
   * `playedMs` of this item. The server forgets the rest, and so does the
   * transcript, roughly where the audio was cut.
   */
  truncate(itemId: string, playedMs: number): void {
    const total = (this.audioBytes.get(itemId) ?? 0) / BYTES_PER_MS
    const played = Math.max(0, Math.floor(playedMs))
    if (!total || played >= total - 20) return
    this.send({ type: 'conversation.item.truncate', item_id: itemId, content_index: 0, audio_end_ms: played })
    const line = this.lines.find((l) => l.id === itemId && l.role === 'worker')
    if (line) {
      line.text = cutAt(line.text, played / total)
      line.cut = true
      this.options.host.emit({ callId: this.id, kind: 'line', line: { ...line } })
    }
  }

  /** The turn a task woke has ended; the voice tells the user how it went. */
  taskFinished(mailId: string, outcome: { ok: boolean; text: string }): void {
    const task = this.tasks.find((t) => t.mailId === mailId && !t.done)
    if (!task || this.ended) return
    task.done = true
    this.options.host.emit({ callId: this.id, kind: 'task', task: task.task, status: outcome.ok ? 'done' : 'failed', terminal: this.options.host.taskTerminal?.(mailId) })
    const result = outcome.text.trim() ? clipText(outcome.text.trim(), 1500) : outcome.ok ? 'It finished without saying more.' : 'It stopped before finishing.'
    this.tell(
      this.options.host.taskNote?.(task.task, outcome.ok, result, mailId) ??
        `(Not from the user — a note from your working self: the task "${clipText(task.task, 200)}" ${outcome.ok ? 'is done' : "didn't finish"}. What it reported: ${result}) Tell the user how it went, in a sentence or two.`
    )
  }

  /**
   * A task that started some other way than start_task (a terminal the
   * voice opened with work for it): reported through taskFinished the same.
   */
  track(mailId: string, task: string): void {
    if (this.ended) return
    this.tasks.push({ mailId, task, done: false })
    this.options.host.emit({ callId: this.id, kind: 'task', task, status: 'started', terminal: this.options.host.taskTerminal?.(mailId) })
  }

  /** Something the voice should pass on that no task of its own brought (an agent finishing work the user typed to it). */
  note(text: string): void {
    if (!this.ended) this.tell(text)
  }

  /** Something for the voice to say: now if it can speak, or when it next can. */
  private tell(text: string): void {
    this.pending.push(text)
    this.flush()
  }

  private flush(): void {
    if (!this.configured || this.responding || this.userSpeaking || this.ended) return
    if (this.pending.length === 0 && !this.followUp) return
    for (const text of this.pending.splice(0)) {
      this.send({ type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] } })
    }
    this.followUp = false
    this.responding = true
    this.send({ type: 'response.create' })
  }

  private handle(data: string): void {
    let event: ServerEvent
    try {
      event = JSON.parse(data) as ServerEvent
    } catch {
      return
    }
    const host = this.options.host
    switch (event.type) {
      case 'session.updated': {
        if (this.configured) return
        this.configured = true
        if (this.connectedAt === null) {
          this.connectedAt = host.now()
          host.emit({ callId: this.id, kind: 'connected' })
        }
        if (this.restarting) {
          this.restarting = false
          host.emit({ callId: this.id, kind: 'voice', voice: this.options.voice })
          if (this.voiceChangedTo) {
            this.tell('(The user just switched your voice. Say one short line in it so they can hear it, then carry on from where you were.)')
            this.voiceChangedTo = null
          }
        } else if (this.greet) {
          this.greet = false
          this.tell('(The call just connected. Say hi in one short line, in character, and ask what they need.)')
        }
        return
      }
      case 'input_audio_buffer.speech_started': {
        this.userSpeaking = true
        if (event.item_id) this.upsertLine({ id: event.item_id, role: 'user', text: '', at: host.now() }, false)
        host.emit({ callId: this.id, kind: 'user-speaking' })
        return
      }
      case 'input_audio_buffer.speech_stopped': {
        this.userSpeaking = false
        host.emit({ callId: this.id, kind: 'user-stopped' })
        // The server answers on its own (turn detection creates the response); a queued note waits for that reply to end.
        return
      }
      case 'conversation.item.input_audio_transcription.delta': {
        if (event.item_id && event.delta) this.appendLine(event.item_id, 'user', event.delta)
        return
      }
      case 'conversation.item.input_audio_transcription.updated': {
        // xAI's cumulative transcript.
        const text = event.transcript ?? event.text
        if (event.item_id && typeof text === 'string') this.setLine(event.item_id, 'user', text)
        return
      }
      case 'conversation.item.input_audio_transcription.completed': {
        if (event.item_id) this.setLine(event.item_id, 'user', event.transcript ?? '')
        return
      }
      case 'response.created': {
        this.responding = true
        host.emit({ callId: this.id, kind: 'responding', active: true })
        return
      }
      case 'response.output_audio.delta':
      case 'response.audio.delta': {
        if (!event.item_id || !event.delta) return
        const pcm = Buffer.from(event.delta, 'base64')
        this.audioBytes.set(event.item_id, (this.audioBytes.get(event.item_id) ?? 0) + pcm.byteLength)
        // A copy of exactly these bytes: a view would send Node's whole pooled buffer over IPC.
        host.emit({ callId: this.id, kind: 'audio', itemId: event.item_id, pcm: new Uint8Array(pcm) })
        return
      }
      case 'response.output_audio_transcript.delta':
      case 'response.audio_transcript.delta': {
        if (event.item_id && event.delta) this.appendLine(event.item_id, 'worker', event.delta)
        return
      }
      case 'response.output_audio_transcript.done':
      case 'response.audio_transcript.done': {
        if (event.item_id && typeof event.transcript === 'string') this.setLine(event.item_id, 'worker', event.transcript)
        return
      }
      case 'response.function_call_arguments.done': {
        this.callTool(event.call_id ?? '', event.name ?? '', event.arguments ?? '{}')
        return
      }
      case 'response.done': {
        this.responding = false
        host.emit({ callId: this.id, kind: 'responding', active: false })
        const failed = event.response?.status === 'failed' ? event.response.status_details?.error?.message : undefined
        if (failed) host.emit({ callId: this.id, kind: 'error', message: failed, fatal: false })
        if (this.hangupAfterResponse) {
          this.hangupAfterResponse = false
          host.emit({ callId: this.id, kind: 'hangup' })
          return
        }
        this.flush()
        return
      }
      case 'error': {
        const message = typeof event.error === 'string' ? event.error : (event.error?.message ?? event.message ?? 'Something went wrong on the call.')
        // Cancelling a reply that already ended is harmless; nobody needs to hear about it.
        if (/no active response|cancellation failed/i.test(message)) return
        // Refused before it was set up (a bad model name, a voice it doesn't have): there is no call to carry on.
        if (!this.configured) {
          host.emit({ callId: this.id, kind: 'error', message, fatal: true })
          this.end()
          return
        }
        host.emit({ callId: this.id, kind: 'error', message, fatal: false })
        return
      }
      default:
        return
    }
  }

  private callTool(callId: string, name: string, raw: string): void {
    const host = this.options.host
    let args: Record<string, unknown> = {}
    try {
      const parsed = JSON.parse(raw || '{}')
      if (parsed && typeof parsed === 'object') args = parsed as Record<string, unknown>
    } catch {
      /* answered below as a bad call */
    }
    let result: string
    try {
      switch (name) {
        case 'start_task':
        case 'send_to_agent': {
          const given = name === 'send_to_agent' ? args.message : args.task
          const task = typeof given === 'string' ? given.trim() : ''
          if (!task) {
            result = output({ ok: false, error: 'Say what the task is.' })
            break
          }
          const mailId = host.startTask(task, this.transcriptText(), args)
          this.tasks.push({ mailId, task, done: false })
          const terminal = host.taskTerminal?.(mailId)
          host.emit({ callId: this.id, kind: 'task', task, status: 'started', terminal })
          result = output({ ok: true, ...(terminal ? { terminal } : {}), note: "Started in the background. You'll be told here when it's done." })
          break
        }
        case 'check_work':
        case 'read_screen': {
          const status = host.checkWork(args)
          if (typeof status !== 'string') {
            // A terminal's screen takes a moment to read: answered when it has been.
            void status
              .then((text) => output({ ok: true, status: text }))
              .catch((error: Error) => output({ ok: false, error: error.message }))
              .then((text) => this.answerTool(callId, text, true, true))
            return
          }
          result = output({ ok: true, status })
          break
        }
        case 'remember': {
          const note = typeof args.note === 'string' ? args.note.trim() : ''
          result = note ? output({ ok: true, note: host.remember(note) }) : output({ ok: false, error: 'Nothing to remember.' })
          break
        }
        case 'end_call':
          this.hangupAfterResponse = true
          result = output({ ok: true })
          break
        default: {
          const own = host.tool?.(name, args) ?? null
          if (own !== null && typeof own !== 'string') {
            // One that takes a moment (opening a terminal, reading every screen): answered when it has.
            void own.catch((error: Error) => output({ ok: false, error: error.message })).then((text) => this.answerTool(callId, text, true, true))
            return
          }
          result = own ?? output({ ok: false, error: `There is no ${name} tool.` })
        }
      }
    } catch (error) {
      result = output({ ok: false, error: (error as Error).message })
    }
    // Hanging up needs no more words; anything else, the voice carries on once this reply ends.
    this.answerTool(callId, result, name !== 'end_call')
  }

  private answerTool(callId: string, result: string, carryOn: boolean, late = false): void {
    if (this.ended) return
    this.send({ type: 'conversation.item.create', item: { type: 'function_call_output', call_id: callId, output: result } })
    if (!carryOn) return
    this.followUp = true
    // An answer that came after its reply ended has no response.done left to carry the voice on.
    if (late) this.flush()
  }

  /** What was said so far, for a task handed over mid-call. */
  private transcriptText(): string {
    return this.sortedLines()
      .map((l) => `${l.role === 'user' ? 'User' : 'You'}: ${l.text.trim()}`)
      .join('\n')
  }

  private sortedLines(): VoiceCallLine[] {
    return this.lines.filter((l) => l.text.trim()).sort((a, b) => a.at - b.at)
  }

  private upsertLine(line: VoiceCallLine, emit = true): VoiceCallLine {
    const existing = this.lines.find((l) => l.id === line.id && l.role === line.role)
    if (existing) return existing
    this.lines.push(line)
    if (emit && line.text) this.options.host.emit({ callId: this.id, kind: 'line', line: { ...line } })
    return line
  }

  private appendLine(id: string, role: VoiceCallLine['role'], delta: string): void {
    const line = this.upsertLine({ id, role, text: '', at: this.options.host.now() }, false)
    line.text += delta
    if (line.text.trim()) this.options.host.emit({ callId: this.id, kind: 'line', line: { ...line } })
  }

  private setLine(id: string, role: VoiceCallLine['role'], text: string): void {
    const line = this.upsertLine({ id, role, text: '', at: this.options.host.now() }, false)
    // A cut reply keeps what was heard, not the full text the server sends at the end.
    if (line.cut) return
    line.text = text
    this.options.host.emit({ callId: this.id, kind: 'line', line: { ...line } })
  }

  /** Hangs up and keeps the record. Safe to call twice. */
  end(): string | null {
    if (this.ended) return null
    this.ended = true
    const socket = this.socket
    this.socket = null
    try {
      socket?.close()
    } catch {
      /* already closed */
    }
    let recordId: string | null = null
    if (this.connectedAt !== null) {
      const now = this.options.host.now()
      const record: VoiceCallRecord = {
        id: randomUUID(),
        startedAt: this.connectedAt,
        durationMs: Math.max(0, now - this.connectedAt),
        providerId: this.options.provider.id,
        voice: this.options.voice,
        lines: this.sortedLines().map((l) => ({ ...l, text: l.text.trim() })),
        tasks: this.tasks.map((t) => t.task)
      }
      try {
        recordId = this.options.host.record(record)
      } catch {
        recordId = null
      }
    }
    this.options.host.emit({ callId: this.id, kind: 'ended', recordId })
    return recordId
  }
}

/** The part of a reply heard before the user cut in, ended on a word. */
export function cutAt(text: string, fraction: number): string {
  const share = Math.max(0, Math.min(1, fraction))
  if (share >= 0.98) return text
  const at = Math.round(text.length * share)
  const space = text.lastIndexOf(' ', at)
  return (space > 0 ? text.slice(0, space) : text.slice(0, at)).trimEnd()
}

function clipText(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text
}
