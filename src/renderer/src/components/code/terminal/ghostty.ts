import type { IDisposable, ILink, ITheme, Terminal as XTerm } from '@xterm/xterm'
import type { Ghostty, ILinkProvider, Terminal as GhosttyTerminal } from 'ghostty-web'
import { isMac } from '../../../lib/platform'

/**
 * The Ghostty engine for the ADE's terminals (Settings → ADE → Engine):
 * Ghostty's own terminal core, compiled to WebAssembly (the `ghostty-web`
 * package, drawn on a canvas), behind the part of xterm.js's API the registry
 * uses, so a pane runs on either engine and the rest of the ADE can't tell.
 *
 * Kept light, on purpose:
 * - Nothing of it loads until a pane asks for it: the library is its own
 *   chunk, and the engine's code (~420 KB) comes from main and is compiled
 *   once per window.
 * - Each pane gets an instance of its own. An instance's memory only ever
 *   grows, so a shared one would keep the most any pane ever needed; this
 *   way closing a pane gives all of its memory back.
 * - Scrollback is held to SCROLLBACK_BYTES, about half the memory xterm's
 *   10,000 lines take once full (≈12 MB against ≈24 MB a pane).
 * - It draws only when something changed (output, a key, the mouse, a
 *   scroll), for a moment after. The library draws every frame forever, in
 *   every pane, even an idle one off screen.
 *
 * Where it differs from xterm: Find marks the match on show (by selecting
 * it), not every match; the cursor is a steady bar; rows the screen scrolled
 * away no longer know they were wrapped, so a long path broken across two
 * of them is two links there.
 *
 * The library is pinned (package.json) because this reaches into its
 * internals (`Internals`): its render loop, its colours, its selection and
 * its links, each for a reason given where it's done.
 */

/** Scrollback, in bytes of the engine's memory (its limit is in bytes, not lines): ~4,900 lines of a 120-column pane. */
export const SCROLLBACK_BYTES = 8_000_000

/** How long a pane keeps drawing after the last thing that could change it: long enough for a scroll or a selection to finish. */
const AWAKE_MS = 250

/**
 * Colours the engine is told, which stand for the theme's. The engine works
 * colours out as RGB itself, from the palette it was made with, so a theme
 * change would otherwise only reach new output. With these, every cell
 * names its palette slot, and drawing swaps in the theme's colour at the
 * time; a program asking for exactly rgb(1, 2, 10…28) is the only cost.
 */
const SLOT = { palette: 0x01020a, foreground: 0x01021a, cursor: 0x01021b, background: 0x01021c } as const
const PALETTE_KEYS = [
  'black',
  'red',
  'green',
  'yellow',
  'blue',
  'magenta',
  'cyan',
  'white',
  'brightBlack',
  'brightRed',
  'brightGreen',
  'brightYellow',
  'brightBlue',
  'brightMagenta',
  'brightCyan',
  'brightWhite'
] as const

/** A cell's INVERSE flag (ghostty-web's CellFlags). */
const INVERSE = 16

/* ------------------------------------------------------------------ loading */

type Library = typeof import('ghostty-web')
let loading: Promise<{ library: Library; code: WebAssembly.Module }> | null = null

/** The library and the engine's compiled code, loaded once; a failure is tried again next time. */
function load(): Promise<{ library: Library; code: WebAssembly.Module }> {
  if (!loading) {
    loading = (async () => {
      const [library, bytes] = await Promise.all([import('ghostty-web'), window.api.terminals.ghosttyEngine()])
      return { library, code: await WebAssembly.compile(bytes) }
    })()
    loading.catch(() => {
      loading = null
    })
  }
  return loading
}

/* ------------------------------------------------------------------ internals */

interface Cell {
  codepoint: number
  fg_r: number
  fg_g: number
  fg_b: number
  bg_r: number
  bg_g: number
  bg_b: number
  flags: number
  width: number
}

