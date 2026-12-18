import { memo, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type JSX } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { ArrowLeft, ArrowRight, ArrowRightLeft, ChevronDown, Columns2, Eraser, LockOpen, Maximize2, Minimize2, Minus, PanelTop, PencilLine, Plus, RotateCcw, Search, SquareTerminal, X } from '../../icons'
import claudeCodeLogo from '../../../assets/providers/claude.webp'
import codexLogo from '../../../assets/providers/codex.svg'
import antigravityLogo from '../../../assets/providers/antigravity.svg'
import openCodeLogo from '../../../assets/providers/opencode.svg'
import eaonLogo from '../../../assets/providers/eaon.png'
import cursorLogo from '../../../assets/providers/cursor.svg'
import geminiCliLogo from '../../../assets/providers/geminicli.svg'
import grokLogo from '../../../assets/providers/grok.svg'
import warpLogo from '../../../assets/providers/warp.svg'
import qwenLogo from '../../../assets/providers/qwen.svg'
import copilotLogo from '../../../assets/providers/githubcopilot.svg'
import ampLogo from '../../../assets/providers/amp.svg'
import droidLogo from '../../../assets/providers/droid.svg'
import kimiLogo from '../../../assets/providers/kimi.svg'
import clineLogo from '../../../assets/providers/cline.svg'
import gooseLogo from '../../../assets/providers/goose.svg'
import kiloLogo from '../../../assets/providers/kilocode.svg'
import junieLogo from '../../../assets/providers/junie.svg'
import kiroLogo from '../../../assets/providers/kiro.svg'
import openHandsLogo from '../../../assets/providers/openhands.svg'
import codeBuddyLogo from '../../../assets/providers/codebuddy.svg'
import qoderLogo from '../../../assets/providers/qoder.svg'
import traeLogo from '../../../assets/providers/trae.svg'
import mistralLogo from '../../../assets/providers/mistral.svg'
import hermesLogo from '../../../assets/providers/hermes.svg'
import openClawLogo from '../../../assets/providers/openclaw.svg'
import ollamaLogo from '../../../assets/providers/ollama.svg'
import piLogo from '../../../assets/apps/pi.svg'
import { useApp } from '../../../state/store'
import { HandoffDialog } from './HandoffDialog'
import { ContextMenu } from '../../Sidebar'
import { folderName } from '../CodeHeader'
import { useCode } from '../codeStore'
import { useAdeSessions } from '../sessionsStore'
import { ageLabel, sessionTitle, type AdeConversation, type AdeSession } from '@shared/adeSessions'
import { terminals, type PaneStatus } from './registry'
import { folderTabs, shownTab, useTerminals } from './terminalStore'
import { workerOfRef } from '@shared/workerSessions'
import { useWorkers } from '../../workers/workersStore'
import { FIRST_TAB, minimizedPanes, openPanes, paneTab, type TerminalAgent, type TerminalAgentId, type TerminalPaneSpec } from '@shared/terminals'
import { ThemePicker } from './ThemePicker'
import { closeTerminals } from './CloseTerminal'
import { TerminalFind } from './TerminalFind'
import { TerminalTransit } from './TerminalTransit'
import { adePathLinks } from './pathLinks'
import { AdeDictation } from './AdeDictation'
import { shellQuote } from './input'
import { isRemote } from '@shared/adeRemote'
import { findTheme } from './themes'
import {
  DIVIDER_PX,
  MIN_COLUMN_PX,
  MIN_ROW_PX,
  columnDividers,
  dividerValue,
  equalSizes,
  loadSizes,
  placement,
  resizeTracks,
  rowDividers,
  saveSizes,
  shapeFor,
  template,
  type Sizes
} from './gridLayout'

/**
 * The ADE's terminal view: a grid of real terminals in the project folder,
 * each a shell or a CLI agent — Eaon Code, Claude Code, Codex, Antigravity — side by
 * side, like Eaon ADE. Panes keep running when the view is switched away.
 */
