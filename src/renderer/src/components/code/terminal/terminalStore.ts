import { create } from 'zustand'
import { useApp } from '../../../state/store'
import { useCode } from '../codeStore'
import { FIRST_TAB, PANE_NAMES, nextTabName, paneTab, tabsOf, withMinimized, type TerminalAgent, type TerminalAgentId, type TerminalLayout, type TerminalPaneSpec, type TerminalRunning } from '@shared/terminals'
import type { Settings } from '@shared/types'
import { terminals } from './registry'
import { swapped } from './gridLayout'
import { previewFor, settingsFor } from './appLook'
import { findTheme } from './themes'
import { reportError } from '../../ErrorBoundary'
import { folderName } from '@shared/adeSessions'

/**
 * Which panes each folder has in the ADE's terminal view, saved so the grid
 * comes back the way it was left. The terminals themselves live in the
 * registry (renderer) and the main process (shells).
 */
interface TerminalsState {
  loaded: boolean
  /** Why the saved layout could not be read; the workspace shows it with a retry. */
  loadError: string | null
  layout: TerminalLayout
  /** With no agent, the program in each pane's foreground (any CLI), by pane id. Not saved: it is re-read. */
  programs: Record<string, string>
  agents: TerminalAgent[]
  /** The pane filling the whole grid, if one is maximised. */
  maximized: string | null
  /** The pane being dragged to a new place in the grid. */
  dragging: string | null
  /** The theme picker is open (`/theme` in a pane, or the header's Theme button). */
  pickerOpen: boolean
  /** A theme shown on every pane while the picker is browsing; null shows the saved one. */
  preview: string | null
  /** The pane `/theme` was typed in, which gets the keyboard back when the picker closes. */
  pickerFrom: string | null

  load: () => Promise<void>
  refreshAgents: () => Promise<void>
  /** A new pane in `cwd` running `agent`, on a past conversation of it when `resume` names one. */
  add: (cwd: string, agent: TerminalAgentId, resume?: string, prompt?: string) => TerminalPaneSpec
  close: (cwd: string, paneId: string) => void
  rename: (cwd: string, paneId: string, name: string) => void
  /** What runs in a pane changed under it — its logo and label follow. */
  setAgent: (paneId: string, agent: TerminalAgentId, program?: string) => void
  toggleMaximized: (paneId: string) => void
  /** Puts a pane away under the grid (it keeps running), or brings it back. */
  setMinimized: (cwd: string, paneId: string, minimized: boolean) => void
  /**
   * A session was archived: its shells end, but its panes stay in the layout,
   * each marked to reopen the conversation it was in (`conversations`, by pane
   * id), so restoring the session brings them back as they were.
   */
  park: (cwd: string, conversations: Record<string, string | null>) => void
  /** Two panes trade places in a folder's grid. */
  swap: (cwd: string, a: string, b: string) => void
  setDragging: (paneId: string | null) => void
  openPicker: (fromPane?: string) => void
  /** Closes the picker; what it was previewing goes back to the saved theme. */
  closePicker: () => void
  setPreview: (themeId: string | null) => void
  /** Saves a theme (and whether scenes are drawn) for every pane. */
  saveLook: (look: { theme?: string; scenes?: boolean; blur?: boolean; blurAmount?: number }) => void
  /** The tab shown in each folder (the strip over the grid); a folder not here shows its first. */
  tabs: Record<string, string>
  /** Tabs made with "+" that have no terminals yet: gone once left empty. */
  newTabs: Record<string, string[]>
  /** Panes another pane's agent just typed into or opened, and which pane that was: marked for a moment. */
  touched: Record<string, { by: string; what: 'typed' | 'opened'; at: number }>
  setTab: (cwd: string, tab: string) => void
  newTab: (cwd: string) => string
  renameTab: (cwd: string, from: string, to: string) => void
  /** Closes every terminal in the tab, and the tab. */
  closeTab: (cwd: string, tab: string) => void
}

/** A folder's tabs: the ones its terminals are in, then the new ones still empty. */
export function folderTabs(panes: readonly TerminalPaneSpec[], made: readonly string[] = []): string[] {
  const tabs = tabsOf(panes)
  for (const tab of made) if (!tabs.includes(tab)) tabs.push(tab)
  return tabs
}

