import { useEffect, useRef, useState, type CSSProperties, type JSX, type MouseEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AppWindow, ArrowLeft, ArrowUpRight, Check, CornerDownLeft, Droplet, FolderInput, Laptop, LayoutGrid, LayoutPanelTop, Loader2, Moon, Palette, Sun } from '../icons'
import { TabsPicker } from '../settings/TabsPicker'
import { ThemeSwatch, useResolvedTone } from '../settings/pages/Appearance'
import { EaonWallpapers } from '../settings/pages/WallpaperStyles'
import { PlaceChoice } from './PlaceChoice'
import { useShallow } from 'zustand/react/shallow'
import type { LinkMethod } from '@shared/linkAccounts'
import { providerReadiness } from '@shared/modelSelection'
import { GLASS_DEFAULT } from '@shared/glass'
import { desktopKnown, wallpaperOf, wallpaperSource } from '@shared/wallpaper'
import type { LiquidLook, Provider, ThemeMode } from '@shared/types'
import { THEMES, themePatch } from '../../lib/themes'
import type { ToknAccount } from '@shared/usage'
import { WHATS_NEW_RELEASE } from '@shared/whatsNew'
import { shownTabs, TAB_LABEL } from '@shared/tabs'
import { useApp } from '../../state/store'
import { ToknMark, useToknAccount } from '../account/ToknAccount'
import { LinkAccounts } from '../LinkAccounts'
import { useImportServers } from '../ImportServers'
import { useAgentAppsImport } from '../AgentAppsImport'
import { ImportSources } from '../ImportSources'
import { Card, Row, Segmented, Switch } from '../ui'
import { BrandIcon } from '../../icons/brand'
import { useOnboarding } from './onboardingStore'
import { RedeemCode } from '../RedeemCode'
import '../../styles/onboarding.css'

/**
 * The first-run setup: a few short steps over the whole window on a fresh
 * install (main/features/onboarding.ts decides which installs are fresh).
 * Welcome, a model, light or dark and a colour theme, See-through and liquid
 * glass, which tabs to have, work from other apps (sessions, scripts and MCP
 * servers, only when there are some), the Tokn account that tracks usage,
 * then an offer of the tour. Every step can be skipped, and so can
 * the whole setup; nothing in it is needed to use Eaon, and all of it is in
 * Settings afterwards.
 *
 * One quiet column in the middle of the window: a mark or an icon, a title,
 * a line under it, the step's few choices, and full-width buttons. Enter
 * presses the white one. The dots at the foot say how far along it is and go
 * back to any step already seen.
 *
 * The step reached is kept in memory only: quitting halfway starts the setup
 * again next time, from the top, until it is finished or skipped.
 *
 * An install updated from before 2026.7 gets the same steps (it never had
 * them), with a welcome that says what's new and, at the end, the tour of
 * what's new instead of the tour of the app it already knows.
 */

const STEPS = [
  { id: 'welcome', label: 'Welcome' },
  { id: 'models', label: 'Models' },
  { id: 'look', label: 'Appearance' },
  { id: 'glass', label: 'See-through and glass' },
  { id: 'tabs', label: 'Tabs' },
  { id: 'place', label: 'Where the tabs go' },
  { id: 'import', label: 'Import' },
  { id: 'tokn', label: 'Tokn profile' },
  { id: 'ready', label: 'Finish' }
] as const
type Step = (typeof STEPS)[number]['id']

/** The window's motion curve (--ease in tokens.css), for animations started from script. */
const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)'

const reduceMotion = (): boolean => document.body.dataset.reduceMotion === 'on'

export function Onboarding(): JSX.Element | null {
  const status = useApp((s) => s.settings?.onboarding.setup)
  return status === 'pending' ? <Setup /> : null
}