export function TerminalWorkspace(): JSX.Element {
  const cwd = useCode((s) => s.cwd)
  const { loaded, loadError, panes, agents, maximized, load, add, refreshAgents } = useTerminals(
    useShallow((s) => ({
      loaded: s.loaded,
      loadError: s.loadError,
      panes: cwd ? (s.layout[cwd] ?? EMPTY) : EMPTY,
      agents: s.agents,
      maximized: s.maximized,
      load: s.load,
      add: s.add,
      refreshAgents: s.refreshAgents
    }))
  )
  const appearance = useApp((s) => s.settings?.appearance)
  const session = useAdeSessions((s) => (cwd ? (s.sessions.find((x) => x.cwd === cwd) ?? null) : null))
  const look = useApp(useShallow((s) => ({ theme: s.settings?.ade?.theme ?? 'eaon', scenes: s.settings?.ade?.scenes ?? true })))
  const { theme, themed } = useAdeTheme()
  const agentRow = useApp((s) => s.settings?.ade.agentRow ?? false)
  // The folder's tabs (the strip over the grid): the grid shows the one picked.
  const tab = useTerminals((s) => (cwd ? shownTab(s, cwd) : FIRST_TAB))
  const tabPanes = useMemo(() => panes.filter((p) => paneTab(p) === tab), [panes, tab])
  // The grid has the tab's terminals that aren't minimized; those are chips under it.
  const open = useMemo(() => openPanes(tabPanes), [tabPanes])
  const tucked = useMemo(() => minimizedPanes(tabPanes), [tabPanes])
  const squared = useApp((s) => (s.settings?.ade?.look ?? 'rounded') === 'squared')

  useEffect(() => {
    void load()
  }, [load])

  // A path in a pane's output (src/app.ts:42) is a link to the file while the ADE is on screen.
  useEffect(() => {
    terminals.setPathLinks(adePathLinks)
    return () => terminals.setPathLinks(null)
  }, [])

  // The row of agents shows the CLIs installed: asked again whenever a tab
  // empties, so one installed since the list was read can be started.
  const empty = Boolean(cwd && loaded && tabPanes.length === 0)
  useEffect(() => {
    if (empty) void refreshAgents().catch(() => undefined)
  }, [empty, cwd, refreshAgents])

  // The terminals are painted in the ADE's theme, which by default is the
  // app's own: re-tone them when either changes.
  useEffect(() => {
    const id = requestAnimationFrame(() => terminals.setLook({ theme, scenes: look.scenes }))
    return () => cancelAnimationFrame(id)
  }, [appearance, theme, look.scenes])

  if (cwd && !loaded && loadError) {
    // Loading the saved layout failed; an empty workspace here gave no way to retry.
    return (
      <div className="term-workspace term-empty" role="alert">
        <SquareTerminal size={44} strokeWidth={1.3} className="home__icon" />
        <h1 className="home__title">Couldn't open your terminals</h1>
        <p className="term-empty__text">Eaon couldn't read the terminal layout for this folder. {loadError}</p>
        <button type="button" className="btn btn--primary" onClick={() => void load()}>
          Try again
        </button>
      </div>
    )
  }
  if (!cwd || !loaded) return <div className="term-workspace" />

  if (tabPanes.length === 0) {
    return (
      <div className="term-workspace term-workspace--empty" data-look={squared ? 'squared' : undefined}>
        <div className="term-empty">
        <ThemePicker />
        <SquareTerminal size={44} strokeWidth={1.3} className="home__icon" />
        <h1 className="home__title">{session ? sessionTitle(session) : `Terminals in ${folderName(cwd)}`}</h1>
        <p className="term-empty__text">
          {session?.worktree && session.branch
            ? `On ${session.branch}, in a folder of its own. ${agentRow ? 'Pick an agent above' : 'Open one with New terminal'} to start it here; agents keep running when you switch to another session.`
            : `${agentRow ? 'Pick an agent above' : 'Open one with New terminal'} to start it in this folder. Each runs in its own terminal, side by side, and keeps running when you switch to another session.`}
        </p>
        {session && <PastConversations session={session} />}
        </div>
      </div>
    )
  }

  const shown = maximized && open.some((p) => p.id === maximized) ? open.filter((p) => p.id === maximized) : open

  return (
    <div className="term-workspace" data-look={squared ? 'squared' : undefined} data-themed={theme.colors ? '' : undefined} data-glass={theme.glass || undefined} style={themed}>
      <ThemePicker />
      {shown.length > 0 ? (
        <TerminalGrid cwd={cwd} sizesFor={tab === FIRST_TAB ? cwd : `${cwd}#${tab}`} panes={shown} agents={agents} maximized={maximized} />
      ) : (
        <div className="term-grid term-grid--tucked">
          <p className="term-grid__tucked">
            {tucked.length === 1 ? 'Its terminal is minimized and still running.' : `All ${tucked.length} terminals are minimized and still running.`} Pick one below to bring it back.
          </p>
        </div>
      )}
      {tucked.length > 0 && <MinimizedTerminals cwd={cwd} panes={tucked} agents={agents} />}
      <AdeDictation />
    </div>
  )
}

/**
 * The tab's minimized terminals, as chips under the grid: what runs in each,
 * its name, and its dot (green and pulsing while it works). A chip brings
 * its terminal back into the grid; right-click to close it instead. One an
 * agent just typed into lights up, as its pane would.
 */