/** The tab a folder shows: the one picked, while it still exists, else its first. */
export function shownTab(state: Pick<TerminalsState, 'layout' | 'tabs' | 'newTabs'>, cwd: string): string {
  const tabs = folderTabs(state.layout[cwd] ?? [], state.newTabs[cwd])
  const picked = state.tabs[cwd]
  return picked && tabs.includes(picked) ? picked : tabs[0]
}

const TABS_KEY = 'eaon.ade.tabs'
function savedTabs(): Record<string, string> {
  try {
    const value = JSON.parse(localStorage.getItem(TABS_KEY) ?? '{}') as unknown
    return value && typeof value === 'object' ? (value as Record<string, string>) : {}
  } catch {
    return {}
  }
}
function saveTabs(tabs: Record<string, string>): void {
  try {
    localStorage.setItem(TABS_KEY, JSON.stringify(tabs))
  } catch {
    /* the tab shown is remembered where storage allows */
  }
}

const uid = (): string => `pane-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`
let saveTimer: ReturnType<typeof setTimeout> | null = null
let loading: Promise<void> | null = null
let listening = false

const errorText = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

function withoutPrompt(pane: TerminalPaneSpec): TerminalPaneSpec {
  const { prompt: _prompt, ...rest } = pane
  return rest
}

function persist(layout: TerminalLayout): void {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => void window.api.terminals.saveLayout(layout), 300)
}

