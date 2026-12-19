/**
 * How far behind a pane's terminal may fall before it stops taking output.
 *
 * xterm parses what it is given in slices behind `setTimeout`. A window in
 * the background (minimized, or behind another app's) gets its timers slowed
 * to one a second, then after five minutes to one a minute (Chromium's
 * intensive wake-up throttling), while the agents in its panes keep printing.
 * Each pane's queue grew without end: the window's helper reached 4 GB in a
 * few hours with five Claude Code panes at work, and gave it back only once
 * it was in front again and had worked through the lot.
 *
 * So a pane's terminal is given at most `PENDING_MAX` characters it hasn't
 * parsed yet. Past that, the pane keeps only its newest output (`HELD_MAX`,
 * what main keeps for a reload too) until the terminal has caught up, then
 * draws that. When older output had to go, what is drawn starts on a clean
 * screen at a line boundary, and the pane asks its program to repaint
 * (registry.ts): a full-screen CLI redraws itself, and a shell's scrollback
 * has a gap, as after a reload.
 */

/** Characters a pane's terminal may have waiting to be parsed. */
export const PENDING_MAX = 1_000_000
/** Characters of output a pane keeps back while its terminal is behind. */
export const HELD_MAX = 512 * 1024

/**
 * Drawn before output kept back after older output was dropped: plain
 * attributes, the end of any synchronized update the lost output began, and a
 * clear screen with the cursor at the top.
 */
export const RESYNC = '\x1b[0m\x1b[?2026l\x1b[H\x1b[2J'

/** What a pane kept back while its terminal was behind, ready to draw. */
export interface Released {
  data: string
  /** Older output had to go: the screen may be wrong until its program repaints. */
  dropped: boolean
}

export class Backlog {
  /** Characters given to the terminal and not yet parsed. */
  pending = 0
  private held: string[] | null = null
  private heldLength = 0
  private dropped = false

  /** Whether the pane is keeping output back. */
  get holding(): boolean {
    return this.held !== null
  }

  /**
   * Output arrived. True: give it to the terminal now, and call `parsed`
   * once it has been. False: it was kept back.
   */
  take(data: string): boolean {
    if (!this.held && this.pending <= PENDING_MAX) {
      this.pending += data.length
      return true
    }
    this.held ??= []
    this.held.push(data)
    this.heldLength += data.length
    while (this.heldLength > HELD_MAX && this.held.length > 1) {
      this.heldLength -= this.held.shift()!.length
      this.dropped = true
    }
    return false
  }

  /**
   * The terminal parsed `length` characters it was given. Once it has none
   * left waiting, returns what was kept back meanwhile (give it to `take`
   * like any output); otherwise null.
   */
  parsed(length: number): Released | null {
    this.pending = Math.max(0, this.pending - length)
    if (this.pending > 0 || !this.held) return null
    let data = this.held.join('')
    const dropped = this.dropped
    this.held = null
    this.heldLength = 0
    this.dropped = false
    if (dropped) {
      // Whatever came before the first line break may be the end of an escape sequence.
      const lineStart = data.indexOf('\n')
      data = RESYNC + (lineStart >= 0 ? data.slice(lineStart + 1) : data)
    }
    return { data, dropped }
  }
}
