import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type JSX } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, ArrowRight, X } from '../icons'
import { WHATS_NEW_RELEASE } from '@shared/whatsNew'
import { shownTabs, type AppTab } from '@shared/tabs'
import { shortcutLabel } from '../../lib/platform'
import { useApp } from '../../state/store'
import { ringViews } from '../../state/limits'
import { useOnboarding, type TourKind } from './onboardingStore'

/**
 * The tours: a spotlight on one part of the app at a time, with a card that
 * says what it is. One shows the app to a fresh install; the other shows an
 * updated install what's new in this release. Each moves between the tabs
 * itself, so the person watches rather than clicks. ← and → step through it,
 * Esc ends it, and both can be taken again from Settings → General (and, on
 * a Mac, the Help menu).
 *
 * Each stop names its element by selector (and the text it must contain,
 * for one row of a list). One that isn't on screen, in a narrow window say,
 * or one with no selector, shows its card in the middle instead.
 */

interface Stop {
  /** The tab the stop is in. */
  tab: AppTab
  /** Where it shows when its tab is hidden, for what is in that one too (the plan's limits, Settings). */
  or?: AppTab
  selector?: string
  text?: string
  /** Whether it is worth a stop for this person, asked when the tour starts. */
  shown?: () => boolean
  /** Where the card goes, if there's room. */
  side: 'top' | 'bottom' | 'left' | 'right'
  title: string
  body: string
}

/** Where a stop shows with the tabs as set: its own tab, or `or` when that one is hidden; none when both are. */
function tourTab(tab: AppTab, or?: AppTab): AppTab | null {
  const tabs = shownTabs(useApp.getState().settings?.general.tabs)
  if (tabs.includes(tab)) return tab
  return or ? tourTab(or) : null
}

const mod = (): string => (window.api.platform === 'darwin' ? '⌘' : 'Ctrl+')

/** What each tab is for, as the first stop says it. */
const TAB_FOR: Record<AppTab, string> = {
  chat: 'Chat for questions, tasks and coding in a project',
  workers: 'Workers for agents that keep going on their own',
  ade: 'the ADE for coding agents in terminals'
}