export const useTerminals = create<TerminalsState>((set, get) => ({
  loaded: false,
  loadError: null,
  layout: {},
  programs: {},
  agents: [],
  maximized: null,
  dragging: null,
  pickerOpen: false,
  preview: null,
  pickerFrom: null,
  tabs: savedTabs(),
  newTabs: {},
  touched: {},

  load() {
    if (get().loaded) return Promise.resolve()
    // Callers wait for the load already on its way rather than adding a pane
    // to a layout that isn't there yet. A failed one is forgotten, so opening
    // the ADE again tries again.
    loading ??= loadLayout().finally(() => {
      loading = null
    })
    return loading
  },

  async refreshAgents() {
    const agents = await window.api.terminals.agents()
    // Asked on every focus: the same list again shouldn't re-render everything that shows it.
    if (JSON.stringify(agents) !== JSON.stringify(get().agents)) set({ agents })
  },

  add(cwd, agent, resume, prompt) {
    const panes = get().layout[cwd] ?? []
    // The first name no pane in this folder is using, so "Sarah" means one pane.
    const taken = new Set(panes.map((p) => p.name))
    const name = PANE_NAMES.find((n) => !taken.has(n)) ?? `Terminal ${panes.length + 1}`
    // Into the tab on screen.
    const tab = shownTab(get(), cwd)
    const pane: TerminalPaneSpec = { id: uid(), name, agent, ...(tab !== FIRST_TAB ? { tab } : {}), ...(resume ? { resume } : {}), ...(prompt ? { prompt } : {}) }
    const layout = { ...get().layout, [cwd]: [...panes, pane] }
    set({ layout, maximized: null })
    persist(layout)
    return pane
  },

  setTab(cwd, tab) {
    const tabs = { ...get().tabs, [cwd]: tab }
    // A new tab left without a terminal goes.
    const newTabs = { ...get().newTabs, [cwd]: (get().newTabs[cwd] ?? []).filter((t) => t === tab) }
    set({ tabs, newTabs, maximized: null })
    saveTabs(tabs)
  },

  newTab(cwd) {
    const tab = nextTabName(folderTabs(get().layout[cwd] ?? [], get().newTabs[cwd]))
    set((s) => ({ newTabs: { ...s.newTabs, [cwd]: [...(s.newTabs[cwd] ?? []), tab] } }))
    get().setTab(cwd, tab)
    return tab
  },

  renameTab(cwd, from, to) {
    const name = to.trim().slice(0, 40)
    const tabs = folderTabs(get().layout[cwd] ?? [], get().newTabs[cwd])
    if (!name || name === from || tabs.includes(name)) return
    // The first tab is whichever panes have no tab of their own; renamed, they all get one.
    const panes = (get().layout[cwd] ?? []).map((p) => (paneTab(p) === from ? { ...p, tab: name } : p))
    const layout = { ...get().layout, [cwd]: panes }
    set((s) => ({ layout, newTabs: { ...s.newTabs, [cwd]: (s.newTabs[cwd] ?? []).map((t) => (t === from ? name : t)) } }))
    persist(layout)
    if (get().tabs[cwd] === from || (get().tabs[cwd] === undefined && from === FIRST_TAB)) get().setTab(cwd, name)
  },

  closeTab(cwd, tab) {
    const panes = get().layout[cwd] ?? []
    for (const pane of panes) if (paneTab(pane) === tab) terminals.dispose(pane.id)
    const layout = { ...get().layout, [cwd]: panes.filter((p) => paneTab(p) !== tab) }
    set((s) => ({ layout, newTabs: { ...s.newTabs, [cwd]: (s.newTabs[cwd] ?? []).filter((t) => t !== tab) } }))
    persist(layout)
    if (get().tabs[cwd] === tab) get().setTab(cwd, shownTab(get(), cwd))
  },

  close(cwd, paneId) {
    terminals.dispose(paneId)
    const layout = { ...get().layout, [cwd]: (get().layout[cwd] ?? []).filter((p) => p.id !== paneId) }
    const programs = { ...get().programs }
    delete programs[paneId]
    set((s) => ({ layout, programs, maximized: s.maximized === paneId ? null : s.maximized }))
    persist(layout)
  },

  rename(cwd, paneId, name) {
    const layout = { ...get().layout, [cwd]: (get().layout[cwd] ?? []).map((p) => (p.id === paneId ? { ...p, name } : p)) }
    set({ layout })
    persist(layout)
  },

  setAgent(paneId, agent, program) {
    if ((get().programs[paneId] ?? undefined) !== program) {
      const programs = { ...get().programs }
      if (program) programs[paneId] = program
      else delete programs[paneId]
      set({ programs })
    }
    const layout = get().layout
    for (const [cwd, panes] of Object.entries(layout)) {
      const pane = panes.find((p) => p.id === paneId)
      if (!pane) continue
      if (pane.agent === agent) return
      const next = { ...layout, [cwd]: panes.map((p) => (p.id === paneId ? { ...p, agent } : p)) }
      set({ layout: next })
      persist(next)
      return
    }
  },

  toggleMaximized(paneId) {
    set((s) => ({ maximized: s.maximized === paneId ? null : paneId }))
  },

  setMinimized(cwd, paneId, minimized) {
    const panes = get().layout[cwd] ?? []
    const next = withMinimized(panes, paneId, minimized)
    if (next === panes) return
    const layout = { ...get().layout, [cwd]: next }
    // A terminal filling the view that is put away leaves the grid to the rest.
    set((s) => ({ layout, maximized: minimized && s.maximized === paneId ? null : s.maximized }))
    persist(layout)
  },

  park(cwd, conversations) {
    const panes = get().layout[cwd] ?? []
    if (panes.length === 0) return
    for (const pane of panes) terminals.dispose(pane.id)
    // A task given on the command line was given; the conversation it began is the one to come back to.
    const kept = panes.map((pane) => {
      const resume = conversations[pane.id] ?? pane.resume
      return resume ? { ...withoutPrompt(pane), resume } : withoutPrompt(pane)
    })
    const programs = { ...get().programs }
    for (const pane of panes) delete programs[pane.id]
    const layout = { ...get().layout, [cwd]: kept }
    set((s) => ({ layout, programs, maximized: panes.some((p) => p.id === s.maximized) ? null : s.maximized }))
    persist(layout)
  },

  swap(cwd, a, b) {
    const panes = get().layout[cwd] ?? []
    const next = swapped(panes, a, b)
    if (next === panes) return
    const layout = { ...get().layout, [cwd]: next }
    set({ layout })
    persist(layout)
  },

  setDragging(paneId) {
    set({ dragging: paneId })
  },

  openPicker(fromPane) {
    set({ pickerOpen: true, preview: null, pickerFrom: fromPane ?? null })
  },

  closePicker() {
    const from = get().pickerFrom
    set({ pickerOpen: false, preview: null, pickerFrom: null })
    useApp.getState().setAppearancePreview(null)
    if (from) requestAnimationFrame(() => terminals.focus(from))
  },

  setPreview(themeId) {
    set({ preview: themeId })
    // The app follows along (appLook.ts): its colours, not the scene.
    const settings = useApp.getState().settings
    useApp.getState().setAppearancePreview(themeId && settings ? previewFor(findTheme(themeId), settings) : null)
  },

  saveLook(look) {
    const app = useApp.getState()
    const settings = app.settings
    if (!settings) return
    if (look.theme !== undefined) {
      // A theme restyles the app too; `eaon` gives it back its own look.
      const theme = findTheme(look.theme)
      void app.patchSettings(settingsFor(theme, settings)).then(() => {
        app.setAppearancePreview(null)
        // Glass needs a wallpaper to show: picking it turns see-through on,
        // with the desktop's picture where the OS says what it is, else the
        // user's own if they chose one.
        const see = useApp.getState().settings?.appearance.seeThrough
        const usable = window.api.platform === 'darwin' || window.api.platform === 'win32' || Boolean(see?.custom)
        if (theme.glass && see && !see.enabled && usable) void app.patchSettings({ appearance: { seeThrough: { ...see, enabled: true } } })
      })
    }
    const { scenes, blur, blurAmount } = look
    if (scenes !== undefined || blur !== undefined || blurAmount !== undefined) {
      const ade = useApp.getState().settings!.ade
      void app.patchSettings({
        ade: { ...ade, ...(scenes !== undefined ? { scenes } : {}), ...(blur !== undefined ? { blur } : {}), ...(blurAmount !== undefined ? { blurAmount } : {}) }
      })
    }
  }
}))