function Setup(): JSX.Element {
  const patchSettings = useApp((s) => s.patchSettings)
  const startTour = useOnboarding((s) => s.startTour)
  const { providers, refreshProviders } = useApp(useShallow((s) => ({ providers: s.providers, refreshProviders: s.refreshProviders })))
  // Read once: finishing changes `whatsNew`, and the last step shouldn't change its mind on the way out.
  const [updated] = useState(() => useApp.getState().settings?.onboarding.whatsNew === null)
  const [step, setStep] = useState<Step>('welcome')
  // The furthest step seen: the dots go back to any of them.
  const [reached, setReached] = useState(0)
  const [direction, setDirection] = useState<1 | -1>(1)
  const [leaving, setLeaving] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  // The import step is there only if another app has sessions, scripts or servers to bring over; the
  // scans are quick, so they settle before that step comes up, and until then the step is counted in.
  const [anyToImport, setAnyToImport] = useState<boolean | null>(null)
  useEffect(() => {
    const servers = window.api.importApps
      .scan()
      .then((apps) => apps.some((app) => app.servers.some((server) => !server.duplicate)))
      .catch(() => false)
    const work = window.api.agentApps
      .scan()
      .then((apps) => apps.some((app) => app.scripts.length > 0 || app.sessions.some((session) => !session.already)))
      .catch(() => false)
    void Promise.all([servers, work]).then(([a, b]) => setAnyToImport(a || b))
  }, [])
  // With one tab there is no switch to place: that step goes too.
  const tabCount = useApp((s) => shownTabs(s.settings?.general.tabs).length)
  const steps = STEPS.filter((s) => !(s.id === 'import' && anyToImport === false) && !(s.id === 'place' && tabCount < 2))

  const index = steps.findIndex((s) => s.id === step)
  const go = (to: Step): void => {
    const target = steps.findIndex((s) => s.id === to)
    setDirection(target >= index ? 1 : -1)
    setReached((r) => Math.max(r, target))
    setStep(to)
  }
  const next = (): void => go(steps[Math.min(index + 1, steps.length - 1)].id)
  const back = (): void => go(steps[Math.max(index - 1, 0)].id)

  useEffect(() => {
    void refreshProviders()
  }, [refreshProviders])
  const ready = providers.filter((p) => providerReadiness(p).state === 'ready')

  // Enter presses the step's white button, as its ↵ says, unless something
  // else has the key: a field being typed in, a focused button (Enter
  // presses that one), or a dialog open over the setup (a model sign-in).
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Enter' || event.defaultPrevented || event.isComposing || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
      const target = event.target instanceof Element ? event.target : null
      if (target?.closest('input, textarea, select, button, a, [contenteditable="true"], [role="switch"]')) return
      const overlay = root.current
      if (!overlay || [...document.querySelectorAll('[role="dialog"]')].some((dialog) => dialog !== overlay)) return
      const primary = overlay.querySelector<HTMLButtonElement>('.onboarding__step [data-primary]:not(:disabled)')
      if (!primary) return
      event.preventDefault()
      primary.click()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  /**
   * Closes the setup, then hands over to the tour or the app: the column
   * steps back and the setup fades off the real app under it. An updated
   * install's tour is the one of what's new; without it, what's new counts as
   * seen, so it doesn't come up on its own afterwards.
   */
  const finish = async (how: 'done' | 'skipped', tour: boolean): Promise<void> => {
    if (leaving) return
    setLeaving(true)
    await new Promise((done) => window.setTimeout(done, reduceMotion() ? 0 : how === 'done' ? 380 : 240))
    try {
      await patchSettings({
        // The setup has a Tabs step and a step for where they go, skipped or not: neither popup asks again after it.
        onboarding: updated
          ? { setup: how, finishedAt: Date.now(), whatsNew: tour ? null : WHATS_NEW_RELEASE, tabsAsked: true, placeAsked: true }
          : { setup: how, finishedAt: Date.now(), tour: tour ? 'pending' : 'skipped', tabsAsked: true, placeAsked: true }
      })
    } catch {
      // Not saved: the setup comes back as it was rather than frozen mid-exit
      // with every button refusing (`leaving` would stay set).
      setLeaving(false)
      return
    }
    if (tour) startTour(updated ? 'whatsNew' : 'app')
  }

  const name = updated ? `Set up Eaon ${WHATS_NEW_RELEASE}` : 'Set up Eaon'
  // On <body>, like the app's dialogs: nothing in the app around it can move or clip it.
  return createPortal(
    <div ref={root} className="onboarding" data-leaving={leaving || undefined} role="dialog" aria-modal="true" aria-label={name}>
      <header className="onboarding__bar">
        {index > 0 && step !== 'ready' ? (
          <button type="button" className="onboarding__quiet onboarding__back" onClick={back} disabled={leaving}>
            <ArrowLeft size={14} strokeWidth={2} />
            Back
          </button>
        ) : (
          <span />
        )}
        {step !== 'ready' && (
          <button type="button" className="onboarding__quiet onboarding__skip" onClick={() => void finish('skipped', false)} disabled={leaving}>
            Skip setup
          </button>
        )}
      </header>

      <main className="onboarding__scroll">
        <div className="onboarding__column">
          <section key={step} className="onboarding__step" data-direction={direction} aria-label={steps[index]?.label}>
            {step === 'welcome' && <Welcome updated={updated} onNext={next} />}
            {step === 'models' && <ModelsStep ready={ready} refresh={() => void refreshProviders()} onNext={next} />}
            {step === 'look' && <LookStep onNext={next} />}
            {step === 'glass' && <GlassStep onNext={next} />}
            {step === 'tabs' && <TabsStep onNext={next} />}
            {step === 'place' && <PlaceStep onNext={next} />}
            {step === 'import' && <ImportStep onNext={next} />}
            {step === 'tokn' && <ToknStep onNext={next} />}
            {step === 'ready' && <Ready updated={updated} onTour={() => void finish('done', true)} onStart={() => void finish('done', false)} />}
          </section>
        </div>
      </main>

      <footer className="onboarding__foot">
        <nav className="onboarding__dots" aria-label="Setup steps">
          {steps.map((s, i) => {
            const state = i === index ? 'current' : i <= reached ? 'done' : 'todo'
            return (
              <button
                key={s.id}
                type="button"
                className="onboarding__dot"
                data-state={state}
                aria-label={`${s.label}${i === index ? ', this step' : ''}`}
                aria-current={i === index ? 'step' : undefined}
                disabled={i > reached || i === index || leaving}
                onClick={() => go(s.id)}
              >
                <span />
              </button>
            )
          })}
        </nav>
        <p className="onboarding__made">
          <EaonSymbol size={12} />
          Free and source available
        </p>
      </footer>
    </div>,
    document.body
  )
}