function MinimizedTerminals({ cwd, panes, agents }: { cwd: string; panes: TerminalPaneSpec[]; agents: TerminalAgent[] }): JSX.Element {
  const { setMinimized, programs, touched } = useTerminals(useShallow((s) => ({ setMinimized: s.setMinimized, programs: s.programs, touched: s.touched })))
  // Re-rendered when a terminal starts or stops working.
  useSyncExternalStore(terminals.subscribe, terminals.getVersion)
  const [menu, setMenu] = useState<{ pane: TerminalPaneSpec; x: number; y: number } | null>(null)
  const restore = (paneId: string): void => {
    setMinimized(cwd, paneId, false)
    // Back in the grid a frame on, and drawn the frame after: then it takes the keyboard.
    requestAnimationFrame(() => requestAnimationFrame(() => terminals.focus(paneId)))
  }
  return (
    <div className="term-dock" role="toolbar" aria-label="Minimized terminals">
      {panes.map((pane) => {
        const { status, task } = terminals.infoOf(pane.id)
        const program = pane.agent === 'shell' ? programs[pane.id] : undefined
        const label = program ?? agents.find((a) => a.id === pane.agent)?.label ?? 'Terminal'
        return (
          <button
            key={pane.id}
            type="button"
            className="term-dock__chip"
            data-status={status}
            data-touched={touched[pane.id] ? touched[pane.id].what : undefined}
            aria-label={`${pane.name}, ${label}: ${STATUS_LABEL[status]}. Bring it back`}
            title={`${label} · ${pane.name} · ${STATUS_LABEL[status]}${task ? ` · ${task}` : ''}\nClick to bring it back`}
            onClick={() => restore(pane.id)}
            onContextMenu={(e) => {
              e.preventDefault()
              setMenu({ pane, x: e.clientX, y: e.clientY })
            }}
          >
            <AgentMark agent={pane.agent} program={program} size={13} />
            <span className="term-dock__name">{pane.name}</span>
            <span className="term-pane__dot motion" aria-hidden="true" />
          </button>
        )
      })}
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          items={[
            { icon: <PanelTop size={15} strokeWidth={1.9} />, label: 'Bring back', action: () => restore(menu.pane.id) },
            { icon: <X size={15} strokeWidth={1.9} />, label: 'Close', danger: true, action: () => void closeTerminals(cwd, [menu.pane.id]) }
          ]}
        />
      )}
    </div>
  )
}

const EMPTY: TerminalPaneSpec[] = []

/**
 * The ADE's terminal theme (the picker's preview while one is open) and, for
 * a theme with colours of its own, its background and text as --term-bg and
 * --term-fg: set on the whole ADE under the top bar (CodeView), so the row of
 * agents and the lines between terminals are the terminals' colour too.
 */
export function useAdeTheme(): { theme: ReturnType<typeof findTheme>; themed: CSSProperties | undefined } {
  const id = useApp((s) => s.settings?.ade?.theme ?? 'eaon')
  const preview = useTerminals((s) => s.preview)
  const theme = findTheme(preview ?? id)
  const themed = theme.colors ? { ['--term-bg' as string]: theme.colors.background, ['--term-fg' as string]: theme.colors.foreground } : undefined
  return { theme, themed }
}

/** A pane's name, wherever in the layout it is; a worker's, when one opened or typed into the pane (main/features/workers/sessions.ts). */
function paneName(layout: Record<string, TerminalPaneSpec[]>, paneId: string): string | null {
  const worker = workerOfRef(paneId)
  if (worker) return useWorkers.getState().workers.find((w) => w.id === worker)?.name ?? 'a worker'
  for (const panes of Object.values(layout)) {
    const found = panes.find((p) => p.id === paneId)
    if (found) return found.name
  }
  return null
}
const NO_CONVERSATIONS: AdeConversation[] = []
/** How many past conversations an empty session lists; the sidebar has them all. */
const PAST_LISTED = 5

/**
 * A session with no terminals open can reopen one of its folder's past Claude
 * Code and Codex conversations (ones started in a terminal; not headless runs
 * or other apps'). Folded away until asked for: opening a folder used to
 * list every conversation ever had there.
 */
function PastConversations({ session }: { session: AdeSession }): JSX.Element | null {
  const { conversations, loadConversations, reopen } = useAdeSessions(
    useShallow((s) => ({ conversations: s.conversations[session.cwd] ?? NO_CONVERSATIONS, loadConversations: s.loadConversations, reopen: s.reopen }))
  )
  const [now] = useState(() => Date.now())
  const [shown, setShown] = useState(false)
  useEffect(() => {
    void loadConversations(session.cwd)
  }, [session.cwd, loadConversations])
  if (conversations.length === 0) return null
  if (!shown) {
    return (
      <button type="button" className="term-past__open" onClick={() => setShown(true)}>
        Reopen a past conversation…
      </button>
    )
  }
  const listed = conversations.slice(0, PAST_LISTED)
  return (
    <section className="term-past" aria-label="Past conversations in this folder">
      <h2 className="term-past__heading">Reopen a past conversation</h2>
      <div className="term-past__list">
        {listed.map((c) => (
          <button key={`${c.agent}:${c.id}`} type="button" className="term-past__item" title={c.title} onClick={() => reopen(session, c)}>
            <AgentMark agent={c.agent} size={16} />
            <span className="term-past__title">{c.title}</span>
            <span className="term-past__age">{ageLabel(c.touched, now)}</span>
          </button>
        ))}
      </div>
      {conversations.length > PAST_LISTED && <p className="term-past__more">The newest {PAST_LISTED} of {conversations.length}</p>}
    </section>
  )
}

type Axis = 'cols' | 'rows'

/**
 * The terminals on a grid whose columns and rows the user can resize, by
 * dragging the dividers between them (or with the arrow keys on a focused
 * divider; a double-click evens them out). Sizes are remembered per folder
 * and grid shape. A terminal is moved by dragging its title bar onto another,
 * which trades their places.
 */
