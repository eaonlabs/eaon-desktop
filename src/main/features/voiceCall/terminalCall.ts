import { CALL_KEY_NAMES } from '@shared/voiceCall'

/**
 * A voice call's hold on one ADE terminal with a coding agent in it: what the
 * voice sends is typed in as the user would type it, its screen is read back,
 * keys are pressed for a menu or a permission prompt, and the terminal is
 * watched, so the voice hears when the agent stops working on what it was
 * sent (and what its screen says then).
 *
 * Nothing here touches Electron: the terminal comes in as the few things a
 * call needs (voiceCall.ts hands it the ADE's own), so a test drives it with
 * a fake terminal and a fake clock.
 */

export type AgentStatus = 'working' | 'idle' | 'exited' | 'stopped'

export interface CallTerminal {
  status(): AgentStatus
  /** Still in the ADE's layout: the user hasn't closed it. */
  exists(): boolean
  running(): boolean
  start(): Promise<void>
  write(data: string): void
  /** Its last `lines` lines, as plain text. */
  screen(lines: number): Promise<string>
}

export interface TerminalLinkEvents {
  /** The agent stopped on what was sent as `taskId`: `text` is what its screen shows then. */
  finished(taskId: string, outcome: { ok: boolean; text: string }): void
  status(status: AgentStatus): void
  /** The terminal was closed. */
  gone(): void
  /**
   * It worked a while on something the call didn't send (the user typed to
   * it, or it was busy when the call began) and has stopped: `text` is what
   * its screen shows then.
   */
  settled?(text: string): void
}

/** Idle this long, in a row, and the agent counts as stopped (it pauses between steps). */
export const SETTLED_MS = 2500
/** Work the call didn't send is only worth a word once it has gone on this long: a real piece of work, not a prompt redrawing. */
export const UNPROMPTED_MIN_MS = 6000
/** Sent something and it never started: after this long, whatever it shows is the answer (a prompt, an error). */
export const NEVER_STARTED_MS = 10_000
/** The lines of screen the voice is told when the agent stops. */
const DONE_LINES = 40
/** Text and its Enter go separately: a TUI that sees them in one burst takes the Enter as part of a paste. */
const ENTER_AFTER_MS = 120

const KEYS: Record<string, string> = {
  enter: '\r',
  escape: '\x1b',
  esc: '\x1b',
  tab: '\t',
  'shift-tab': '\x1b[Z',
  up: '\x1b[A',
  down: '\x1b[B',
  right: '\x1b[C',
  left: '\x1b[D',
  backspace: '\x7f',
  space: ' ',
  'ctrl-c': '\x03'
}

interface Watch {
  ids: string[]
  sentAt: number
  sawWork: boolean
  quietSince: number | null
}

export class TerminalLink {
  /** What the screen showed when last read, for the voice's instructions (built in one go, so not waited for). */
  latest = ''
  private watch: Watch | null = null
  /** Everything typed goes in order: keys pressed right after a message never land inside it. */
  private typing: Promise<void> = Promise.resolve()
  private lastStatus: AgentStatus | null = null
  /** Work the call didn't send: when it started, and since when it has been quiet. */
  private solo: { since: number; quietSince: number | null } | null = null
  private count = 0
  private closed = false
  private readonly sleep: (ms: number) => Promise<void>
  private readonly now: () => number

