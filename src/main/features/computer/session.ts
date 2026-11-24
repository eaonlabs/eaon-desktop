import { BrowserWindow, globalShortcut, nativeImage, screen } from 'electron'
import { cancelRun, isRunning } from '../../agent/loop'
import { indicatorBounds, indicatorHtml, indicatorMaxWidth, type Look } from './indicator'

export type { Look } from './indicator'

/**
 * Everything that exists only while an agent is driving the computer: the
 * always-on-top "Eaon is using your computer" pill, the emergency-stop
 * shortcut, and getting Eaon's own windows out of the agent's way.
 *
 * A session starts with the first computer action of a turn and ends when
 * that turn stops running — the loop has no end-of-turn hook, so this polls
 * `isRunning`, which is cheap and catches every way a turn can end.
 */

const isMac = process.platform === 'darwin'
export const STOP_ACCELERATOR = isMac ? 'Control+Alt+Command+.' : 'Control+Alt+Shift+.'
export const STOP_LABEL = isMac ? '⌃⌥⌘.' : 'Ctrl+Alt+Shift+.'

const driving = new Set<string>()
let indicator: BrowserWindow | null = null
let poll: ReturnType<typeof setInterval> | null = null
let shortcutHeld = false
let getMain: () => BrowserWindow | null = () => null
/** Every Eaon window; there can be several. */
let getAppWindows: () => BrowserWindow[] = () => {
  const main = getMain()
  return main ? [main] : []
}
let onStopped: (() => void) | null = null
let onTakeBack: (() => void) | null = null
/** Who holds the computer, for the pill; null while runs only look at the screen. */
let controlling: { name: string; waiting: number } | null = null

let look: Look | null = null
/** The pill is open to show what it is looking at. */
let expanded = false

/** Records what the agent just saw; the drop-down shows it, and updates if it is open. */
export function noteLook(next: Omit<Look, 'jpeg' | 'at'> & { jpeg: Buffer }): void {
  let small = next.jpeg
  try {
    const image = nativeImage.createFromBuffer(next.jpeg)
    const { width } = image.getSize()
    if (width > 560) small = image.resize({ width: 560, quality: 'good' }).toJPEG(72)
  } catch {
    /* keep the full image */
  }
  look = { ...next, jpeg: small, at: Date.now() }
  if (expanded && indicator && !indicator.isDestroyed()) void indicator.loadURL(indicatorUrl())
}

export function configureSession(options: {
  getWindow: () => BrowserWindow | null
  getWindows?: () => BrowserWindow[]
  onStopped?: () => void
  /** The pill's "Take back control": the user wants the computer for themselves. */
  onTakeBack?: () => void
}): void {
  getMain = options.getWindow
  if (options.getWindows) getAppWindows = options.getWindows
  onStopped = options.onStopped ?? null
  onTakeBack = options.onTakeBack ?? null
}

/**
 * Names who is controlling the computer on the always-on-top pill — seeing
 * the screen and controlling it are different things, and the pill says
 * which. Null means nobody holds the pointer (a run is only looking).
 */
export function setIndicatorOwner(next: { name: string; waiting: number } | null): void {
  if (controlling?.name === next?.name && controlling?.waiting === next?.waiting) return
  controlling = next
  if (indicator && !indicator.isDestroyed()) void indicator.loadURL(indicatorUrl())
}

export function isDriving(): boolean {
  return driving.size > 0
}

export function beginDriving(messageId: string, signal: AbortSignal): void {
  if (driving.has(messageId)) return
  driving.add(messageId)
  signal.addEventListener('abort', () => endDriving(messageId), { once: true })
  if (driving.size > 1) return
  shortcutHeld = globalShortcut.register(STOP_ACCELERATOR, stopAll)
  if (!shortcutHeld) console.warn(`[computer] ${STOP_ACCELERATOR} is taken by another app; stop from the indicator instead.`)
  showIndicator()
  poll = setInterval(() => {
    for (const id of driving) if (!isRunning(id)) endDriving(id)
  }, 500)
}

export function endDriving(messageId: string): void {
  if (!driving.delete(messageId) || driving.size > 0) return
  if (poll) clearInterval(poll)
  poll = null
  if (shortcutHeld) globalShortcut.unregister(STOP_ACCELERATOR)
  shortcutHeld = false
  if (indicator && !indicator.isDestroyed()) indicator.destroy()
  indicator = null
  look = null
  expanded = false
}

/** Emergency stop: cancels every turn that is driving and brings Eaon back into view. */
export function stopAll(): void {
  for (const id of [...driving]) {
    cancelRun(id)
    endDriving(id)
  }
  const main = getMain()
  if (main && !main.isDestroyed()) main.showInactive()
  onStopped?.()
}

export function disposeSession(): void {
  for (const id of [...driving]) endDriving(id)
}

/* -------------------------------------------------------------- indicator */

/** The stop shortcut as separate keys: `⌃⌥⌘.` on a Mac, `Ctrl+Alt+Shift+.` elsewhere. */
const stopKeys = (): string[] => (isMac ? [...STOP_LABEL] : STOP_LABEL.split('+'))