/** Eaon's mark. */
function EaonSymbol({ size = 18 }: { size?: number }): JSX.Element {
  return (
    <svg className="onboarding__symbol" width={size} height={size} viewBox="0 0 200 200" aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M186.6 50A100 100 0 1 0 186.6 150H103A15 15 0 0 1 103 120H197.98A100 100 0 0 0 197.98 80H103A15 15 0 0 1 103 50Z"
      />
    </svg>
  )
}

/** Children appear one after another, a beat apart. */
const stagger = (i: number): CSSProperties => ({ '--i': i }) as CSSProperties

/** A step's top: its picture (the mark, or an icon on a tile), the title and a line under it. */
function Header({ hero, title, children }: { hero: ReactNode; title: string; children: ReactNode }): JSX.Element {
  return (
    <div className="onboarding__header">
      <div className="onboarding__hero" style={stagger(0)}>
        {hero}
      </div>
      <h1 className="onboarding__title" style={stagger(1)}>
        {title}
      </h1>
      <p className="onboarding__lede" style={stagger(2)}>
        {children}
      </p>
    </div>
  )
}

/** An icon on a raised tile: the picture at the top of every step but the welcome. */
function Tile({ children }: { children: ReactNode }): JSX.Element {
  return <span className="onboarding__tile">{children}</span>
}

/** The step's buttons, full width and stacked: the white one first. */
function Actions({ at = 4, children }: { at?: number; children: ReactNode }): JSX.Element {
  return (
    <div className="onboarding__actions" style={stagger(at)}>
      {children}
    </div>
  )
}

/** The white button. Enter presses it (Setup), and its ↵ says so. */
function Primary({ onClick, disabled, children }: { onClick: () => void; disabled?: boolean; children: ReactNode }): JSX.Element {
  return (
    <button type="button" className="onboarding__btn onboarding__btn--primary" data-primary onClick={onClick} disabled={disabled}>
      {children}
      <CornerDownLeft className="onboarding__enter" size={13} strokeWidth={2.2} aria-hidden="true" />
    </button>
  )
}

function Secondary({ onClick, title, children }: { onClick: () => void; title?: string; children: ReactNode }): JSX.Element {
  return (
    <button type="button" className="onboarding__btn onboarding__btn--secondary" onClick={onClick} title={title}>
      {children}
    </button>
  )
}

function Welcome({ updated, onNext }: { updated: boolean; onNext: () => void }): JSX.Element {
  return (
    <>
      <Header
        hero={
          <span className="onboarding__mark">
            <span className="onboarding__glow" aria-hidden="true" />
            <EaonSymbol size={56} />
          </span>
        }
        title={updated ? `Eaon ${WHATS_NEW_RELEASE} is here` : 'Welcome to Eaon'}
      >
        {updated
          ? 'A lot has changed since 2026.6. Check your models and pick a look, then see what’s new.'
          : 'Every model you use, agents that keep working on their own, and your coding agents, in one app.'}
      </Header>
      <ul className="onboarding__places" style={stagger(3)} aria-label="What’s in Eaon">
        <li>Chat</li>
        <li>Workers</li>
        <li>Code</li>
      </ul>
      <Actions>
        <Primary onClick={onNext}>Get started</Primary>
      </Actions>
      <p className="onboarding__fine" style={stagger(5)}>
        About 30 seconds. All of it is in Settings later.
      </p>
    </>
  )
}

