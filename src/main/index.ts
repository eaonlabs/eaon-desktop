// First, before anything else loads: a start that only runs tokn (the
// background sync's scheduled task) does that and exits here.
import './toknJobStart'
import { app, BrowserWindow, ipcMain, shell, nativeTheme, dialog, Menu, Notification, protocol, screen } from 'electron'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { firstName, primeFirstName } from './firstName'
import { chatRunEnded, chatRunStarted } from './chatRuns'
import { extname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type { Chat, McpServer, Project, Provider, Settings, StreamEvent, StreamRequest, ThemePalette, UpdateStatus, Workspace } from '@shared/types'
import { store } from './store'
import { prepareStore } from './migrations'
import { dismissProblem, onStoreHealth, problemFile, storeHealth } from './storeFiles'
import { secrets } from './secrets'
import type { ModelEdit } from '@shared/providers'
import { CLAUDE_LOGIN_TOKEN, isClaudeLoginToken } from '@shared/providers'
import { forgetLogo, noteBaseUrlChanged } from './providers/logos'
import { clearProviderHealth, editModels, forgetOtherVersionsGatewayChecks, getProvider, listProviders, refreshModels, refreshProviderModels, removeProvider, testProvider, updateProvider } from './providers'
import { refreshLocalProviders } from './providers/localDiscovery'
import { fileResponse } from './fileResponse'
import { WALLPAPER_SCHEME } from '@shared/wallpaper'
import { refreshCatalogInBackground } from './providers/modelCatalog'
import { startModelFreshness } from './providers/freshness'
import { resolveApproval } from './agent/approvals'
import { resolveQuestion } from './agent/questions'
import { applyQuickChat, disposeQuickChat } from './quickChat'
import { hardenAppWindow, openExternalSafely } from './externalLinks'
import { catalogRowsPinned, providerKeyId } from './ipcGuards'
import { forScreens, hideEaonAddress } from './eaonAddress'
import { activeRunIds, cancelRun, pauseGoal, runAgent } from './agent/loop'
import { capture as captureCheckpoint, captureBefore } from './features/chatCheckpoints'
import { writeChatTitle, type ChatTitleRequest } from './agent/chatTitle'
import { approvalGate, approvalNotice, finishedNotice, type NoticeText } from '@shared/chatNotice'
import { chatsToCarryOn } from '@shared/carryOn'
import './agent/sources'
// Cards an agent draws in Chat (show_ui): the desktop's alone, since only it draws them.
import './agent/cardTool'
import { killBackgroundProcesses } from './localTools'
import { adoptLoginShellPath } from './shellEnv'
import { applyClaudeEverywhere } from './features/cliAccounts'
import { noteFirstRun } from './features/onboarding'
import { userTookLocalServer } from './features/connectApps'
import { FEATURES } from './features'
import type { FeatureContext } from './features/types'
import { getAllTools, getStatuses, getTools, setMcpStatusListener, shutdownMcp, syncMcpServers } from './mcp'
import { forgetServer } from './mcpOAuth'
import { getLocalServerStatus, setLocalServerListener, startLocalServer, stopLocalServer } from './localServer'
import { getSystemInfo } from './system'
import {
  betaOptionChanged,
  checkForBetaUpdates,
  checkForUpdates,
  downloadBetaUpdate,
  getBetaStatus,
  getUpdateStatus,
  initUpdater,
  quitAndInstall,
  switchToStable
} from './updater'
import { commentOnPullRequest, listPullRequests, mergePullRequest, pullRequestAction, pullRequestDetail, pullRequestDiff, type MergeOptions } from './github'
import { buildIndex, cancelIndexing, clearIndex, getIndexStatus, setIndexStatusListener } from './codeIndex'
import { describeEmbeddingState, embeddingModels } from './embeddings'
import { cancelAllDownloads, deleteDownloadedModel, downloadModel, getDownloadedModels, getModelDetail, searchModels } from './modelHub'
import { applyRunAtLogin, backgroundSupported, launchedInBackground, syncTray } from './background'
import { crashLogPath, installCrashGuard, logCrash } from './crashGuard'
import { applyAppIcon, currentAppIconFile } from './appIcon'
import { DOCS_URL, ISSUES_URL, releaseNotesUrl } from '@shared/links'
import { WHATS_NEW_RELEASE } from '@shared/whatsNew'
import { audit } from './enterprise/audit'
import { assertFeature, featureAllowed, providerAllowed, PolicyError } from './enterprise/policy'
import { POLICY_GATED_FEATURES } from './features/enterprise'
import { devServerUrl, guardIpc, guardWebviews, installSessionPolicy, isAppUrl } from './security/hardening'
import { trustSystemNetwork } from './netTrust'
import { onClaudePlanChange } from './engines/claude/status'
import { versionLabel } from '@shared/version'
import { effectiveBinding, toAccelerator } from '@shared/keybindings'
import { withPersonalInstructions } from './features/personalize'
import { instructionsWithRules } from './features/chatContext'
import { installMemoryGuard } from './memoryGuard'

const here = join(fileURLToPath(import.meta.url), '..')
app.setName('Eaon')
// Windows groups taskbar buttons and files notifications by this id. The
// installer stamps its shortcuts with the appId from electron-builder.yml;
// left to Electron's default, notifications showed under the wrong name and
// the running window didn't group with the pinned shortcut.
if (process.platform === 'win32') app.setAppUserModelId('dev.eaon.desktop')

/**
 * One Eaon per profile. Two would run every scheduled task twice and write
 * the same JSON store from two processes. A second launch (a double-click
 * while Eaon runs in the background) hands over to the first, which opens
 * its window. The capture harness is exempt; it drives its own profile.
 */
/**
 * The screenshot harness. Development builds only: it skips the single-instance
 * lock and resets the chats and projects of whatever profile it runs in, so a
 * packaged Eaon must never take it from the environment.
 */
if (app.isPackaged) delete process.env['EAON_CAPTURE']
const primaryInstance = Boolean(process.env['EAON_CAPTURE']) || app.requestSingleInstanceLock()
if (!primaryInstance) app.quit()
// IPC answers only Eaon's own page; before any module registers a handler.
guardIpc(ipcMain, isTrustedSender)
// Crash logging and recovery, before anything else can throw; see crashGuard.ts.
if (primaryInstance) installCrashGuard(isAppWindow)
// Node's own requests trust the system's certificates and proxy, before any is made; see netTrust.ts.
trustSystemNetwork()

/**
 * `eaon-file://` serves screenshots and attached images to the renderer. The
 * renderer runs from a dev-server origin in development, where `file://` is
 * blocked, and a custom scheme also lets us refuse anything that is not an
 * image rather than exposing the filesystem.
 */
protocol.registerSchemesAsPrivileged([
  { scheme: 'eaon-file', privileges: { secure: true, supportFetchAPI: true, stream: true, bypassCSP: true } },
  // A video wallpaper (features/wallpaper.ts): a standard scheme, which is what
  // lets a video seek and loop by byte ranges, with CORS so the page can draw
  // its frames into the wallpaper's styles. It serves only Eaon's own copies.
  { scheme: WALLPAPER_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true, bypassCSP: true } },
  // A worker's camera card (workers/cameraView.ts): a Home Assistant camera's
  // picture or live stream, fetched by main so its token never reaches the page.
  { scheme: 'eaon-camera', privileges: { secure: true, supportFetchAPI: true, stream: true, bypassCSP: true } }
])
// Media only — images, and videos so the Library and attachments can preview them.
const SERVABLE_IMAGES = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.heic', '.avif', '.mp4', '.m4v', '.mov', '.webm'])
/**
 * Every Eaon window, oldest first. Helper windows (the computer-use pill, the
 * agent's browser) are not in here: they don't run the app's page.
 */