/** The private parts of ghostty-web 0.4.0 this reaches. */
interface Internals {
  buildWasmConfig(): unknown
  startRenderLoop(): void
  animationFrameId?: number
  isOpen: boolean
  isDisposed: boolean
  viewportY: number
  scrollbarOpacity: number
  lastCursorY: number
  canvas: HTMLCanvasElement
  cursorMoveEmitter: { fire(): void }
  wasmTerm: { getCursor(): { x: number; y: number }; getScrollbackLength(): number; isAlternateScreen(): boolean }
  renderer: {
    ctx: CanvasRenderingContext2D
    canvas: HTMLCanvasElement
    devicePixelRatio: number
    metrics: { width: number; height: number }
    render(buffer: unknown, full: boolean, viewportY: number, terminal: unknown, scrollbarOpacity: number): void
    renderLine(cells: Cell[], y: number, cols: number): void
    renderCellBackground(cell: Cell, x: number, y: number): void
    renderScrollbar(...args: unknown[]): void
    rgbToCSS(r: number, g: number, b: number): string
    isInSelection(x: number, y: number): boolean
    setTheme(theme: ITheme): void
  }
  selectionManager: {
    selectionStart: { col: number; absoluteRow: number } | null
    selectionEnd: { col: number; absoluteRow: number } | null
    selectionChangedEmitter: { fire(): void }
    requestRender(): void
    copyToClipboard(text: string): Promise<void>
  }
  linkDetector: { providers: ILinkProvider[]; invalidateCache(): void }
}

interface InnerLine {
  length: number
  isWrapped: boolean
  getCell(x: number): { getWidth(): number; getChars(): string; getCode(): number } | undefined
}
interface InnerBuffer {
  length: number
  cursorX: number
  cursorY: number
  getLine(y: number): InnerLine | undefined
}

/* ------------------------------------------------------------------ small parts */

class Emitter<T> {
  private listeners = new Set<(value: T) => void>()
  readonly event = (listener: (value: T) => void): IDisposable => {
    this.listeners.add(listener)
    return { dispose: () => this.listeners.delete(listener) }
  }
  fire(value: T): void {
    for (const listener of this.listeners) listener(value)
  }
  clear(): void {
    this.listeners.clear()
  }
}

/** A row as xterm hands it out: empty cells read as spaces (the library's read as nothing, closing up the gaps). */
class LineView {
  constructor(private readonly line: InnerLine) {}
  get length(): number {
    return this.line.length
  }
  get isWrapped(): boolean {
    return this.line.isWrapped
  }
  getCell(x: number): ReturnType<InnerLine['getCell']> {
    return this.line.getCell(x)
  }
  translateToString(trimRight = false, start = 0, end = this.line.length): string {
    let out = ''
    for (let x = Math.max(0, start); x < Math.min(end, this.line.length); x++) {
      const cell = this.line.getCell(x)
      // The second half of a wide character.
      if (!cell || cell.getWidth() === 0) continue
      out += cell.getChars() || ' '
    }
    return trimRight ? out.trimEnd() : out
  }
}

/**
 * A screen as xterm describes one: rows counted from the oldest line of
 * scrollback, `baseY` the first row of the screen, `viewportY` the first row
 * in view. The library has both of those as 0, and counts its scroll
 * position in lines up from the bottom.
 */
class BufferView {
  constructor(
    private readonly term: GhosttyTerm,
    readonly type: 'normal' | 'alternate'
  ) {}
  private get inner(): InnerBuffer {
    return this.term.innerBuffer(this.type)
  }
  /** The normal screen while a full-screen program has the alternate one: its scrollback is what can still be read of it. */
  private get covered(): boolean {
    return this.type === 'normal' && this.term.onAlternate()
  }
  get length(): number {
    return this.covered ? this.baseY : this.inner.length
  }
  get baseY(): number {
    return this.type === 'normal' ? this.term.scrollbackLength() : 0
  }
  get viewportY(): number {
    return this.type === 'normal' ? Math.max(0, this.baseY - Math.floor(this.term.scrolledUp())) : 0
  }
  get cursorX(): number {
    return this.inner.cursorX
  }
  get cursorY(): number {
    return this.inner.cursorY
  }
  getLine(y: number): LineView | undefined {
    if (y >= this.length) return undefined
    const line = this.inner.getLine(y)
    return line ? new LineView(line) : undefined
  }
}