function TerminalGrid({
  cwd,
  sizesFor,
  panes,
  agents,
  maximized
}: {
  cwd: string
  /** Whose sizes these are: the folder's first tab, or `folder#tab`. */
  sizesFor: string
  panes: TerminalPaneSpec[]
  agents: TerminalAgent[]
  maximized: string | null
}): JSX.Element {
  const grid = useRef<HTMLDivElement>(null)
  const shape = shapeFor(panes.length)
  const key = `${sizesFor}|${shape.cols}x${shape.rows}${shape.main ? 'm' : ''}`
  const [state, setState] = useState<{ key: string; sizes: Sizes }>(() => ({ key, sizes: loadSizes(sizesFor, shape) }))
  // A different folder, tab or grid shape has sizes of its own.
  const sizes = state.key === key ? state.sizes : loadSizes(sizesFor, shape)

  const set = (next: Sizes, save: boolean): void => {
    setState({ key, sizes: next })
    if (save) saveSizes(sizesFor, shape, next)
  }

  // A terminal being dragged puts "Swap with …" over the others until its drag
  // ends. The pane hears that end itself (onDragEnd), but not when it was
  // re-rendered away mid-drag or the drop landed elsewhere, and then the
  // overlays stayed over every terminal, taking every click and drag after.
  // So any end of a drag, anywhere, clears it (after the drop has been taken).
  const dragging = useTerminals((s) => s.dragging)
  useEffect(() => {
    if (dragging === null) return
    const done = (): void => useTerminals.getState().setDragging(null)
    window.addEventListener('dragend', done)
    window.addEventListener('drop', done)
    window.addEventListener('pointerdown', done)
    return () => {
      window.removeEventListener('dragend', done)
      window.removeEventListener('drop', done)
      window.removeEventListener('pointerdown', done)
    }
  }, [dragging])

  const resize = (axis: Axis, k: number, deltaPx: number, base: Sizes, save: boolean): void => {
    const el = grid.current
    if (!el) return
    const n = base[axis].length
    const room = (axis === 'cols' ? el.clientWidth : el.clientHeight) - (n - 1) * DIVIDER_PX
    set({ ...base, [axis]: resizeTracks(base[axis], k, deltaPx, room, axis === 'cols' ? MIN_COLUMN_PX : MIN_ROW_PX) }, save)
  }

  return (
    <div ref={grid} className="term-grid" style={{ gridTemplateColumns: template(sizes.cols), gridTemplateRows: template(sizes.rows) }}>
      {panes.map((pane, index) => {
        const place = placement(index, panes.length, shape)
        return (
          <TerminalPane
            key={pane.id}
            pane={pane}
            cwd={cwd}
            agent={agents.find((a) => a.id === pane.agent)}
            maximized={maximized === pane.id}
            gridColumn={place.gridColumn}
            gridRow={place.gridRow}
            prev={panes[index - 1]?.id ?? null}
            next={panes[index + 1]?.id ?? null}
            movable={panes.length > 1}
          />
        )
      })}
      {columnDividers(panes.length, shape).map((d) => (
        <Divider key={`c${d.index}`} axis="cols" index={d.index} gridColumn={d.gridColumn} gridRow={d.gridRow} sizes={sizes} onResize={resize} onReset={() => set(equalSizes(shape), true)} />
      ))}
      {rowDividers(shape).map((d) => (
        <Divider key={`r${d.index}`} axis="rows" index={d.index} gridColumn={d.gridColumn} gridRow={d.gridRow} sizes={sizes} onResize={resize} onReset={() => set(equalSizes(shape), true)} />
      ))}
    </div>
  )
}

/** The grab line between two columns or two rows of terminals. */
function Divider({
  axis,
  index,
  gridColumn,
  gridRow,
  sizes,
  onResize,
  onReset
}: {
  axis: Axis
  index: number
  gridColumn: string
  gridRow: string
  sizes: Sizes
  onResize: (axis: Axis, k: number, deltaPx: number, base: Sizes, save: boolean) => void
  onReset: () => void
}): JSX.Element {
  const start = useRef<{ at: number; base: Sizes } | null>(null)
  const [active, setActive] = useState(false)
  const pos = (e: React.PointerEvent): number => (axis === 'cols' ? e.clientX : e.clientY)
  const end = (): void => {
    start.current = null
    setActive(false)
    delete document.body.dataset.termResizing
  }
  const label = axis === 'cols' ? `Resize columns ${index + 1} and ${index + 2}` : `Resize rows ${index + 1} and ${index + 2}`
  return (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation={axis === 'cols' ? 'vertical' : 'horizontal'}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={dividerValue(sizes[axis], index)}
      className="term-divider"
      data-axis={axis}
      data-active={active || undefined}
      title="Drag to resize · double-click to make them even"
      style={{ gridColumn, gridRow }}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        start.current = { at: pos(e), base: sizes }
        setActive(true)
        // The terminals under the pointer would otherwise take the drag as a text selection.
        document.body.dataset.termResizing = axis
      }}
      onPointerMove={(e) => {
        const s = start.current
        if (s) onResize(axis, index, pos(e) - s.at, s.base, false)
      }}
      onPointerUp={(e) => {
        const s = start.current
        if (s) onResize(axis, index, pos(e) - s.at, s.base, true)
        end()
      }}
      onPointerCancel={end}
      onDoubleClick={onReset}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 96 : 24
        const keys: Record<string, number> = axis === 'cols' ? { ArrowLeft: -step, ArrowRight: step } : { ArrowUp: -step, ArrowDown: step }
        if (e.key in keys) {
          e.preventDefault()
          onResize(axis, index, keys[e.key], sizes, true)
        } else if (e.key === 'Home' || e.key === 'End' || e.key === 'Enter') {
          // Even them out again, as a double-click does.
          e.preventDefault()
          onReset()
        }
      }}
    />
  )
}