const appWindows = new Set<BrowserWindow>()
/** The Eaon window last in front, for dialogs, notifications and "bring Eaon forward". */
let lastFocused: BrowserWindow | null = null
/** When this run began: a reply cut off before then was cut off by the last quit or a crash (shared/carryOn.ts). */
const launchedAt = Date.now()
/** The chats a window has carried on this run, so each goes to one window, once. */
const carriedOn = new Set<string>()

function openWindows(): BrowserWindow[] {
  return [...appWindows].filter((window) => !window.isDestroyed())
}

/**
 * True for the page of an Eaon window. The crash guard reloads only these:
 * a worker's hidden browser is a window too, and reloading it behind the
 * agent's back used up the reload budget meant for the app.
 */
function isAppWindow(contents: Electron.WebContents): boolean {
  return openWindows().some((window) => window.webContents.id === contents.id)
}

/** The bundled page every Eaon window loads (unless a dev server serves it). */
const RENDERER_FILE = pathToFileURL(join(here, '../renderer/index.html')).toString()

/**
 * IPC answers Eaon's own page and nothing else: the main frame of an Eaon
 * window, still showing Eaon. A page that got loaded in its place, or a
 * frame inside it, is refused, so `window.api` can't be reached from web content.
 */
function isTrustedSender(event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent): boolean {
  const frame = event.senderFrame
  const main = event.sender.mainFrame
  return (
    Boolean(frame) &&
    frame!.routingId === main.routingId &&
    frame!.processId === main.processId &&
    isAppWindow(event.sender) &&
    isAppUrl(frame!.url, RENDERER_FILE)
  )
}

/** The window to act on: the focused Eaon window, else the one last in front, else the newest. */
function currentWindow(): BrowserWindow | null {
  const focused = BrowserWindow.getFocusedWindow()
  if (focused && appWindows.has(focused) && !focused.isDestroyed()) return focused
  if (lastFocused && appWindows.has(lastFocused) && !lastFocused.isDestroyed()) return lastFocused
  return openWindows().at(-1) ?? null
}

/**
 * A window's page, if it can still be sent to. While a window closes its
 * webContents is destroyed before the window is, and sending to it then
 * throws "Object has been destroyed" — which a 'destroyed' listener that
 * reports state (Discord presence does) would hit on every close.
 */
function liveContents(window: BrowserWindow): Electron.WebContents | null {
  if (window.isDestroyed() || window.webContents.isDestroyed()) return null
  return window.webContents
}

/** Sends to one page. A page being torn down still looks alive but throws; it has no one left to tell. */
function sendTo(contents: Electron.WebContents, channel: string, args: unknown[]): void {
  try {
    contents.send(channel, ...args)
  } catch {
    // Closed under us.
  }
}

/** Sends to every window's page; `except` leaves out the page that made the change. */
function broadcast(channel: string, payload?: unknown, except?: Electron.WebContents): void {
  for (const window of appWindows) {
    const contents = liveContents(window)
    if (contents && contents !== except) sendTo(contents, channel, payload === undefined ? [] : [payload])
  }
}
let capturing = false
/**
 * Settles once the login shell's PATH is adopted. It is looked up while the
 * window loads rather than before creating it; whatever spawns a process
 * waits for it first.
 */
let shellPath: Promise<void> = Promise.resolve()

const isMac = process.platform === 'darwin'

/** The palette actually in effect, resolving `system` against the OS setting. */
function activePalette(settings: Settings): ThemePalette {
  const resolved =
    settings.appearance.mode === 'system'
      ? nativeTheme.shouldUseDarkColors
        ? 'dark'
        : 'light'
      : settings.appearance.mode
  return resolved === 'light' ? settings.appearance.light : settings.appearance.dark
}

/** True when the active theme asks for a translucent sidebar on a platform that has one. */
function wantsVibrancy(settings: Settings): boolean {
  return isMac && activePalette(settings).translucentSidebar
}

/**
 * Windows and Linux draw the caption buttons over the page instead of giving
 * us a traffic-light gap, so the overlay has to be told what to paint behind
 * them. There is no vibrancy there, so the theme's own background is the
 * honest answer; the symbols flip with the palette so they stay legible.
 */
function titleBarOverlayFor(settings: Settings): { color: string; symbolColor: string; height: number } {
  const palette = activePalette(settings)
  const dark =
    settings.appearance.mode === 'system'
      ? nativeTheme.shouldUseDarkColors
      : settings.appearance.mode === 'dark'
  return {
    color: palette.background,
    symbolColor: dark ? '#e6e6e6' : '#1a1a1a',
    // Matches --titlebar-h + --sidebar-gap, the height every header row in the
    // app is offset to (see app.css).
    height: 44
  }
}

/**
 * Keeps the native window appearance in step with the in-app theme.
 *
 * The vibrancy material follows the *app's* appearance, so `themeSource` has to
 * be updated too — otherwise a light app theme on a dark-mode Mac renders a dark
 * material behind the sidebar. Vibrancy is also re-applied here because it is
 * otherwise fixed at window-creation time and would go stale on a theme switch.
 */
function applyWindowAppearance(settings: Settings): void {
  nativeTheme.themeSource = settings.appearance.mode
  if (isMac) {
    for (const window of openWindows()) {
      window.setVibrancy(wantsVibrancy(settings) ? 'sidebar' : null)
      pinTrafficLights(window)
    }
  }
  applyTitleBarOverlays(settings)
}

/**
 * Repaints the caption-button strip on Windows and Linux to match the theme.
 * Kept apart from applyWindowAppearance so an OS light/dark switch can call
 * it: that one sets themeSource, which fires nativeTheme's 'updated' again.
 */
function applyTitleBarOverlays(settings: Settings): void {
  if (isMac) return
  for (const window of openWindows()) {
    try {
      window.setTitleBarOverlay(titleBarOverlayFor(settings))
    } catch (error) {
      // A window manager without overlay support keeps the old colours; the theme still changes.
      console.error('[window] could not repaint the title bar overlay:', error)
    }
  }
}

/**
 * Where the traffic lights go: centred in the 36px titlebar row at the top of
 * the floating sidebar panel, which is inset 8px from the window. That is the
 * spot macOS 26 and later give a window with a toolbar (19, 19): the buttons
 * are 14pt there, 23pt apart, so they end at x = 19 + 60 = 79. `--traffic-clear`
 * in tokens.css is derived from that; change both together.
 */
const TRAFFIC_LIGHTS = { x: 19, y: 19 }

/**
 * Puts the traffic lights back where they belong. AppKit lays the titlebar
 * out again on its own after some changes, and the buttons sometimes came
 * back at the default top-left corner instead: after leaving full screen, a
 * vibrancy or light/dark switch (including the automatic one at sunset), or a
 * title change. It only happened on some of those, which is why it looked
 * random. Re-asserting the position after each is cheap and harmless.
 */
function pinTrafficLights(window: BrowserWindow): void {
  if (isMac && !window.isDestroyed()) window.setWindowButtonPosition(TRAFFIC_LIGHTS)
}