/** How wide the page last said the pill is; until it says, as wide as the screen allows. */
let pillWidth = Number.POSITIVE_INFINITY

/** Opens or closes the drop-down: the window grows under the pill, which stays where it is. */
function toggleExpanded(): void {
  if (!indicator || indicator.isDestroyed()) return
  expanded = !expanded
  fitIndicator()
  void indicator.loadURL(indicatorUrl())
}

/** Sizes the window to the pill (and the drop-down, when it's open), centred under the menu bar. */
function fitIndicator(): void {
  if (!indicator || indicator.isDestroyed()) return
  indicator.setBounds(indicatorBounds(screen.getPrimaryDisplay().workArea, pillWidth, expanded))
}

const indicatorUrl = (): string =>
  `data:text/html;charset=utf-8,${encodeURIComponent(indicatorHtml({ controlling, expanded, look, keys: stopKeys(), maxWidth: indicatorMaxWidth(screen.getPrimaryDisplay().workArea) }))}`

function showIndicator(): void {
  if (indicator && !indicator.isDestroyed()) return
  pillWidth = Number.POSITIVE_INFINITY
  const win = new BrowserWindow({
    ...indicatorBounds(screen.getPrimaryDisplay().workArea, pillWidth, expanded),
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    // Never takes keyboard focus: keystrokes the agent sends must reach the
    // app it is working in, not this pill.
    focusable: false,
    acceptFirstMouse: true,
    alwaysOnTop: true,
    show: false,
    // Static HTML and one link; nothing here needs script. Preferred-size
    // mode has Electron say how wide the pill is, for the window to fit it.
    webPreferences: { sandbox: true, contextIsolation: true, javascript: false, enablePreferredSizeMode: true }
  })
  win.webContents.on('preferred-size-changed', (_event, size) => {
    pillWidth = size.width
    fitIndicator()
  })
  win.setAlwaysOnTop(true, 'screen-saver')
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
  win.webContents.on('will-navigate', (event, url) => {
    event.preventDefault()
    if (url.endsWith('/stop')) stopAll()
    else if (url.endsWith('/take-back')) onTakeBack?.()
    else if (url.endsWith('/toggle')) toggleExpanded()
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.once('ready-to-show', () => {
    if (!win.isDestroyed()) win.showInactive()
  })
  void win.loadURL(indicatorUrl())
  indicator = win
}

/* ------------------------------------------------------------- step aside */

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Runs `fn` with Eaon's own windows invisible and click-through.
 *
 * Eaon's window is usually on screen while the agent works, and it would
 * otherwise be in every screenshot (a transcript of screenshots of itself)
 * and in the way of clicks aimed at the app behind it. Hiding it for the
 * whole turn would move focus and bury the approval prompts; content
 * protection would also blank Eaon in the user's own screen shares and does
 * nothing about clicks. Zero opacity plus ignoring the mouse for the length of
 * one action avoids all three: the agent sees and clicks the screen as if Eaon
 * were not there, and the user gets their window back the moment the action
 * is done — a brief blink per step.
 *
 * Calls that overlap (Settings → Test while an agent action runs) share one
 * hide, undone when the last of them ends. Hiding separately, the second would
 * save the first's zero opacity as the one to restore and leave Eaon invisible.
 */
let hide: { saved: { w: BrowserWindow; opacity: number; passThrough: boolean }[]; settled: Promise<void> } | null = null
let hideDepth = 0

function hideWindows(): NonNullable<typeof hide> {
  const own = new Set(getAppWindows())
  const windows = BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed() && w.isVisible() && !w.webContents.isOffscreen())
  // Mouse pass-through only on windows we own the state of; another
  // feature's window may be deliberately click-through already.
  const saved = windows.map((w) => ({ w, opacity: w.getOpacity(), passThrough: own.has(w) || w === indicator }))
  for (const { w, passThrough } of saved) {
    w.setOpacity(0)
    if (passThrough) w.setIgnoreMouseEvents(true)
  }
  // Give the window server a frame or two to composite the change.
  return { saved, settled: saved.length > 0 ? sleep(90) : Promise.resolve() }
}

export async function withEaonHidden<T>(fn: () => Promise<T>): Promise<T> {
  const current = (hide ??= hideWindows())
  hideDepth++
  try {
    await current.settled
    return await fn()
  } finally {
    if (--hideDepth === 0) {
      hide = null
      for (const { w, opacity, passThrough } of current.saved) {
        if (w.isDestroyed()) continue
        if (passThrough) w.setIgnoreMouseEvents(false)
        w.setOpacity(opacity)
      }
    }
  }
}

/** True when one of Eaon's windows has keyboard focus. */
export function eaonHasFocus(): boolean {
  return BrowserWindow.getFocusedWindow() !== null
}

/**
 * Orders Eaon's window above other apps without activating it, so an
 * approval prompt is visible while the app the agent is using keeps focus.
 * A minimised window stays minimised — the user put it away on purpose.
 */
export function bringEaonForward(): void {
  const main = getMain()
  if (!main || main.isDestroyed() || main.isMinimized() || main.isFocused()) return
  main.showInactive()
}
