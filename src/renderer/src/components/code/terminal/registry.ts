import { Terminal, type IBuffer, type IDisposable, type ILink, type ITheme } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { WebglAddon } from '@xterm/addon-webgl'
import type { TerminalAgentId } from '@shared/terminals'
import { taskFromTerminalTitle } from '@shared/adeSessions'
import { adeKeyAction } from '@shared/adeKeys'
import { feedInput, type LineState } from './input'
import { TerminalGhost } from './terminalGhost'
import { GhosttyTerm } from './ghostty'
import { Backlog } from './backlog'
import { transits } from './transits'
import { learnSent } from '../../predict/usePrediction'
import { noteOutput, quietActivity, wentQuiet, type Activity } from '@shared/terminalActivity'
import { keepMatch, readRow, readRows, searchRows, stepIndex, type SearchMatch, type SearchOptions, type SearchRow } from '@shared/terminalSearch'
import { pathLinksIn } from '@shared/terminalLinks'
import { scenes, seedOf } from './scenes'
import { DEFAULT_THEME_ID, findTheme, type TerminalTheme } from './themes'
import { isMac, isWindows } from '../../../lib/platform'
import { isTerminalAppChord } from '@shared/keybindings'
import { keyOf } from '../../../lib/bindings'
import { useApp } from '../../../state/store'

/**
 * Every xterm behind the ADE's terminal view. Ported from Eaon ADE's
 * `lib/terminals.ts`, kept to what this view needs.
 *
 * Terminals outlive React: each lives in a detached wrapper element that is
 * re-parented into whichever pane is showing it, so switching the ADE to its
 * agent view or to another folder never stops a background agent from
 * streaming, and coming back shows everything it printed meanwhile. The shell
 * itself lives in the main process (`features/terminals`).
 *
 * WebGL contexts are held only for panes on screen: a browser keeps a limited
 * number alive and silently drops the oldest, which demotes a *visible* pane to
 * the slower DOM renderer (with hairline cracks through block art).
 *
 * A pane runs on xterm.js or, with Settings → ADE → Engine on Ghostty, on
 * Ghostty's terminal core (ghostty.ts), which stands in for xterm's API here;
 * the few things it can't do (decorations, WebGL) are skipped for it below.
 */

export type PaneStatus = 'starting' | 'working' | 'idle' | 'exited'

export interface Launch {
  cwd: string
  /** Typed into the shell once it is ready; null for a plain shell. */
  command: string | null
  /** What the pane runs, so main can give an agent what it needs (Eaon Code gets Eaon's keys when shared). */
  agent?: TerminalAgentId
  /** A past conversation of `agent` to reopen on this start. */
  resume?: string
  /** A task to start the agent on, the first time. */
  prompt?: string
}

interface Runtime {
  term: Terminal
  /** Set when the pane runs on the Ghostty engine; `term` is then this, as xterm. */
  ghostty: GhosttyTerm | null
  fit: { fit(): void }
  wrapper: HTMLDivElement
  host: HTMLElement | null
  observer: ResizeObserver | null
  webgl: WebglAddon | null
  /** No WebGL on this machine at all — stop building addons just to watch them throw. */
  gpuBlocked: boolean
  retries: number
  sentCols: number
  sentRows: number
  fitTimer: number | null
  spawned: boolean
  launch: Launch | null
  lastData: number
  /**
   * While old output is being replayed. Replayed bytes include the queries a
   * CLI asked its terminal when it started (cursor position, device
   * attributes…), and xterm answers them as if typed — into a shell that never
   * asked. Answers are dropped until the replay has been drawn.
   */
  replaying: boolean
  status: PaneStatus
  exitCode: number | null
  error: string | null
  /** The last start failed because macOS keeps Eaon out of the folder. */
  privacy: boolean
  /** What the agent says it is doing, from the title it gives its terminal; null when it says nothing useful. */
  task: string | null
  /** The theme's scene, behind the terminal text. */
  scene: HTMLCanvasElement
  /** What has been typed since the last Enter, for spotting `/theme` (input.ts). */
  line: LineState
  /** What decides whether it is working (activity.ts): pokes, and output that isn't an answer to one. */
  activity: Activity
  /** When the current stretch of work began. */
  workingSince: number
  /** A long stretch of work just went quiet; told to the finish listeners once it stays quiet. */
  finishPending: boolean
  /** The find bar's search of this pane, while the bar is open. */
  find: Find | null
  /** Predictive text at an agent's prompt (terminalGhost.ts). */
  ghost: TerminalGhost | null
  /** Output the terminal hasn't parsed yet, and what is kept back while it is too far behind (backlog.ts). */
  backlog: Backlog
  /** Output was dropped while the pane was off screen: its program repaints once it is shown. */
  repaint: boolean
}

/** A search of a pane's output (the find bar): what it looks for, what it found, and what marks the matches on screen. */
interface Find {
  query: string
  options: SearchOptions
  matches: SearchMatch[]
  /** The match on show, an index into `matches`; -1 with none. */
  index: number
  truncated: boolean
  error: string | null
  /** What marks the matches in the terminal (a marker and its decoration each); empty on the alternate screen, which can't take decorations. */
  marks: IDisposable[]
  /** Searches again when output arrives. */
  watch: IDisposable
  timer: number | null
}

/** What the find bar shows of a pane's search. */
export interface FindResult {
  count: number
  /** The match on show, counted from 1; 0 with none. */
  current: number
  /** There are more matches than were counted. */
  truncated: boolean
  /** Why the query can't be searched for. */
  error: string | null
}

/**
 * What the registry needs from the ADE to turn a path in a pane's output
 * (`src/app.ts:42`) into a link (see terminal/pathLinks.ts).
 */
export interface PathLinks {
  /** The folder a pane's relative paths are from; null when it has none on this computer (a session on another machine). */
  folderOf: (paneId: string) => string | null
  /** For each printed path: the file's absolute path when it is a file in `folder`, else null. */
  resolve: (folder: string, refs: string[]) => Promise<(string | null)[]>
  /** A link was clicked; `external`: with ⌘ (Ctrl), meaning the editor outside Eaon. */
  open: (file: string, line: number | null, external: boolean, paneId: string) => void
}

/** The ADE's look: a terminal theme, and whether its scene is drawn. */
export interface TerminalLook {
  theme: TerminalTheme
  scenes: boolean
}

/** What the ADE's sidebar shows for a pane. */
export interface PaneInfo {
  status: PaneStatus
  task: string | null
  /** When it last printed anything; 0 before it has. */
  lastData: number
  /** When its current stretch of work began, while it is working; 0 otherwise. */
  workingSince: number
  /** Whether this window has the pane's terminal (it has been shown since launch). */
  known: boolean
}

/** Work this long is worth a notification when it ends… */
const FINISH_WORKED_MS = 15_000
/** …once the pane has been quiet this long, so a pause between steps isn't "done". */
const FINISH_QUIET_MS = 4_000