/**
 * The providers the setup offers by their logos: the few most people have,
 * each saying how it connects, and More for the rest. Each opens Link
 * accounts on just that provider. A sign-in that needs a client of the
 * user's own first (set up in Settings) isn't offered here.
 */
const OFFERED: { id: string; method: LinkMethod; how: string }[] = [
  { id: 'chatgpt', method: 'signin', how: 'Sign in' },
  { id: 'claude-agent', method: 'signin', how: 'Sign in' },
  { id: 'gemini', method: 'key', how: 'API key' },
  { id: 'openrouter', method: 'signin', how: 'Sign in' },
  { id: 'ollama', method: 'local', how: 'On this computer' }
]

/** Which way a ready provider came in by; Eaon's own (Eaon Lite, Eaon Event) need none. */
const wayOf = (provider: Provider): LinkMethod | 'eaon' =>
  provider.category === 'eaon' ? 'eaon' : provider.local ? 'local' : provider.auth === 'oauth' ? 'signin' : 'key'

/** The sign-ins that need a client set up in Settings first; null until known. */
function useNeedsClient(): Set<string> | null {
  const [needs, setNeeds] = useState<Set<string> | null>(null)
  useEffect(() => {
    void window.api.providerAuth
      .status()
      .then((list) => setNeeds(new Set(list.filter((s) => s.needsClientId).map((s) => s.providerId))))
      .catch(() => setNeeds(new Set()))
  }, [])
  return needs
}

/** The step's picture: a few of the providers it connects, fanned out like cards. */
function ProviderFan(): JSX.Element {
  return (
    <span className="onboarding__fan" aria-hidden="true">
      {['chatgpt', 'claude-agent', 'gemini'].map((id) => (
        <span key={id} className="onboarding__fan-card">
          <BrandIcon id={id} size={44} />
        </span>
      ))}
    </span>
  )
}

function ModelsStep({ ready, refresh, onNext }: { ready: Provider[]; refresh: () => void; onNext: () => void }): JSX.Element {
  const providers = useApp((s) => s.providers)
  const needsClient = useNeedsClient()
  // Kept while the dialog closes, so its list doesn't change on the way out.
  const [linking, setLinking] = useState(false)
  const [shown, setShown] = useState<{ method?: LinkMethod; provider?: string }>({})
  const [codeOpen, setCodeOpen] = useState(false)
  const open = (method?: LinkMethod, provider?: string): void => {
    setShown({ method, provider })
    setLinking(true)
  }
  const byId = new Map(providers.map((p) => [p.id, p]))
  const isReady = new Set(ready.map((p) => p.id))
  // Eaon's free models, when they're on: then nothing else is needed to start.
  const eaon = ready.find((p) => wayOf(p) === 'eaon') ?? null
  const offered = OFFERED.filter((o) => byId.has(o.id) && !(o.method === 'signin' && needsClient?.has(o.id)))
  return (
    <>
      <Header hero={<ProviderFan />} title="Connect a model">
        {eaon ? 'Eaon’s free models are on, so you can start right away. Add the AI you already pay for.' : 'Use an AI plan you already have, or an API key.'}
      </Header>
      <div className="onboarding__connect" style={stagger(3)}>
        {eaon && (
          <div className="onboarding__free">
            <BrandIcon id={eaon.id} size={30} name={eaon.name} />
            <span className="onboarding__free-body">
              <span className="onboarding__free-name">{eaon.name}</span>
              <span className="onboarding__free-text">Free models, ready to use</span>
            </span>
            <span className="onboarding__pill">
              <Check size={13} strokeWidth={2.6} />
              On
            </span>
          </div>
        )}
        <div className="onboarding__tiles">
          {offered.map((o) => {
            const provider = byId.get(o.id)!
            const on = isReady.has(o.id)
            return (
              <button
                key={o.id}
                type="button"
                className="onboarding__tile-btn"
                data-on={on || undefined}
                onClick={() => open(o.method, o.id)}
                aria-label={on ? `${provider.name}, connected` : `Connect ${provider.name}`}
              >
                <span className="onboarding__tile-logo">
                  <BrandIcon id={o.id} size={32} name={provider.name} />
                  {on && (
                    <span className="onboarding__tile-check" aria-hidden="true">
                      <Check size={10} strokeWidth={3.4} />
                    </span>
                  )}
                </span>
                <span className="onboarding__tile-name">{provider.name}</span>
                <span className="onboarding__tile-how">{on ? 'Connected' : o.how}</span>
              </button>
            )
          })}
          <button type="button" className="onboarding__tile-btn onboarding__tile-btn--more" onClick={() => open()}>
            <span className="onboarding__tile-logo onboarding__tile-logo--more">
              <LayoutGrid size={16} strokeWidth={1.9} />
            </span>
            <span className="onboarding__tile-name">More</span>
            <span className="onboarding__tile-how">Every provider</span>
          </button>
        </div>
      </div>
      <Actions>
        {ready.length > 0 ? <Primary onClick={onNext}>Continue</Primary> : <Secondary onClick={onNext}>Not now</Secondary>}
      </Actions>
      {/* At an event, its code is the way in: no account or key, and each
          computer gets its own allowance instead of sharing the venue's IP. */}
      <div className="onboarding__code" style={stagger(5)}>
        {codeOpen ? (
          <RedeemCode
            compact
            onRedeemed={() => {
              setCodeOpen(false)
              refresh()
            }}
          />
        ) : (
          <button type="button" className="onboarding__quiet" onClick={() => setCodeOpen(true)}>
            Have an event code?
          </button>
        )}
      </div>
      <LinkAccounts
        inSetup
        only={shown.method}
        provider={shown.provider}
        open={linking}
        onClose={() => {
          setLinking(false)
          refresh()
        }}
      />
    </>
  )
}