function createWindow(): BrowserWindow {
  const settings = store.getSettings()
  const vibrant = wantsVibrancy(settings)
  // A second window opens down and to the right of the one in front, as macOS windows cascade.
  const from = currentWindow()?.getBounds()

  const window = new BrowserWindow({
    width: from?.width ?? (process.env['EAON_CAPTURE'] ? 1270 : 1280),
    height: from?.height ?? (process.env['EAON_CAPTURE'] ? 797 : 820),
    ...(from ? { x: from.x + 28, y: from.y + 28 } : {}),
    minWidth: 720,
    minHeight: 520,
    show: false,
    // macOS hides the title bar but keeps the traffic lights, which we position
    // inside the sidebar panel. Windows and Linux have no equivalent, so they get
    // the Window Controls Overlay instead: the caption buttons are drawn over the
    // page at the top *right*, which is why the header padding flips sides in
    // the renderer (see --window-controls-left/right in tokens.css).
    ...(isMac
      ? {
          titleBarStyle: 'hiddenInset' as const,
          // Inside the floating sidebar panel; see TRAFFIC_LIGHTS.
          trafficLightPosition: TRAFFIC_LIGHTS
        }
      : {
          titleBarStyle: 'hidden' as const,
          titleBarOverlay: titleBarOverlayFor(settings)
        }),
    // An opaque backgroundColor paints behind the whole window, which blocks
    // vibrancy the same way an opaque CSS ancestor would — see app.css. Fully
    // transparent (not just theme-colored) so the vibrancy view can show.
    backgroundColor: vibrant ? '#00000000' : activePalette(settings).background,
    ...(vibrant ? { vibrancy: 'sidebar' as const, visualEffectState: 'active' as const } : {}),
    // The icon picked in Settings → Appearance; macOS shows it on the Dock instead (appIcon.ts).
    ...(isMac ? {} : { icon: currentAppIconFile(settings.appearance.appIcon) ?? undefined }),
    webPreferences: {
      preload: join(here, '../preload/index.cjs'),
      // The page runs in Chromium's sandbox: a renderer exploit stays inside
      // it. The preload needs only `electron`, which a sandboxed preload has.
      sandbox: true,
      webviewTag: true,
      spellcheck: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      // Offscreen painting keeps capturePage in sync with the DOM when the
      // window is not frontmost; only used by the screenshot harness. Its
      // scale is set rather than left to Electron, whose default became 1x.
      ...(process.env['EAON_CAPTURE'] ? { offscreen: { deviceScaleFactor: screen.getPrimaryDisplay().scaleFactor } } : {})
    }
  })
  appWindows.add(window)
  lastFocused ??= window

  if (process.env['EAON_CAPTURE']) {
    window.webContents.on('console-message', ({ level, message, lineNumber, sourceId }) =>
      console.log(`[renderer:${level}] ${message} (${sourceId}:${lineNumber})`)
    )
  }

  window.on('focus', () => {
    lastFocused = window
    pinTrafficLights(window)
    // Local runtimes change underneath us (a model pulled in a terminal); pick
    // that up when the user comes back to the app.
    void refreshLocalProviders().then((changed) => {
      if (changed) broadcast('providers:changed')
    })
  })
  for (const event of ['leave-full-screen', 'show', 'restore', 'resized'] as const) {
    window.on(event as 'show', () => pinTrafficLights(window))
  }
  window.webContents.on('page-title-updated', () => pinTrafficLights(window))
  window.on('closed', () => {
    appWindows.delete(window)
    if (lastFocused === window) lastFocused = openWindows().at(-1) ?? null
  })

  let revealed = false
  const reveal = (): void => {
    if (revealed || window.isDestroyed()) return
    revealed = true
    window.show()
    const captureDir = process.env['EAON_CAPTURE']
    if (captureDir && !capturing) {
      capturing = true
      void import('./capture').then(({ runCapture }) => runCapture(window, captureDir).then(() => app.quit()))
    }
  }
  window.once('ready-to-show', reveal)
  // Under Wayland (Hyprland, Sway, GNOME and KDE on Wayland) Chromium can
  // hold a hidden window's first frame until the window is shown, so
  // ready-to-show never came and Eaon ran with no window at all. Linux shows
  // it once the page has loaded, or after a few seconds whatever happens;
  // ready-to-show still comes first wherever it works.
  if (process.platform === 'linux') {
    window.webContents.once('did-finish-load', () => setTimeout(reveal, 500))
    setTimeout(reveal, 4000)
  }

  // New windows open in the user's browser (web and email links only), the
  // window never navigates away from the app, and the browser panel's
  // <webview> gets no Node and no popups (externalLinks.ts).
  hardenAppWindow(window)

  const devServer = devServerUrl()
  if (devServer) window.loadURL(devServer)
  else window.loadFile(join(here, '../renderer/index.html'))
  return window
}

/**
 * Opens the running version's release notes: its GitHub release when there is
 * one, else the list of releases (shared/links.ts). A HEAD request decides;
 * it is capped so a slow network still opens something within a few seconds.
 */
async function openReleaseNotes(): Promise<void> {
  const url = await releaseNotesUrl(app.getVersion(), async (tag) => {
    const response = await fetch(tag, { method: 'HEAD', signal: AbortSignal.timeout(4000) })
    return response.ok
  })
  await shell.openExternal(url)
}

/** The quick chat key: Eaon comes to the front on a new chat, a window opened first if none is left. */
function openQuickChat(): void {
  const window = currentWindow()
  if (window) {
    if (window.isMinimized()) window.restore()
    window.show()
    window.focus()
    window.webContents.send('menu:new-chat')
    return
  }
  const fresh = createWindow()
  fresh.webContents.once('did-finish-load', () => {
    if (!fresh.isDestroyed()) fresh.webContents.send('menu:new-chat')
  })
}

/**
 * `bare`: with no accelerators, while Settings → Keyboard shortcuts is waiting
 * for a new key (the menu would take a key already in it before the page saw it).
 */
function buildMenu(bare = false): void {
  // About Eaon says the release's name, 2026.7.2.1, not the semver under it (shared/version.ts). Both
  // fields alike, so macOS shows the one version rather than "2026.7.2.1 (2026.7.3)".
  const label = versionLabel(app.getVersion())
  app.setAboutPanelOptions({ applicationName: 'Eaon', applicationVersion: label, version: label })
  // To the Eaon window in front, not whatever window has focus: with the
  // computer-use pill focused that was the pill, and the command was lost.
  const send = (channel: string): void => {
    currentWindow()?.webContents.send(channel)
  }
  // New Chat and Settings… also work with every window closed (macOS keeps
  // running): they open one and pass the command on once its page has
  // loaded. The preload holds it until the app is listening.
  const sendOrOpen = (channel: string): void => {
    if (currentWindow()) return send(channel)
    const window = createWindow()
    window.webContents.once('did-finish-load', () => {
      if (!window.isDestroyed()) window.webContents.send(channel)
    })
  }
  // The keys of the commands in this menu are the ones saved in Settings →
  // Keyboard shortcuts, or their defaults; the menu is built again when one
  // changes (the settings:patch handler). A command left without a key has none.
  const saved = store.getSettings().shortcuts
  const key = (id: string): { accelerator?: string } => {
    const accelerator = bare ? null : toAccelerator(effectiveBinding(id, saved, isMac), isMac)
    return accelerator ? { accelerator } : {}
  }
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: app.name,
      submenu: [
        { role: 'about' },
        { label: 'Check for Updates…', click: () => void checkForUpdates({ interactive: true }) },
        { type: 'separator' },
        { label: 'Settings…', ...key('settings'), click: () => sendOrOpen('menu:settings') },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { type: 'separator' },
        { role: 'quit' }
      ]
    },
    {
      label: 'File',
      submenu: [
        { label: 'New Chat', ...key('new-chat'), click: () => sendOrOpen('menu:new-chat') },
        // ⌥⌘N, as in Mail's New Viewer Window: ⌘N is already New Chat.
        { label: 'New Window', ...key('new-window'), click: () => void createWindow() },
        { type: 'separator' },
        { label: 'Archive Chat', ...key('archive-chat'), click: () => send('menu:archive-chat') }
      ]
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { label: 'Toggle Sidebar', ...key('toggle-sidebar'), click: () => send('menu:toggle-sidebar') },
        { label: 'Toggle Browser Panel', ...key('toggle-browser'), click: () => send('menu:toggle-panel') },
        { type: 'separator' },
        { role: 'reload' },
        // Not in a packaged build: a "paste this into the console" scam would
        // otherwise be one step from window.api.
        ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' as const }]),
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' }
      ]
    },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [
        // The tours the sidebar's ? menu has, here too.
        { label: `What’s New in ${WHATS_NEW_RELEASE}`, click: () => sendOrOpen('menu:whats-new') },
        { label: 'Take the Tour', click: () => sendOrOpen('menu:tour') },
        { type: 'separator' },
        { label: 'Eaon Documentation', click: () => void shell.openExternal(DOCS_URL) },
        // What changed in this version, in the app (components/whatsNew); its GitHub page from there.
        { label: 'Release Notes', click: () => sendOrOpen('menu:release-notes') },
        { label: 'Report an Issue…', click: () => void shell.openExternal(ISSUES_URL) },
        { type: 'separator' },
        {
          label: 'Show Crash Log',
          click: () => {
            if (existsSync(crashLogPath())) shell.showItemInFolder(crashLogPath())
            else void dialog.showMessageBox({ message: 'No crashes recorded', detail: 'Eaon has not logged a crash on this computer.' })
          }
        }
      ]
    }
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