/**
 * "New terminal" from the sidebar (or ⌘N-style entry points): a shell in the
 * ADE's folder — asking for a folder first when none is open — shown in view.
 */
export async function openNewTerminal(agent: TerminalAgentId = 'shell'): Promise<void> {
  const code = useCode.getState()
  await code.init()
  if (!useCode.getState().cwd) await code.chooseFolder()
  const cwd = useCode.getState().cwd
  if (!cwd) return
  await useTerminals.getState().load()
  // A pane added to a layout that didn't load would be saved over the real one.
  if (useTerminals.getState().loaded) useTerminals.getState().add(cwd, agent)
  if (useApp.getState().view !== 'chat') useApp.getState().setView('chat')
}

async function loadLayout(): Promise<void> {
  const { setState: set, getState: get } = useTerminals
  try {
    // Main reads what each pane is running off the process table: quit Codex
    // and type `opencode`, and the pane stops calling itself Codex. Bound once,
    // whatever happens to the rest of the load.
    if (!listening) {
      listening = true
      window.api.terminals.onAgent(({ paneId, agent, program }) => get().setAgent(paneId, agent, program))
      // A pane started from Eaon Remote: main saved the layout; take it, so it shows and isn't saved over.
      window.api.terminals.onLayoutChanged((layout) => set({ layout }))
      // An agent in a pane opened or closed one (main/features/terminals/agentTools.ts): into this
      // window's layout, which is saved again, so a save of the window's on its way doesn't drop it.
      window.api.terminals.onPaneAdded(({ cwd, pane }) => {
        const panes = get().layout[cwd] ?? []
        if (panes.some((p) => p.id === pane.id)) return
        const layout = { ...get().layout, [cwd]: [...panes, pane] }
        set({ layout })
        persist(layout)
      })
      window.api.terminals.onPaneRemoved(({ cwd, paneId }) => {
        terminals.dispose(paneId)
        const layout = { ...get().layout, [cwd]: (get().layout[cwd] ?? []).filter((p) => p.id !== paneId) }
        set((s) => ({ layout, maximized: s.maximized === paneId ? null : s.maximized }))
        persist(layout)
      })
      window.api.terminals.onTouched(({ paneId, by, what }) => {
        const at = Date.now()
        set((s) => ({ touched: { ...s.touched, [paneId]: { by, what, at } } }))
        setTimeout(() => {
          if (get().touched[paneId]?.at !== at) return
          const touched = { ...get().touched }
          delete touched[paneId]
          set({ touched })
        }, 4000)
      })
      // A pane focused from elsewhere (the sidebar, a notification) in a tab not
      // on screen, or put away under the grid: that tab, and the pane back in it.
      terminals.setRevealer((paneId) => {
        for (const [cwd, panes] of Object.entries(get().layout)) {
          const pane = panes.find((p) => p.id === paneId)
          if (!pane) continue
          const otherTab = shownTab(get(), cwd) !== paneTab(pane)
          if (!otherTab && !pane.minimized) return false
          if (pane.minimized) get().setMinimized(cwd, paneId, false)
          if (otherTab) get().setTab(cwd, paneTab(pane))
          return true
        }
        return false
      })
      // A shell running a full-screen program keeps a typed `/theme` (registry.ts).
      terminals.setAgentLookup((paneId) => {
        for (const panes of Object.values(get().layout)) {
          const pane = panes.find((p) => p.id === paneId)
          if (pane) return pane.agent
        }
        return undefined
      })
      // `/theme` typed in any pane.
      terminals.onCommand((_command, paneId) => get().openPicker(paneId))
      // An agent that worked for a while went quiet while you were elsewhere.
      terminals.onFinish((paneId, task) => notifyFinished(paneId, task))
      // A task is typed once. Left in the saved layout, a pane brought back
      // after a crash (where nothing recorded what it was running) typed it again.
      terminals.onPromptSent((paneId) => {
        const layout = get().layout
        for (const [cwd, panes] of Object.entries(layout)) {
          if (!panes.some((p) => p.id === paneId && p.prompt)) continue
          const next = { ...layout, [cwd]: panes.map((p) => (p.id === paneId ? withoutPrompt(p) : p)) }
          set({ layout: next })
          persist(next)
          return
        }
      })
      // A CLI installed while Eaon was open (from a terminal, the browser) stops
      // saying "Not installed" once you come back to the window.
      window.addEventListener('focus', () => void get().refreshAgents().catch(() => undefined))
      // Each agent's command carries the flags for what Settings → Agent
      // providers lets it do without asking: a change there reaches the next
      // terminal opened, not only the next one after the window is refocused.
      const permissionsOf = (settings: Settings | null): string => JSON.stringify([settings?.agentProviders?.permissions, settings?.agentProviders?.agentPermissions])
      let permissions = permissionsOf(useApp.getState().settings)
      useApp.subscribe((state) => {
        const next = permissionsOf(state.settings)
        if (next === permissions) return
        permissions = next
        void get().refreshAgents().catch(() => undefined)
      })
    }
    const [layout, agents, running] = await Promise.all([
      window.api.terminals.layout(),
      window.api.terminals.agents(),
      window.api.terminals.running().catch(() => ({}) as Record<string, TerminalRunning>)
    ])
    set({ layout: layout ?? {}, agents, loaded: true, loadError: null })
    for (const [paneId, { agent, program }] of Object.entries(running)) get().setAgent(paneId, agent, program)
  } catch (error) {
    reportError({ message: errorText(error), stack: error instanceof Error ? error.stack : undefined, source: 'terminals' })
    set({ loadError: errorText(error) })
  }
}