type ViewTransitionDocument = Document & { startViewTransition?: (update: () => Promise<void>) => { ready: Promise<void>; finished: Promise<void> } }

function LookStep({ onNext }: { onNext: () => void }): JSX.Element {
  const mode = useApp((s) => s.settings?.appearance.mode ?? 'system')
  const preset = useApp((s) => s.settings?.appearance.light.preset)
  const patchSettings = useApp((s) => s.patchSettings)
  // The colour themes painted in the light or dark that shows right now.
  const tone = useResolvedTone(mode)
  const colour = THEMES.find((theme) => theme.name === preset) ?? THEMES[0]
  const options: { value: ThemeMode; label: string; icon: JSX.Element }[] = [
    { value: 'system', label: 'System', icon: <Laptop size={14} strokeWidth={2} /> },
    { value: 'light', label: 'Light', icon: <Sun size={14} strokeWidth={2} /> },
    { value: 'dark', label: 'Dark', icon: <Moon size={14} strokeWidth={2} /> }
  ]

  /**
   * The new look spreads out from the click, over the old one. A view
   * transition snapshots the window before and after, so the whole screen
   * changes together in one sweep.
   */
  const choose = (value: ThemeMode, event: MouseEvent<HTMLButtonElement>): void => {
    if (value === mode) return
    const apply = (): Promise<void> => patchSettings({ appearance: { mode: value } }).then(() => undefined)
    const doc = document as ViewTransitionDocument
    const before = document.documentElement.dataset.theme
    if (!doc.startViewTransition || reduceMotion()) {
      void apply()
      return
    }
    // A keyboard press has no pointer position: spread from the button's middle.
    const box = event.currentTarget.getBoundingClientRect()
    const x = event.detail === 0 ? box.left + box.width / 2 : event.clientX
    const y = event.detail === 0 ? box.top + box.height / 2 : event.clientY
    const root = document.documentElement
    root.dataset.themeReveal = ''
    const transition = doc.startViewTransition(async () => {
      await apply()
      // useTheme writes the palette in an effect after the settings land; wait for it.
      for (let i = 0; i < 6 && root.dataset.theme === before; i++) await new Promise((done) => requestAnimationFrame(() => done(undefined)))
    })
    void transition.ready.then(() => {
      const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y))
      root.animate({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] }, { duration: 620, easing: EASE, pseudoElement: '::view-transition-new(root)' })
    })
    void transition.finished.finally(() => delete root.dataset.themeReveal)
  }

  return (
    <>
      <Header
        hero={
          <Tile>
            <Palette size={20} strokeWidth={1.8} />
          </Tile>
        }
        title="Light or dark?"
      >
        And the colours to go with it. The app icon, text size and more are in Settings → Appearance.
      </Header>
      <div className="onboarding__themes" role="radiogroup" aria-label="Appearance" style={stagger(3)}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={mode === option.value}
            className="onboarding__theme"
            data-on={mode === option.value || undefined}
            onClick={(event) => choose(option.value, event)}
          >
            <span className="onboarding__swatch" data-look={option.value}>
              <span className="onboarding__swatch-side" />
              <span className="onboarding__swatch-main">
                <span />
                <span />
              </span>
            </span>
            <span className="onboarding__theme-label">
              {option.icon}
              {option.label}
            </span>
          </button>
        ))}
      </div>
      <div className="onboarding__colours" style={stagger(4)}>
        <div className="onboarding__colours-head">
          <span>Colours</span>
          <span className="onboarding__colours-name">{colour.name}</span>
        </div>
        <div className="onboarding__colours-grid" role="radiogroup" aria-label="Colour theme">
          {THEMES.map((theme) => (
            <button
              key={theme.name}
              type="button"
              role="radio"
              aria-checked={theme.name === colour.name}
              aria-label={theme.name}
              title={theme.name}
              className="onboarding__colour"
              data-on={theme.name === colour.name || undefined}
              onClick={() => void patchSettings(themePatch(theme, useApp.getState().settings))}
            >
              <ThemeSwatch palette={theme[tone]} tone={tone} />
            </button>
          ))}
        </div>
      </div>
      <Actions at={5}>
        <Primary onClick={onNext}>Continue</Primary>
      </Actions>
    </>
  )
}