/* ------------------------------------------------------------------ the terminal */

export interface GhosttyOptions {
  fontFamily: string
  fontSize: number
  theme: ITheme
  /** A link in the output was clicked. */
  openUrl: (url: string) => void
}

/**
 * One pane's Ghostty terminal. `term` is it as the registry sees it: the
 * xterm API, so far as the registry uses it.
 */
export class GhosttyTerm {
  private readonly t: GhosttyTerminal
  private readonly raw: Internals
  private readonly writeParsed = new Emitter<void>()
  private readonly rendered = new Emitter<{ start: number; end: number }>()
  private readonly subs: IDisposable[] = []
  /** Listeners the library put on `document`, some of them never taken off: removed here when the pane goes. */
  private readonly documentListeners: [string, EventListenerOrEventListenerObject, boolean | AddEventListenerOptions | undefined][] = []
  private parent: HTMLElement | null = null
  /** Link providers given before open(), which the library would refuse. */
  private readonly waitingProviders: ILinkProvider[] = []
  private theme: ITheme
  private colors = new Map<number, string>()
  /** The theme's background is see-through (a scene or glass behind it): rows are cleared before they're drawn. */
  private transparent = false
  private awakeUntil = 0
  private fullNext = true
  private disposed = false
  readonly fit: { fit(): void }
  readonly buffer: { readonly active: BufferView; readonly normal: BufferView; readonly alternate: BufferView }

  private constructor(library: Library, ghostty: Ghostty, private readonly opts: GhosttyOptions) {
    this.theme = opts.theme
    this.t = new library.Terminal({
      ghostty,
      fontFamily: opts.fontFamily,
      fontSize: opts.fontSize,
      // A steady bar: a blinking cursor is a redraw twice a second in every pane, and a block hides the character under it.
      cursorBlink: false,
      cursorStyle: 'bar',
      // Scrolling jumps rather than glides: no frames to draw for it.
      smoothScrollDuration: 0,
      scrollback: SCROLLBACK_BYTES,
      theme: drawnTheme(opts.theme)
    })
    this.raw = this.t as unknown as Internals
    // The engine's colours are the stand-ins (SLOT); its scrollback limit, bytes.
    this.raw.buildWasmConfig = () => ({
      scrollbackLimit: SCROLLBACK_BYTES,
      fgColor: SLOT.foreground,
      bgColor: SLOT.background,
      cursorColor: SLOT.cursor,
      palette: PALETTE_KEYS.map((_, i) => SLOT.palette + i)
    })
    // Its render loop draws every frame; this one draws when woken (wake()).
    this.raw.startRenderLoop = () => this.wake(true)
    const fit = new library.FitAddon()
    this.t.loadAddon(fit)
    this.fit = fit
    const normal = new BufferView(this, 'normal')
    const alternate = new BufferView(this, 'alternate')
    const term = this
    this.buffer = {
      get active() {
        return term.onAlternate() ? alternate : normal
      },
      normal,
      alternate
    }
    this.setColors(opts.theme)
  }

  /** Makes a pane's terminal; rejects when the engine can't be loaded here. */
  static async create(opts: GhosttyOptions): Promise<GhosttyTerm> {
    const { library, code } = await load()
    const instance = await WebAssembly.instantiate(code, { env: { log: () => undefined } })
    return new GhosttyTerm(library, new library.Ghostty(instance), opts)
  }