/**
 * The folder's tabs, over the grid: each tab a grid of terminals of its own,
 * and "+" for another. Agents open tabs too (open_terminal with tab "new"). A
 * tab not on screen shows a dot while a terminal in it is working, and lights
 * up when an agent just used one of its terminals. Double-click renames;
 * right-click to rename or close.
 */
/** The ADE's tabs, in its top bar: the folder's tabs and New tab. */
export function AdeTabs(): JSX.Element | null {
  const cwd = useCode((s) => s.cwd)
  const panes = useTerminals((s) => (cwd ? (s.layout[cwd] ?? EMPTY) : EMPTY))
  const shown = useTerminals((s) => (cwd ? shownTab(s, cwd) : FIRST_TAB))
  if (!cwd) return null
  return <TerminalTabs cwd={cwd} panes={panes} shown={shown} />
}

/** What a tab is called on screen: a numbered one as "Tab 2". */
const tabLabel = (tab: string): string => (/^\d+$/.test(tab) ? `Tab ${tab}` : tab)

function TerminalTabs({ cwd, panes, shown }: { cwd: string; panes: TerminalPaneSpec[]; shown: string }): JSX.Element {
  const { made, touched, setTab, newTab, renameTab } = useTerminals(
    useShallow((s) => ({ made: s.newTabs[cwd], touched: s.touched, setTab: s.setTab, newTab: s.newTab, renameTab: s.renameTab }))
  )
  // Re-rendered when a terminal starts or stops working.
  useSyncExternalStore(terminals.subscribe, terminals.getVersion)
  const tabs = folderTabs(panes, made)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [menu, setMenu] = useState<{ tab: string; x: number; y: number } | null>(null)
  const inTab = (tab: string): TerminalPaneSpec[] => panes.filter((p) => paneTab(p) === tab)

  const commit = (): void => {
    if (renaming) renameTab(cwd, renaming, draft)
    setRenaming(null)
  }

  // More tabs than fit: they shrink, then scroll sideways under a fade at the
  // edge they go on past (New tab stays put after them), and the one on
  // screen is always scrolled into view.
  const strip = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState<{ left: boolean; right: boolean }>({ left: false, right: false })
  useEffect(() => {
    const el = strip.current
    if (!el) return
    const measure = (): void => {
      const left = el.scrollLeft > 1
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1
      setMore((m) => (m.left === left && m.right === right ? m : { left, right }))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    el.addEventListener('scroll', measure, { passive: true })
    return () => {
      observer.disconnect()
      el.removeEventListener('scroll', measure)
    }
  }, [tabs.length])
  useEffect(() => {
    strip.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [shown, tabs.length])

  return (
    <div className="term-tabs" role="tablist" aria-label="Terminal tabs">
      <div
        ref={strip}
        className="term-tabs__list"
        data-more-left={more.left || undefined}
        data-more-right={more.right || undefined}
        // A mouse's wheel turns up and down: on this row it moves the tabs sideways.
        onWheel={(e) => {
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY
        }}
      >
      {tabs.map((tab) => {
        const list = inTab(tab)
        const working = list.some((p) => terminals.statusOf(p.id).status === 'working')
        const lit = tab !== shown && list.some((p) => touched[p.id])
        if (renaming === tab) {
          return (
            <input
              key={tab}
              aria-label="Tab name"
              autoFocus
              className="term-tab term-tab--rename"
              value={draft}
              size={Math.max(2, draft.length)}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={commit}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commit()
                if (e.key === 'Escape') setRenaming(null)
              }}
            />
          )
        }
        return (
          <button
            key={tab}
            type="button"
            role="tab"
            className="term-tab"
            aria-selected={tab === shown}
            data-working={working || undefined}
            data-lit={lit || undefined}
            title={`${tabLabel(tab)} · ${list.length === 1 ? '1 terminal' : `${list.length} terminals`}. Double-click to rename.`}
            onClick={() => setTab(cwd, tab)}
            onDoubleClick={() => {
              setDraft(tab)
              setRenaming(tab)
            }}
            onContextMenu={(e) => {
              e.preventDefault()
              setMenu({ tab, x: e.clientX, y: e.clientY })
            }}
          >
            <span className="term-tab__name">{tabLabel(tab)}</span>
            {working && <span className="term-tab__dot" aria-label="Working" role="img" />}
          </button>
        )
      })}
      </div>
      <button type="button" className="term-tab term-tab--new" aria-label="New tab" title="New tab" onClick={() => newTab(cwd)}>
        <Plus size={13} strokeWidth={2} />
      </button>
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          items={[
            {
              icon: <PencilLine size={15} strokeWidth={1.9} />,
              label: 'Rename tab',
              action: () => {
                setDraft(menu.tab)
                setRenaming(menu.tab)
              }
            },
            {
              icon: <X size={15} strokeWidth={1.9} />,
              label: inTab(menu.tab).length > 0 ? `Close tab and its ${inTab(menu.tab).length === 1 ? 'terminal' : `${inTab(menu.tab).length} terminals`}` : 'Close tab',
              danger: inTab(menu.tab).length > 0,
              action: () => void closeTerminals(cwd, inTab(menu.tab).map((p) => p.id), menu.tab)
            }
          ]}
        />
      )}
    </div>
  )
}

