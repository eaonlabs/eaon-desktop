import type { IDisposable, Terminal } from '@xterm/xterm'
import { consumePrediction, shouldPredict } from '@shared/predict'
import type { LineState } from './input'
import '../../predict/predict.css'

/** How long typing pauses before a prediction is asked for. */
const PAUSE_MS = 300
/** Cells the Tab key after the words takes, with the gap before it. */
const KEY_CELLS = 6
/** How much of the screen above the prompt goes along, so the model knows what the agent just said. */
const SCREEN_CHARS = 1500

export interface GhostDeps {
  /** Predictive text is on (Settings → Predictive text). */
  enabled: () => boolean
  /** The coding agent in the pane; a shell (where Tab completes) or none gets no predictions. */
  agent: () => string | undefined
  /** Types the words in, as if typed. */
  type: (text: string) => void
}

/**
 * Predictive text at an ADE agent's prompt (shared/predict.ts). The registry
 * follows what is typed since the last Enter (input.ts); once typing pauses,
 * the next few words are asked for and drawn in the terminal's own dim
 * colour right after the cursor, on the prompt's line, with a Tab key after
 * them. Tab types them in; anything else typed that matches them keeps the
 * rest, and anything that doesn't drops them.
 *
 * Only where it can tell it is right: the line typed is known (no arrows,
 * pastes or recalled history since Enter), the screen is scrolled to the
 * bottom, the text just left of the cursor is what was typed, and there's
 * room before the prompt box's edge.
 */
export class TerminalGhost {
  private readonly el: HTMLDivElement
  private readonly guess: HTMLSpanElement
  private held: { base: string; text: string } | null = null
  private line: LineState = ''
  private timer: number | null = null
  private asked = 0
  /** What Tab types: the words on screen, cut to the room there is. */
  private shown: string | null = null
  private readonly subs: IDisposable[] = []
  private readonly onFocus = (): void => this.place()

  constructor(
    private readonly paneId: string,
    private readonly term: Terminal,
    private readonly wrapper: HTMLElement,
    private readonly deps: GhostDeps
  ) {
    this.el = document.createElement('div')
    this.el.className = 'term-ghost'
    this.el.hidden = true
    this.el.setAttribute('aria-hidden', 'true')
    this.guess = document.createElement('span')
    this.guess.className = 'term-ghost__guess'
    const key = document.createElement('kbd')
    key.className = 'term-ghost__key'
    key.textContent = 'Tab'
    key.title = 'Press Tab to type this'
    key.addEventListener('mousedown', (e) => {
      e.preventDefault()
      this.accept()
      term.focus()
    })
    this.el.append(this.guess, key)
    wrapper.append(this.el)
    // The cursor moves once the CLI echoes what was typed: the words follow it.
    this.subs.push(term.onCursorMove(() => this.place()), term.onScroll(() => this.place()), term.onResize(() => this.place()), term.onRender(() => this.place()))
    // On the wrapper: xterm takes the keyboard in its textarea, Ghostty in the wrapper itself (ghostty.ts).
    wrapper.addEventListener('focusin', this.onFocus)
    wrapper.addEventListener('focusout', this.onFocus)
  }

  /** What Tab would type now; null when nothing shows. */
  get visible(): string | null {
    return this.el.hidden ? null : this.shown
  }

  /** Types the words that show; true when there were some. */
  accept(): boolean {
    const text = this.visible
    if (!text) return false
    this.deps.type(text)
    return true
  }

  /** What is typed since the last Enter changed. */
  update(line: LineState): void {
    this.line = line
    const agent = this.deps.agent()
    if (line === null || !this.deps.enabled() || !agent || agent === 'shell') {
      this.clear()
      return
    }
    if (this.held && line.startsWith(this.held.base) && consumePrediction(this.held.text, line.slice(this.held.base.length))) {
      this.place()
      return
    }
    this.clear()
    if (!shouldPredict(line)) return
    this.timer = window.setTimeout(() => this.ask(line, agent), PAUSE_MS)
  }

  private ask(text: string, agent: string): void {
    this.timer = null
    const ask = ++this.asked
    void window.api.predict
      .next({ surface: 'ade', key: `ade:${this.paneId}`, text, context: this.screen(), to: agent })
      .then((prediction) => {
        if (ask !== this.asked || !prediction) return
        const now = this.line
        if (now === null || !now.startsWith(text) || !consumePrediction(prediction.text, now.slice(text.length))) return
        this.held = { base: text, text: prediction.text }
        this.place()
      })
      .catch(() => undefined)
  }

  /** The screen above the prompt, as one line of context. */
  private screen(): string[] {
    const buffer = this.term.buffer.active
    const rows: string[] = []
    const bottom = buffer.baseY + buffer.cursorY
    for (let y = Math.max(0, bottom - 30); y < bottom; y++) {
      const row = buffer.getLine(y)?.translateToString(true).trim()
      if (row && /[\p{L}\p{N}]/u.test(row)) rows.push(row.replace(/^[│|>●⏺✻*·\s]+|[│|\s]+$/gu, ''))
    }
    const text = rows.filter(Boolean).join(' / ')
    return text ? [`the terminal shows: ${text.length > SCREEN_CHARS ? `…${text.slice(-SCREEN_CHARS)}` : text}`] : []
  }