  /** It, as the xterm the registry codes against. */
  get term(): XTerm {
    return this as unknown as XTerm
  }

  /* ---------------------------------------------------------------- drawing */

  /**
   * Draws on the next frame, and keeps drawing a moment longer (AWAKE_MS):
   * a scroll or a selection carries on for a few frames after what started it.
   */
  private wake(full = false): void {
    if (this.disposed) return
    if (full) this.fullNext = true
    this.awakeUntil = Math.max(this.awakeUntil, performance.now() + AWAKE_MS)
    if (this.raw.animationFrameId === undefined) this.raw.animationFrameId = requestAnimationFrame(this.frame)
  }

  private readonly frame = (): void => {
    const raw = this.raw
    raw.animationFrameId = undefined
    if (this.disposed || !raw.isOpen || !raw.renderer) return
    // Off screen: nothing to draw into until it's shown, and then all of it (refresh()).
    if (!this.parent?.isConnected) {
      this.fullNext = true
      return
    }
    raw.renderer.render(raw.wasmTerm, this.fullNext, raw.viewportY, this.t, raw.scrollbarOpacity)
    this.fullNext = false
    const cursor = raw.wasmTerm.getCursor()
    if (cursor.y !== raw.lastCursorY) {
      raw.lastCursorY = cursor.y
      raw.cursorMoveEmitter.fire()
    }
    this.rendered.fire({ start: 0, end: this.t.rows - 1 })
    if (performance.now() < this.awakeUntil) raw.animationFrameId = requestAnimationFrame(this.frame)
  }

  /** Shown again (re-parented into a pane): drawn whole. */
  refresh(): void {
    this.wake(true)
  }

  private readonly poke = (): void => this.wake()

  private readonly onPaste = (event: ClipboardEvent): void => {
    event.preventDefault()
    event.stopImmediatePropagation()
    const text = event.clipboardData?.getData('text/plain')
    if (text) this.paste(text)
  }

  /** The theme's colours for the stand-ins the engine draws with (SLOT). */
  private setColors(theme: ITheme): void {
    const colors = new Map<number, string>()
    PALETTE_KEYS.forEach((key, i) => {
      const color = theme[key]
      if (color) colors.set(SLOT.palette + i, color)
    })
    const background = theme.background ?? '#000000'
    colors.set(SLOT.foreground, theme.foreground ?? '#ffffff')
    colors.set(SLOT.cursor, theme.cursor ?? theme.foreground ?? '#ffffff')
    // Reverse video: text in the background colour, solid.
    colors.set(SLOT.background, background.length === 9 ? background.slice(0, 7) : background)
    this.colors = colors
    this.transparent = background.length === 9 && !background.endsWith('ff')
  }

  /* ---------------------------------------------------------------- opening */