/** Watches one pane's status in the registry; re-renders only when some pane's status changes. */
function usePaneStatus(paneId: string): PaneStatus {
  useSyncExternalStore(terminals.subscribe, terminals.getVersion)
  return terminals.statusOf(paneId).status
}

const TerminalPane = memo(function TerminalPane({
  pane,
  cwd,
  agent,
  maximized,
  gridColumn,
  gridRow,
  prev,
  next,
  movable
}: {
  pane: TerminalPaneSpec
  cwd: string
  agent: TerminalAgent | undefined
  maximized: boolean
  gridColumn: string
  gridRow: string
  /** The panes before and after it in the grid's order, for Move left/right. */
  prev: string | null
  next: string | null
  movable: boolean
}): JSX.Element {
  const screen = useRef<HTMLDivElement>(null)
  const { rename, toggleMaximized, setMinimized, add, swap, dragging, setDragging, newTab } = useTerminals(
    useShallow((s) => ({
      newTab: s.newTab,
      rename: s.rename,
      toggleMaximized: s.toggleMaximized,
      setMinimized: s.setMinimized,
      add: s.add,
      swap: s.swap,
      dragging: s.dragging,
      setDragging: s.setDragging
    }))
  )
  const [over, setOver] = useState(false)
  /** Files from Finder are over this pane. */
  const [fileOver, setFileOver] = useState(false)
  const target = dragging !== null && dragging !== pane.id
  const status = usePaneStatus(pane.id)
  // An agent in another pane just typed into this one, or opened it (main/features/terminals/agentTools.ts).
  const touchedBy = useTerminals((s) => {
    const t = s.touched[pane.id]
    return t ? `${t.what}:${paneName(s.layout, t.by) ?? 'an agent'}` : null
  })
  const via = useTerminals((s) => (pane.openedBy ? (paneName(s.layout, pane.openedBy) ?? null) : null))
  const program = useTerminals((s) => (pane.agent === 'shell' ? s.programs[pane.id] : undefined))
  // What the header calls it: the agent, or the CLI a plain shell is running.
  const shown = program ?? agent?.label ?? ''
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const [renaming, setRenaming] = useState(false)
  const [draft, setDraft] = useState(pane.name)
  const [handingOff, setHandingOff] = useState(false)
  const [finding, setFinding] = useState(false)
  /** Bumped by every ask for find, so a bar that is already open takes the keyboard again. */
  const [findAsk, setFindAsk] = useState(0)
  const launch = { cwd, command: agent?.command ?? null, agent: pane.agent, ...(pane.resume ? { resume: pane.resume } : {}), ...(pane.prompt ? { prompt: pane.prompt } : {}) }

  useEffect(() => {
    const host = screen.current
    if (!host) return
    terminals.attach(pane.id, host, launch)
    return () => terminals.detach(pane.id, host)
    // The command is read once, when the shell starts; re-attaching for a new
    // one would not change what is already running.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pane.id, cwd])

  // ⌘F in this pane (Ctrl+Shift+F elsewhere) opens its find bar, and the ADE's own keys pass through it (registry.ts).
  useEffect(() => {
    terminals.setInAde(pane.id, true)
    const off = terminals.onFind((id) => {
      if (id !== pane.id) return
      setFinding(true)
      setFindAsk((n) => n + 1)
    })
    return () => {
      off()
      terminals.setInAde(pane.id, false)
    }
  }, [pane.id])

  const commitRename = (): void => {
    setRenaming(false)
    if (draft.trim() && draft.trim() !== pane.name) rename(cwd, pane.id, draft.trim())
    else setDraft(pane.name)
  }

  return (
    <section
      className="term-pane"
      data-status={status}
      data-dragging={dragging === pane.id || undefined}
      data-file-over={fileOver || undefined}
      data-touched={touchedBy ? touchedBy.split(':')[0] : undefined}
      style={{ gridColumn, gridRow }}
      onMouseDown={() => terminals.focus(pane.id)}
    >
      <header
        className="term-pane__head"
        draggable={movable && !renaming && !maximized}
        title={movable && !maximized ? 'Drag onto another terminal to swap places' : undefined}
        onDoubleClick={() => toggleMaximized(pane.id)}
        onDragStart={(e) => {
          e.dataTransfer.setData(PANE_MIME, pane.id)
          e.dataTransfer.effectAllowed = 'move'
          setDragging(pane.id)
        }}
        onDragEnd={() => setDragging(null)}
      >
        <AgentMark agent={pane.agent} program={program} size={14} />
        {renaming ? (
          <input aria-label="Terminal name"
            autoFocus
            className="term-pane__rename"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commitRename}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitRename()
              if (e.key === 'Escape') {
                setDraft(pane.name)
                setRenaming(false)
              }
            }}
            onMouseDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
          />
        ) : (
          // What runs in it, then its own name (the one other agents call it by); the menu under both.
          <button
            type="button"
            className="term-pane__title"
            aria-label={`${pane.name}, ${shown || 'Terminal'}: options`}
            title={`${shown || 'Terminal'} · ${pane.name}`}
            data-open={menu !== null || undefined}
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect()
              setMenu({ x: rect.left, y: rect.bottom + 4 })
            }}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            <span className="term-pane__agent">{shown || 'Terminal'}</span>
            <span className="term-pane__name">{pane.name}</span>
            <ChevronDown size={12} strokeWidth={2} className="term-pane__chevron" />
          </button>
        )}
        <span className="term-pane__dot motion" role="img" aria-label={STATUS_LABEL[status]} title={STATUS_LABEL[status]} />
        {via && !touchedBy && (
          <span className="term-pane__via" title={workerOfRef(pane.openedBy) ? `Opened by ${via}, one of your workers` : `Opened by the agent in ${via}`}>
            via {via}
          </span>
        )}
        {touchedBy && (
          <span className="term-pane__touched" role="status">
            {touchedBy.startsWith('opened:') ? 'opened by' : '←'} {touchedBy.slice(touchedBy.indexOf(':') + 1)}
          </span>
        )}
        <span className="term-pane__spacer" />
        <button className="term-pane__btn" aria-label="New terminal like this one" title={`Split: another ${agent?.label ?? 'terminal'} beside it`} onClick={() => add(cwd, pane.agent)}>
          <Columns2 size={14} strokeWidth={1.9} />
        </button>
        <button
          className="term-pane__btn term-pane__btn--minimize"
          aria-label={`Minimize ${pane.name}`}
          title="Minimize: put it away under the grid. It keeps running."
          onClick={() => setMinimized(cwd, pane.id, true)}
        >
          <Minus size={14} strokeWidth={1.9} />
        </button>
        <button className="term-pane__btn term-pane__btn--close" aria-label={`Close ${pane.name}`} title="Close — ends what is running in it" onClick={() => void closeTerminals(cwd, [pane.id])}>
          <X size={14} strokeWidth={1.9} />
        </button>
      </header>
      <div
        ref={screen}
        className="term-pane__screen"
        data-file-over={fileOver || undefined}
        // Files dropped from Finder land on the prompt as their paths, quoted for a shell.
        onDragOver={(e) => {
          // A path on this computer means nothing to an agent on another machine.
          if (!e.dataTransfer.types.includes('Files') || isRemote(cwd)) return
          e.preventDefault()
          e.dataTransfer.dropEffect = 'copy'
          if (!fileOver) setFileOver(true)
        }}
        // Moving between the terminal's own layers is not leaving it.
        onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setFileOver(false)}
        onDrop={(e) => {
          setFileOver(false)
          if (isRemote(cwd)) return
          const paths = [...e.dataTransfer.files].map((file) => window.api.app.pathForFile(file)).filter(Boolean)
          if (paths.length === 0) return
          e.preventDefault()
          terminals.insertText(pane.id, `${paths.map(shellQuote).join(' ')} `)
        }}
      />
      {target && (
        // Over the terminal while another is dragged, so the drop lands here and not in the terminal.
        <div
          className="term-pane__drop"
          data-over={over || undefined}
          onDragOver={(e) => {
            if (!e.dataTransfer.types.includes(PANE_MIME)) return
            e.preventDefault()
            e.dataTransfer.dropEffect = 'move'
            if (!over) setOver(true)
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault()
            const from = e.dataTransfer.getData(PANE_MIME) || dragging
            setOver(false)
            setDragging(null)
            if (from) swap(cwd, from, pane.id)
          }}
        >
          <span className="term-pane__drop-label">Swap with {pane.name}</span>
        </div>
      )}
      {status === 'exited' && (
        <div className="term-pane__actions">
          {/* macOS keeps Eaon out of this folder: the switch that lets it in, then a restart. */}
          {terminals.statusOf(pane.id).privacy && (
            <button className="term-pane__restart" onClick={() => void window.api.app.openFolderPrivacy()}>
              <LockOpen size={13} strokeWidth={2} />
              Open Privacy Settings
            </button>
          )}
          <button className="term-pane__restart" onClick={() => terminals.restart(pane.id, launch)}>
            <RotateCcw size={13} strokeWidth={2} />
            Restart {agent?.label ?? 'terminal'}
          </button>
        </div>
      )}
      <TerminalFind paneId={pane.id} open={finding} asked={findAsk} onClose={() => setFinding(false)} />
      {/* A command carrying something (an install, a clone, a download): its trip, over the pane. */}
      {pane.agent === 'shell' && <TerminalTransit paneId={pane.id} finding={finding} />}
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          items={[
            {
              icon: maximized ? <Minimize2 size={15} strokeWidth={1.9} /> : <Maximize2 size={15} strokeWidth={1.9} />,
              label: maximized ? 'Back to the grid' : 'Fill the view',
              action: () => toggleMaximized(pane.id)
            },
            { icon: <Minus size={15} strokeWidth={1.9} />, label: 'Minimize', action: () => setMinimized(cwd, pane.id, true) },
            {
              icon: <Search size={15} strokeWidth={1.9} />,
              label: 'Find in output…',
              action: () => {
                setFinding(true)
                setFindAsk((n) => n + 1)
              }
            },
            {
              icon: <PencilLine size={15} strokeWidth={1.9} />,
              label: 'Rename',
              action: () => {
                setDraft(pane.name)
                setRenaming(true)
              }
            },
            { icon: <Plus size={15} strokeWidth={1.9} />, label: 'New tab', action: () => newTab(cwd) },
            ...(prev && !maximized ? [{ icon: <ArrowLeft size={15} strokeWidth={1.9} />, label: 'Move left', action: () => swap(cwd, pane.id, prev) }] : []),
            ...(next && !maximized ? [{ icon: <ArrowRight size={15} strokeWidth={1.9} />, label: 'Move right', action: () => swap(cwd, pane.id, next) }] : []),
            // Another model takes a fresh look from where this one stopped; this pane carries on as it is.
            ...(pane.agent !== 'shell' && !isRemote(cwd)
              ? [{ icon: <ArrowRightLeft size={15} strokeWidth={1.9} />, label: 'Hand off to another agent…', action: () => setHandingOff(true) }]
              : []),
            { icon: <RotateCcw size={15} strokeWidth={1.9} />, label: 'Restart', action: () => terminals.restart(pane.id, launch) },
            { icon: <Eraser size={15} strokeWidth={1.9} />, label: 'Clear', action: () => terminals.clear(pane.id) },
            { icon: <X size={15} strokeWidth={1.9} />, label: 'Close', danger: true, action: () => void closeTerminals(cwd, [pane.id]) }
          ]}
        />
      )}
      {handingOff && <HandoffDialog open onClose={() => setHandingOff(false)} cwd={cwd} pane={pane} from={pane.agent} fromLabel={agent?.label ?? 'This agent'} />}
    </section>
  )
})

