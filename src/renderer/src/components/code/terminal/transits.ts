import type { IDisposable, IMarker, Terminal } from '@xterm/xterm'
import { findCommand, planCommand, promptOf } from '@shared/transitCommand'
import { screenLines } from '@shared/transitProgress'
import { observe, settle, startTransit, tick, transitShown, type Transit } from '@shared/runTransit'
import { useApp } from '../../../state/store'

/**
 * Run transit in the ADE's terminals: when a command typed into a shell pane
 * carries something somewhere (`npm install`, `git clone`, `docker pull`,
 * `curl -O`…), its trip is followed here and drawn over the pane
 * (TerminalTransit.tsx).
 *
 * The registry (registry.ts) says when Enter is pressed at a shell's prompt
 * and hands over the terminal; from then on this reads the screen itself, from
 * the command's line down, whenever xterm has drawn more. Reading what xterm
 * drew rather than the raw bytes means a bar redrawn in place with carriage
 * returns, or docker's layers rewritten with cursor moves, are read as they
 * look.
 *
 * A shell says nothing when a command ends, so the end is found two ways:
 * the prompt seen at Enter is back on the cursor's line, or (macOS and Linux)
 * the process table says the shell is in front again. Neither knows the exit
 * code, so a failure is what the command printed (an `npm error`, a
 * `fatal:`). Ctrl+C stops the trip, Ctrl+Z suspends it.
 *
 * Only shell panes, and only what can be told reliably: a coding agent's pane
 * draws its commands inside its own UI, so it gets no card.
 */

interface Watch {
  transit: Transit
  term: Terminal
  /** The command's line, which the output is read from (below it). */
  marker: IMarker | null
  /** The prompt as it stood before the command, to see it come back. */
  prompt: string | null
  /** Where the result landed, for Show: the pane's folder joined with the plan's output. */
  folder: string | null
  written: IDisposable | null
  /** A read of the screen is due (output came in since the last). */
  dirty: boolean
  lastOutput: number
  lastRead: number
  /** A process-table check is out, and when the last one went. */
  checking: boolean
  lastCheck: number
}

/** The screen is read at most this often while output streams. */
const READ_EVERY_MS = 200
/** Quiet this long, a prompt on the cursor's line is the command's end. */
const PROMPT_QUIET_MS = 300
/** Quiet this long, the process table is asked whether the shell is in front again. */
const CHECK_QUIET_MS = 1000
const CHECK_EVERY_MS = 1500
/** Without a process table to ask (Windows), a minute of quiet is an end. */
const BLIND_END_MS = 60_000
/** Quiet this long, an Enter on a line that is itself a known trip starts that trip, whatever the last command's state. */
const NEW_COMMAND_QUIET_MS = 500

class TransitWatch {
  private watches = new Map<string, Watch>()
  private listeners = new Set<() => void>()
  private version = 0
  private timer: number | null = null

