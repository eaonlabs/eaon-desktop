import { type CSSProperties, type JSX, type RefObject, useEffect, useLayoutEffect, useRef } from 'react'
import { flushSync } from 'react-dom'
import { useApp, useTabs } from '../state/store'
import { useWorkers } from './workers/workersStore'
import { effectiveBinding, formatBinding } from '@shared/keybindings'
import { activeTab, TAB_HINT, TAB_LABEL, type AppTab } from '@shared/tabs'
import { isMac } from '../lib/platform'

/**
 * The tabs: the sidebar's first row, under the window controls (hidden with
 * the sidebar), or the top bar's named switch. The ones picked in Settings →
 * General → Tabs, in that order, and after them the one in front when it
 * isn't one of those (the ADE, opened from elsewhere) until the window moves
 * on. Icons, each named in its tooltip (with its shortcut) and, for screen
 * readers, in the button; the top bar's middle, where the named tabs were,
 * is the screen's.
 *
 * A segmented control rather than a dropdown: every destination is always
 * visible and switching is one click.
 *
 * - Chat is the assistant, and an agent underneath: files, shell, browser and
 *   plugins, with the extra controls tucked behind the composer's + button.
 *   A chat in a project folder codes there, the code panel beside it.
 * - Workers are the always-on agents, each with its own face and thread.
 * - The ADE: coding agents side by side in terminals.
 */
export const TAB_ICON: Record<AppTab, (size: number) => JSX.Element> = {
  chat: (size) => <ChatGlyph size={size} strokeWidth={2} />,
  workers: (size) => <WorkersGlyph size={size} strokeWidth={2} />,
  ade: (size) => <AdeGlyph size={size} strokeWidth={2} />
}

type ViewTransitionDocument = Document & {
  startViewTransition?: (update: () => void) => { finished: Promise<void>; skipTransition?: () => void }
}

/**
 * How long the tabs may wait for their move to start before they simply
 * change. A window drawing frames starts within a frame or two, a busy one
 * (See-through's picture, a reply streaming) a little later; one that draws
 * none never does.
 */
const MOVE_WAIT_MS = 500

/** The move of the tabs under way, if any. */
let moving: ReturnType<NonNullable<ViewTransitionDocument['startViewTransition']>> | null = null

/** A switch to another tab under way, if any. */
let switching: ReturnType<NonNullable<ViewTransitionDocument['startViewTransition']>> | null = null
/** Counts the switches made, so one taken over before it showed its tab never shows it late. */
let switches = 0

/** A view transition other than `own` is running. */
const otherTransition = (own: unknown): boolean => {
  const active = (document as Document & { activeViewTransition?: unknown }).activeViewTransition
  return Boolean(active) && active !== own
}

/** Motion is wanted and the window can show it: it draws frames, and nothing covers it. */
const canAnimate = (): boolean =>
  typeof (document as ViewTransitionDocument).startViewTransition === 'function' &&
  document.visibilityState === 'visible' &&
  document.body.dataset.reduceMotion !== 'on' &&
  !window.matchMedia('(prefers-reduced-motion: reduce)').matches &&
  // The setup covers the window: there is nothing of it to see move.
  !document.querySelector('.onboarding')

/**
 * How long a switch may wait for its first frame before the tab simply
 * changes. A busy window starts within a frame or two; one that draws no
 * frames (hidden as it starts) never does, and until then takes no clicks.
 */
const SWITCH_WAIT_MS = 300

/** When the last switch finished landing. */
let landedAt = 0
let passingOn = false

/**
 * While a view transition runs, every click lands on the page itself
 * (<html>), not on what's under the pointer, whatever `pointer-events` says.
 * A click made while a switch lands (on the next tab, on a row of the new
 * page), or just as it ends, ends it and is passed to what it was aimed at.
 */
function passOnClicks(): void {
  if (passingOn) return
  passingOn = true
  document.addEventListener(
    'click',
    (event) => {
      if (event.target !== document.documentElement || !event.isTrusted) return
      if (!switching && performance.now() - landedAt > 500) return
      const { clientX, clientY } = event
      const landing = switching
      landing?.skipTransition?.()
      void (landing?.finished ?? Promise.resolve()).finally(() => {
        const under = document.elementFromPoint(clientX, clientY)
        if (!under || under === document.documentElement) return
        // A field clicked into takes the keyboard, as it would have.
        under.closest<HTMLElement>('input, textarea, select, [contenteditable="true"]')?.focus()
        under.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, clientX, clientY, view: window }))
      })
    },
    true
  )
}