/** The terminals' type, on either engine. */
const FONT_FAMILY = "ui-monospace, 'SF Mono', Menlo, Monaco, Consolas, monospace"
const FONT_SIZE = 12.5

/* ------------------------------------------------------------------ keys */

/**
 * Who owns a keypress: the shell, the app, or this layer. The whole bug class
 * here is "two different keys send the same bytes", invisible from outside.
 */
type Verdict = { do: 'terminal' } | { do: 'app' } | { do: 'send'; data: string } | { do: 'selectAll' } | { do: 'copy' } | { do: 'paste' } | { do: 'find' }

function resolveKey(e: KeyboardEvent, hasSelection: boolean, ade: boolean): Verdict {
  if (e.type !== 'keydown') return { do: 'terminal' }
  // Shift+Enter opens a line instead of sending it. A terminal sends a bare CR
  // for both; ESC CR is what CLI agents read as "newline, don't submit".
  if (e.key === 'Enter' && e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) return { do: 'send', data: '\x1b\r' }
  // The ADE's own chords (next terminal, session N…) belong to it, not to the shell (shared/adeKeys.ts).
  if (ade && adeKeyAction(e, isMac)) return { do: 'app' }

  if (!isMac) {
    // One modifier on Windows/Linux, and the shell owns bare Ctrl chords (^C,
    // ^D, ^W…); the clipboard lives on Ctrl+Shift, as in every Windows terminal.
    // The app's own Ctrl chords (Ctrl+1-3, Ctrl+, Ctrl+Shift+P, the palette's
    // Ctrl+Shift+K…, GlobalKeys in App.tsx) pass through to it, as ⌘ chords do
    // on macOS.
    if (e.ctrlKey && !e.altKey && !e.metaKey) {
      const key = e.key.toLowerCase()
      // Find is Ctrl+Shift+F, as in Windows Terminal: Ctrl+F is the shell's (forward a character).
      if (e.shiftKey && key === 'f' && ade) return { do: 'find' }
      if (e.shiftKey && key === 'c') return { do: 'copy' }
      if (e.shiftKey && key === 'v') return { do: 'paste' }
      if (!e.shiftKey && key === 'c' && hasSelection) return { do: 'copy' }
      if (!e.shiftKey && key === 'v') return { do: 'paste' }
      // The keys saved in Settings → Keyboard shortcuts, not the defaults: the
      // tabs and Settings (Ctrl+1-3, Ctrl+,) and the chords with Shift. Ctrl+B
      // stays with the shell: it is readline's back-a-character and tmux's
      // prefix, which a terminal must not take away. Ctrl+Shift+P is ^P either
      // way (a terminal can't tell it from Ctrl+P), so the shell loses nothing
      // by giving the shifted one up (see isTerminalAppChord).
      if (isTerminalAppChord(keyOf(e), useApp.getState().settings?.shortcuts, false)) return { do: 'app' }
    }
    return { do: 'terminal' }
  }

  // macOS: Option is Meta. Option+arrows move by word as readline's ESC b / ESC f.
  if (e.altKey && !e.metaKey && !e.ctrlKey) {
    const word = ({ ArrowLeft: '\x1bb', ArrowRight: '\x1bf', Delete: '\x1bd' } as Record<string, string>)[e.key]
    if (word) return { do: 'send', data: word }
  }
  if (e.metaKey) {
    const key = e.key.toLowerCase()
    if (key === 'a') return { do: 'selectAll' }
    if (key === 'f' && !e.shiftKey && !e.altKey && ade) return { do: 'find' }
    // The line editing every other Mac text field has, as readline control codes.
    const line = ({ ArrowLeft: '\x01', ArrowRight: '\x05', Backspace: '\x15', Delete: '\x0b' } as Record<string, string>)[e.key]
    if (line) return { do: 'send', data: line }
    // Copy and paste stay with xterm's own clipboard handling; every other
    // ⌘ chord (⌘1-3, ⌘B, ⌘,) belongs to the app.
    return key === 'c' || key === 'v' ? { do: 'terminal' } : { do: 'app' }
  }
  return { do: 'terminal' }
}

/* ------------------------------------------------------------------ theme */

const DARK_ANSI = {
  black: '#1f2328',
  red: '#f47067',
  green: '#57ab5a',
  yellow: '#c69026',
  blue: '#539bf5',
  magenta: '#b083f0',
  cyan: '#39c5cf',
  white: '#adbac7',
  brightBlack: '#636e7b',
  brightRed: '#ff938a',
  brightGreen: '#6bc46d',
  brightYellow: '#daaa3f',
  brightBlue: '#6cb6ff',
  brightMagenta: '#dcbdfb',
  brightCyan: '#56d4dd',
  brightWhite: '#f0f6fc'
}
const LIGHT_ANSI = {
  black: '#24292f',
  red: '#cf222e',
  green: '#116329',
  yellow: '#7d4e00',
  blue: '#0969da',
  magenta: '#8250df',
  cyan: '#1b7c83',
  white: '#6e7781',
  brightBlack: '#57606a',
  brightRed: '#a40e26',
  brightGreen: '#1a7f37',
  brightYellow: '#633c01',
  brightBlue: '#218bff',
  brightMagenta: '#a475f9',
  brightCyan: '#3192aa',
  brightWhite: '#8c959f'
}

/**
 * A CSS colour (including `color-mix()` and custom properties) as `#rrggbb`,
 * which xterm can parse. Resolved through a probe element and a 1×1 canvas,
 * because computed styles report `color(srgb …)` forms xterm does not read.
 */