/**
 * Providers emit many tiny deltas — often several per frame. Forwarding each
 * one as its own IPC message cost a renderer re-render per token; batching a
 * frame's worth into one message delivers the same text at the same rate for a
 * fraction of the work.
 */
function frameBatched(send: (event: StreamEvent) => void): {
  emit: (event: StreamEvent) => void
  flush: () => void
} {
  let queue: StreamEvent[] = []
  let timer: ReturnType<typeof setTimeout> | null = null

  const flush = (): void => {
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
    if (queue.length === 0) return
    const batch = queue
    queue = []
    for (const event of batch) send(event)
  }

  return {
    emit(event) {
      if (event.type === 'delta' || event.type === 'reasoning') {
        const last = queue[queue.length - 1]
        if (last && last.type === event.type && last.messageId === event.messageId) last.text += event.text
        else queue.push({ ...event })
        if (!timer) timer = setTimeout(flush, 16)
        return
      }
      // Everything else (done, error, approvals, tool events) must never
      // overtake the text before it.
      flush()
      send(event)
    },
    flush
  }
}

/**
 * Settings whose change matters to a security review: what the agent may do
 * without asking, what listens on the network, what runs unattended.
 */
const SECURITY_SETTINGS = new Set(['general', 'mcp', 'localServer', 'remote', 'computerUse', 'browserUse', 'approvalMode', 'claudeCode', 'eaonCode', 'background', 'updates', 'configuration'])

/**
 * Records which settings changed, never their values beyond a few safe ones.
 * Each value is the one now in force; a request the organization's policy
 * held back is recorded as denied, with what was asked for.
 */
/** Trading started this launch, and hasn't been switched off since. */
let tradingRunning = false

function auditSettingsChange(patch: Partial<Settings>, next: Settings): void {
  const keys = Object.keys(patch ?? {})
  const security = keys.filter((key) => SECURITY_SETTINGS.has(key))
  if (security.length === 0) return
  const details: Record<string, unknown> = { settings: security }
  const refused: string[] = []
  const note = (name: string, asked: unknown, now: unknown): void => {
    if (asked === undefined) return
    details[name] = now
    if (asked !== now) refused.push(`${name}=${String(asked)}`)
  }
  note('approvalMode', patch.approvalMode, next.approvalMode)
  note('fullAccess', patch.general?.fullAccess, next.general.fullAccess)
  note('allowAllMcpTools', patch.mcp?.allowAllToolPermissions, next.mcp.allowAllToolPermissions)
  note('localServerAutoStart', patch.localServer?.autoStart, next.localServer.autoStart)
  note('localServerRequireKey', patch.localServer?.requireKey, next.localServer.requireKey)
  note('remoteAllowAutonomous', patch.remote?.allowAutonomous, next.remote.allowAutonomous)
  note('computerUse', patch.computerUse?.enabled, next.computerUse.enabled)
  if (refused.length) details.refusedByPolicy = refused
  audit('settings.changed', details, { outcome: refused.length ? 'denied' : 'success' })
}

/**
 * Settings as the window sees them: without the Local API and remote keys,
 * which the window reads through their own pages' calls only when the user
 * copies them. The window can't set them either.
 */
function forRenderer(settings: Settings): Settings {
  return { ...settings, localServer: { ...settings.localServer, token: null }, remote: { ...settings.remote, token: null } }
}

function withoutKeys(patch: Partial<Settings>): Partial<Settings> {
  const clean: Partial<Settings> = { ...patch }
  if (clean.localServer) clean.localServer = { ...clean.localServer, token: undefined as unknown as null }
  if (clean.remote) clean.remote = { ...clean.remote, token: undefined as unknown as null }
  return clean
}