/** The tab in front now, outside React. */
function tabInFront(): AppTab {
  const app = useApp.getState()
  const kind = app.workspaces.find((w) => w.id === app.settings?.activeWorkspaceId)?.kind
  return activeTab(kind === 'work' ? 'chat' : kind)
}

/**
 * The page a tab opens on plays its entrances on arriving: chat rows
 * cascading in, the start page's mark and title rising, each worker dropping
 * in. Opened by a switch, they are finished at once, so the page arrives
 * whole and in one motion with the rest. Ones that loop (a face breathing, a
 * spinner) carry on.
 */
function settleEntrances(scope: Element): void {
  for (const animation of document.getAnimations()) {
    const target = (animation.effect as KeyframeEffect | null)?.target
    if (!target || !scope.contains(target)) continue
    if (animation.effect?.getTiming().iterations === Infinity) continue
    try {
      animation.finish()
    } catch {
      // One that can't be finished (paused at a rate of 0) plays as it would.
    }
  }
}

/**
 * Switches to `tab` (from the tabs or ⌘1–⌘4) as one motion: the old page
 * holds still while the new one is built, then the two crossfade while the
 * pill glides to the new tab, each icon slides to its new spot and the names
 * open and close (app.css, [data-tab-switch]). The page arrives whole, its
 * entrances already played, rather than piece by piece. From a full-page
 * view (Plugins, Models) it lands on the tab's home.
 *
 * Without view transitions, with motion reduced, in a window that isn't on
 * screen, or while another transition runs (the message box's glide, the
 * tabs moving), it simply changes. A switch made while one is still landing
 * takes over from where things are.
 */
export function switchTab(tab: AppTab): void {
  const go = (): void => {
    const app = useApp.getState()
    if (tabInFront() !== tab) app.setTab(tab)
    if (app.view !== 'chat') app.setView('chat')
  }
  if (tabInFront() === tab && useApp.getState().view === 'chat') return
  const doc = document as ViewTransitionDocument
  // The whole page: from Settings, what arrives is the app around the tab too.
  const scope = document.body
  const turn = ++switches
  if (!canAnimate() || otherTransition(switching)) return go()
  const root = document.documentElement
  // The pill is drawn by the transition itself, the way it looks now, so it
  // keeps its round ends and its shadow while it changes width.
  const thumb = document.querySelector<HTMLElement>('.sidebar .mode-switch__thumb')
  if (thumb) {
    const look = getComputedStyle(thumb)
    root.style.setProperty('--tab-thumb-bg', look.backgroundColor)
    root.style.setProperty('--tab-thumb-shadow', look.boxShadow)
    root.style.setProperty('--tab-thumb-radius', look.borderRadius)
  }
  root.dataset.tabSwitch = ''
  // Entrances that start while the new page shows (what it loads a moment
  // later) are finished too, rather than playing under the crossfade.
  const arriving = (event: AnimationEvent): void => {
    if (event.target instanceof Element && scope.contains(event.target)) settleEntrances(event.target)
  }
  let shown = false
  const show = (): void => {
    if (shown) return
    shown = true
    // Taken over before it got to show its tab: the newer switch shows its own.
    if (turn !== switches) return
    flushSync(go)
    settleEntrances(scope)
    document.addEventListener('animationstart', arriving, true)
  }
  passOnClicks()
  const transition = doc.startViewTransition!(show)
  switching = transition
  const late = window.setTimeout(() => {
    if (shown) return
    transition.skipTransition?.()
    show()
  }, SWITCH_WAIT_MS)
  void transition.finished.finally(() => {
    window.clearTimeout(late)
    document.removeEventListener('animationstart', arriving, true)
    // Taken over by a newer switch: the attribute and the pill's look are that one's now.
    if (switching !== transition) return
    switching = null
    landedAt = performance.now()
    delete root.dataset.tabSwitch
    for (const name of ['--tab-thumb-bg', '--tab-thumb-shadow', '--tab-thumb-radius']) root.style.removeProperty(name)
  })
}

/**
 * Moves the tabs between the sidebar and the top bar, as one motion: the
 * switch travels from where it was to where it goes, each tab flying to its
 * own new spot (an icon growing its name on the way up, losing it on the way
 * down), and the sidebar's list sliding up or down to make room or take it
 * back, while everything else stays put (app.css, [data-tabs-move]).
 *
 * The new place is shown in the transition's update, once the picture of
 * before is taken, and saved then; without view transitions, with motion
 * reduced, or in a window that isn't on screen (it draws no frames), it
 * simply changes.
 */