/** Liquid glass in one choice: off, or on with one of its looks (Settings → Appearance → Glass has the strength). */
type GlassChoice = 'off' | LiquidLook

/**
 * See-through and liquid glass: a wallpaper behind the window (the desktop's
 * own, or one of Eaon's), with the panels as glass over it. While this step
 * shows with See-through on, the setup is see-through too and the app under
 * it steps aside (onboarding.css, `data-setup-glass`), so the step's own card
 * is real liquid glass over the real wallpaper and every choice shows as it
 * will look. A picture or video of one's own, tint and blur are in Settings.
 */
function GlassStep({ onNext }: { onNext: () => void }): JSX.Element {
  const { see, glass, patchSettings } = useApp(
    useShallow((s) => ({ see: s.settings?.appearance.seeThrough, glass: s.settings?.appearance.glass, patchSettings: s.patchSettings }))
  )

  useEffect(() => {
    document.body.dataset.setupGlass = 'on'
    return () => {
      delete document.body.dataset.setupGlass
    }
  }, [])

  const current = glass ?? GLASS_DEFAULT
  const liquid = current.liquid ?? GLASS_DEFAULT.liquid ?? 50
  const choice: GlassChoice = liquid === 0 ? 'off' : (current.liquidLook ?? 'frosted')
  const chooseGlass = (next: GlassChoice): void => {
    // On again after off: the design's own strength, not the 0 it was left at.
    const strength = next === 'off' ? 0 : liquid > 0 ? liquid : (GLASS_DEFAULT.liquid ?? 50)
    void patchSettings({ appearance: { glass: { ...current, liquid: strength, ...(next === 'off' ? {} : { liquidLook: next }) } } })
  }

  const header = (
    <Header
      hero={
        <Tile>
          <Droplet size={20} strokeWidth={1.8} />
        </Tile>
      }
      title="See-through and liquid glass"
    >
      A wallpaper behind the window, with glass over it. More in Settings → Appearance.
    </Header>
  )
  if (!see) {
    return (
      <>
        {header}
        <Actions>
          <Primary onClick={onNext}>Continue</Primary>
        </Actions>
      </>
    )
  }

  const set = (patch: Partial<typeof see>): void => void patchSettings({ appearance: { seeThrough: { ...see, ...patch } } })
  const platform = window.api.platform
  // A picture of one's own is chosen in Settings; one already chosen (an updated install) is offered back.
  const source = wallpaperSource(see, platform)
  const options = [
    ...(desktopKnown(platform) ? [{ value: 'desktop' as const, label: 'Desktop' }] : []),
    { value: 'eaon' as const, label: 'Eaon' },
    ...(see.custom ? [{ value: 'custom' as const, label: 'Yours' }] : [])
  ]
  const wallpaperText = { desktop: 'Your desktop’s own', eaon: 'One of Eaon’s', custom: 'The one you chose' }
  return (
    <>
      {header}
      <div className="onboarding__glass" style={stagger(3)}>
        <Card className="onboarding__glass-card">
          <Row title="See-through" description="Show a wallpaper through the window">
            <Switch label="See-through" checked={see.enabled} onChange={(enabled) => set({ enabled })} />
          </Row>
          {see.enabled && (
            <>
              <Row title="Wallpaper" description={wallpaperText[source]}>
                <Segmented value={source} onChange={(next) => set({ source: next })} options={options} />
              </Row>
              {source === 'eaon' && <EaonWallpapers value={wallpaperOf(see.wallpaper).id} onChange={(wallpaper) => set({ source: 'eaon', wallpaper })} />}
              <Row title="Liquid glass" description={GLASS_TEXT[choice]}>
                <Segmented
                  value={choice}
                  onChange={chooseGlass}
                  options={[
                    { value: 'off' as const, label: 'Off' },
                    { value: 'frosted' as const, label: 'Frosted' },
                    { value: 'clear' as const, label: 'Clear' },
                    { value: 'crystal' as const, label: 'Crystal' }
                  ]}
                />
              </Row>
            </>
          )}
        </Card>
      </div>
      <Actions>
        <Primary onClick={onNext}>Continue</Primary>
      </Actions>
    </>
  )
}