function registerIpc(): void {
  // Saved data repaired at startup, or a save that is failing: every window shows it (storeFiles.ts).
  ipcMain.handle('store:health', () => storeHealth())
  ipcMain.handle('store:dismiss', (_e, id: string) => dismissProblem(String(id)))
  ipcMain.handle('store:reveal', (_e, id: string) => {
    const path = problemFile(String(id))
    if (path) shell.showItemInFolder(path)
  })
  onStoreHealth((health) => broadcast('store:health', health))
  ipcMain.handle('settings:get', (): Settings => forRenderer(store.getSettings()))
  // Settings → Keyboard shortcuts is listening for a key: the menu's own keys are held back until it has one.
  ipcMain.handle('app:shortcuts-recording', (_e, on: unknown) => buildMenu(on === true))
  // Each window keeps its own copy of these, so a change made in one is sent
  // to the others; see the matching listeners in the renderer's store.
  ipcMain.handle('trading:available', (): boolean => tradingRunning)
  ipcMain.handle('settings:patch', (e, raw: Partial<Settings>): Settings => {
    const patch = withoutKeys(raw)
    const next = store.patchSettings(patch)
    // Switched off while it runs: stop its sessions and broker link now. Switching on again takes a restart.
    if (patch.general?.trading === false && tradingRunning) {
      tradingRunning = false
      void FEATURES.find((f) => f.id === 'trading')?.shutdown?.()
    }
    auditSettingsChange(patch, next)
    if (patch.localServer?.autoStart !== undefined) userTookLocalServer()
    if (patch.appearance) applyWindowAppearance(next)
    // The menu's accelerators are its commands' keys.
    if (patch.shortcuts) buildMenu()
    if (patch.general?.quickChat !== undefined) applyQuickChat(next.general.quickChat === true, openQuickChat)
    if (patch.appearance?.appIcon) applyAppIcon(next.appearance.appIcon, appWindows)
    if (patch.cliUsage && patch.cliUsage.claudeEverywhere !== undefined) applyClaudeEverywhere(next.cliUsage.claudeEverywhere)
    broadcast('settings:changed', forRenderer(next), e.sender)
    return forRenderer(next)
  })

  ipcMain.handle('workspaces:get', (): Workspace[] => store.getWorkspaces())
  ipcMain.handle('workspaces:save', (e, value: Workspace[]) => {
    const saved = store.saveWorkspaces(value)
    broadcast('workspaces:changed', saved, e.sender)
    return saved
  })
  ipcMain.handle('projects:get', (): Project[] => store.getProjects())
  ipcMain.handle('projects:save', (e, value: Project[]) => {
    const saved = store.saveProjects(value)
    broadcast('projects:changed', saved, e.sender)
    return saved
  })
  ipcMain.handle('chats:get', (): Chat[] => store.getChats())
  // Returns nothing: echoing chats back cloned them across IPC again for a reply nobody read.
  ipcMain.handle('chats:apply', (e, upserts: Chat[], removed: string[], checkpoint?: boolean): void => {
    store.applyChats(upserts, removed)
    // A save made while a reply is still streaming is only for the disk: the
    // other windows have the reply live, and this copy lags it by a few tokens.
    if (checkpoint !== true) broadcast('chats:changed', { upserts, removed }, e.sender)
  })
  ipcMain.handle('chat:active-runs', (): string[] => activeRunIds())
  // The chats a quit or a crash cut off mid-reply, for the window asking to carry on (shared/carryOn.ts).
  ipcMain.handle('chats:claim-carry-on', (): string[] => {
    if (store.getSettings().general.carryOn === false) return []
    const ids = chatsToCarryOn(store.getChats(), launchedAt, Date.now(), new Set(activeRunIds())).filter((id) => !carriedOn.has(id))
    for (const id of ids) carriedOn.add(id)
    return ids
  })
  ipcMain.handle('window:new', () => void createWindow())
  ipcMain.handle('mcp:get', (): McpServer[] => store.getMcpServers())
  ipcMain.handle('mcp:save', (_e, raw: McpServer[]) => {
    // Catalog plugins connect only to their vendor's server (ipcGuards.ts).
    const value = catalogRowsPinned(raw)
    const before = new Map(store.getMcpServers().map((s) => [s.id, s]))
    for (const server of value) {
      const previous = before.get(server.id)
      if (!previous) audit('mcp.server_added', { id: server.id, name: server.name })
      else if (JSON.stringify(previous) !== JSON.stringify(server)) audit('mcp.server_changed', { id: server.id, name: server.name })
    }
    for (const id of before.keys()) if (!value.some((s) => s.id === id)) audit('mcp.server_removed', { id })
    // A hand-added server deleted here takes its sign-in with it; left in the
    // vault, its tokens outlived it and a new server that reused the id
    // inherited them. Catalog plugins sign out through plugins:disconnect.
    const kept = new Set(value.map((s) => s.id))
    for (const removed of store.getMcpServers().filter((s) => !kept.has(s.id) && !s.pluginId)) {
      try {
        forgetServer(removed.id)
      } catch (error) {
        console.error(`[mcp] could not forget the sign-in for ${removed.id}:`, error)
      }
    }
    const saved = store.saveMcpServers(value)
    // Reconnect in the background so toggling a server takes effect immediately
    // without blocking the settings UI on an npx download.
    void shellPath.then(() => syncMcpServers())
    return saved
  })
  ipcMain.handle('mcp:statuses', () => getStatuses())
  ipcMain.handle('mcp:tools', () => getTools())
  // Every connected tool, those turned off included: what Settings lists to switch on and off.
  ipcMain.handle('mcp:all-tools', () => getAllTools())
  ipcMain.handle('mcp:sync', () => shellPath.then(() => syncMcpServers()))

  ipcMain.handle('local-server:status', () => getLocalServerStatus())
  ipcMain.handle('local-server:start', () => {
    assertFeature('localApiServer', 'The Local API Server')
    audit('local_server.start_requested')
    userTookLocalServer()
    return startLocalServer()
  })
  ipcMain.handle('local-server:stop', () => {
    audit('local_server.stop_requested')
    userTookLocalServer()
    return stopLocalServer()
  })

  ipcMain.handle('system:info', () => getSystemInfo())
  ipcMain.handle('github:pull-requests', () => shellPath.then(() => listPullRequests()))
  ipcMain.handle('github:pr-detail', (_e, url: unknown) => shellPath.then(() => pullRequestDetail(url)))
  ipcMain.handle('github:pr-diff', (_e, url: unknown) => shellPath.then(() => pullRequestDiff(url)))
  ipcMain.handle('github:pr-merge', (_e, url: unknown, options: MergeOptions) => shellPath.then(() => mergePullRequest(url, options ?? { method: 'squash', deleteBranch: false, auto: false })))
  ipcMain.handle('github:pr-action', (_e, url: unknown, action: unknown) => shellPath.then(() => pullRequestAction(url, action)))
  ipcMain.handle('github:pr-comment', (_e, url: unknown, body: unknown) => shellPath.then(() => commentOnPullRequest(url, body)))

  ipcMain.handle('index:status', (_e, cwd: string | null) => getIndexStatus(cwd))
  ipcMain.handle('index:build', (_e, cwd: string, force: boolean) => buildIndex(cwd, force))
  ipcMain.handle('index:cancel', () => cancelIndexing())
  ipcMain.handle('index:clear', (_e, cwd: string) => clearIndex(cwd))
  ipcMain.handle('index:embedding-models', () => ({
    models: embeddingModels(),
    state: describeEmbeddingState()
  }))

  ipcMain.handle('models:search', (_e, query: string, sort: 'downloads' | 'newest') => searchModels(query, sort))
  ipcMain.handle('models:detail', (_e, repoId: string) => getModelDetail(repoId))
  ipcMain.handle('models:downloaded', () => getDownloadedModels())
  ipcMain.handle('models:delete', (_e, repoId: string, filename: string) => deleteDownloadedModel(repoId, filename))
  ipcMain.handle('models:download', (event, repoId: string, filename: string) =>
    downloadModel(repoId, filename, (progress) => {
      if (!event.sender.isDestroyed()) {
        event.sender.send('models:download-progress', { repoId, filename, ...progress })
      }
    })
  )

  ipcMain.handle('providers:list', (): Provider[] => forScreens(listProviders()))
  ipcMain.handle('providers:update', (_e, id: string, patch: Partial<Provider>) => {
    if (patch.enabled && !providerAllowed(id)) throw new PolicyError(`The ${id} provider`)
    if (patch.baseUrl !== undefined || patch.enabled !== undefined) audit('provider.changed', { provider: id, enabled: patch.enabled, baseUrl: patch.baseUrl })
    const providers = updateProvider(id, patch)
    // A custom provider's logo comes from its base URL (providers/logos.ts).
    if (patch.baseUrl !== undefined) noteBaseUrlChanged(id)
    return forScreens(providers)
  })
  ipcMain.handle('providers:remove', (_e, id: string) => {
    forgetLogo(id)
    return forScreens(removeProvider(id))
  })
  ipcMain.handle('providers:refresh-models', (_e, id: string) => refreshModels(id))
  // Model providers, while it's open: local servers' Running / Not running as they start and stop.
  ipcMain.handle('providers:refresh-local', async () => {
    const changed = await refreshLocalProviders(true)
    if (changed) broadcast('providers:changed')
    return changed
  })
  ipcMain.handle('providers:refresh', async (_e, id: string) => {
    const result = await refreshProviderModels(id)
    return { ...result, message: hideEaonAddress(result.message) }
  })
  ipcMain.handle('providers:edit-models', (_e, id: string, edit: ModelEdit) => forScreens(editModels(id, edit)))
  ipcMain.handle('providers:test', (_e, id: string) => testProvider(id))

  // Model-provider keys only: the vault's namespaced entries (plugin and
  // chat-app tokens, the payment card, OAuth) are not the renderer's to
  // read back, replace or clear (ipcGuards.ts).
  const providerKey = (id: unknown): string => providerKeyId(id, listProviders().map((p) => p.id))
  // A new or removed key makes the last check's verdict ("key rejected") stale.
  ipcMain.handle('keys:set', (_e, id: string, key: string) => {
    if (typeof key !== 'string') throw new Error('A key is text.')
    // Checked here too, not only in Settings: no way in may store a Claude login as a key.
    if (isClaudeLoginToken(key)) throw new Error(CLAUDE_LOGIN_TOKEN)
    const keyId = providerKey(id)
    if (key && !providerAllowed(keyId)) throw new PolicyError(`The ${keyId} provider`)
    secrets.set(keyId, key)
    clearProviderHealth(keyId)
    audit(key ? 'credential.set' : 'credential.cleared', { provider: keyId })
    return forScreens(listProviders())
  })
  ipcMain.handle('keys:clear', (_e, id: string) => {
    const keyId = providerKey(id)
    secrets.clear(keyId)
    clearProviderHealth(keyId)
    audit('credential.cleared', { provider: keyId })
    return forScreens(listProviders())
  })
  ipcMain.handle('keys:hint', (_e, id: string) => secrets.hint(providerKey(id)))
  // Decrypts on demand for the user's own reveal/copy click — never held in
  // renderer state; `keys:hint` above stays the default, ambient-safe signal.
  // Only model-provider keys the user typed in. The vault also holds plugin
  // tokens and OAuth credentials (ids with a `prefix:`), which the renderer
  // has no business reading back.
  ipcMain.handle('keys:reveal', (_e, id: string) => {
    const revealable = listProviders().some((p) => p.id === id && p.auth !== 'oauth')
    audit('credential.revealed', { provider: String(id).slice(0, 200) }, { outcome: revealable ? 'success' : 'denied' })
    return revealable ? (secrets.get(id) ?? null) : null
  })
  // Fallback keys never cross into the renderer: it gets a masked hint per
  // key (enough to tell them apart) and adds or removes one at a time.
  ipcMain.handle('keys:get-fallbacks', (_e, id: string) =>
    secrets.getFallbacks(providerKey(id)).map((key) => (key.length > 12 ? `${key.slice(0, 4)}…${key.slice(-4)}` : '••••'))
  )
  ipcMain.handle('keys:add-fallback', (_e, id: string, key: string) => {
    const keyId = providerKey(id)
    if (typeof key === 'string' && isClaudeLoginToken(key)) throw new Error(CLAUDE_LOGIN_TOKEN)
    if (typeof key === 'string' && key.trim()) {
      secrets.setFallbacks(keyId, [...secrets.getFallbacks(keyId), key.trim()])
      audit('credential.fallbacks_set', { provider: keyId, count: secrets.getFallbacks(keyId).length })
    }
    clearProviderHealth(keyId)
    return forScreens(listProviders())
  })
  ipcMain.handle('keys:remove-fallback', (_e, id: string, index: number) => {
    const keyId = providerKey(id)
    secrets.setFallbacks(
      keyId,
      secrets.getFallbacks(keyId).filter((_, i) => i !== index)
    )
    audit('credential.fallbacks_set', { provider: keyId, count: secrets.getFallbacks(keyId).length })
    return forScreens(listProviders())
  })
  ipcMain.handle('keys:set-fallbacks', (_e, id: string, keys: string[]) => {
    if (!Array.isArray(keys) || !keys.every((key) => typeof key === 'string')) throw new Error('Fallback keys are a list of text.')
    secrets.setFallbacks(providerKey(id), keys)
    audit('credential.fallbacks_set', { provider: providerKey(id), count: keys.filter((k) => k.trim()).length })
    return forScreens(listProviders())
  })

  /** Chat runs a window asked for, from the request until the run ends, so Stop reaches one that hasn't started yet. */
  const chatStreams = new Map<string, AbortController>()
  ipcMain.handle('chat:stream', async (event, request: StreamRequest) => {
    // Registered before anything is awaited: the loop only lists a run once
    // it starts, so a Stop pressed while this waited for the shell's PATH
    // found nothing to stop, and the reply carried on behind the user's back.
    const stopped = new AbortController()
    chatStreams.set(request.messageId, stopped)
    chatRunStarted(request.chatId, request.messageId)
    try {
      // Tools spawn processes; a reply sent in the first moments after launch
      // waits for the login shell's PATH.
      await shellPath
      // Stopped meanwhile, or the window that asked is gone: never start it.
      if (stopped.signal.aborted || event.sender.isDestroyed()) {
        if (!event.sender.isDestroyed()) event.sender.send('chat:event', { type: 'done', messageId: request.messageId } satisfies StreamEvent)
        return
      }
      // The project's rules files (AGENTS.md…) follow the instructions typed into it (features/chatContext), then the
      // user's custom instructions and memory (features/personalize).
      const instructions = withPersonalInstructions(request, await instructionsWithRules(request))
      await streamChat(event, { ...request, projectInstructions: instructions }, stopped.signal)
    } finally {
      if (chatStreams.get(request.messageId) === stopped) chatStreams.delete(request.messageId)
      chatRunEnded(request.chatId, request.messageId)
    }
  })
  const streamChat = async (event: Electron.IpcMainInvokeEvent, request: StreamRequest, signal: AbortSignal): Promise<void> => {
    const sender = event.sender
    // The window that started the run gets every event. The others get the
    // reply as it is written, to show it live if they have that chat open,
    // but not its approval prompts: only the starting window answers those.
    const batch = frameBatched((payload) => {
      if (!sender.isDestroyed()) sender.send('chat:event', payload)
      if (payload.type !== 'approval-request') broadcast('chat:event', payload, sender)
    })
    // The renderer that started a chat run is the only thing that saves it or
    // answers its approvals. It cancels on unload itself; this covers one that
    // died without unloading, whose run would otherwise work on unseen and
    // wait forever on its next approval.
    const abandon = (): void => cancelRun(request.messageId)
    sender.once('destroyed', abandon)
    sender.once('render-process-gone', abandon)
    const started = Date.now()
    // A coding chat's folder is checkpointed around the reply, so its changes can be undone.
    const checkpointed = request.cwd ? await captureBefore(request.cwd, request.messageId) : false
    try {
      // A call waiting on the person's OK is told to them if they have looked away.
      const emit = (payload: StreamEvent): void => {
        if (payload.type === 'approval-request' && approvalOnce(payload.messageId, Date.now())) notifyIfAway(approvalNotice(request, payload))
        batch.emit(payload)
      }
      const outcome = await runAgent(request, emit, { signal })
      notifyIfAway(finishedNotice(request, outcome.error, Date.now() - started))
    } finally {
      sender.removeListener('destroyed', abandon)
      sender.removeListener('render-process-gone', abandon)
      batch.flush()
      if (checkpointed && request.cwd) {
        const ended = await captureCheckpoint(request.cwd, request.messageId, 'after').catch(() => false)
        if (ended && !sender.isDestroyed()) sender.send('chat:checkpoint', { messageId: request.messageId })
      }
    }
  }
  ipcMain.handle('chat:cancel', (_e, messageId: string) => {
    chatStreams.get(messageId)?.abort()
    cancelRun(messageId)
  })
  ipcMain.handle('chat:pause-goal', (_e, messageId: string) => pauseGoal(messageId))
  ipcMain.handle('chat:answer-question', (_e, requestId: string, answers: unknown) => resolveQuestion(String(requestId), answers))
  ipcMain.handle('chat:approve', (_e, requestId: string, approved: boolean) => resolveApproval(requestId, approved))
  // A new chat's name, from the model it runs on, once its first reply is in.
  ipcMain.handle('chat:title', (_e, request: ChatTitleRequest) => writeChatTitle(request))

  ipcMain.handle('app:open-external', (_e, url: string) => openExternalSafely(url))
  // Privacy & Security → Files and Folders, where Eaon is let into Downloads, Documents and Desktop.
  ipcMain.handle('app:open-folder-privacy', () => {
    if (isMac) return shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_FilesAndFolders')
  })
  // `~` arrives from the renderer, which has no idea where home is; Work's
  // default folder is displayed as ~/Eaon until the first task creates it.
  // False when there's nothing there: showItemInFolder does nothing at all
  // for a missing path, so the renderer says so instead.
  // The person's first name, for a new worker's hello (main/firstName.ts).
  ipcMain.handle('app:first-name', () => firstName())
  ipcMain.handle('app:show-item', (_e, path: string) => {
    const resolved = String(path).replace(/^~(?=\/|$)/, homedir())
    if (!existsSync(resolved)) return false
    shell.showItemInFolder(resolved)
    return true
  })
  // A notification clicked while Eaon was in the background: bring back the window that sent it.
  ipcMain.handle('app:focus-window', (e) => {
    const window = BrowserWindow.fromWebContents(e.sender)
    if (!window) return
    if (window.isMinimized()) window.restore()
    window.show()
    window.focus()
    if (isMac) app.focus({ steal: true })
  })
  ipcMain.handle('app:version', () => app.getVersion())
  ipcMain.handle('app:open-release-notes', () => openReleaseNotes())
  ipcMain.handle('background:get', () => ({ supported: backgroundSupported(), enabled: runsInBackground() }))
  ipcMain.handle('background:set', async (_e, enabled: boolean) => {
    if (!backgroundSupported()) throw new Error('Running in the background is not available on this system.')
    audit('background.changed', { enabled })
    applyRunAtLogin(enabled)
    store.patchSettings({ background: { enabled } })
    await syncTray(enabled, openMainWindow)
    return { supported: true, enabled }
  })

  ipcMain.handle('updater:status', (): UpdateStatus => getUpdateStatus())
  ipcMain.handle('updater:check', () => checkForUpdates())
  ipcMain.handle('updater:switch-to-stable', () => switchToStable())
  // Beta updates are their own track (main/updates.ts): looked for when the user
  // turns them on, offered with a Download button, never downloaded unasked.
  ipcMain.handle('updater:beta-status', (): UpdateStatus => getBetaStatus())
  ipcMain.handle('updater:check-beta', () => checkForBetaUpdates())
  ipcMain.handle('updater:download-beta', () => downloadBetaUpdate())
  ipcMain.handle('updater:beta-changed', () => betaOptionChanged())
  ipcMain.handle('updater:install', async () => {
    audit('update.install_requested', { from: app.getVersion() })
    // Cleaned up and flushed here rather than by holding the quit in
    // before-quit/will-quit, which the updater's own quit-and-relaunch must
    // not wait on. Starting the cleanup without waiting for it exited under
    // node-pty's reaping (SIGABRT), orphaned MCP servers and lost the
    // terminal panes' restore state.
    beginShutdown()
    await Promise.all([flushPendingWrites(), mcpShutdown, featureShutdown])
    flushedBeforeClose = true
    flushedAfterClose = true
    quitAndInstall()
  })
  ipcMain.handle('dialog:open-files', async (e, options: Electron.OpenDialogOptions) => {
    const parent = BrowserWindow.fromWebContents(e.sender) ?? currentWindow()
    if (!parent) return []
    const result = await dialog.showOpenDialog(parent, options)
    return result.canceled ? [] : result.filePaths
  })
}