export function moveTabsTo(place: 'sidebar' | 'top'): void {
  const app = useApp.getState()
  if ((app.settings?.general.tabsPlace ?? 'sidebar') === place) return
  const save = (): void => void useApp.getState().patchSettings({ general: { tabsPlace: place } })
  const doc = document as ViewTransitionDocument
  // Another transition (the message box's glide, the theme's reveal, a tab
  // switch) is under way: no second over it. A move of the tabs still landing
  // is taken over: the new one starts from where they are.
  if (!canAnimate() || otherTransition(moving)) return save()
  const root = document.documentElement
  root.dataset.tabsMove = ''
  // Under a popup's dimmed backdrop: what moves is dimmed with it (app.css).
  if (document.querySelector('.layer--scrim')) root.dataset.tabsMoveDimmed = ''
  let shown = false
  const show = (): void => {
    if (shown) return
    shown = true
    flushSync(() =>
      useApp.setState((s) => (s.settings ? { settings: { ...s.settings, general: { ...s.settings.general, tabsPlace: place } } } : {}))
    )
    // Saved only now, once the picture of before has been taken: saved
    // straight away, the answer (and every window's copy of the change)
    // could land first, and the "before" would already show the tabs moved,
    // so nothing would travel.
    save()
  }
  // Starting one ends the move still landing, if any, where it was going.
  const transition = doc.startViewTransition!(show)
  moving = transition
  // A window that draws no frame never gets to the move, and until it does
  // the page takes no clicks: past a moment, the move is dropped and the tabs
  // simply change, as the message box's glide does (ChatView.tsx).
  const late = window.setTimeout(() => {
    if (shown) return
    transition.skipTransition?.()
    show()
  }, MOVE_WAIT_MS)
  void transition.finished.finally(() => {
    window.clearTimeout(late)
    // Taken over by a newer move: the attributes are that one's now.
    if (moving !== transition) return
    moving = null
    delete root.dataset.tabsMove
    delete root.dataset.tabsMoveDimmed
  })
}

/** Where the tabs are drawn (Settings → General → Tabs): the sidebar's row, or the top bar's named switch. */
export function useTabsPlace(): 'sidebar' | 'top' {
  return useApp((s) => s.settings?.general.tabsPlace ?? 'sidebar')
}

/**
 * `place`: the sidebar's row (gone with the sidebar while it's hidden), or
 * the named switch centred in the top bar (the look from before the sidebar
 * row, for those who keep it).
 *
 * In the sidebar the row is a sunken track. The tab in front is a raised
 * pill with its icon and its name; the others are icons sharing what's left.
 * Switching slides the pill to the new tab while that tab opens to its name
 * and the old one closes to its icon, as one motion (app.css).
 */
export function ModeSwitch({ place }: { place: 'sidebar' | 'top' }): JSX.Element | null {
  const { tabs, active, visiting } = useTabs()
  const shortcuts = useApp((s) => s.settings?.shortcuts)
  // A worker waiting on the user is worth a dot on its tab from anywhere in the app.
  const workersAttention = useWorkers((s) => s.workers.some((w) => w.unread > 0 || w.status === 'failed'))

  const row = visiting ? [...tabs, visiting] : tabs
  const ref = useRef<HTMLDivElement>(null)
  useTabSizes(ref, place, row.length > 1, `${active} ${row.join(' ')}`)
  // One tab is nowhere to switch to.
  if (row.length < 2) return null
  // The pill slides to the tab in front.
  const at = row.indexOf(active)
  // A touch larger in the sidebar's taller row.
  const iconSize = place === 'sidebar' ? 16 : 15

  return (
    <div
      ref={ref}
      className="mode-switch"
      data-place={place}
      role="tablist"
      aria-label="Tabs"
      style={{ '--at': at, '--n': row.length } as CSSProperties}
    >
      {at >= 0 && <span className="mode-switch__thumb" aria-hidden="true" />}
      {row.map((tab, place) => {
        const on = tab === active
        // ⌘1–⌘4 by place (lib/keys.ts), unless changed in Settings → Keyboard shortcuts; none for a tab only visited.
        const keys = tab === visiting ? '' : formatBinding(effectiveBinding(`tab-${place + 1}`, shortcuts, isMac), isMac)
        return (
          <button
            key={tab}
            role="tab"
            className="mode-switch__option"
            aria-selected={on}
            data-active={on || undefined}
            data-tab={tab}
            data-visiting={tab === visiting || undefined}
            title={`${TAB_LABEL[tab]}: ${TAB_HINT[tab]}${keys ? ` (${keys})` : ''}${tab === visiting ? '. Not one of your tabs: add it in Settings → General → Tabs.' : ''}`}
            // From a full-page view (Plugins, Models), its own tab too lands on its home.
            onClick={() => switchTab(tab)}
          >
            {TAB_ICON[tab](iconSize)}
            <span className="mode-switch__label">
              <span className="mode-switch__name">{TAB_LABEL[tab]}</span>
            </span>
            {tab === 'workers' && workersAttention && !on && <span className="mode-switch__dot" role="img" aria-label="Needs attention" />}
          </button>
        )
      })}
    </div>
  )
}