  open(parent: HTMLElement): void {
    this.parent = parent
    // The library adds listeners to the document and takes some of them off
    // never (its selection's mousedown watch), which would keep the whole
    // engine alive after the pane closed. They're noted here to be removed.
    const add = document.addEventListener
    const noted = this.documentListeners
    document.addEventListener = function (this: Document, type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) {
      noted.push([type, listener, options])
      return add.call(this, type, listener, options)
    } as typeof document.addEventListener
    try {
      this.t.open(parent)
    } finally {
      document.addEventListener = add
    }
    const raw = this.raw
    raw.canvas.classList.add('term-ghostty-screen')

    const renderer = raw.renderer
    renderer.rgbToCSS = (r, g, b) => this.colors.get((r << 16) | (g << 8) | b) ?? `rgb(${r}, ${g}, ${b})`
    // Cells on the default background aren't filled one by one: their row already is.
    const background = renderer.renderCellBackground.bind(renderer)
    renderer.renderCellBackground = (cell, x, y) => {
      if (!(cell.flags & INVERSE) && ((cell.bg_r << 16) | (cell.bg_g << 8) | cell.bg_b) === SLOT.background && !renderer.isInSelection(x, y)) return
      background(cell, x, y)
    }
    // A see-through background is painted over what was there, not instead of it: cleared first.
    const line = renderer.renderLine.bind(renderer)
    renderer.renderLine = (cells, y, cols) => {
      if (this.transparent) renderer.ctx.clearRect(0, y * renderer.metrics.height, cols * renderer.metrics.width, renderer.metrics.height)
      line(cells, y, cols)
    }
    const scrollbar = renderer.renderScrollbar.bind(renderer)
    renderer.renderScrollbar = (...args) => {
      if (this.transparent) {
        const width = renderer.canvas.width / renderer.devicePixelRatio
        renderer.ctx.clearRect(width - 14, 0, 14, renderer.canvas.height / renderer.devicePixelRatio)
      }
      scrollbar(...args)
    }

    const selection = raw.selectionManager
    // Its selection asked the always-running loop for a frame; now it wakes this one.
    selection.requestRender = () => this.wake()
    // No copy on select, as in xterm: ⌘C (Ctrl+Shift+C) copies (attachCustomKeyEventHandler).
    selection.copyToClipboard = async () => undefined

    // Links open the way the rest of the ADE's do, on a plain click as in xterm, not window.open on ⌘-click.
    const detector = raw.linkDetector
    const builtIn = detector.providers.splice(0)
    for (const provider of builtIn) detector.providers.push(this.routed(provider))
    detector.invalidateCache()
    for (const provider of this.waitingProviders.splice(0)) this.t.registerLinkProvider(provider)

    for (const type of ['mousedown', 'mousemove', 'mouseup', 'wheel', 'keydown', 'focusin', 'focusout', 'compositionupdate']) {
      parent.addEventListener(type, this.poke, { capture: true, passive: true })
    }
    // A paste goes through paste(), bracketed when the program asked for it.
    // The library's keyboard handler sends a paste into the wrapper (where the
    // keyboard is) as typed text, so a multi-line paste ran line by line.
    parent.addEventListener('paste', this.onPaste, { capture: true })
    this.subs.push(
      this.t.onScroll(() => this.wake()),
      this.t.onSelectionChange(() => this.wake()),
      this.t.onResize(() => this.wake(true))
    )
    // Drawn now, with the colours above, before the window paints the library's own first frame.
    renderer.render(raw.wasmTerm, true, raw.viewportY, this.t, raw.scrollbarOpacity)
  }

  /** A built-in link provider whose links open through `openUrl`. */
  private routed(provider: ILinkProvider): ILinkProvider {
    return {
      provideLinks: (y, callback) =>
        provider.provideLinks(y, (links) => callback(links?.map((link) => ({ ...link, activate: () => this.opts.openUrl(link.text) })))),
      dispose: () => provider.dispose?.()
    }
  }

  /* ---------------------------------------------------------------- what the registry calls */

  get cols(): number {
    return this.t.cols
  }
  get rows(): number {
    return this.t.rows
  }
  get element(): HTMLElement | undefined {
    return this.t.element
  }
  get textarea(): HTMLTextAreaElement | undefined {
    return this.t.textarea
  }

  readonly options = ((term: GhosttyTerm) => ({
    get theme(): ITheme {
      return term.theme
    },
    set theme(theme: ITheme) {
      term.setTheme(theme)
    },
    get fontFamily(): string {
      return term.t.options.fontFamily
    },
    get fontSize(): number {
      return term.t.options.fontSize
    }
  }))(this)

  readonly modes = ((term: GhosttyTerm) => ({
    get bracketedPasteMode(): boolean {
      return term.raw.isOpen ? term.t.hasBracketedPaste() : false
    }
  }))(this)

  private setTheme(theme: ITheme): void {
    this.theme = theme
    this.setColors(theme)
    this.raw.renderer?.setTheme(drawnTheme(theme))
    this.wake(true)
  }