  constructor(
    private readonly terminal: CallTerminal,
    private readonly events: TerminalLinkEvents,
    clock: { sleep?: (ms: number) => Promise<void>; now?: () => number } = {}
  ) {
    this.sleep = clock.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)))
    this.now = clock.now ?? Date.now
  }

  /** The terminal's last lines; kept as `latest`. */
  async screen(lines = DONE_LINES): Promise<string> {
    try {
      const text = await this.terminal.screen(lines)
      this.latest = text
      return text
    } catch {
      return ''
    }
  }

  working(): boolean {
    return this.terminal.status() === 'working'
  }

  /**
   * Types `message` and presses Enter; returns the id `finished` reports it
   * by. Sent while an earlier message is still being worked on, both end
   * together (the agent queues it), reported once, by the later one.
   */
  send(message: string): string {
    const text = message.replace(/\s*[\r\n]+\s*/g, ' ').trim().slice(0, 4000)
    if (!text) throw new Error('Nothing to send.')
    if (this.closed || !this.terminal.exists()) throw new Error('That terminal is closed.')
    this.queue(() => this.type(text))
    return this.expect()
  }

  /**
   * Watches for the end of work it didn't type itself (a terminal opened
   * with its first task already given); returns the id `finished` reports.
   */
  expect(): string {
    const id = `t${++this.count}`
    const at = this.now()
    this.solo = null
    if (this.watch) {
      this.watch.ids.push(id)
      this.watch.sentAt = at
      this.watch.quietSince = null
    } else this.watch = { ids: [id], sentAt: at, sawWork: false, quietSince: null }
    return id
  }

  private queue(job: () => Promise<void>): void {
    this.typing = this.typing.then(job).catch(() => undefined)
  }

  private async type(text: string): Promise<void> {
    try {
      if (!this.terminal.running()) await this.terminal.start()
      this.terminal.write(text)
      await this.sleep(ENTER_AFTER_MS)
      this.terminal.write('\r')
    } catch {
      /* the next tick finds a terminal that is gone */
    }
  }

  /** read_screen: whether it is working, and its last lines. */
  async check(): Promise<string> {
    const status = this.terminal.status()
    const state = status === 'working' ? 'The agent is working.' : status === 'idle' ? 'The agent is not working right now.' : 'The terminal has stopped.'
    const screen = (await this.screen()).trim()
    return screen ? `${state} Its screen ends with:\n${screen}` : state
  }

  /** press_keys: each key a single letter or digit, or a named key. Answers as the tool's JSON. */
  press(keys: unknown): string {
    const list = (Array.isArray(keys) ? keys : typeof keys === 'string' ? [keys] : []).map((k) => String(k).trim()).filter(Boolean)
    if (list.length === 0) return JSON.stringify({ ok: false, error: 'Say which keys.' })
    const bytes: string[] = []
    for (const key of list) {
      const named = KEYS[key.toLowerCase()]
      if (named) bytes.push(named)
      else if (/^[a-z0-9]$/i.test(key)) bytes.push(key)
      else return JSON.stringify({ ok: false, error: `No key "${key}". Use a single letter or digit, or: ${CALL_KEY_NAMES.join(', ')}.` })
    }
    if (this.closed || !this.terminal.exists()) return JSON.stringify({ ok: false, error: 'That terminal is closed.' })
    this.queue(() => this.pressAll(bytes))
    // An answer to a prompt sets it working again: it is reported when it next stops, under the message it answers.
    if (this.watch) {
      this.watch.sentAt = this.now()
      this.watch.quietSince = null
    }
    return JSON.stringify({ ok: true, pressed: list })
  }

  private async pressAll(bytes: string[]): Promise<void> {
    for (const [i, data] of bytes.entries()) {
      if (i > 0) await this.sleep(ENTER_AFTER_MS)
      this.terminal.write(data)
    }
  }

  /** Called every half second while the call is up. */
  tick(): void {
    if (this.closed) return
    if (!this.terminal.exists()) {
      this.closed = true
      this.watch = null
      this.events.gone()
      return
    }
    const status = this.terminal.status()
    if (status !== this.lastStatus) {
      this.lastStatus = status
      this.events.status(status)
    }
    const watch = this.watch
    const now = this.now()
    if (!watch) {
      this.watchSolo(status, now)
      return
    }
    if (status === 'exited' || status === 'stopped') {
      // Only once it has had a moment: a terminal that wasn't started yet is started by the send.
      if (now - watch.sentAt >= 1500) this.finish(false, 'The terminal stopped.')
      return
    }
    if (status === 'working') {
      watch.sawWork = true
      watch.quietSince = null
      return
    }
    watch.quietSince ??= now
    if (now - watch.quietSince >= SETTLED_MS && (watch.sawWork || now - watch.sentAt >= NEVER_STARTED_MS)) this.finish(true, '')
  }

  /** Work nobody on the call sent: said once it has run a while and stopped. */
  private watchSolo(status: AgentStatus, now: number): void {
    if (!this.events.settled) return
    if (status === 'working') {
      if (this.solo) this.solo.quietSince = null
      else this.solo = { since: now, quietSince: null }
      return
    }
    const solo = this.solo
    if (!solo) return
    if (status !== 'idle') {
      this.solo = null
      return
    }
    solo.quietSince ??= now
    if (now - solo.quietSince < SETTLED_MS) return
    this.solo = null
    if (solo.quietSince - solo.since < UNPROMPTED_MIN_MS) return
    void this.screen().then((screen) => {
      if (this.closed || this.watch) return
      const shown = screen.trim()
      this.events.settled?.(shown ? `Its screen ends with:\n${shown}` : '')
    })
  }

  private finish(ok: boolean, lead: string): void {
    const watch = this.watch
    if (!watch) return
    this.watch = null
    void this.screen().then((screen) => {
      if (this.closed) return
      const shown = screen.trim()
      const text = [lead, shown ? `Its screen ends with:\n${shown}` : ''].filter(Boolean).join(' ')
      const last = watch.ids[watch.ids.length - 1]
      for (const id of watch.ids) {
        if (id !== last) this.events.finished(id, { ok, text: 'It took this on together with the next message.' })
      }
      this.events.finished(last, { ok, text })
    })
  }

  close(): void {
    this.closed = true
    this.watch = null
  }
}