/**
 * The sidebar row's sizes, which its motion needs as lengths: each tab's
 * name as wide as it is drawn (`--name-w` on the tab, what its name opens
 * to) and the one in front's (`--open-name` on the row, which sizes the pill
 * and places it). Measured again when a name changes size (Appearance's text
 * size, the font arriving) and when the tab in front or the row changes.
 *
 * The row moves only from its second frame on (`data-settled`): showing up
 * (the app opening, the tabs coming back from the top bar) it is simply
 * there, with no pill sliding in from nowhere.
 */
function useTabSizes(ref: RefObject<HTMLDivElement | null>, place: 'sidebar' | 'top', shown: boolean, key: string): void {
  useLayoutEffect(() => {
    const row = ref.current
    if (!row || place !== 'sidebar') return
    const names = [...row.querySelectorAll<HTMLElement>('.mode-switch__name')]
    const measure = (): void => {
      let open = 0
      for (const name of names) {
        const tab = name.closest<HTMLElement>('.mode-switch__option')
        if (!tab) continue
        const width = Math.ceil(name.getBoundingClientRect().width)
        tab.style.setProperty('--name-w', `${width}px`)
        if (tab.dataset.active !== undefined) open = width
      }
      row.style.setProperty('--open-name', `${open}px`)
    }
    measure()
    const resized = new ResizeObserver(measure)
    for (const name of names) resized.observe(name)
    return () => resized.disconnect()
  }, [ref, place, shown, key])

  useEffect(() => {
    const row = ref.current
    if (!row || place !== 'sidebar') return
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => (row.dataset.settled = ''))
    })
    return () => {
      cancelAnimationFrame(frame)
      delete row.dataset.settled
    }
  }, [ref, place, shown])
}

/*
 * The tabs' marks, one family on the icons' 24-unit grid: a rounded line
 * outline about the size of the worker's face, and at most one small filled
 * mark inside it, like the worker's eyes.
 */
type GlyphProps = { size: number; strokeWidth: number }
const GLYPH = { fill: 'none', stroke: 'currentColor', strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const

/**
 * Chat: a speech bubble with the ADE terminal's size and corners, its tail at
 * the bottom left, and nothing inside: the dots it had were too much to read
 * at the tabs' size.
 */
export function ChatGlyph({ size, strokeWidth }: GlyphProps): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" strokeWidth={strokeWidth} {...GLYPH}>
      <path d="M7 3.75h10A4.25 4.25 0 0 1 21.25 8v6.5A4.25 4.25 0 0 1 17 18.75h-6.6l-3.9 2.9c-.5.35-1.15 0-1.15-.6v-2.4A4.25 4.25 0 0 1 2.75 14.5V8A4.25 4.25 0 0 1 7 3.75Z" />
    </svg>
  )
}

/**
 * The ADE: one terminal, an agent's prompt and its cursor. The cursor is a
 * filled pill like the face's eyes; the two stacked windows it was drawn as
 * blurred into each other at the tabs' size.
 */
export function AdeGlyph({ size, strokeWidth }: GlyphProps): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" strokeWidth={strokeWidth} {...GLYPH}>
      <rect x="2.75" y="4.25" width="18.5" height="15.5" rx="4.25" />
      <path d="m7.25 9.75 2.75 2.25-2.75 2.25" />
      <rect x="12.4" y="13.2" width="4.4" height="2.3" rx="1.15" fill="currentColor" stroke="none" />
    </svg>
  )
}

/** A worker's face as a line icon: the round body and two soft eyes. */
export function WorkersGlyph({ size, strokeWidth }: { size: number; strokeWidth: number }): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} aria-hidden="true">
      <circle cx="12" cy="12" r="9.5" />
      <rect x="8.1" y="8.2" width="2.3" height="5" rx="1.15" fill="currentColor" stroke="none" />
      <rect x="13.6" y="8.2" width="2.3" height="5" rx="1.15" fill="currentColor" stroke="none" />
    </svg>
  )
}