/** What a dragged terminal carries, so other drags (files, text) are told apart. */
const PANE_MIME = 'application/x-eaon-pane'

const STATUS_LABEL: Record<PaneStatus, string> = {
  starting: 'Starting',
  working: 'Working',
  idle: 'Waiting',
  exited: 'Exited'
}

/**
 * A small mark for what runs in a pane: the agent's logo, or with a plain
 * shell, the program in its foreground (any CLI) as its initial.
 */
export function AgentMark({ agent, program, size }: { agent: TerminalAgentId; program?: string; size: number }): JSX.Element {
  if (agent === 'shell' && !program) return <SquareTerminal className="term-mark term-mark--shell" size={size} strokeWidth={2} />
  const logo = agent === 'shell' ? (PROGRAM_LOGOS[program!] ?? { letter: program!.charAt(0).toUpperCase() }) : AGENT_LOGOS[agent]
  if (typeof logo === 'string') return <img className="term-mark term-mark--img" src={logo} width={size} height={size} alt="" />
  // No logo published: its initial on a tile, sized like one.
  return (
    <span className="term-mark term-mark--letter" style={{ width: size, height: size, fontSize: Math.round(size * 0.6) }} aria-hidden="true">
      {logo.letter}
    </span>
  )
}

/**
 * Every agent's logo. A full record on purpose: an agent added to
 * TERMINAL_AGENT_IDS without one here doesn't build, so no CLI a pane
 * recognises is ever drawn as a plain shell.
 */