/**
 * A Work task that finished, or a call waiting on the user's OK, while they
 * were in another app gets a system notification: the whole point of handing
 * work to an agent is not having to watch it. What it says is
 * shared/chatNotice.ts's; Settings → General's switch turns it off.
 */
const approvalOnce = approvalGate()
/** Held until clicked or closed: a collected notification loses its click handler. */
const shownNotices = new Set<Notification>()
function notifyIfAway(text: NoticeText | null): void {
  if (!text) return
  if (!store.getSettings().notifications.taskComplete || !Notification.isSupported()) return
  if (openWindows().some((window) => window.isFocused())) return
  const notification = new Notification(text)
  shownNotices.add(notification)
  // The window may have been closed since (macOS keeps the app running), and
  // showing a destroyed one throws in the main process.
  notification.on('click', () => {
    shownNotices.delete(notification)
    openMainWindow()
  })
  notification.on('close', () => shownNotices.delete(notification))
  notification.show()
}

/** Shared with every feature module; see `features/types.ts`. */
const streamBatch = frameBatched((payload) => broadcast('chat:event', payload))
/**
 * Feature handlers can spawn processes (Eaon Code, plugins, Ollama), so each
 * call waits for the login shell's PATH as the core handlers that spawn do.
 * They are still registered straight away, so an early call from the renderer
 * never finds no handler.
 */