  /** Draws the words at the cursor, or hides them where that can't be done right. */
  place(): void {
    const held = this.held
    const line = this.line
    const rest = held && line !== null && line.startsWith(held.base) ? consumePrediction(held.text, line.slice(held.base.length)) : null
    const buffer = this.term.buffer.active
    const focused = this.wrapper.contains(document.activeElement)
    if (!rest || !line || !focused || buffer.viewportY !== buffer.baseY) return this.hide()

    const spot = locate(this.term, line)
    // The echo hasn't caught up, or the prompt isn't drawn as plain text.
    if (!spot) return this.hide()
    const { row, x, y } = spot
    // Room up to the next thing on the row (Claude Code's prompt box edge), or the edge of the screen.
    const right = row.slice(x)
    const edge = right.search(/\S/)
    const room = (edge >= 0 ? edge - 1 : this.term.cols - x - 1) - KEY_CELLS
    const fitted = fit(rest, room)
    if (!fitted) return this.hide()

    // The grid of cells: xterm's screen, or Ghostty's canvas.
    const screen = this.wrapper.querySelector<HTMLElement>('.xterm-screen, .term-ghostty-screen')
    if (!screen || !this.term.cols || !this.term.rows) return this.hide()
    const cellW = screen.clientWidth / this.term.cols
    const cellH = screen.clientHeight / this.term.rows
    const at = screen.getBoundingClientRect()
    const base = this.wrapper.getBoundingClientRect()
    const style = this.el.style
    style.left = `${at.left - base.left + x * cellW}px`
    style.top = `${at.top - base.top + y * cellH}px`
    style.height = `${cellH}px`
    style.lineHeight = `${cellH}px`
    style.fontFamily = this.term.options.fontFamily ?? 'monospace'
    style.fontSize = `${this.term.options.fontSize ?? 12.5}px`
    style.color = this.term.options.theme?.foreground ?? ''
    // Exactly one cell per character, whatever the font's own advance.
    style.letterSpacing = `${cellW - measure(style.fontFamily, style.fontSize)}px`
    this.guess.textContent = fitted
    this.shown = fitted
    this.el.hidden = false
  }

  private hide(): void {
    this.el.hidden = true
    this.shown = null
  }

  /** Drops the prediction and any request for one. */
  private clear(): void {
    if (this.timer !== null) window.clearTimeout(this.timer)
    this.timer = null
    this.asked++
    this.held = null
    this.hide()
  }

  dispose(): void {
    this.clear()
    void window.api.predict.cancel(`ade:${this.paneId}`).catch(() => undefined)
    for (const sub of this.subs) sub.dispose()
    this.wrapper.removeEventListener('focusin', this.onFocus)
    this.wrapper.removeEventListener('focusout', this.onFocus)
    this.el.remove()
  }
}

/**
 * Where the typed line ends on screen: the cursor, when the text just left of
 * it is what was typed (a shell, Codex); else the lowest row on screen that
 * shows the end of it, since Claude Code hides the real cursor and draws its
 * own at the caret. `y` is the row in the viewport, `x` the column after the
 * last character typed.
 */
export function locate(term: Pick<Terminal, 'buffer' | 'rows'>, line: string): { row: string; x: number; y: number } | null {
  const buffer = term.buffer.active
  const rowAt = (y: number): string => buffer.getLine(buffer.baseY + y)?.translateToString(false) ?? ''
  const near = line.slice(-Math.min(line.length, 12))
  const cursorRow = rowAt(buffer.cursorY)
  if (cursorRow.slice(0, buffer.cursorX).endsWith(near)) return { row: cursorRow, x: buffer.cursorX, y: buffer.cursorY }
  for (const size of [40, 16]) {
    const tail = line.slice(-Math.min(line.length, size))
    if (tail.trim().length < 6) continue
    for (let y = term.rows - 1; y >= 0; y--) {
      const row = rowAt(y)
      const at = row.lastIndexOf(tail)
      if (at >= 0) return { row, x: at + tail.length, y }
    }
  }
  return null
}

/** The words of `text` that fit in `cells`, whole words only; null when not even one does. */
export function fit(text: string, cells: number): string | null {
  if (cells <= 0) return null
  if (text.length <= cells) return text
  const cut = text.slice(0, cells + 1)
  const end = cut.search(/\s\S*$/)
  const kept = (end > 0 ? cut.slice(0, end) : '').replace(/\s+$/, '')
  return kept.trim() ? kept : null
}

const widths = new Map<string, number>()

/** One character's advance in the terminal's font, as the browser draws it (cached per font). */
function measure(family: string, size: string): number {
  const font = `${size} ${family}`
  const known = widths.get(font)
  if (known !== undefined) return known
  const canvas = document.createElement('canvas').getContext('2d')
  if (!canvas) return 0
  canvas.font = font
  const width = canvas.measureText('M'.repeat(50)).width / 50
  // Measuring before the fonts load would cache a fallback's width.
  if (document.fonts.status === 'loaded') widths.set(font, width)
  return width
}