const AGENT_LOGOS: Record<Exclude<TerminalAgentId, 'shell'>, string | { letter: string }> = {
  claude: claudeCodeLogo,
  codex: codexLogo,
  antigravity: antigravityLogo,
  opencode: openCodeLogo,
  'eaon-code': eaonLogo,
  'eaon-cli': eaonLogo,
  cursor: cursorLogo,
  gemini: geminiCliLogo,
  grok: grokLogo,
  qwen: qwenLogo,
  copilot: copilotLogo,
  amp: ampLogo,
  droid: droidLogo,
  kimi: kimiLogo,
  cline: clineLogo,
  goose: gooseLogo,
  kilo: kiloLogo,
  junie: junieLogo,
  kiro: kiroLogo,
  openhands: openHandsLogo,
  aider: { letter: 'A' },
  crush: { letter: 'C' },
  warp: warpLogo,
  codebuddy: codeBuddyLogo,
  qoder: qoderLogo,
  trae: traeLogo,
  vibe: mistralLogo,
  hermes: hermesLogo,
  openclaw: openClawLogo,
  auggie: { letter: 'A' },
  codebuff: { letter: 'C' },
  continue: { letter: 'C' },
  plandex: { letter: 'P' },
  jules: { letter: 'J' },
  qodo: { letter: 'Q' },
  pi: piLogo
}

/** Programs that are no agent but have a logo of their own, by the name a pane shows. */
const PROGRAM_LOGOS: Record<string, string> = {
  ollama: ollamaLogo
}

