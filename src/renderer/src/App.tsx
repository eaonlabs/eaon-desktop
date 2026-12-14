import { useEffect, useLayoutEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { useShallow } from 'zustand/react/shallow'
import { isAgentKind, settleTabs, useApp, useIsWork, useTabs, useWorkspaceKind, type View } from './state/store'
import { Sidebar } from './components/Sidebar'
import { switchTab } from './components/ModeSwitch'
import { anyTransition, canAnimate, inOneMotion } from './lib/oneMotion'
import { ApprovalPrompt, ARCHIVE_REQUEST, ChatView } from './components/ChatView'
import { ImageViewer } from './components/chat/ImageViewer'
import { AdeDock, ChatDock, useDockBridge } from './components/ide/Dock'
import { useAdeDock } from './components/ide/adeDock'
import { useCode } from './components/code/codeStore'
import { useIde } from './components/ide/ideStore'
import { BrowserKeys, BrowserPanel } from './components/browser/BrowserPanel'
import { isLocalUrl, openInBrowser, useBrowser } from './components/browser/browserStore'
import { terminals } from './components/code/terminal/registry'
import { PluginsPage } from './components/plugins/PluginsPage'
import { IntegrationsPage } from './components/plugins/IntegrationsPage'
import { ConnectAppsDialog } from './components/plugins/ConnectAppsDialog'
import { ScheduledPage } from './components/ScheduledPage'
import { PullRequestsPage } from './components/PullRequestsPage'
import { IssuesPage } from './components/IssuesPage'
import { ModelsPage } from './components/ModelsPage'
import { ComputersPage } from './components/computers/ComputersPage'
import { SettingsShell } from './components/settings/SettingsShell'
import { UpdateToast } from './components/UpdateToast'
import { StoreNotice } from './components/StoreNotice'
import { ComputerLeaseIndicator } from './components/computer/ComputerLeaseIndicator'
import { Notice } from './components/Notice'
import { CodeView } from './components/code/CodeView'
import { useAdeAutoSleep } from './components/code/sessionsStore'
import { useAdeMergedCleanup } from './components/code/mergedCleanup'
import { LibraryPage } from './components/LibraryPage'
import { WorkersView } from './components/workers/WorkersView'
import { VoiceCallDock } from './components/workers/call/VoiceCallDock'
import { IdeCallPill } from './components/code/call/IdeCall'
import { WorkerBrowserPanel } from './components/workers/WorkerAutonomy'
import { WorkerActivityPanel } from './components/workers/WorkerThreads'
import { WorkerDetailsPanel } from './components/workers/WorkerDetails'
import { useWorkers } from './components/workers/workersStore'
import { DiscordPresence } from './components/discord/DiscordPresence'
import { TradingDesk } from './components/trading/TradingDesk'
import { useTradingOn } from './components/trading/useTradingOn'
import { useAgentBrowser } from './components/agentBrowser/agentBrowserStore'
import { GuestWatchPanel, GuestWatchPill } from './components/guestWatch/GuestWatch'
import { useGuestWatch } from './components/guestWatch/guestWatchStore'
import { ErrorBoundary } from './components/ErrorBoundary'
import { CrashPage, PaneError, PanelError, SidebarError } from './components/CrashScreen'
import { THEMES } from './lib/themes'
import { GLASS_DEFAULT, glassFactors, liquidFactors } from '@shared/glass'
import { useRoomForSidePanel } from './state/sidePanel'
import { Starting } from './components/Starting'
import { isMac } from './lib/platform'
import { matchesChord } from '@shared/keybindings'
import { shownTabs } from '@shared/tabs'
import { bindingOf, keyOf } from './lib/bindings'
import { CommandPalette } from './components/palette/CommandPalette'
import { togglePalette } from './components/palette/paletteStore'
import { usePresence } from './lib/presence'
import { useSideSlot } from './lib/sideSlide'
import { SeeThrough } from './components/SeeThrough'
import { installControl } from './lib/control'
import { installChatAsks } from './components/workers/chatAsks'
import { StarPrompt } from './components/StarPrompt'
import { Onboarding } from './components/onboarding/Onboarding'
import { Tour } from './components/onboarding/Tour'
import { TabsPrompt } from './components/onboarding/TabsPrompt'
import { PlacePrompt } from './components/onboarding/PlacePrompt'
import { UpdateNotes, openUpdateNotes } from './components/whatsNew/UpdateNotes'
import { onboardingShowing, useOnboarding } from './components/onboarding/onboardingStore'
import { startProviderLogos } from './state/providerLogos'
import { PurchaseDialog } from './components/purchase/PurchaseDialog'
import { AwaySummary } from './components/agentUi/AwaySummary'
import { watchAway } from './components/agentUi/awayLog'
import { ShortcutsSheet } from './components/agentUi/ShortcutsSheet'

export default function App(): JSX.Element {
  const { on: tradingOn } = useTradingOn()
  useAdeAutoSleep()
  useAdeMergedCleanup()
  const { ready, initError, view: wanted, settingsPage, activeChatId, browserOpen, init, setView, setSettingsPage } = useApp(
    useShallow((s) => ({
      ready: s.ready,
      initError: s.initError,
      view: s.view,
      settingsPage: s.settingsPage,
      activeChatId: s.activeChatId,
      browserOpen: s.browserOpen,
      init: s.init,
      setView: s.setView,
      setSettingsPage: s.setSettingsPage
    }))
  )
  // The page on screen (Settings, Plugins, Models, Library, a tab's home…)
  // follows the one asked for a moment behind: a change is shown in one
  // motion (lib/oneMotion.ts), the old page held while the new one is built,
  // then the two crossfading, the new one whole (app.css, [data-page-switch]).
  // Everything else reads the asked-for view at once, as before.
  const view = usePageOnScreen(wanted)

  useEffect(() => {
    void init()
    startProviderLogos()
    void useWorkers.getState().init()
    useAgentBrowser.getState().init(() => useApp.getState().activeChatId)
    useGuestWatch.getState().init()
    // What the agents do while the window is in the background, for the away card.
    watchAway()
  }, [init])

  // What Eaon CLI asks of the window (tabs, ADE folders and terminals, settings).
  useEffect(() => installControl(), [])
  // A worker's question to a project chat, sent into it in the background (components/workers/chatAsks.ts).
  useEffect(() => installChatAsks(), [])

  // At launch, and when the tabs are changed in Settings: off a hidden tab, and
  // Chat and the IDE each holding their own chats. Not on every switch, so a
  // chat opened from a notification in a hidden tab still opens.
  const tabOrder = useTabs().tabs.join()
  useEffect(() => {
    if (ready) settleTabs()
  }, [ready, tabOrder])

  // Trading's page isn't there while Trading is off (the CLI or a stale link can still send the window to it).
  useEffect(() => {
    if (view === 'trading' && !tradingOn) setView('chat')
  }, [view, tradingOn, setView])

  // A local dev server's link in an ADE terminal opens beside it, in the in-app browser.
  useEffect(() => {
    terminals.setLinkOpener((url) => {
      if (!isLocalUrl(url)) return false
      openInBrowser(url)
      return true
    })
    return () => terminals.setLinkOpener(null)
  }, [])


  const isWork = useIsWork()
  const kind = useWorkspaceKind()
  // The browser sits beside Chat, and beside the ADE's terminals.
  const browserHere = isWork || (kind === 'code' && view === 'chat')
  // Beside a Chat conversation, the browsers open in the dock rather than in panels of their own; beside the ADE's terminals, in its own dock.
  const dockHere = isWork && view === 'chat'
  const adeDockHere = kind === 'code' && view === 'chat'
  const browserExpanded = useBrowser((s) => s.expanded) && browserHere && browserOpen && !dockHere && !adeDockHere
  const dockOpen = useIde((s) => s.open)
  const adeDockOpen = useAdeDock((s) => s.open)
  const adeCwd = useCode((s) => s.cwd)
  // Kept a moment after it closes, so the panel slides away instead of vanishing.
  const dock = usePresence(dockHere && dockOpen, 260)
  const adeDock = usePresence(adeDockHere && adeDockOpen, 260)
  useDockBridge(dockHere, { store: useIde, browser: 'chat', agent: true })
  useDockBridge(adeDockHere, { store: useAdeDock, browser: adeCwd ? `code:${adeCwd}` : 'chat', agent: false })
  // A worker's browser beside its page, while that page is the one open.
  const browserWorker = useWorkers((s) => (s.browserFor && s.selectedId === s.browserFor && !s.selectedRoomId ? s.workers.find((w) => w.id === s.browserFor) ?? null : null))
  // A worker's run history beside its page.
  const activityWorker = useWorkers((s) => (s.activityOpen && s.selectedId && !s.selectedRoomId ? s.workers.find((w) => w.id === s.selectedId) ?? null : null))
  // Its details beside its page, while neither of those has the side.
  const detailsWorker = useWorkers((s) =>
    s.detailsOpen && !s.activityOpen && s.selectedId && !s.selectedRoomId && s.browserFor !== s.selectedId ? s.workers.find((w) => w.id === s.selectedId) ?? null : null
  )
  // What's beside a worker's page: its browser, its runs or its details, one
  // at a time. Kept a moment once closed, so it slides away (lib/sideSlide).
  const onWorkerPage = view === 'chat' && kind === 'workers'
  // The worker (or room) page on screen: its side slides in only when opened beside it.
  const workerPageId = useWorkers((s) => s.selectedRoomId ?? s.selectedId ?? null)
  const workerSide = useSideSlot(
    !onWorkerPage
      ? null
      : browserWorker
        ? ({ kind: 'browser', worker: browserWorker } as const)
        : activityWorker
          ? ({ kind: 'activity', worker: activityWorker } as const)
          : detailsWorker
            ? ({ kind: 'details', worker: detailsWorker } as const)
            : null,
    onWorkerPage,
    onWorkerPage ? workerPageId : null
  )
  // A friend's terminal, live, beside whatever is open (guestWatch/).
  const guestWatchOpen = useGuestWatch((s) => s.open && s.views.length > 0)
  // The same conditions that render the side panels below.
  useRoomForSidePanel(
    (browserHere && browserOpen && !dockHere && !adeDockHere) ||
      (dockHere && dockOpen) ||
      (adeDockHere && adeDockOpen) ||
      (view === 'chat' && kind === 'workers' && (Boolean(browserWorker) || Boolean(activityWorker) || Boolean(detailsWorker))) ||
      guestWatchOpen
  )

  useTheme()



  // Once the saved data is in: a command that arrives sooner (New Chat with
  // every window closed opens this one) is held by the preload until then,
  // where loading the data would have undone it.
  useEffect(() => {
    if (!ready) return
    return window.api.app.onMenu((command) => {
      const app = useApp.getState()
      // The setup and the tours cover the app: commands that change it
      // underneath (another page, the sidebar, a new chat) wait until they're done.
      if (onboardingShowing() && command !== 'whats-new' && command !== 'tour') return
      switch (command) {
        case 'settings':
          app.setSettingsPage('general')
          break
        case 'new-chat':
          app.newChat()
          break
        case 'archive-chat':
          // The open conversation archives itself, so a chat that is still
          // replying asks first, as its own menu does (ChatView).
          window.dispatchEvent(new Event(ARCHIVE_REQUEST))
          break
        case 'toggle-sidebar':
          app.toggleSidebar()
          break
        case 'toggle-panel': {
          // The browser panel exists beside Chat and the ADE's terminals only;
          // elsewhere this flipped a hidden switch and the panel popped up later, unasked.
          const kind = app.workspaces.find((w) => w.id === app.settings?.activeWorkspaceId)?.kind
          if (isAgentKind(kind) || kind === 'code') app.toggleBrowser()
          break
        }
        // Not over the setup, which ends in its own tour.
        case 'whats-new':
          if (app.settings?.onboarding.setup !== 'pending') useOnboarding.getState().startTour('whatsNew')
          break
        case 'release-notes':
          void openUpdateNotes()
          break
        case 'tour':
          if (app.settings?.onboarding.setup !== 'pending') useOnboarding.getState().startTour()
          break
      }
    })
  }, [ready])

  if (!ready) {
    if (!initError) return <Starting />
    return (
      <CrashPage
        title="Eaon couldn’t start"
        body="This window couldn’t load your settings and chats. Nothing has been lost; reloading tries again."
        message={initError}
      />
    )
  }

  // The page on screen: a tab (Chat, Workers, ADE) or one of the sidebar's pages.
  const page = view === 'chat' ? `${kind} tab` : `${view} page`

  return (
    <>
      <SeeThrough />
      <ConnectAppsDialog />
      {view === 'settings' ? (
        // Settings pages render inside SettingsShell, so one failing takes the
        // shell with it; this keeps it to Settings rather than the window.
        <ErrorBoundary
          resetKey={settingsPage}
          area={`settings: ${settingsPage}`}
          fallback={(error) => (
            <CrashPage
              title="Settings hit an error"
              body="Your settings are saved. Close Settings to get back to Eaon, or reload the window."
              message={error.message}
              actions={[{ label: 'Close Settings', run: () => setView('chat') }, { label: 'Reload', run: () => window.location.reload() }]}
            />
          )}
        >
          <SettingsShell />
        </ErrorBoundary>
      ) : (
        // data-look: the Workers tab has its own type and spacing (workersLook.css), on every page
        // opened from its sidebar (Automations, Plugins…) too, so the sidebar doesn't change size under you.
        <div className="app" data-browser-expanded={browserExpanded || undefined} data-look={kind === 'workers' ? 'workers' : undefined}>
          <ErrorBoundary area="sidebar" fallback={(_, retry) => <SidebarError retry={retry} />}>
            <Sidebar />
          </ErrorBoundary>
          <div className="main">
            {/* Keyed on the page, so switching to another starts it fresh. The
                open tab is saved and reopens at launch, so one that keeps
                failing must leave the top bar's switch there to leave it by.
                A different chat from the sidebar tries again too. */}
            <ErrorBoundary key={page} area={page} resetKey={activeChatId} fallback={(error, retry) => <PaneError error={error} retry={retry} />}>
              {view === 'chat' && (kind === 'code' ? <CodeView /> : kind === 'workers' ? <WorkersView /> : <ChatView />)}
              {view === 'library' && <LibraryPage />}
              {view === 'plugins' && <PluginsPage />}
              {view === 'integrations' && <IntegrationsPage />}
              {view === 'scheduled' && <ScheduledPage />}
              {view === 'pull-requests' && <PullRequestsPage />}
              {view === 'issues' && <IssuesPage />}
              {view === 'trading' && tradingOn && <TradingDesk />}
              {view === 'models' && <ModelsPage />}
              {view === 'computers' && <ComputersPage />}
            </ErrorBoundary>
            {/* A voice chat with a worker floats over whatever page is open, and carries on across them. */}
            <ErrorBoundary area="voice chat" fallback={() => null}>
              <VoiceCallDock />
              {/* A call with a terminal's agent, while the ADE's header (which has its button) isn't on screen. */}
              {!(adeDockHere && adeCwd) && <IdeCallPill />}
            </ErrorBoundary>
          </div>
          {dock.mounted && (
            <ErrorBoundary area="dock" fallback={() => <PanelError onClose={() => useIde.getState().setOpen(false)} />}>
              <ChatDock closing={dock.closing} />
            </ErrorBoundary>
          )}
          {adeDock.mounted && (
            <ErrorBoundary area="ADE dock" fallback={() => <PanelError onClose={() => useAdeDock.getState().setOpen(false)} />}>
              <AdeDock closing={adeDock.closing} />
            </ErrorBoundary>
          )}
          {browserHere && browserOpen && !dockHere && !adeDockHere && (
            <ErrorBoundary area="browser panel" fallback={() => <PanelError onClose={() => useApp.getState().toggleBrowser(false)} />}>
              <BrowserPanel />
            </ErrorBoundary>
          )}
          {workerSide.side?.kind === 'browser' && (
            <ErrorBoundary
              // Its own key, not the worker's id alone: the Activity panel beside it
              // had the same one, and React lost track of which was which, leaving
              // a closed browser on screen over every view.
              key={`browser-${workerSide.side.worker.id}`}
              area="worker browser"
              fallback={() => <PanelError onClose={() => useWorkers.getState().setBrowser(null, workerSide.side?.worker.id)} />}
            >
              <WorkerBrowserPanel worker={workerSide.side.worker} enter={workerSide.enter} closing={workerSide.closing} />
            </ErrorBoundary>
          )}
          {workerSide.side?.kind === 'activity' && (
            <ErrorBoundary key={`activity-${workerSide.side.worker.id}`} area="worker activity" fallback={() => <PanelError onClose={() => useWorkers.getState().setActivityOpen(false)} />}>
              <WorkerActivityPanel worker={workerSide.side.worker} enter={workerSide.enter} closing={workerSide.closing} />
            </ErrorBoundary>
          )}
          {workerSide.side?.kind === 'details' && (
            <ErrorBoundary key={`details-${workerSide.side.worker.id}`} area="worker details" fallback={() => <PanelError onClose={() => useWorkers.getState().setDetailsOpen(false)} />}>
              <WorkerDetailsPanel worker={workerSide.side.worker} enter={workerSide.enter} closing={workerSide.closing} />
            </ErrorBoundary>
          )}
          <ErrorBoundary area="shared terminal" fallback={() => <PanelError onClose={() => useGuestWatch.getState().hide()} />}>
            <GuestWatchPanel />
          </ErrorBoundary>
        </div>
      )}
      {/* Outside the view switch, so ⌘1–3, ⇧⌘P and the palette's key work from Settings too. */}
      <GlobalKeys onSettings={() => setSettingsPage('general')} onPlugins={() => setView('plugins')} />
      {browserHere && view !== 'settings' && <BrowserKeys />}
      {/* Once, outside the view switch: a run asks wherever the user is
          (Settings, Plugins, Workers, the ADE), and waits until answered. */}
      <ErrorBoundary area="approval prompt" fallback={() => null}>
        <ApprovalPrompt />
      </ErrorBoundary>
      {/* Pictures from any conversation, chats' and workers' alike. */}
      <ImageViewer />
      {/* Opened by its key from anywhere, Settings included. */}
      <ErrorBoundary area="command palette" fallback={() => null}>
        <CommandPalette />
      </ErrorBoundary>
      <UpdateToast />
      <StoreNotice />
      <ComputerLeaseIndicator />
      <GuestWatchPill />
      <Notice />
      <ErrorBoundary area="away card" fallback={() => null}>
        <AwaySummary />
      </ErrorBoundary>
      {/* `?` from anywhere a text field doesn't have the keyboard. */}
      <ShortcutsSheet />
      <StarPrompt />
      <ErrorBoundary area="purchase schedule" fallback={() => null}>
        <PurchaseDialog />
      </ErrorBoundary>
      <DiscordPresence />
      <Onboarding />
      <Tour />
      <TabsPrompt />
      <PlacePrompt />
      <UpdateNotes />
    </>
  )
}

function GlobalKeys({ onSettings, onPlugins }: { onSettings: () => void; onPlugins: () => void }): null {
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      // A held key repeats; toggling the sidebar ten times a second helps nobody.
      if (event.repeat || !(event.metaKey || event.ctrlKey)) return
      // Not under the setup or a tour: ⌘3 moved the app out from under the
      // tour's highlight, and the setup ended on whatever page ⌘, opened.
      if (onboardingShowing()) return
      // Each command's key is the one saved for it in Settings → Keyboard
      // shortcuts, or its default (lib/bindings.ts). ⌘ on macOS, Ctrl on
      // Windows and Linux, matched exactly, and never AltGr (shared/keybindings.ts).
      const key = keyOf(event)
      const is = (id: string): boolean => matchesChord(bindingOf(id), key, isMac)
      if (is('settings')) {
        event.preventDefault()
        onSettings()
      }
      if (is('toggle-sidebar')) {
        event.preventDefault()
        useApp.getState().toggleSidebar()
      }
      if (is('plugins')) {
        event.preventDefault()
        onPlugins()
      }
      if (is('command-palette')) {
        event.preventDefault()
        togglePalette()
      }
      // ⌘1–⌘4 (Ctrl elsewhere): the top bar's tabs by place, from the keyboard.
      const place = ['tab-1', 'tab-2', 'tab-3', 'tab-4'].findIndex((id) => is(id))
      const tab = place < 0 ? undefined : shownTabs(useApp.getState().settings?.general.tabs)[place]
      // Not when what has the keyboard took it already (the model pickers'
      // ⌘1–⌘9), nor from inside a dialog or an open list, where switching
      // views would throw away what's being filled in.
      const inside = document.activeElement instanceof Element && document.activeElement.closest('[role="dialog"], [aria-modal="true"], [role="listbox"], [role="menu"]')
      if (tab && !event.defaultPrevented && !inside) {
        event.preventDefault()
        // As a click on the tab does: one motion, onto its home from a full-page view.
        switchTab(tab)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onSettings, onPlugins])
  return null
}