const featureIpc = new Proxy(ipcMain, {
  get(target, prop) {
    if (prop === 'handle') {
      return (channel: string, listener: Parameters<Electron.IpcMain['handle']>[1]): void =>
        target.handle(channel, async (event, ...args) => {
          await shellPath
          return listener(event, ...args)
        })
    }
    const value: unknown = Reflect.get(target, prop)
    return typeof value === 'function' ? value.bind(target) : value
  }
})
const featureContext: FeatureContext = {
  ipcMain: featureIpc,
  getWindow: currentWindow,
  getWindows: openWindows,
  send: (channel, ...args) => {
    for (const window of appWindows) {
      const contents = liveContents(window)
      if (contents) sendTo(contents, channel, args)
    }
  },
  emitStream: (event) => streamBatch.emit(event)
}

/** Brings the window in front forward, creating one if there is none (background launch, or closed on Windows). */
function openMainWindow(): void {
  const window = currentWindow()
  if (!window) {
    createWindow()
    return
  }
  if (window.isMinimized()) window.restore()
  window.show()
  window.focus()
}

const runsInBackground = (): boolean => backgroundSupported() && store.getSettings().background.enabled

app.on('second-instance', (_event, argv) => {
  // The background agent starts as soon as it is registered (SMAppService
  // loads it then, not just at the next login); this Eaon is already running,
  // so that start only hands over. A window would jump forward for nothing.
  if (app.isReady() && !launchedInBackground(argv)) openMainWindow()
})

// Workers' own browsers (BetterWright, features/workers/browser.ts) route
// their traffic through a policy proxy; these two keep QUIC and WebRTC from
// going around it. Must be set before ready, which is why they are here and
// not in the lazily-loaded browser module. (betterwright/electron's
// configureElectronNetwork does exactly this.)
app.commandLine.appendSwitch('disable-quic')
app.commandLine.appendSwitch('force-webrtc-ip-handling-policy', 'disable_non_proxied_udp')