/** The tabs as set, in a sentence: "A, B and C". */
function tabsSaid(): string {
  const parts = shownTabs(useApp.getState().settings?.general.tabs).map((tab) => TAB_FOR[tab])
  return parts.length < 2 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`
}

const stops = (): Stop[] => [
  {
    tab: 'chat',
    selector: '.mode-switch',
    side: 'bottom',
    title: 'Your tabs',
    body: `${tabsSaid().replace(/^./, (c) => c.toUpperCase())}. ${mod()}1, ${mod()}2 and so on switch between them, and Settings → General picks which you have.`
  },
  {
    tab: 'chat',
    selector: '.main .composer',
    side: 'top',
    title: 'Ask, or hand over a task',
    body: 'Type a question or describe a task. Eaon can search the web, work with your files and use your browser when you let it. Attach files with +.'
  },
  {
    tab: 'chat',
    selector: '.main .chip--model',
    side: 'top',
    title: 'Pick a model',
    body: 'Switch models whenever you like, right from here. Accounts, API keys and local models all show up in this list.'
  },
  {
    tab: 'chat',
    // The whole panel: New chat and search above, projects and chats in the list under them.
    selector: '.sidebar__panel',
    side: 'right',
    title: 'Your chats',
    body: `New chats, projects and everything recent live here. Search sits at the top, and ${mod()}B hides the sidebar.`
  },
  {
    tab: 'workers',
    selector: '.sidebar .wk-place, .sidebar .nav-item',
    text: 'New worker',
    side: 'right',
    title: 'Workers',
    body: 'A worker is an agent that keeps going on its own. Give one a job, like a news digest every morning, and it plans its own check-ins. Automations, in this list too, run one prompt on a timer.'
  },
  {
    tab: 'chat',
    // The project under the box on the start page; in a chat, its card.
    selector: '.main .composer-pill--project, .main .ws-card',
    side: 'top',
    title: 'Code in a project',
    body: 'Pick a project folder and the chat codes in it, listed under Projects; a chat in no folder is under Chats. The switches at the top right open a terminal under the chat, and a dock beside it with the files, a browser and what the agent changed.'
  },
  {
    tab: 'ade',
    // "Choose folder…" on the ADE's first page; with a project open, its header.
    selector: '.main .code-home__cta, .main .code-header',
    side: 'bottom',
    title: 'The ADE',
    body: 'Open a project to run Claude Code, Codex and other agents side by side in real terminals. Review what they changed, comment on any line, and send the comments back.'
  },
  {
    tab: 'ade',
    or: 'chat',
    // Rings or a bar, whichever Settings → Usage & limits shows; left out with no Claude Code or Codex to show.
    selector: '.usage-rings, .usage-pill',
    shown: () => ringViews(useApp.getState().settings?.usageLimits?.sidebar ?? ['codex', 'claude']).length > 0,
    side: 'bottom',
    title: 'Your plan’s limits',
    body: 'How much of your Claude and Codex plans is left, and when it resets. Switch accounts from here when one runs low.'
  },
  {
    tab: 'ade',
    or: 'chat',
    selector: '.sidebar .nav-item, .sidebar .foot-bar__btn',
    text: 'Settings',
    side: 'right',
    title: 'Settings',
    body: `Your Tokn profile, Claude and Codex accounts, model providers and the rest. ${mod()}, opens it.`
  }
]

/**
 * What's new since 2026.7, for an install updated from it, tab by tab. The
 * tour of where everything is (`stops`) stays for new installs, and both
 * can be taken again from Settings → General.
 */
const whatsNewStops = (): Stop[] => [
  {
    tab: 'chat',
    side: 'bottom',
    title: `What’s new in Eaon ${WHATS_NEW_RELEASE}`,
    body: 'A one-minute look at what has changed, tab by tab. For a tour of where everything is instead, choose Take the tour in Settings → General.'
  },
  {
    tab: 'chat',
    selector: '.mode-switch',
    side: 'bottom',
    title: 'One smooth motion',
    body: 'Switching tabs, opening Settings and every other page is now one motion: the page you leave holds still, and the new one crossfades in whole.'
  },
  {
    tab: 'chat',
    selector: '.main .composer',
    side: 'top',
    title: 'Predictive text',
    body: 'As you type, the words you’re likely to write next show in grey. Tab writes them in, → takes one word and Esc hides them, here, in a worker’s message box and in the ADE’s terminals.'
  },
  {
    tab: 'chat',
    selector: '.main .chip--model',
    side: 'top',
    title: 'Each chat keeps its model',
    body: 'Picking a model in one chat no longer switches the others. New chats start on the one you picked last.'
  },
  {
    tab: 'chat',
    side: 'bottom',
    title: 'Work carries on when Eaon opens',
    body: 'Close Eaon while an agent is working, or have the computer restart, and it picks up where it left off: a chat’s unfinished reply, and on a Mac or Linux the coding agents in the ADE’s terminals.'
  },
  {
    tab: 'workers',
    selector: '.sidebar__panel',
    side: 'right',
    title: 'Talk to your workers',
    body: 'Press the sound bars beside a worker’s message box and talk to it out loud. It answers in its own voice and does what you ask while you talk. Drag a worker in this list to pin it at the top or hide it.'
  },
  {
    tab: 'workers',
    // On a worker's page, the capsule at its top right; else the list.
    selector: '.main .wk-side-switch, .sidebar__panel',
    side: 'bottom',
    title: 'A Library of what it made',
    body: 'Activity, Browser and Details share one capsule at the top of a worker’s page. Details has a Library of the files, pages and pictures the worker made, and a few things to try with it.'
  },
  {
    tab: 'ade',
    // The capsule at the top of a project; with none open, "Choose folder…".
    selector: '.main .code-header .ade-tools, .main .code-home__cta',
    side: 'bottom',
    title: 'Talk to every terminal',
    body: 'The sound-bars button at the top of a project calls every terminal in it at once. Hand one a task by name, open another CLI or a shell by voice, and hear when each one finishes.'
  },
  {
    tab: 'ade',
    or: 'chat',
    selector: '.usage-rings, .usage-pill',
    shown: () => ringViews(useApp.getState().settings?.usageLimits?.sidebar ?? ['codex', 'claude']).length > 0,
    side: 'bottom',
    title: 'Choose what the rings show',
    body: 'Right-click a ring, or open its card and choose Change rings, to pick the two plans the rings show, down to a single account.'
  },
  {
    tab: 'ade',
    or: 'chat',
    selector: '.sidebar .nav-item, .sidebar .foot-bar__btn',
    text: 'Settings',
    side: 'right',
    title: 'And in Settings',
    body: 'Live wallpapers, Reef and Shoal, and liquid glass with See-through in Appearance. Model providers → Text to speech picks the voice that reads replies aloud. General has this tour again, and the one of where everything is.'
  }
]

/** The stop's element: the first of its comma-separated selectors that is on screen, in the order written. */
function findTarget(stop: Stop): Element | null {
  if (!stop.selector) return null
  for (const selector of stop.selector.split(',')) {
    for (const element of document.querySelectorAll(selector.trim())) {
      // The setup's little window draws the same parts; it may still be fading out.
      if (element.closest('.onboarding')) continue
      if (stop.text && !element.textContent?.includes(stop.text)) continue
      const rect = element.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) return element
    }
  }
  return null
}

const PAD = 8
const GAP = 14
const CARD_W = 320
const EDGE = 12

interface Placement {
  spot: { top: number; left: number; width: number; height: number; radius: number } | null
  card: { top: number; left: number }
  side: Stop['side'] | 'center'
}

/** Where the spotlight and the card go for `target`, keeping the card on screen. */
function place(target: Element | null, side: Stop['side'], cardHeight: number): Placement {
  const vw = window.innerWidth
  const vh = window.innerHeight
  if (!target) return { spot: null, card: { top: (vh - cardHeight) / 2, left: (vw - CARD_W) / 2 }, side: 'center' }
  const rect = target.getBoundingClientRect()
  // The hole follows the element's own corners, PAD further out, so a pill stays a pill.
  const own = Number.parseFloat(getComputedStyle(target).borderTopLeftRadius) || 0
  const radius = Math.min(own + PAD, (rect.height + PAD * 2) / 2)
  const spot = { top: rect.top - PAD, left: rect.left - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2, radius }
  const fits = {
    bottom: spot.top + spot.height + GAP + cardHeight < vh - EDGE,
    top: spot.top - GAP - cardHeight > EDGE,
    right: spot.left + spot.width + GAP + CARD_W < vw - EDGE,
    left: spot.left - GAP - CARD_W > EDGE
  }
  const order: Stop['side'][] = [side, 'bottom', 'top', 'right', 'left']
  const chosen = order.find((s) => fits[s])
  const clampX = (x: number): number => Math.min(Math.max(x, EDGE), vw - CARD_W - EDGE)
  const clampY = (y: number): number => Math.min(Math.max(y, EDGE), vh - cardHeight - EDGE)
  const centreX = spot.left + spot.width / 2 - CARD_W / 2
  const centreY = spot.top + spot.height / 2 - cardHeight / 2
  switch (chosen) {
    case 'bottom':
      return { spot, card: { top: spot.top + spot.height + GAP, left: clampX(centreX) }, side: 'bottom' }
    case 'top':
      return { spot, card: { top: spot.top - GAP - cardHeight, left: clampX(centreX) }, side: 'top' }
    case 'right':
      return { spot, card: { top: clampY(centreY), left: spot.left + spot.width + GAP }, side: 'right' }
    case 'left':
      return { spot, card: { top: clampY(centreY), left: spot.left - GAP - CARD_W }, side: 'left' }
    default:
      // A target that fills the window (the ADE's main area): the card sits inside it.
      return { spot, card: { top: clampY(centreY), left: clampX(centreX) }, side: 'center' }
  }
}

export function Tour(): JSX.Element | null {
  const open = useOnboarding((s) => s.tourOpen)
  const tour = useOnboarding((s) => s.tour)
  const startTour = useOnboarding((s) => s.startTour)
  // An install updated from an earlier release, past the setup: what's new, once, on its own.
  const whatsNewDue = useApp((s) => Boolean(s.settings) && s.settings?.onboarding.setup !== 'pending' && s.settings?.onboarding.whatsNew === null)
  useEffect(() => {
    if (whatsNewDue) startTour('whatsNew')
  }, [whatsNewDue, startTour])
  return open ? <TourOverlay key={tour} tour={tour} /> : null
}

function TourOverlay({ tour }: { tour: TourKind }): JSX.Element {
  const endTour = useOnboarding((s) => s.endTour)
  // Only the stops in tabs that are there.
  const [list] = useState(() => (tour === 'whatsNew' ? whatsNewStops() : stops()).flatMap((stop) => {
    const tab = tourTab(stop.tab, stop.or)
    return tab && (stop.shown?.() ?? true) ? [{ ...stop, tab }] : []
  }))
  const [index, setIndex] = useState(0)
  const [layout, setLayout] = useState<Placement | null>(null)
  // The card glides from stop to stop, but lands at the first one without sliding in from nowhere.
  const [placed, setPlaced] = useState(false)
  // Only a move to another stop glides. The page settling under a stop (a tab
  // finishing loading, the window resizing) puts the card where it belongs at
  // once, so Next is never a moving target.
  const [gliding, setGliding] = useState(false)
  // The stop the card was last placed for: until it is this one, the card is still on its way.
  const [placedFor, setPlacedFor] = useState<Stop | null>(null)
  const [leaving, setLeaving] = useState(false)
  const card = useRef<HTMLDivElement>(null)
  const stop = list[index]
  const last = index === list.length - 1

  // Into the stop's tab, then find its element once that tab has drawn.
  useEffect(() => {
    const app = useApp.getState()
    app.setTab(stop.tab)
    if (app.view !== 'chat') app.setView('chat')
  }, [stop])

  const measure = useCallback(() => {
    setLayout(place(findTarget(stop), stop.side, card.current?.offsetHeight ?? 180))
    setPlacedFor(stop)
  }, [stop])

  useEffect(() => {
    if (!placed) return
    setGliding(true)
    const timer = window.setTimeout(() => setGliding(false), 900)
    return () => window.clearTimeout(timer)
    // Each new stop, once the first has been placed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index])

  useEffect(() => {
    if (!layout || placed) return
    const frame = requestAnimationFrame(() => setPlaced(true))
    return () => cancelAnimationFrame(frame)
  }, [layout, placed])

  useLayoutEffect(() => {
    let frame = 0
    let tries = 0
    // The tab may take a few frames to draw its element; keep looking briefly, then settle for the middle.
    const look = (): void => {
      if (!stop.selector || findTarget(stop) || tries++ > 40) measure()
      else frame = requestAnimationFrame(look)
    }
    look()
    const resize = new ResizeObserver(() => measure())
    resize.observe(document.body)
    window.addEventListener('resize', measure)
    return () => {
      cancelAnimationFrame(frame)
      resize.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [stop, measure])

  const finish = useCallback(
    (how: 'done' | 'skipped') => {
      setLeaving(true)
      // A short fade, then back where a first-time user starts.
      window.setTimeout(() => {
        const app = useApp.getState()
        app.setTab(shownTabs(app.settings?.general.tabs)[0])
        endTour(how)
      }, 180)
    },
    [endTour]
  )
  const next = useCallback(() => (last ? finish('done') : setIndex((i) => i + 1)), [last, finish])
  const back = useCallback(() => setIndex((i) => Math.max(0, i - 1)), [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (leaving) return
      if (event.key === 'Escape') finish('skipped')
      else if (event.key === 'ArrowRight' || event.key === 'Enter') next()
      else if (event.key === 'ArrowLeft') back()
      else return
      event.preventDefault()
      event.stopPropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [next, back, finish, leaving])

  const spot = layout?.spot
  return createPortal(
    <div className="tour" data-leaving={leaving || undefined} role="dialog" aria-modal="true" aria-label={tour === 'whatsNew' ? `What’s new in Eaon ${WHATS_NEW_RELEASE}` : 'Tour of Eaon'}>
      {/* Takes every click, so the tour can't be lost by clicking the app behind it. */}
      <div className="tour__catcher" data-dim={!spot || undefined} />
      {spot && (
        <div
          className="tour__spot"
          data-placed={placed || undefined}
          data-gliding={gliding || undefined}
          style={{ top: spot.top, left: spot.left, width: spot.width, height: spot.height, borderRadius: spot.radius } as CSSProperties}
        />
      )}
      <div
        ref={card}
        className="tour__card"
        data-side={layout?.side ?? 'center'}
        data-ready={layout ? true : undefined}
        data-placed={placed || undefined}
        data-gliding={gliding || undefined}
        // Where it belongs for this stop, and done moving: what the end-to-end tests wait for before pressing Next.
        data-settled={(placedFor === stop && !gliding) || undefined}
        style={{ transform: layout ? `translate3d(${Math.round(layout.card.left)}px, ${Math.round(layout.card.top)}px, 0)` : 'translate3d(-9999px, -9999px, 0)', width: CARD_W }}
      >
        <div key={index} className="tour__content">
          <div className="tour__head">
            <span className="tour__count">
              {index + 1} of {list.length}
            </span>
            <button type="button" className="icon-btn tour__close" aria-label="End the tour" onClick={() => finish('skipped')}>
              <X size={14} strokeWidth={2} />
            </button>
          </div>
          <h2 className="tour__title">{stop.title}</h2>
          <p className="tour__body">{stop.body}</p>
        </div>
        <div className="tour__foot">
          <div className="tour__progress" aria-hidden="true">
            <span style={{ transform: `scaleX(${(index + 1) / list.length})` }} />
          </div>
          <div className="tour__buttons">
            {index > 0 && (
              <button type="button" className="btn btn--sm btn--ghost" onClick={back} aria-label="Back">
                <ArrowLeft size={14} strokeWidth={2} />
              </button>
            )}
            <button type="button" className="btn btn--sm btn--primary" onClick={next} autoFocus>
              {last ? 'Done' : 'Next'}
              {!last && <ArrowRight size={14} strokeWidth={2} />}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}