  write(data: string | Uint8Array, done?: () => void): void {
    if (this.disposed || !this.raw.isOpen) {
      // Nothing to parse it, but whoever counts what is waiting (backlog.ts) hears it's done.
      if (done) queueMicrotask(done)
      return
    }
    this.t.write(data)
    this.wake()
    this.writeParsed.fire()
    // xterm calls back once the data is parsed; here it already is (answers to its queries included).
    if (done) queueMicrotask(done)
  }

  paste(text: string): void {
    if (this.raw.isOpen) this.t.paste(text)
  }

  /** As if typed: to onData (the library's own default writes it to the screen instead). */
  input(data: string): void {
    if (this.raw.isOpen) this.t.input(data, true)
  }

  /**
   * Once, now. The library's focus() focuses again a tick later, which took
   * the keyboard back from whatever had it by then: the find bar, opened by
   * ⌘F straight after a click in the pane.
   */
  focus(): void {
    if (this.raw.isOpen) this.t.element?.focus()
  }

  blur(): void {
    this.t.blur()
  }

  /**
   * A full reset, as the escape that asks for one. The library's own reset()
   * swaps in a new engine terminal under parts still holding the old one.
   */
  reset(): void {
    this.t.clearSelection()
    this.write('\x1bc')
  }

  /** As xterm's: the scrollback goes, and the cursor's row becomes the first. */
  clear(): void {
    const { x, y } = this.raw.wasmTerm.getCursor()
    this.write(`\x1b[3J${y > 0 ? `\x1b[H\x1b[${y}M` : ''}\x1b[1;${x + 1}H`)
  }

  resize(cols: number, rows: number): void {
    this.t.resize(cols, rows)
  }

  getSelection(): string {
    return this.t.getSelection()
  }

  hasSelection(): boolean {
    return this.t.hasSelection()
  }

  clearSelection(): void {
    this.t.clearSelection()
  }

  /** From buffer row `row` (xterm's, counted from the oldest line), `length` cells on. The library's counts rows from the view, and miscounts when scrolled. */
  select(column: number, row: number, length: number): void {
    const cols = this.t.cols
    let endCol = column + length - 1
    let endRow = row
    while (endCol >= cols) {
      endCol -= cols
      endRow++
    }
    this.setSelection({ col: column, absoluteRow: row }, { col: endCol, absoluteRow: endRow })
  }

  /** Everything, scrollback included, as xterm's does (the library's takes only what's in view). */
  selectAll(): void {
    this.setSelection({ col: 0, absoluteRow: 0 }, { col: this.t.cols - 1, absoluteRow: this.scrollbackLength() + this.t.rows - 1 })
  }

  private setSelection(start: { col: number; absoluteRow: number }, end: { col: number; absoluteRow: number }): void {
    const selection = this.raw.selectionManager
    if (!selection) return
    selection.selectionStart = start
    selection.selectionEnd = end
    selection.selectionChangedEmitter.fire()
    this.wake(true)
  }

  /** Scrolls so buffer row `line` (counted from the oldest) is the top one in view. */
  scrollToLine(line: number): void {
    this.t.scrollToLine(Math.max(0, this.scrollbackLength() - line))
  }

  /** xterm's contract: the handler returns false for a key it has dealt with. The library's is the other way round. */
  attachCustomKeyEventHandler(handler: (event: KeyboardEvent) => boolean): void {
    this.t.attachCustomKeyEventHandler((event) => {
      if (!handler(event)) return true
      if (event.isComposing) return false
      // ⌘C copies the selection. The library leaves it to the browser, which finds nothing to copy on a canvas.
      if (isMac && event.metaKey && !event.ctrlKey && !event.altKey && event.key.toLowerCase() === 'c') {
        const text = this.t.getSelection()
        if (text) void navigator.clipboard.writeText(text)
        return Boolean(text)
      }
      // Option (Alt) as Meta, as the xterm panes have it: Option+B is ESC b, back a word.
      if (event.altKey && !event.metaKey && !event.ctrlKey) {
        const code = event.code
        const base = code.startsWith('Key') ? code.slice(3).toLowerCase() : code.startsWith('Digit') ? code.slice(5) : null
        if (base) {
          this.t.input(`\x1b${event.shiftKey ? base.toUpperCase() : base}`, true)
          return true
        }
      }
      return false
    })
  }

  /** xterm's link rows and columns count from 1; the library's from 0. It takes providers only once open: one given before waits for open(). */
  registerLinkProvider(provider: { provideLinks(y: number, callback: (links: ILink[] | undefined) => void): void }): void {
    const converted: ILinkProvider = {
      provideLinks: (y, callback) =>
        provider.provideLinks(y + 1, (links) =>
          callback(
            links?.map((link) => ({
              text: link.text,
              range: { start: { x: link.range.start.x - 1, y: link.range.start.y - 1 }, end: { x: link.range.end.x - 1, y: link.range.end.y - 1 } },
              activate: (event: MouseEvent) => link.activate(event, link.text)
            }))
          )
        )
    }
    if (this.raw.isOpen) this.t.registerLinkProvider(converted)
    else this.waitingProviders.push(converted)
  }

  loadAddon(): void {
    // xterm's addons (WebGL, web links) are xterm's; the engine has its own canvas and links.
  }

  onData = (listener: (data: string) => void): IDisposable => this.t.onData(listener)
  onResize = (listener: (size: { cols: number; rows: number }) => void): IDisposable => this.t.onResize(listener)
  onTitleChange = (listener: (title: string) => void): IDisposable => this.t.onTitleChange(listener)
  onSelectionChange = (listener: () => void): IDisposable => this.t.onSelectionChange(listener)
  onScroll = (listener: (y: number) => void): IDisposable => this.t.onScroll(listener)
  onCursorMove = (listener: () => void): IDisposable => this.t.onCursorMove(listener)
  onRender = (listener: (range: { start: number; end: number }) => void): IDisposable => this.rendered.event(listener)
  onWriteParsed = (listener: () => void): IDisposable => this.writeParsed.event(listener)
  /** xterm's binary mouse reports; the engine sends every report as text, through onData. */
  onBinary = (): IDisposable => ({ dispose: () => undefined })

  /* ---------------------------------------------------------------- for the views */

  innerBuffer(type: 'normal' | 'alternate'): InnerBuffer {
    return this.t.buffer[type] as unknown as InnerBuffer
  }
  onAlternate(): boolean {
    return this.raw.isOpen ? this.raw.wasmTerm.isAlternateScreen() : false
  }
  scrollbackLength(): number {
    return this.raw.isOpen ? this.raw.wasmTerm.getScrollbackLength() : 0
  }
  /** Lines scrolled up from the bottom. */
  scrolledUp(): number {
    return this.t.getViewportY()
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    for (const sub of this.subs) sub.dispose()
    if (this.parent) {
      for (const type of ['mousedown', 'mousemove', 'mouseup', 'wheel', 'keydown', 'focusin', 'focusout', 'compositionupdate']) {
        this.parent.removeEventListener(type, this.poke, { capture: true })
      }
      this.parent.removeEventListener('paste', this.onPaste, { capture: true })
    }
    try {
      this.t.dispose()
    } finally {
      for (const [type, listener, options] of this.documentListeners) document.removeEventListener(type, listener, options)
      this.documentListeners.length = 0
      this.writeParsed.clear()
      this.rendered.clear()
      this.parent = null
    }
  }
}

/** The theme as the canvas paints it: selected text in the theme's own text colour (the library's default is near-white). */
function drawnTheme(theme: ITheme): ITheme {
  return { ...theme, selectionForeground: theme.selectionForeground ?? theme.foreground, cursorAccent: theme.cursorAccent ?? theme.background }
}