/** What each liquid glass choice is, under it. */
const GLASS_TEXT: Record<GlassChoice, string> = {
  off: 'Plain frosted glass, with no lens at the edges',
  frosted: 'Frosted in the middle so text always reads, with a lens at the edge',
  clear: 'More of the picture through, lightly frosted',
  crystal: 'A thicker lens at the edge and brighter light on it'
}

/**
 * Which tabs the top bar has and their order: Chat, Workers and the ADE, each
 * on or off. The same list as Settings → General → Tabs.
 */
function TabsStep({ onNext }: { onNext: () => void }): JSX.Element {
  return (
    <>
      <Header
        hero={
          <Tile>
            <AppWindow size={20} strokeWidth={1.8} />
          </Tile>
        }
        title="Pick your tabs"
      >
        Keep the ones you’ll use, in the order you want them. You can change this later in Settings → General.
      </Header>
      <div className="onboarding__tabs" style={stagger(3)}>
        <TabsPicker />
      </div>
      <Actions>
        <Primary onClick={onNext}>Continue</Primary>
      </Actions>
    </>
  )
}

/** Where the tabs go, with the tabs just picked: the cards shared with the popup after updating (PlaceChoice.tsx). */
function PlaceStep({ onNext }: { onNext: () => void }): JSX.Element {
  return (
    <>
      <Header
        hero={
          <Tile>
            <LayoutPanelTop size={20} strokeWidth={1.8} />
          </Tile>
        }
        title="Where should your tabs go?"
      >
        It changes right away. Switch any time in Settings → General.
      </Header>
      <PlaceChoice style={stagger(3)} />
      <Actions>
        <Primary onClick={onNext}>Continue</Primary>
      </Actions>
    </>
  )
}

/**
 * Import from other apps: the sessions and project scripts other agent apps
 * have (Conductor, Orca, Paradev, Claude Squad, T3 Code, Synara, Crystal),
 * and the MCP servers set up in Claude, Cursor, Windsurf, VS Code or Gemini
 * CLI, ticked to come over. Only what those apps keep about the work and their
 * server lists are read; never an account, a chat or a sign-in.
 */
function ImportStep({ onNext }: { onNext: () => void }): JSX.Element {
  const servers = useImportServers()
  const work = useAgentAppsImport()
  const count = servers.count + work.count
  const working = servers.working || work.working
  const bring = async (): Promise<void> => {
    const sessions = work.count > 0 ? await work.run() : true
    const tools = servers.count > 0 ? await servers.run() : true
    if (sessions && tools) onNext()
  }
  return (
    <>
      <Header
        hero={
          <Tile>
            <FolderInput size={20} strokeWidth={1.8} />
          </Tile>
        }
        title="Bring your work over"
      >
        Your sessions, chats and tools from the apps you already use. Nothing in those apps changes.
      </Header>
      <div className="onboarding__import" style={stagger(3)}>
        <div className="onboarding__import-scroll edge-fade">
          <ImportSources work={work} tools={servers} />
        </div>
      </div>
      {(work.error || servers.error) && <p className="onboarding__note onboarding__note--error">{work.error ?? servers.error}</p>}
      <Actions>
        {count > 0 ? (
          <>
            <Primary onClick={() => void bring()} disabled={working}>
              {working ? <Loader2 size={15} strokeWidth={2} className="spinner" /> : null}
              Import
            </Primary>
            <Secondary onClick={onNext}>Skip</Secondary>
          </>
        ) : (
          <Secondary onClick={onNext}>Skip</Secondary>
        )}
      </Actions>
    </>
  )
}