function resolveColor(css: string): string {
  const probe = document.createElement('span')
  probe.style.color = css
  probe.style.display = 'none'
  document.body.appendChild(probe)
  const computed = getComputedStyle(probe).color
  probe.remove()
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return '#000000'
  ctx.fillStyle = computed
  ctx.fillRect(0, 0, 1, 1)
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`
}

/** The terminal palette for the app's current theme — its own background, text and accent. */
export function appTheme(): ITheme {
  const dark = document.documentElement.dataset.theme !== 'light'
  return {
    background: resolveColor('var(--term-bg)'),
    foreground: resolveColor('var(--text)'),
    cursor: resolveColor('var(--accent)'),
    cursorAccent: resolveColor('var(--term-bg)'),
    selectionBackground: resolveColor('color-mix(in srgb, var(--accent) 35%, var(--term-bg))'),
    ...(dark ? DARK_ANSI : LIGHT_ANSI)
  }
}

/* ------------------------------------------------------------------ registry */

/** An xterm palette for a look: the theme's own colours, or the app's for `eaon`. */
export function xtermTheme(look: TerminalLook): ITheme {
  const colors = look.theme.colors
  if (!colors) return appTheme()
  const { selection, ...rest } = colors
  return {
    ...rest,
    // With a scene, the terminal is see-through and the pane paints the
    // background. Almost, not fully: on a background of alpha 0, xterm's GPU
    // renderer draws dim text (SGR 2) over solid black.
    // Glass is see-through too: the frosted pane is what's behind the text.
    background: (look.scenes && look.theme.scene) || look.theme.glass ? `${colors.background}01` : colors.background,
    cursorAccent: colors.background,
    selectionBackground: selection
  }
}

class TerminalRegistry {
  private panes = new Map<string, Runtime>()
  private listeners = new Set<() => void>()
  private commandListeners = new Set<(command: 'theme', paneId: string) => void>()
  private finishListeners = new Set<(paneId: string, task: string | null) => void>()
  private promptListeners = new Set<(paneId: string) => void>()
  /** The panes the ADE draws: they have a find bar and the ADE's keys (adeKeys.ts); Chat's terminals leave those chords as they were. */
  private inAde = new Set<string>()
  private findListeners = new Set<(paneId: string) => void>()
  private bound = false
  private ticker: number | null = null
  private theme: ITheme | null = null
  private look: TerminalLook = { theme: findTheme(DEFAULT_THEME_ID), scenes: true }
  /** What each pane runs, from the terminal store: a shell's full-screen program is never interrupted. */
  private agentOf: (paneId: string) => TerminalAgentId | undefined = () => undefined
  /** Bumped whenever any pane's status changes, for useSyncExternalStore. */
  private version = 0
  /** The pane that last had the keyboard: where Design Mode sends its notes by default. */
  private focusedPane: string | null = null
  /** Local dev servers the panes have printed (Vite's "Local: http://localhost:5173/"), newest first. */
  private servers: { url: string; paneId: string }[] = []
  private serverListeners = new Set<() => void>()
  /** Takes a link clicked in a pane, or declines it so it opens in the system browser. */
  private linkOpener: ((url: string, paneId: string) => boolean) | null = null
  /** Makes the file paths a pane prints links; none, and they stay text. */
  private pathLinks: PathLinks | null = null
  /**
   * Tasks waiting to be typed into an agent that can't take one on its
   * command line (see PROMPT_ARG), once that agent is up and waiting.
   */
  private typed = new Map<string, { text: string; agent: TerminalAgentId; since: number; checking: boolean }>()
  /** Panes whose Ghostty terminal is being made, and where to show each once it is (null: nowhere yet). */
  private making = new Map<string, { host: HTMLElement | null; launch: Launch }>()
  /** The Ghostty engine didn't load in this window: every pane gets xterm. */
  private ghosttyFailed = false

  private bind(): void {
    if (this.bound) return
    this.bound = true
    window.api.terminals.onData(({ paneId, data }) => {
      const rt = this.panes.get(paneId)
      if (!rt) return
      this.feed(paneId, rt, data)
      if (data.includes('://')) this.noteServers(paneId, data)
      const now = Date.now()
      rt.lastData = now
      // An echo of your typing, or a redraw for a focus or a resize, isn't work (activity.ts).
      if (rt.replaying) return
      if (noteOutput(rt.activity, now, rt.status === 'working') && rt.status !== 'working') this.setStatus(rt, 'working')
    })
    window.api.terminals.onExit(({ paneId, exitCode, requested }) => {
      const rt = this.panes.get(paneId)
      if (!rt || requested) return
      rt.exitCode = exitCode
      rt.spawned = false
      transits.exited(paneId)
      this.feed(paneId, rt, `\r\n\x1b[2m[process exited${exitCode ? ` with code ${exitCode}` : ''}]\x1b[0m\r\n`)
      this.setStatus(rt, 'exited')
    })
    // Output going quiet is how a pane turns from working to idle.
    this.ticker = window.setInterval(() => {
      const now = Date.now()
      for (const [paneId, rt] of this.panes) {
        if (rt.status === 'working' && wentQuiet(rt.activity, now)) this.setStatus(rt, 'idle')
        this.typeIfReady(paneId, rt, now)
        if (rt.finishPending && rt.status === 'idle' && now - rt.activity.last > FINISH_QUIET_MS) {
          rt.finishPending = false
          for (const listener of this.finishListeners) listener(paneId, rt.task)
        }
      }
    }, 500)
  }

  /**
   * Gives output to a pane's terminal, unless the terminal is too far behind
   * (a window in the background parses a slice a minute): then only the
   * newest is kept, and drawn once the terminal has caught up (backlog.ts).
   */
  private feed(paneId: string, rt: Runtime, data: string): void {
    if (!rt.backlog.take(data)) return
    rt.term.write(data, () => {
      const kept = rt.backlog.parsed(data.length)
      if (!kept || this.panes.get(paneId) !== rt) return
      this.feed(paneId, rt, kept.data)
      if (kept.dropped) this.repaint(paneId, rt)
    })
  }

  /**
   * Asks the program in a pane to draw its screen again, as after a reload: a
   * resize one row short, then back. Off screen, it waits until the pane is shown.
   */
  private repaint(paneId: string, rt: Runtime): void {
    rt.repaint = !rt.host
    if (!rt.host || !rt.spawned || rt.term.rows <= 6) return
    rt.activity.poked = Date.now()
    window.api.terminals.resize(paneId, rt.term.cols, rt.term.rows - 1)
    rt.sentCols = rt.sentRows = 0
    // Apart, so the program sees two sizes and not just the one it had.
    window.setTimeout(() => this.fit(paneId), 150)
  }

  private setStatus(rt: Runtime, status: PaneStatus): void {
    if (status === 'working' && rt.status !== 'working') rt.workingSince = rt.activity.since || Date.now()
    // Going quiet after a long stretch arms the notice; anything else (more output, an exit) disarms it.
    rt.finishPending = status === 'idle' && rt.status === 'working' ? rt.activity.last - rt.workingSince >= FINISH_WORKED_MS : false
    rt.status = status
    this.bump()
  }

  /**
   * A pane's shell started with the task it was given (Launch.prompt): the
   * task is spent, and a pane brought back after a crash must not type it again.
   */
  onPromptSent(listener: (paneId: string) => void): () => void {
    this.promptListeners.add(listener)
    return () => this.promptListeners.delete(listener)
  }

  /** A pane that worked for a while has gone quiet: an agent finished, or wants an answer. */
  onFinish(listener: (paneId: string, task: string | null) => void): () => void {
    this.finishListeners.add(listener)
    return () => this.finishListeners.delete(listener)
  }

  private bump(): void {
    this.version++
    for (const listener of this.listeners) listener()
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  getVersion = (): number => this.version

  infoOf(paneId: string): PaneInfo {
    const rt = this.panes.get(paneId)
    return {
      status: rt?.status ?? 'starting',
      task: rt?.task ?? null,
      lastData: rt?.lastData ?? 0,
      workingSince: rt?.status === 'working' ? rt.workingSince : 0,
      known: Boolean(rt)
    }
  }

  statusOf(paneId: string): { status: PaneStatus; error: string | null; exitCode: number | null; privacy: boolean } {
    const rt = this.panes.get(paneId)
    return { status: rt?.status ?? 'starting', error: rt?.error ?? null, exitCode: rt?.exitCode ?? null, privacy: rt?.privacy ?? false }
  }

  /** A link in a pane's output was clicked: the ADE takes it (its browser), or the system browser does. */
  private openLink(uri: string, paneId: string): void {
    if (!this.linkOpener?.(uri, paneId)) void window.api.app.openExternal(uri)
  }

  /** The pane's terminal and its runtime, made the first time; `ghostty`, the pane's Ghostty terminal when it runs on that engine (makeGhostty). */
  private ensure(paneId: string, ghostty?: GhosttyTerm): Runtime {
    const existing = this.panes.get(paneId)
    if (existing) return existing
    this.bind()
    if (!this.theme) this.theme = xtermTheme(this.look)

    const wrapper = document.createElement('div')
    wrapper.className = ghostty ? 'term-wrapper term-wrapper--ghostty' : 'term-wrapper'
    let term: Terminal
    let fit: { fit(): void }
    if (ghostty) {
      term = ghostty.term
      fit = ghostty.fit
    } else {
      term = new Terminal({
        allowProposedApi: true,
        // A scene shows through the terminal's background (scenes.ts); without
        // one the background is opaque, as before. It can only be set here.
        allowTransparency: true,
        fontFamily: FONT_FAMILY,
        fontSize: FONT_SIZE,
        lineHeight: 1.15,
        cursorBlink: true,
        scrollback: 10_000,
        macOptionIsMeta: true,
        // A CLI's colours are its own business; contrast "correction" rewrites them.
        minimumContrastRatio: 1,
        // Block and box-drawing characters as geometry, so solid runs meet
        // exactly (only the GPU renderer honours it).
        customGlyphs: true,
        // Windows shells run under ConPTY, which redraws the screen itself after
        // a resize; xterm reflowing the same lines as well duplicated or lost
        // them. Without a build number xterm assumes an older ConPTY and leaves
        // reflow to it, which is the safe side.
        ...(isWindows ? { windowsPty: { backend: 'conpty' as const } } : {}),
        theme: this.theme
      })
      const addon = new FitAddon()
      term.loadAddon(addon)
      fit = addon
      try {
        term.loadAddon(new WebLinksAddon((_e, uri) => this.openLink(uri, paneId)))
      } catch {
        /* links are a nicety */
      }
    }
    // File paths in the output (src/app.ts:42) open in the editor: the ADE's panes only.
    term.registerLinkProvider({
      provideLinks: (y, callback) => {
        void this.fileLinksAt(paneId, y).then(callback, () => callback(undefined))
      }
    })
    term.open(wrapper)
    // The theme may have changed while a Ghostty terminal was being made.
    if (ghostty && term.options.theme !== this.theme) term.options.theme = this.theme
    // xterm takes the keyboard in its textarea, Ghostty in the wrapper: either is focus inside it.
    wrapper.addEventListener('focusin', () => {
      this.focusedPane = paneId
    })
    const scene = document.createElement('canvas')
    scene.className = 'term-scene'
    scene.setAttribute('aria-hidden', 'true')
    wrapper.prepend(scene)

    const rt: Runtime = {
      term,
      ghostty: ghostty ?? null,
      fit,
      wrapper,
      host: null,
      observer: null,
      webgl: null,
      gpuBlocked: false,
      retries: 0,
      sentCols: 0,
      sentRows: 0,
      fitTimer: null,
      spawned: false,
      launch: null,
      lastData: 0,
      replaying: false,
      status: 'starting',
      exitCode: null,
      error: null,
      privacy: false,
      task: null,
      scene,
      line: '',
      activity: quietActivity(),
      workingSince: 0,
      finishPending: false,
      find: null,
      ghost: null,
      backlog: new Backlog(),
      repaint: false
    }
    rt.ghost = new TerminalGhost(paneId, term, wrapper, {
      enabled: () => useApp.getState().settings?.predict?.enabled ?? false,
      agent: () => this.agentOf(paneId),
      type: (text) => term.input(text)
    })

    // Claude Code titles its terminal with the task at hand (behind a spinner
    // that turns several times a second); only a change of task is news.
    term.onTitleChange((title) => {
      const task = taskFromTerminalTitle(title)
      if (task === rt.task) return
      rt.task = task
      this.bump()
    })

    term.onData((data) => {
      if (rt.replaying) return
      // Keys, pastes and focus reports: what the CLI prints back for a moment is its answer, not work.
      rt.activity.poked = Date.now()
      const typed = rt.line
      const fed = feedInput(rt.line, data)
      rt.line = fed.line
      // A prompt sent to a coding agent is one predictive text learns from; a shell's commands aren't.
      if (data === '\r' && typed && fed.command === null) {
        const agent = this.agentOf(paneId)
        if (agent && agent !== 'shell') learnSent(typed)
      }
      rt.ghost?.update(rt.line)
      if (fed.command === 'theme' && this.takesCommands(paneId, rt)) {
        // The CLI never sees the Enter; Backspaces take back what it did see.
        if (fed.erase) window.api.terminals.write(paneId, '\x7f'.repeat(fed.erase))
        for (const listener of this.commandListeners) listener('theme', paneId)
        return
      }
      // A command entered at a shell's prompt may be a trip worth a card (transits.ts); read before the
      // shell has the Enter, while the cursor's line still holds the prompt and the command.
      if (data === '\r') this.noteEnter(paneId, rt, typed)
      else if (data === '\x03' || data === '\x1a') transits.key(paneId, data)
      window.api.terminals.write(paneId, data)
    })
    term.onBinary((data) => {
      if (rt.replaying) return
      rt.activity.poked = Date.now()
      window.api.terminals.write(paneId, data)
    })
    term.attachCustomKeyEventHandler((e) => {
      // Tab takes the predicted words while they show; otherwise it is the CLI's.
      if (e.key === 'Tab' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey && !e.isComposing && rt.ghost?.visible) {
        e.preventDefault()
        if (e.type === 'keydown') rt.ghost.accept()
        return false
      }
      const verdict = resolveKey(e, term.hasSelection(), this.inAde.has(paneId))
      switch (verdict.do) {
        case 'send':
          e.preventDefault()
          term.input(verdict.data)
          return false
        case 'selectAll':
          e.preventDefault()
          term.selectAll()
          return false
        case 'copy': {
          e.preventDefault()
          const text = term.getSelection()
          if (text) void navigator.clipboard.writeText(text)
          return false
        }
        case 'paste':
          e.preventDefault()
          void navigator.clipboard.readText().then((text) => text && term.paste(text)).catch(() => undefined)
          return false
        case 'find':
          e.preventDefault()
          for (const listener of this.findListeners) listener(paneId)
          return false
        case 'app':
          return false
        default:
          return true
      }
    })

    this.panes.set(paneId, rt)
    return rt
  }

  /**
   * Whether `/theme` typed here opens the picker. Everywhere except a shell
   * running a full-screen program (vim, less, htop: the alternate screen),
   * where it is text the program is waiting for.
   */
  private takesCommands(paneId: string, rt: Runtime): boolean {
    const agent = this.agentOf(paneId)
    return !((agent === undefined || agent === 'shell') && rt.term.buffer.active.type === 'alternate')
  }

  /**
   * Enter in one of the ADE's shells (not a coding agent's pane, whose
   * commands run inside its own UI, and not a full-screen program).
   */
  private noteEnter(paneId: string, rt: Runtime, typed: LineState): void {
    const agent = this.agentOf(paneId)
    if ((agent !== undefined && agent !== 'shell') || !this.inAde.has(paneId)) return
    transits.enter(paneId, rt.term, typed, rt.launch?.cwd ?? null)
  }

  /** `/theme` typed in a pane. */
  onCommand(listener: (command: 'theme', paneId: string) => void): () => void {
    this.commandListeners.add(listener)
    return () => this.commandListeners.delete(listener)
  }

  setAgentLookup(lookup: (paneId: string) => TerminalAgentId | undefined): void {
    this.agentOf = lookup
  }

  /** The scene behind a pane on screen, per the current look. */
  private showScene(paneId: string, rt: Runtime): void {
    const { theme, scenes: on } = this.look
    if (on && theme.scene && theme.colors && rt.host) scenes.show(rt.scene, { scene: theme.scene, colors: theme.colors, seed: seedOf(paneId) })
    else scenes.hide(rt.scene)
  }

  /** Applies a theme (and its scene, or not) to every terminal. */
  setLook(look: TerminalLook): void {
    this.look = look
    this.applyTheme()
  }

  /** GPU renderer, falling back quietly to the DOM one when WebGL is gone or lost. */
  private attachRenderer(paneId: string, rt: Runtime): void {
    // Glass panes draw with xterm's DOM renderer: the GPU one paints dimmed
    // text (SGR 2, which CLI agents use constantly) over an opaque block of
    // the background, a solid strip on a pane the wallpaper shows through.
    // Ghostty draws on its own canvas, and holds no WebGL context.
    if (rt.ghostty || rt.gpuBlocked || rt.webgl || this.look.theme.glass) return
    try {
      const addon = new WebglAddon()
      addon.onContextLoss(() => {
        try {
          addon.dispose()
        } catch {
          /* already gone */
        }
        rt.webgl = null
        // A lost context nearly always means the GPU process restarted; try
        // again for a pane that is still on screen.
        if (rt.retries >= 3) return
        rt.retries += 1
        window.setTimeout(() => {
          if (this.panes.get(paneId) === rt && rt.host && !rt.webgl) this.attachRenderer(paneId, rt)
        }, 800 * rt.retries)
      })
      rt.term.loadAddon(addon)
      rt.webgl = addon
    } catch {
      rt.webgl = null
      rt.gpuBlocked = true
    }
  }

  private releaseRenderer(rt: Runtime): void {
    if (!rt.webgl) return
    try {
      rt.webgl.dispose()
    } catch {
      /* already gone */
    }
    rt.webgl = null
  }

  /** Shows a pane in `host`, starting its shell the first time. */
  attach(paneId: string, host: HTMLElement, launch: Launch): void {
    // A new pane on the Ghostty engine: its terminal is made first, then shown.
    if (!this.panes.has(paneId) && !this.ghosttyFailed && useApp.getState().settings?.ade.engine === 'ghostty') {
      this.makeGhostty(paneId, host, launch)
      return
    }
    const rt = this.ensure(paneId)
    if (rt.host !== host) {
      rt.host = host
      host.appendChild(rt.wrapper)
      rt.retries = 0
      this.attachRenderer(paneId, rt)
      rt.observer?.disconnect()
      rt.observer = new ResizeObserver(() => this.scheduleFit(paneId))
      rt.observer.observe(host)
    }
    // Ghostty draws nothing while off screen: all of it, now it's back.
    rt.ghostty?.refresh()
    this.showScene(paneId, rt)
    // Two frames: one for layout, one for the font metrics xterm measures.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        this.fit(paneId)
        if (!rt.spawned) void this.spawn(paneId, launch)
        else if (rt.repaint) this.repaint(paneId, rt)
      })
    )
  }

  /**
   * Makes a pane's Ghostty terminal (which loads the engine the first time),
   * then shows it where it was last asked to be. Should the engine not load
   * in this window, every pane from then on gets xterm instead.
   */
  private makeGhostty(paneId: string, host: HTMLElement, launch: Launch): void {
    const waiting = this.making.get(paneId)
    this.making.set(paneId, { host, launch })
    if (waiting) return
    if (!this.theme) this.theme = xtermTheme(this.look)
    const shown = (): void => {
      const want = this.making.get(paneId)
      this.making.delete(paneId)
      if (want?.host) this.attach(paneId, want.host, want.launch)
    }
    const failed = (error: unknown): void => {
      console.warn('[terminals] The Ghostty engine did not start; terminals use xterm.', error)
      this.ghosttyFailed = true
      shown()
    }
    GhosttyTerm.create({ fontFamily: FONT_FAMILY, fontSize: FONT_SIZE, theme: this.theme, openUrl: (uri) => this.openLink(uri, paneId) }).then((made) => {
      // Closed while it was being made.
      if (!this.making.has(paneId)) {
        made.dispose()
        return
      }
      try {
        this.ensure(paneId, made)
      } catch (error) {
        made.dispose()
        failed(error)
        return
      }
      shown()
    }, failed)
  }

  /** Takes a pane off screen. The terminal, its scrollback and its shell carry on. */
  detach(paneId: string, host: HTMLElement | null): void {
    // Not shown yet (its Ghostty terminal is being made): it isn't to be, unless asked again.
    const waiting = this.making.get(paneId)
    if (waiting && (!host || waiting.host === host)) waiting.host = null
    const rt = this.panes.get(paneId)
    if (!rt || (host && rt.host !== host)) return
    rt.observer?.disconnect()
    rt.observer = null
    this.releaseRenderer(rt)
    scenes.hide(rt.scene)
    rt.wrapper.remove()
    rt.host = null
  }

  private async spawn(paneId: string, launch: Launch): Promise<void> {
    const rt = this.panes.get(paneId)
    if (!rt || rt.spawned) return
    rt.spawned = true
    rt.launch = launch
    rt.exitCode = null
    rt.error = null
    rt.privacy = false
    const result = await window.api.terminals.spawn({
      paneId,
      cwd: launch.cwd,
      cols: rt.term.cols,
      rows: rt.term.rows,
      command: launch.command,
      ...(launch.agent ? { agent: launch.agent } : {}),
      ...(launch.resume ? { resume: launch.resume } : {}),
      ...(launch.prompt ? { prompt: launch.prompt } : {})
    })
    // Closed while its shell was starting: the kill reached main before the
    // shell did, so it found nothing to end. This one is that shell.
    if (this.panes.get(paneId) !== rt) {
      if (result.ok) window.api.terminals.kill(paneId)
      return
    }
    if (result.ok && launch.prompt) for (const listener of this.promptListeners) listener(paneId)
    if (!result.ok) {
      rt.spawned = false
      rt.error = result.error ?? 'The terminal could not start.'
      rt.privacy = result.privacy === true
      rt.term.write(`\x1b[31m${rt.error}\x1b[0m\r\n`)
      this.setStatus(rt, 'exited')
      return
    }
    // A reload lost this terminal's scrollback but not its shell: draw what
    // the shell printed so far, then nudge the size so a full-screen CLI
    // (Claude Code, Eaon Code) repaints itself for the new terminal. A pane
    // brought back from the last run draws what it showed then, before
    // anything its new shell prints.
    const old = result.reattached ? result.replay : result.restored
    if (old) this.replay(rt, old)
    if (rt.status === 'starting' || rt.status === 'exited') {
      // A new shell starting up counts as work from now, until it goes quiet.
      if (!result.reattached) rt.activity.since = rt.activity.last = Date.now()
      this.setStatus(rt, result.reattached ? 'idle' : 'working')
    }
    rt.sentCols = rt.sentRows = 0
    if (result.reattached && rt.term.rows > 6) {
      rt.activity.poked = Date.now()
      window.api.terminals.resize(paneId, rt.term.cols, rt.term.rows - 1)
    }
    this.fit(paneId)
  }

  private replay(rt: Runtime, data: string): void {
    rt.replaying = true
    rt.term.write(data, () => {
      rt.replaying = false
    })
  }

  /** Ends the pane's shell and starts it again with the same launch. */
  restart(paneId: string, launch: Launch): void {
    const rt = this.panes.get(paneId)
    if (!rt) return
    window.api.terminals.kill(paneId)
    rt.spawned = false
    transits.forget(paneId)
    rt.term.reset()
    void this.spawn(paneId, launch)
  }

  /**
   * Puts text on a pane's prompt the way a terminal delivers a drop: as a
   * paste (bracketed when the CLI asked for it), so a CLI sees a pasted path
   * and Claude Code attaches a pasted image.
   */
  insertText(paneId: string, text: string): void {
    const rt = this.panes.get(paneId)
    if (!rt || rt.status === 'exited') return
    rt.term.paste(text)
    rt.term.focus()
  }

  /**
   * Types `text` into a pane and presses Enter once `agent` is running in it
   * and waiting: for a new agent that takes no task on its command line.
   * Never into the shell before the agent is up, where it would run as a command.
   */
  typeWhenReady(paneId: string, text: string, agent: TerminalAgentId): void {
    this.typed.set(paneId, { text, agent, since: Date.now(), checking: false })
  }

  private typeIfReady(paneId: string, rt: Runtime, now: number): void {
    const job = this.typed.get(paneId)
    if (!job || job.checking) return
    // Exited, or still nothing after two minutes: the task isn't typed into whatever comes next.
    if (rt.status === 'exited' || now - job.since > 120_000) {
      this.typed.delete(paneId)
      return
    }
    if (rt.status !== 'idle' || now - job.since < 3000 || now - rt.activity.last < 1200) return
    job.checking = true
    void window.api.terminals
      .running()
      .then((running) => {
        const seen = running[paneId]?.agent
        // On macOS and Linux the process table says when the agent itself is up.
        // Windows has no watch, and a CLI the watch doesn't know never shows:
        // then a pane gone quiet a while after starting.
        const ready = seen ? seen === job.agent : now - job.since > (window.api.platform === 'win32' ? 6000 : 20_000)
        if (!ready || this.typed.get(paneId) !== job || rt.status === 'exited') return
        this.typed.delete(paneId)
        rt.term.paste(job.text)
        // A beat for the paste to land before Enter, or some CLIs take the Enter as part of it.
        window.setTimeout(() => window.api.terminals.write(paneId, '\r'), 150)
      })
      .catch(() => undefined)
      .finally(() => {
        job.checking = false
      })
  }

  /**
   * The text a pane shows, scrollback included, oldest first: what an agent
   * without a transcript Eaon can read hands over (features/terminals/handoff.ts).
   * A full-screen CLI draws on the alternate screen, so that is added after.
   */
  screenText(paneId: string, maxLines = 5000): string {
    const rt = this.panes.get(paneId)
    if (!rt) return ''
    const read = (buffer: IBuffer): string[] => {
      const out: string[] = []
      for (let i = Math.max(0, buffer.length - maxLines); i < buffer.length; i++) out.push(buffer.getLine(i)?.translateToString(true) ?? '')
      return out
    }
    const lines = read(rt.term.buffer.normal)
    if (rt.term.buffer.active.type === 'alternate') lines.push('', ...read(rt.term.buffer.alternate))
    return lines
      .map((line) => line.trimEnd())
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  }

  /**
   * What is on a pane's screen now, as cells: how far each visible row's text
   * reaches, the cursor's row, and the screen's box on the page. Where the
   * run transit card may sit without hiding output (transitPlace.ts).
   */
  screenGrid(paneId: string): { cols: number; rows: number; used: number[]; cursor: number; screen: DOMRect } | null {
    const rt = this.panes.get(paneId)
    // xterm's screen, or the canvas of a pane on the Ghostty engine.
    const screen = rt?.wrapper.querySelector<HTMLElement>('.xterm-screen, .term-ghostty-screen')?.getBoundingClientRect()
    if (!rt?.host || !screen || screen.width === 0) return null
    const buffer = rt.term.buffer.active
    const used: number[] = []
    for (let y = 0; y < rt.term.rows; y++) {
      const line = buffer.getLine(buffer.viewportY + y)
      let reach = 0
      // From the right, the last cell with something in it: a wide character takes two cells, so the text's length won't do.
      for (let x = (line?.length ?? 0) - 1; x >= 0 && line; x--) {
        const chars = line.getCell(x)?.getChars() ?? ''
        if (chars !== '' && chars !== ' ') {
          reach = x + 1
          break
        }
      }
      used.push(reach)
    }
    const cursor = buffer.baseY + buffer.cursorY - buffer.viewportY
    return { cols: rt.term.cols, rows: rt.term.rows, used, cursor: cursor >= 0 && cursor < rt.term.rows ? cursor : -1, screen }
  }

  /** Types `data` into a pane as if from the keyboard, past the `/theme` watch. */
  send(paneId: string, data: string): void {
    const rt = this.panes.get(paneId)
    if (rt) {
      rt.line = ''
      rt.activity.poked = Date.now()
    }
    window.api.terminals.write(paneId, data)
  }

  clear(paneId: string): void {
    this.panes.get(paneId)?.term.clear()
  }

  /** What is selected in a pane; empty when nothing is. */
  selection(paneId: string): string {
    return this.panes.get(paneId)?.term.getSelection() ?? ''
  }

  /** Called whenever the selection in a pane changes. */
  onSelection(paneId: string, listener: () => void): () => void {
    const rt = this.panes.get(paneId)
    if (!rt) return () => undefined
    const sub = rt.term.onSelectionChange(listener)
    return () => sub.dispose()
  }

  focus(paneId: string): void {
    // In a tab not on screen: its tab first, then the pane once it's drawn.
    if (this.reveal?.(paneId)) {
      requestAnimationFrame(() => requestAnimationFrame(() => this.panes.get(paneId)?.term.focus()))
      return
    }
    this.panes.get(paneId)?.term.focus()
  }

  private reveal: ((paneId: string) => boolean) | null = null

  /** How a pane in another tab is brought on screen (terminalStore.ts); true when its tab had to be switched to. */
  setRevealer(reveal: (paneId: string) => boolean): void {
    this.reveal = reveal
  }

  /** Text as if pasted (bracketed when the program asked for it, as Claude Code does), then the pane focused. False when there is no such pane, or nothing running in it to read it. */
  paste(paneId: string, text: string): boolean {
    const rt = this.panes.get(paneId)
    if (!rt || !text || rt.status === 'exited') return false
    rt.term.paste(text)
    rt.term.focus()
    return true
  }

  /** Whether a multi-line paste reaches the pane as one block rather than as separate commands. */
  takesBlockPaste(paneId: string): boolean {
    return this.panes.get(paneId)?.term.modes.bracketedPasteMode ?? false
  }

  lastFocused(): string | null {
    return this.focusedPane && this.panes.has(this.focusedPane) ? this.focusedPane : null
  }

  setLinkOpener(opener: ((url: string, paneId: string) => boolean) | null): void {
    this.linkOpener = opener
  }

  setPathLinks(links: PathLinks | null): void {
    this.pathLinks = links
  }

  /**
   * The links on the line at buffer line `y` (counted from 1): the paths in it
   * that are files in the pane's folder. A line the terminal wrapped is read
   * whole, so a path broken across two rows is one link.
   */
  private async fileLinksAt(paneId: string, y: number): Promise<ILink[] | undefined> {
    const hook = this.pathLinks
    const rt = this.panes.get(paneId)
    if (!hook || !rt || !this.inAde.has(paneId)) return undefined
    const folder = hook.folderOf(paneId)
    if (!folder) return undefined
    const buffer = rt.term.buffer.active
    let top = y - 1
    while (top > 0 && buffer.getLine(top)?.isWrapped) top--
    let bottom = y - 1
    while (buffer.getLine(bottom + 1)?.isWrapped) bottom++
    const rows: SearchRow[] = []
    for (let i = top; i <= bottom; i++) {
      const line = buffer.getLine(i)
      if (!line) return undefined
      rows.push(readRow(line, Boolean(buffer.getLine(i + 1)?.isWrapped)))
    }
    const found = pathLinksIn(rows)
    if (found.length === 0) return undefined
    const paths = [...new Set(found.map((l) => l.ref.path))]
    const files = await hook.resolve(folder, paths)
    const links: ILink[] = []
    for (const { ref, start, end } of found) {
      const file = files[paths.indexOf(ref.path)]
      if (!file) continue
      links.push({
        range: { start: { x: start.x, y: top + start.y }, end: { x: end.x, y: top + end.y } },
        text: ref.text,
        activate: (event) => hook.open(file, ref.line, event.metaKey || event.ctrlKey, paneId)
      })
    }
    return links.length > 0 ? links : undefined
  }

  devServers(paneIds?: string[]): string[] {
    return this.servers.filter((s) => !paneIds || paneIds.includes(s.paneId)).map((s) => s.url)
  }

  onServers(listener: () => void): () => void {
    this.serverListeners.add(listener)
    return () => this.serverListeners.delete(listener)
  }

  private noteServers(paneId: string, data: string): void {
    // eslint-disable-next-line no-control-regex
    const plain = data.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, '')
    const found = plain.match(LOCAL_URL) ?? []
    if (found.length === 0) return
    let changed = false
    for (const raw of found) {
      const url = raw.replace(/[.,;:)\]]+$/, '').replace('://0.0.0.0', '://localhost').replace('://[::]', '://localhost')
      const existing = this.servers.findIndex((s) => s.url === url)
      if (existing === 0) continue
      if (existing > 0) this.servers.splice(existing, 1)
      this.servers.unshift({ url, paneId })
      changed = true
    }
    if (!changed) return
    this.servers = this.servers.slice(0, 8)
    for (const listener of this.serverListeners) listener()
  }

  /* ------------------------------------------------------------------ find */

  /** `listener` hears which pane's find bar the find key asked for. */
  onFind(listener: (paneId: string) => void): () => void {
    this.findListeners.add(listener)
    return () => this.findListeners.delete(listener)
  }

  /** The ADE draws the pane: the find key means find there, and so do the chords of shared/adeKeys.ts. */
  setInAde(paneId: string, on: boolean): void {
    if (on) this.inAde.add(paneId)
    else {
      this.inAde.delete(paneId)
      const rt = this.panes.get(paneId)
      if (rt) this.endFind(rt)
    }
  }

  /**
   * Looks for `query` through everything the pane holds, scrollback included
   * (the screen it is on: a full-screen program has no scrollback), marks the
   * matches and shows the newest. An empty query ends the search.
   */
  find(paneId: string, query: string, options: SearchOptions): FindResult {
    const rt = this.panes.get(paneId)
    if (!rt) return NO_FIND
    if (!query) {
      this.endFind(rt)
      this.bump()
      return NO_FIND
    }
    const found = searchRows(readRows(rt.term.buffer.active), query, options)
    const watch = rt.find?.watch ?? rt.term.onWriteParsed(() => this.findAgainSoon(rt))
    this.clearMarks(rt)
    rt.find = {
      query,
      options,
      matches: found.matches,
      index: found.matches.length - 1,
      truncated: found.truncated,
      error: found.error ?? null,
      marks: [],
      watch,
      timer: rt.find?.timer ?? null
    }
    this.paintFind(rt, true)
    this.bump()
    return this.findResult(paneId)
  }

  /** To the next older match (1) or the next newer (-1), wrapping round. */
  findStep(paneId: string, step: 1 | -1): FindResult {
    const rt = this.panes.get(paneId)
    const find = rt?.find
    if (!rt || !find || find.matches.length === 0) return this.findResult(paneId)
    find.index = stepIndex(find.index, find.matches.length, step)
    this.paintFind(rt, true)
    this.bump()
    return this.findResult(paneId)
  }

  findResult(paneId: string): FindResult {
    const find = this.panes.get(paneId)?.find
    if (!find) return NO_FIND
    return { count: find.matches.length, current: find.index + 1, truncated: find.truncated, error: find.error }
  }

  /** Closes the search: the marks go, and the terminal has the keyboard back. */
  closeFind(paneId: string): void {
    const rt = this.panes.get(paneId)
    if (!rt) return
    this.endFind(rt)
    this.bump()
    rt.term.focus()
  }

  private clearMarks(rt: Runtime): void {
    for (const mark of rt.find?.marks ?? []) mark.dispose()
    if (rt.find) rt.find.marks = []
  }

  private endFind(rt: Runtime): void {
    const find = rt.find
    if (!find) return
    this.clearMarks(rt)
    find.watch.dispose()
    if (find.timer !== null) window.clearTimeout(find.timer)
    rt.find = null
    // On the alternate screen, and on Ghostty, the match on show was a selection.
    if (rt.term.buffer.active.type === 'alternate' || rt.ghostty) rt.term.clearSelection()
  }

  /** New output moves the matches and adds some: searched again once it pauses, without moving the view. */
  private findAgainSoon(rt: Runtime): void {
    const find = rt.find
    if (!find || find.timer !== null) return
    find.timer = window.setTimeout(() => {
      const now = rt.find
      if (!now) return
      now.timer = null
      const found = searchRows(readRows(rt.term.buffer.active), now.query, now.options)
      const index = keepMatch(now.matches[now.index] ?? null, found.matches, now.index)
      const changed = found.matches.length !== now.matches.length || index !== now.index
      now.matches = found.matches
      now.index = index
      now.truncated = found.truncated
      this.clearMarks(rt)
      this.paintFind(rt, false)
      if (changed) this.bump()
    }, 400)
  }

  /** Marks the matches in the terminal, the one on show stronger. */
  private paintFind(rt: Runtime, reveal: boolean): void {
    const find = rt.find
    if (!find) return
    const buffer = rt.term.buffer.active
    const current = find.matches[find.index]
    if (buffer.type === 'alternate' || rt.ghostty) {
      // The alternate screen takes no decorations, nor does the Ghostty engine: the match on show is selected instead.
      if (current) {
        if (reveal) this.revealRow(rt, current.row)
        rt.term.select(current.segments[0].col, current.segments[0].row, current.segments.reduce((sum, s) => sum + s.width, 0))
      } else rt.term.clearSelection()
      return
    }
    // A marker for every match of a log of a hundred thousand lines is too many: the ones around the current.
    const from = Math.max(0, find.index - MARKED_EACH_WAY)
    const near = find.matches.slice(from, find.index + MARKED_EACH_WAY + 1)
    const at = buffer.baseY + buffer.cursorY
    const mark = (match: SearchMatch, strong: boolean): void => {
      for (const segment of match.segments) {
        const marker = rt.term.registerMarker(segment.row - at)
        if (!marker) continue
        const decoration = rt.term.registerDecoration({
          marker,
          x: segment.col,
          width: segment.width,
          backgroundColor: strong ? FIND_CURRENT_BG : FIND_MATCH_BG,
          foregroundColor: strong ? FIND_CURRENT_FG : FIND_MATCH_FG,
          layer: 'top'
        })
        find.marks.push(marker)
        if (decoration) find.marks.push(decoration)
      }
    }
    for (const match of near) if (match !== current) mark(match, false)
    if (current) mark(current, true)
    if (reveal && current) this.revealRow(rt, current.row)
  }

  /** Scrolls buffer row `row` into the middle of the view, unless it's in view already. */
  private revealRow(rt: Runtime, row: number): void {
    const buffer = rt.term.buffer.active
    if (buffer.type === 'alternate') return
    const top = buffer.viewportY
    if (row < top || row >= top + rt.term.rows) rt.term.scrollToLine(Math.max(0, row - Math.floor(rt.term.rows / 2)))
  }

  /** Closes a pane for good: the shell, the terminal and its history. */
  dispose(paneId: string): void {
    const rt = this.panes.get(paneId)
    this.typed.delete(paneId)
    this.making.delete(paneId)
    window.api.terminals.kill(paneId)
    if (this.focusedPane === paneId) this.focusedPane = null
    if (this.servers.some((s) => s.paneId === paneId)) {
      this.servers = this.servers.filter((s) => s.paneId !== paneId)
      for (const listener of this.serverListeners) listener()
    }
    this.inAde.delete(paneId)
    transits.forget(paneId)
    if (!rt) return
    this.endFind(rt)
    rt.ghost?.dispose()
    rt.ghost = null
    this.detach(paneId, null)
    try {
      rt.term.dispose()
    } catch {
      /* already gone */
    }
    this.panes.delete(paneId)
    this.version++
    for (const listener of this.listeners) listener()
  }

  /** Repaints every terminal after the app's or the ADE's theme changed. */
  applyTheme(): void {
    this.theme = xtermTheme(this.look)
    const glass = Boolean(this.look.theme.glass)
    for (const [paneId, rt] of this.panes) {
      // Into glass, off the GPU renderer; out of it, back on (see attachRenderer).
      if (glass) this.releaseRenderer(rt)
      else if (rt.host && !rt.webgl) this.attachRenderer(paneId, rt)
      rt.term.options.theme = this.theme
      this.showScene(paneId, rt)
    }
  }

  /**
   * Coalesces resizes: dragging a window edge fires the observer dozens of
   * times, and every SIGWINCH makes a full-screen CLI repaint from scratch.
   */
  private scheduleFit(paneId: string): void {
    const rt = this.panes.get(paneId)
    if (!rt) return
    if (rt.fitTimer !== null) window.clearTimeout(rt.fitTimer)
    rt.fitTimer = window.setTimeout(() => {
      rt.fitTimer = null
      this.fit(paneId)
    }, 60)
  }

  private fit(paneId: string): void {
    const rt = this.panes.get(paneId)
    if (!rt?.host || rt.host.clientWidth === 0 || rt.host.clientHeight === 0) return
    try {
      rt.fit.fit()
    } catch {
      return
    }
    const { cols, rows } = rt.term
    if (rt.spawned && (cols !== rt.sentCols || rows !== rt.sentRows)) {
      rt.sentCols = cols
      rt.sentRows = rows
      // A full-screen CLI repaints from scratch on every resize.
      rt.activity.poked = Date.now()
      window.api.terminals.resize(paneId, cols, rows)
    }
  }
}

/** What a search with nothing to show reads as. */
const NO_FIND: FindResult = { count: 0, current: 0, truncated: false, error: null }

/** Matches marked each side of the one on show. */
const MARKED_EACH_WAY = 500
/** Find's marks, in hex as xterm takes them: amber that reads on any theme, the current match brighter. */
const FIND_MATCH_BG = '#7a6410'
const FIND_MATCH_FG = '#ffffff'
const FIND_CURRENT_BG = '#f5c400'
const FIND_CURRENT_FG = '#111111'

/** A dev server's address as CLIs print it: localhost, a loopback address, or a .local name. */
const LOCAL_URL = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]|[\w-]+\.local)(?::\d{2,5})?(?:\/[^\s'"`<>]*)?/g

export const terminals = new TerminalRegistry()