  /** Settings → ADE → Progress cards. Off, no new trip is followed. */
  private enabled(): boolean {
    return useApp.getState().settings?.ade.progressCards ?? true
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  getVersion = (): number => this.version

  private bump(): void {
    this.version++
    for (const listener of this.listeners) listener()
  }

  /** The trip a pane is showing now, if any. */
  of(paneId: string): { transit: Transit; folder: string | null } | null {
    const w = this.watches.get(paneId)
    return w && transitShown(w.transit, Date.now()) ? { transit: w.transit, folder: w.folder } : null
  }

  /**
   * Enter was pressed at a shell in `paneId`. `typed` is the line as typed,
   * when it could be followed keystroke by keystroke (input.ts); otherwise the
   * command is looked for on the cursor's line (a line from history, a paste).
   */
  enter(paneId: string, term: Terminal, typed: string | null, folder: string | null): void {
    const now = Date.now()
    const current = this.watches.get(paneId)
    const line = this.cursorLine(term)
    const text = typed?.trim() ?? ''
    let plan = text ? planCommand(text, folder) : null
    // Enter while a command runs is an answer to it (a password, a "y"), not a new command,
    // unless the prompt is plainly back and the end was missed, or the line is itself a known trip
    // typed after the old command went quiet (an end the process table hadn't caught up with yet).
    const startsTrip = plan !== null && !plan.generic && now - (current?.lastOutput ?? 0) >= NEW_COMMAND_QUIET_MS
    if (current && current.transit.endedAt === null && !this.promptBack(current) && !startsTrip) return
    if (current) this.end(paneId, current, now, 'exited')
    if (!this.enabled() || term.buffer.active.type === 'alternate') return

    let prompt: string | null = null
    if (text) prompt = promptOf(line, text)
    else {
      // A command recalled from history or pasted: only a known program, never a generic guess.
      const found = findCommand(line, folder)
      if (found) {
        plan = found.plan
        prompt = found.at > 0 ? line.slice(0, found.at) : null
      }
    }
    if (!plan) {
      // Whatever lingered from the last command gets out of the way of this one.
      if (current) {
        this.drop(paneId, current)
        this.bump()
      }
      return
    }
    if (current) this.drop(paneId, current)
    const marker = term.registerMarker(0) ?? null
    const w: Watch = {
      transit: startTransit(plan, now),
      term,
      marker,
      prompt: prompt && prompt.trim().length > 0 && prompt.length <= 200 ? prompt.trimEnd() : null,
      folder,
      written: null,
      dirty: false,
      lastOutput: now,
      lastRead: 0,
      checking: false,
      lastCheck: now
    }
    w.written = term.onWriteParsed(() => {
      w.dirty = true
      w.lastOutput = Date.now()
      if (Date.now() - w.lastRead >= READ_EVERY_MS) this.read(paneId, w)
    })
    this.watches.set(paneId, w)
    this.ensureTimer()
  }

  /** Ctrl+C or Ctrl+Z typed into the pane. */
  key(paneId: string, data: string): void {
    const w = this.watches.get(paneId)
    if (!w || w.transit.endedAt !== null) return
    this.read(paneId, w)
    this.end(paneId, w, Date.now(), data === '\x1a' ? 'suspended' : 'stopped')
  }

  /** The pane's shell itself exited. */
  exited(paneId: string): void {
    const w = this.watches.get(paneId)
    if (w && w.transit.endedAt === null) this.end(paneId, w, Date.now(), 'exited')
  }

  /** Hide the card: the command carries on, unwatched. */
  dismiss(paneId: string): void {
    const w = this.watches.get(paneId)
    if (!w) return
    this.drop(paneId, w)
    this.bump()
  }

  /** The pane is gone. */
  forget(paneId: string): void {
    const w = this.watches.get(paneId)
    if (w) this.drop(paneId, w)
  }

  private drop(paneId: string, w: Watch): void {
    w.written?.dispose()
    w.marker?.dispose()
    this.watches.delete(paneId)
  }

  /** The cursor's line, a wrapped one read whole. */
  private cursorLine(term: Terminal): string {
    const buffer = term.buffer.active
    let row = buffer.baseY + buffer.cursorY
    let text = buffer.getLine(row)?.translateToString(true) ?? ''
    while (row > 0 && buffer.getLine(row)?.isWrapped) {
      row--
      text = (buffer.getLine(row)?.translateToString(false) ?? '') + text
    }
    return text
  }

  /** The prompt seen at Enter is on the cursor's line again, below the command. */
  private promptBack(w: Watch): boolean {
    if (!w.prompt) return false
    const buffer = w.term.buffer.active
    if (buffer.type === 'alternate') return false
    const row = buffer.baseY + buffer.cursorY
    if (w.marker && (w.marker.isDisposed || row <= w.marker.line)) return false
    const line = this.cursorLine(w.term).trimEnd()
    return line === w.prompt || line.startsWith(`${w.prompt} `)
  }

  private read(paneId: string, w: Watch): void {
    if (w.transit.endedAt !== null) return
    const now = Date.now()
    w.lastRead = now
    w.dirty = false
    const buffer = w.term.buffer.active
    // A full-screen program took the screen (an editor, a pager): not a trip this card can follow.
    if (buffer.type === 'alternate') {
      this.dismiss(paneId)
      return
    }
    const from = w.marker && !w.marker.isDisposed ? w.marker.line + 1 : Math.max(0, buffer.baseY + buffer.cursorY - 60)
    const to = buffer.baseY + buffer.cursorY
    const before = w.transit
    w.transit = observe(w.transit, screenLines(buffer, from, to), now)
    if (visibleChange(before, w.transit)) this.bump()
  }

  private end(paneId: string, w: Watch, now: number, how: 'exited' | 'stopped' | 'suspended'): void {
    if (w.transit.endedAt !== null) return
    if (how === 'exited' && w.dirty) this.read(paneId, w)
    w.transit = settle(w.transit, now, how)
    w.written?.dispose()
    w.written = null
    this.bump()
  }

  private ensureTimer(): void {
    if (this.timer !== null) return
    this.timer = window.setInterval(() => this.beat(), 250)
  }

  /** The watch's clock: late reads, ends, stalls, and cards that have lingered long enough. */
  private beat(): void {
    const now = Date.now()
    let changed = false
    for (const [paneId, w] of this.watches) {
      if (w.transit.endedAt === null) {
        if (w.dirty && now - w.lastRead >= READ_EVERY_MS) this.read(paneId, w)
        const quiet = now - w.lastOutput
        if (quiet >= PROMPT_QUIET_MS && this.promptBack(w)) {
          this.end(paneId, w, now, 'exited')
          continue
        }
        if (quiet >= CHECK_QUIET_MS && !w.checking && now - w.lastCheck >= CHECK_EVERY_MS) this.checkProcess(paneId, w)
        if (window.api.platform === 'win32' && quiet >= BLIND_END_MS) {
          this.end(paneId, w, now, 'exited')
          continue
        }
        const before = w.transit
        w.transit = tick(w.transit, now)
        if (visibleChange(before, w.transit)) changed = true
      } else if (!transitShown(w.transit, now)) {
        // Landed and lingered: out of the way.
        this.drop(paneId, w)
        changed = true
      }
    }
    if (changed) this.bump()
    if (this.watches.size === 0 && this.timer !== null) {
      window.clearInterval(this.timer)
      this.timer = null
    }
  }

  /** Asks the process table whether the pane's shell is in front again (macOS and Linux). */
  private checkProcess(paneId: string, w: Watch): void {
    if (window.api.platform === 'win32') return
    w.checking = true
    w.lastCheck = Date.now()
    void window.api.terminals
      .running(true)
      .then((running) => {
        const entry = running[paneId]
        if (this.watches.get(paneId) !== w || w.transit.endedAt !== null || !entry) return
        // Output since the question was asked means it is still going, whatever the table said a moment ago.
        if (entry.agent === 'shell' && !entry.program && Date.now() - w.lastOutput >= CHECK_QUIET_MS) this.end(paneId, w, Date.now(), 'exited')
      })
      .catch(() => undefined)
      .finally(() => {
        w.checking = false
      })
  }
}

/** Whether a change to a trip is one the card shows (its numbers, state, or arriving on screen). */
function visibleChange(a: Transit, b: Transit): boolean {
  return a.shown !== b.shown || a.state !== b.state || a.fraction !== b.fraction || a.reading !== b.reading || a.pause !== b.pause || a.legs !== b.legs
}

export const transits = new TransitWatch()