/** Push the active palette into CSS custom properties. */
function useTheme(): void {
  const settings = useApp((s) => s.settings)
  // The ADE's theme picker previews its themes on the whole app before one is kept.
  const preview = useApp((s) => s.appearancePreview)

  useEffect(() => {
    if (!settings) return
    const appearance = preview ? { ...settings.appearance, ...preview } : settings.appearance
    const media = window.matchMedia('(prefers-color-scheme: dark)')

    const apply = (): void => {
      const resolved =
        appearance.mode === 'system' ? (media.matches ? 'dark' : 'light') : appearance.mode
      const palette = resolved === 'dark' ? appearance.dark : appearance.light
      const root = document.documentElement

      root.dataset.theme = resolved
      root.style.setProperty('--bg', palette.background)
      root.style.setProperty('--fg', palette.foreground)
      root.style.setProperty('--accent', palette.accent)
      root.style.setProperty('--contrast', String(palette.contrast))
      // Belongs to the theme rather than the stored palette — see ThemeTone.
      const tone = THEMES.find((theme) => theme.name === palette.preset)?.[resolved]
      root.style.setProperty('--text-fade', String(tone?.textFade ?? 1))
      root.style.setProperty('--fs-base', `${appearance.fontSize}px`)
      // The ADE's scenes, softened when the blur is on (terminal.css).
      root.style.setProperty('--ade-scene-blur', settings.ade?.blur ? `${Math.max(0, settings.ade.blurAmount ?? 10)}px` : '0px')
      // Frosted glass (tokens.css), from Appearance → Glass.
      const glass = glassFactors(appearance.glass ?? GLASS_DEFAULT, window.matchMedia('(prefers-reduced-transparency: reduce)').matches)
      root.style.setProperty('--glass-blur-k', String(glass.blur))
      root.style.setProperty('--glass-clear-k', String(glass.clear))
      // Liquid glass (seeThrough.css, seeThrough/liquidGlass.ts), from the same section.
      const liquid = liquidFactors(appearance.glass ?? GLASS_DEFAULT)
      root.style.setProperty('--liquid-k', String(liquid.strength))
      root.dataset.liquidLook = liquid.look
      // No --font-ui override: the typeface is always the system stack in
      // tokens.css. `palette.fontFamily` is still stored by older installs
      // (Inter, SF Mono, Georgia) and deliberately ignored.
      root.style.setProperty(
        '--font-weight-ui',
        palette.fontWeight === 'Light' ? '300' : palette.fontWeight === 'Medium' ? '500' : '400'
      )
      document.body.style.fontWeight = root.style.getPropertyValue('--font-weight-ui')

      // Drives the single window background in app.css. Computed here because
      // this is where the palette is already resolved — reading it per-component
      // got 'system' mode wrong by always falling through to the dark palette.
      // Drives the window-control reservations in tokens.css: macOS keeps its
      // traffic lights top-left, Windows paints its caption buttons top-right.
      document.body.dataset.platform = window.api.platform
      document.body.dataset.translucent = palette.translucentSidebar ? 'on' : 'off'
      document.body.dataset.pointer = appearance.pointerCursors ? 'on' : 'off'
      document.body.dataset.fontSmoothing = appearance.fontSmoothing ? 'on' : 'off'
      document.body.dataset.reduceMotion =
        appearance.reduceMotion === 'system'
          ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
            ? 'on'
            : 'off'
          : appearance.reduceMotion
    }

    apply()
    // The system's light/dark, reduce-motion and reduce-transparency settings can change while Eaon is open.
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const transparency = window.matchMedia('(prefers-reduced-transparency: reduce)')
    media.addEventListener('change', apply)
    motion.addEventListener('change', apply)
    transparency.addEventListener('change', apply)
    return () => {
      media.removeEventListener('change', apply)
      motion.removeEventListener('change', apply)
      transparency.removeEventListener('change', apply)
    }
  }, [settings, preview])
}

/**
 * The view on screen: `wanted`, reached in one motion when it changes. Inside
 * another transition (a tab switch landing on a tab's home, the message
 * box's glide), or where there can be no motion, it is simply shown.
 */
function usePageOnScreen(wanted: View): View {
  const [shown, setShown] = useState(wanted)
  useLayoutEffect(() => {
    if (shown === wanted) return
    if (!canAnimate() || anyTransition()) return setShown(wanted)
    inOneMotion('pageSwitch', () => flushSync(() => setShown(useApp.getState().view)), { arrive: risePage })
  }, [wanted, shown])
  return shown
}

/**
 * The page arriving rises the last few pixels into place as one piece, its
 * settling seen through the crossfade: a Settings page, or the page beside
 * the sidebar (never the sidebar, which stays where it is, nor what floats
 * over the page). On the compositor, and nothing is left transformed after.
 */
function risePage(): void {
  const page = document.querySelector<HTMLElement>('.settings__page, .main > :first-child')
  page?.animate({ transform: ['translateY(6px)', 'translateY(0)'] }, { duration: 420, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' })
}