/**
 * A system notification when a pane's agent finishes (or stops to ask you
 * something) while Eaon isn't the app in front, under Settings →
 * Notifications' "task complete". Clicking it brings back the window, the
 * pane's session and the pane.
 */
function notifyFinished(paneId: string, task: string | null): void {
  const settings = useApp.getState().settings
  if (!settings?.notifications.taskComplete || document.hasFocus() || typeof Notification === 'undefined') return
  const { layout, agents } = useTerminals.getState()
  const found = Object.entries(layout)
    .map(([cwd, panes]) => ({ cwd, pane: panes.find((p) => p.id === paneId) }))
    .find((x) => x.pane)
  if (!found?.pane) return
  const { cwd, pane } = found
  const label = agents.find((a) => a.id === pane.agent)?.label ?? 'Terminal'
  const folder = folderName(cwd)
  const notification = new Notification(`${label} is done · ${pane.name}`, { body: task ? `${task} — ${folder}` : `Waiting for you in ${folder}` })
  notification.onclick = () => {
    void window.api.app.focusWindow()
    const app = useApp.getState()
    const ade = app.workspaces.find((w) => w.kind === 'code')
    if (ade && ade.id !== app.settings?.activeWorkspaceId) app.setWorkspace(ade.id)
    if (app.view !== 'chat') app.setView('chat')
    // Imported here: the sessions store imports this one.
    void import('../sessionsStore').then(async ({ useAdeSessions }) => {
      const session = useAdeSessions.getState().sessions.find((s) => s.cwd === cwd)
      if (session && useCode.getState().cwd !== cwd) await useAdeSessions.getState().open(session)
      requestAnimationFrame(() => terminals.focus(paneId))
    })
  }
}

/** Switches to the ADE and opens `agent` in a new pane — e.g. Claude Code, from the Anthropic provider's page. */
export async function openInAde(agent: TerminalAgentId): Promise<void> {
  const app = useApp.getState()
  const ade = app.workspaces.find((w) => w.kind === 'code')
  if (ade && ade.id !== app.settings?.activeWorkspaceId) app.setWorkspace(ade.id)
  await openNewTerminal(agent)
  if (useApp.getState().view !== 'chat') useApp.getState().setView('chat')
}