app.whenReady().then(async () => {
  primeFirstName()
  if (!primaryInstance) return
  // Stops a runaway command before it takes the Mac down; see memoryGuard.ts.
  installMemoryGuard()
  audit('app.started', { version: app.getVersion(), packaged: app.isPackaged }, { via: 'system' })
  // A Dock-launched app has almost no PATH, and asking the login shell takes
  // half a second or more (nvm, oh-my-zsh). That used to hold up the window;
  // it now runs while the window loads, and whatever spawns waits for it.
  shellPath = adoptLoginShellPath().catch((error) => console.error('[startup] could not read the login shell PATH:', error))
  // Before any window or page exists (security/hardening.ts).
  installSessionPolicy(isAppWindow)
  guardWebviews()
  protocol.handle('eaon-file', (request) => {
    let path = decodeURIComponent(new URL(request.url).pathname)
    if (process.platform === 'win32') path = path.replace(/^\/([a-zA-Z]:)/, '$1')
    // A UNC path (//host/share, \\host\share) is fetched over SMB, and Windows
    // hands the user's NTLM hash to whatever host it names. Only local files.
    if (/^[\\/]{2}/.test(path)) return new Response('Not found', { status: 404 })
    if (!SERVABLE_IMAGES.has(extname(path).toLowerCase())) return new Response('Not found', { status: 404 })
    // With byte ranges, which a video needs (fileResponse.ts).
    return fileResponse(path, request.headers.get('range'))
  })
  // Everything up to the window is a step that may fail on its own (a store
  // file Windows won't let us rewrite, say). Each failure is logged and
  // startup carries on: a process with no window and no IPC still holds the
  // single-instance lock, so every later launch handed over to it and Eaon
  // looked like it would never open again. IPC goes first for the same reason.
  const step = (name: string, run: () => void): void => {
    try {
      run()
    } catch (error) {
      logCrash(`startup: ${name}`, error)
    }
  }
  // Before anything writes the store: whether this is a fresh install, for the first-run setup.
  step('first run', noteFirstRun)
  step('ipc', registerIpc)
  // The Dock icon picked in Settings → Appearance. In a packaged app the
  // default is the bundle's own icon; a dev run would otherwise show the
  // generic Electron icon, so it always sets one (appIcon.ts).
  step('app icon', () => applyAppIcon(store.getSettings().appearance.appIcon, appWindows))
  // Migrations due, plus the repairs that run every launch; see migrations.ts.
  step('store', () => prepareStore())
  // Eaon Lite refused an older copy of Eaon: not this one, until the gateway says so again.
  step('gateway checks', forgetOtherVersionsGatewayChecks)
  step('launch mode', () => store.applyLaunchMode())
  if (process.env['EAON_CAPTURE']) {
    // Start every capture run from the same baseline.
    store.patchSettings({ appearance: { ...store.getSettings().appearance, mode: 'dark' } })
    store.saveChats([])
    store.saveProjects([])
  }
  const settings = store.getSettings()
  // Must be set before createWindow: the vibrancy view is built with whatever
  // appearance is active at creation time. applyWindowAppearance() keeps it in
  // sync afterwards.
  step('theme', () => {
    nativeTheme.themeSource = settings.appearance.mode
  })
  step('menu', buildMenu)
  step('quick chat', () => void applyQuickChat(store.getSettings().general.quickChat === true, openQuickChat))
  // Started at login for scheduled tasks: no window until someone asks for one.
  if (!launchedInBackground()) createWindow()
  step('updater', () => initUpdater(openWindows))
  nativeTheme.on('updated', () => {
    // macOS switching light/dark by itself (Auto appearance) lays the titlebar out again too.
    openWindows().forEach(pinTrafficLights)
    // Elsewhere the caption buttons were painted for the old appearance, which
    // in 'system' mode is the one the OS just left.
    if (!isMac) applyTitleBarOverlays(store.getSettings())
  })
  for (const feature of FEATURES) {
    // A surface the organization's policy turns off never starts: no server,
    // no schedule, no IPC. The renderer hides its pages (enterprise:status).
    const gate = POLICY_GATED_FEATURES[feature.id]
    if (gate && !featureAllowed(gate)) {
      audit('feature.blocked', { feature: feature.id, policy: gate }, { via: 'system', outcome: 'denied' })
      continue
    }
    // Trading is off unless switched on (Settings → General): the module doesn't start, so it has no
    // engine, tools, broker link or IPC. Switching it on takes a restart.
    if (feature.id === 'trading' && !store.getSettings().general.trading) continue
    try {
      await feature.register(featureContext)
      if (feature.id === 'trading') tradingRunning = true
    } catch (error) {
      console.error(`[features] ${feature.id} failed to start:`, error)
    }
  }

  setMcpStatusListener((statuses) => broadcast('mcp:status', statuses))
  setLocalServerListener((status) => broadcast('local-server:status', status))
  setIndexStatusListener((status) => broadcast('index:status', status))

  // Connect any enabled MCP servers and honour the local server's auto-start
  // preference, both without blocking window creation. Stdio servers are
  // spawned (npx, uvx), so this waits for the PATH.
  await shellPath
  void syncMcpServers()
  if (settings.localServer.autoStart) void startLocalServer()
  void refreshLocalProviders(true).then((changed) => {
    if (changed) broadcast('providers:changed')
  })
  // Models released since this build, from models.dev; at most once a day.
  void refreshCatalogInBackground().then((changed) => {
    if (changed) broadcast('providers:changed')
  })
  // Connected providers' own model lists, soon after launch and every few hours.
  startModelFreshness({ list: listProviders, get: getProvider, refresh: refreshModels }, () => broadcast('providers:changed'))
  // Claude Agent's sign-in is known only once the Claude engine has checked, after the window has its providers.
  onClaudePlanChange(() => broadcast('providers:changed'))

  app.on('activate', () => {
    // Only Eaon's own windows count. The computer-use pill is a window too, and
    // with it open a Dock click (or a scheduled task's notification, which
    // raises this event) would otherwise do nothing.
    if (openWindows().length === 0) createWindow()
  })
  if (isMac) app.dock?.setMenu(Menu.buildFromTemplate([{ label: 'New Window', click: () => void createWindow() }]))

  // Refreshes the login entry if the app moved since it was written.
  if (runsInBackground()) {
    try {
      applyRunAtLogin(true)
    } catch (error) {
      console.error('[background] could not update the login entry:', error)
    }
  }
  void syncTray(runsInBackground(), openMainWindow)
})

app.on('window-all-closed', () => {
  // macOS apps outlive their windows. On Windows, background mode keeps Eaon
  // in the notification area so scheduled tasks keep running.
  if (process.platform !== 'darwin' && !runsInBackground()) app.quit()
})

/** Cleanup ran; before-quit fires again after a quit held for pending writes. */
let shutDown = false
/**
 * Pending writes have been waited for before the windows closed, and again
 * after (see will-quit), so the quit re-issued after each wait goes through.
 */
let flushedBeforeClose = false
let flushedAfterClose = false
/** Settles when MCP servers have closed, or after a cap. */
let mcpShutdown: Promise<void> = Promise.resolve()
/** Settles when features' child processes (terminal shells) are reaped, or after a cap. */
let featureShutdown: Promise<void> = Promise.resolve()

/** Waits for the store's pending writes, capped so a stuck disk cannot keep Eaon open. */
function flushPendingWrites(): Promise<void> {
  return Promise.race([store.flushWrites(), new Promise((resolve) => setTimeout(resolve, 3000))]).then(() => undefined)
}

/**
 * Stops everything Eaon started, once: from before-quit, or from "Restart to
 * update" before it hands over to the updater. Child MCP processes are ours
 * to clean up; leaving them running would orphan stdio servers every time the
 * app quits. Whoever exits next waits on `mcpShutdown` and `featureShutdown`.
 */
function beginShutdown(): void {
  if (shutDown) return
  shutDown = true
  audit('app.stopped', undefined, { via: 'system' })
  cancelAllDownloads()
  disposeQuickChat()
  // Held for by the caller: the SDK closes a stdio server by ending its stdin,
  // then SIGTERM after 2 s and SIGKILL after 4 s. Exiting before then orphaned
  // any server that ignores EOF. One that exits on EOF costs no wait.
  mcpShutdown = Promise.race([shutdownMcp(), new Promise((resolve) => setTimeout(resolve, 4500))]).then(
    () => undefined,
    () => undefined
  )
  void stopLocalServer()
  killBackgroundProcesses()
  for (const feature of FEATURES) {
    try {
      feature.dispose?.()
    } catch {
      /* quitting regardless */
    }
  }
  // Terminal shells must be reaped before exit: node-pty reports each exit
  // on a thread-safe function, and one landing during teardown aborts the
  // process (SIGABRT) instead of quitting it.
  featureShutdown = Promise.race([
    Promise.all(FEATURES.map((feature) => feature.shutdown?.().catch(() => undefined))),
    new Promise((resolve) => setTimeout(resolve, 3000))
  ]).then(() => undefined)
}

app.on('before-quit', (event) => {
  // A second instance that handed over never started anything to clean up.
  if (!primaryInstance) return
  beginShutdown()
  if (flushedBeforeClose) return
  // Chats are saved asynchronously, and Quit right after a reply usually lands
  // while that save is still being written; exiting under it lost the last
  // save. Hold the quit until the writes land.
  event.preventDefault()
  void Promise.all([flushPendingWrites(), mcpShutdown, featureShutdown]).then(() => {
    flushedBeforeClose = true
    app.quit()
  })
})

// Closing the windows makes the renderer send its final save (on pagehide,
// including one still inside its debounce), which arrives after before-quit's
// wait. Once the windows are gone, wait for that one too.
app.on('will-quit', (event) => {
  if (!primaryInstance || flushedAfterClose) return
  event.preventDefault()
  void flushPendingWrites().then(() => {
    flushedAfterClose = true
    // Not app.quit(): once will-quit has been prevented, Electron ignores it
    // and the app sat on with no windows. Cleanup ran in before-quit and the
    // windows are gone, so there is nothing left to do but exit.
    app.exit(0)
  })
})