function ToknStep({ onNext }: { onNext: () => void }): JSX.Element {
  const state = useToknAccount()
  const patchSettings = useApp((s) => s.patchSettings)
  // Offered on: it's the point of the step. It takes effect only with a Tokn account, on Continue.
  const [trackCli, setTrackCli] = useState(true)
  const account = state?.account ?? null
  const pending = state?.signIn.state === 'pending'
  const failed = state?.signIn.state === 'error'
  // Signed in while the step shows: the account opens into the list rather than being there from the start.
  const [arrives] = useState(() => state !== null && !state.account)

  const proceed = (): void => {
    // The switch is the person's choice; it takes effect once there's a Tokn account to publish to.
    void patchSettings({ toknCli: { sync: trackCli } }).then(() => window.api.toknCli.apply())
    onNext()
  }

  return (
    <>
      <Header
        hero={
          <Tile>
            <ToknMark size={22} />
          </Tile>
        }
        title="Track your usage with Tokn"
      >
        See what your AI use costs and keep a streak going on toknhq.com. Eaon sends daily totals only, never your prompts or code.
      </Header>
      <div className="onboarding__list" style={stagger(3)}>
        {account && <AccountRow account={account} arrives={arrives} />}
        <label className="onboarding__row onboarding__option">
          <span className="onboarding__row-body">
            <span className="onboarding__row-title">Also track Claude Code, Codex and other CLIs</span>
            <span className="onboarding__row-text onboarding__row-text--wrap">Published to the same profile, also while Eaon is closed.</span>
          </span>
          <Switch checked={trackCli} onChange={setTrackCli} label="Also track the coding CLIs" />
        </label>
      </div>
      <Actions>
        {account ? (
          <Primary onClick={proceed}>Continue</Primary>
        ) : (
          <>
            {pending ? (
              <button type="button" className="onboarding__btn onboarding__btn--secondary" onClick={() => void window.api.usage.cancelSignIn()} title="Cancel">
                <Loader2 size={15} className="spinner" />
                Waiting for your browser…
              </button>
            ) : (
              <Primary onClick={() => void window.api.usage.signIn()}>{failed ? 'Try again' : 'Sign in with Tokn'}</Primary>
            )}
            <Secondary onClick={proceed}>Not now</Secondary>
          </>
        )}
      </Actions>
      {failed && state?.signIn.error && <p className="onboarding__note onboarding__note--error">{state.signIn.error}</p>}
      {pending && <p className="onboarding__note">Approve Eaon on toknhq.com. No account yet? You can make one there.</p>}
    </>
  )
}

/** The Tokn account signed in to, as the list's first row: who it is, and their profile on toknhq.com. */
function AccountRow({ account, arrives }: { account: ToknAccount; arrives: boolean }): JSX.Element {
  const name = account.name?.trim()
  return (
    <div className="onboarding__account" data-arrives={arrives || undefined}>
      <div className="onboarding__row onboarding__account-row">
        <span className="onboarding__avatar" aria-hidden="true">
          {(name || account.handle).charAt(0).toUpperCase()}
          <span className="onboarding__avatar-mark">
            <ToknMark size={14} />
          </span>
        </span>
        <span className="onboarding__row-body">
          <span className="onboarding__row-title">{name || `@${account.handle}`}</span>
          <span className="onboarding__row-text onboarding__account-status">{name ? `@${account.handle} · Signed in with Tokn` : 'Signed in with Tokn'}</span>
        </span>
        <button
          type="button"
          className="onboarding__quiet onboarding__profile"
          title={account.profileUrl.replace(/^https?:\/\//, '')}
          onClick={() => void window.api.app.openExternal(account.profileUrl)}
        >
          Profile
          <ArrowUpRight size={13} strokeWidth={2} />
        </button>
      </div>
    </div>
  )
}

function Ready({ updated, onTour, onStart }: { updated: boolean; onTour: () => void; onStart: () => void }): JSX.Element {
  const mod = window.api.platform === 'darwin' ? '⌘' : 'Ctrl'
  // The tabs as picked a step ago, each on its place's key.
  const tabs = useApp((s) => s.settings?.general.tabs)
  const keys = [
    ...shownTabs(tabs)
      .slice(0, 4)
      .map((tab, place) => ({ keys: [mod, String(place + 1)], text: TAB_LABEL[tab] })),
    { keys: [mod, ','], text: 'Settings' }
  ]
  return (
    <>
      <Header
        hero={
          <span className="onboarding__done">
            <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
              <path d="M7 13.4 11.2 17.5 19.2 9" pathLength={1} />
            </svg>
          </span>
        }
        title="You’re all set"
      >
        {updated ? `Take a one-minute tour of what’s new in ${WHATS_NEW_RELEASE}, or start right away.` : 'Take a one-minute tour of where everything is, or start right away.'}
      </Header>
      <div className="onboarding__keys" style={stagger(3)}>
        {keys.map((key) => (
          <div key={key.text} className="onboarding__key">
            <span>{key.text}</span>
            <span className="onboarding__kbd">
              {key.keys.map((k) => (
                <kbd key={k}>{k}</kbd>
              ))}
            </span>
          </div>
        ))}
      </div>
      <Actions>
        <Primary onClick={onTour}>{updated ? 'See what’s new' : 'Show me around'}</Primary>
        <Secondary onClick={onStart}>Start using Eaon</Secondary>
      </Actions>
      <p className="onboarding__fine" style={stagger(5)}>
        The tour is in Settings → General whenever you want it.
      </p>
    </>
  )
}
