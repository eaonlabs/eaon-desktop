import { useEffect, useRef, useState, type JSX } from 'react'
import { ChevronRight, RefreshCw, Settings2 } from './icons'
import type { ProviderWindow } from '@shared/providerUsage'
import { useApp } from '../state/store'
import { ensureLimits, refreshLimits, ringViews, useLimitsSources, type LimitsView } from '../state/limits'
import { LimitsCard, windowName } from './LimitsCard'
import { Popover, type Placement } from './ui'
import { ProviderMark } from './composer/ProviderMark'
import { RingPicker } from './RingPicker'
import '../styles/usageRings.css'
import '../styles/limits.css'

/**
 * The ADE header's plan usage: a ring for each plan picked (at most two), its
 * logo in the middle. Both limits draw the week round the outside and the
 * five-hour session inside, each arc the share still left; or one ring for
 * whichever the setting picks. A click opens the plan's card: every limit,
 * when each resets, whether the pace lasts, and its details. Which plans
 * (and which accounts) the rings show is changed right there: the card's
 * Change rings button, or a right-click on a ring.
 */

const REFRESH_MS = 5 * 60_000

/** What the ring draws, by the setting: both limits, or one of them. */
function pick(windows: ProviderWindow[], mode: 'both' | '5h' | 'weekly'): { outer?: ProviderWindow; inner?: ProviderWindow } {
  const session = windows.find((w) => w.id === 'session') ?? windows.find((w) => /5\s*h/i.test(`${w.label} ${w.span}`))
  const week = windows.find((w) => w.id === 'week') ?? windows.find((w) => w !== session && /week/i.test(w.label))
  if (mode === '5h') return { inner: session ?? week ?? windows[0] }
  if (mode === 'weekly') return { inner: week ?? session ?? windows[0] }
  if (session || week) return { outer: week, inner: session }
  return { inner: windows[0] }
}

/** `placement`: where a ring's card opens, below the ADE header's rings or above the sidebar's. */
export function UsageRings({ placement = 'bottom-end' }: { placement?: Placement }): JSX.Element | null {
  // Drawn again whenever either source is read.
  useLimitsSources()
  const chosen = useApp((s) => s.settings?.usageLimits?.sidebar ?? ['codex', 'claude'])
  // One card at a time: opening one ring's card closes the other's, and the picker.
  const [opened, setOpened] = useState<string | null>(null)
  // The picker hangs off the rings as a group, so it stays open while the rings it lists come and go.
  const [picking, setPicking] = useState(false)
  const group = useRef<HTMLDivElement>(null)
  const setSettingsPage = useApp((s) => s.setSettingsPage)

  useEffect(() => {
    ensureLimits()
    const id = setInterval(() => void refreshLimits(), REFRESH_MS)
    return () => clearInterval(id)
  }, [])

  const views = ringViews(chosen)
  if (views.length === 0) return null
  // Two rings on one plan (two accounts) look alike: each gets its account's initial.
  const shared = (view: LimitsView): boolean => views.filter((v) => v.id === view.id).length > 1
  return (
    <div ref={group} className="usage-rings" role="group" aria-label="Plan usage">
      {views.map((view) => {
        const key = view.ring ?? view.id
        return (
          <Ring
            key={key}
            view={view}
            badge={shared(view) ? initial(view.account) : null}
            placement={placement}
            open={opened === key}
            setOpen={(open) => {
              setOpened(open ? key : null)
              if (open) setPicking(false)
            }}
            onPick={() => {
              setOpened(null)
              setPicking(true)
            }}
          />
        )
      })}
      <Popover anchor={group} open={picking} onClose={() => setPicking(false)} placement={placement} standalone offset={10} width={300} className="usage-card">
        <div className="usage-card__inner">
          <RingPicker />
          <div className="usage-card__foot">
            <span />
            <button
              className="usage-card__more"
              onClick={() => {
                setPicking(false)
                setSettingsPage('usage-limits')
              }}
            >
              Ring options
              <ChevronRight size={13} strokeWidth={2} />
            </button>
          </div>
        </div>
      </Popover>
    </div>
  )
}

/** "work@x.com" → "W"; nothing for an account with no name yet. */
function initial(account: string | null): string | null {
  const letter = account?.trim().match(/[\p{L}\p{N}]/u)?.[0]
  return letter ? letter.toUpperCase() : null
}

function Ring({
  view,
  badge,
  placement,
  open,
  setOpen,
  onPick
}: {
  view: LimitsView
  badge: string | null
  placement: Placement
  open: boolean
  setOpen: (open: boolean) => void
  /** Open the picker: which plans and accounts the rings show. */
  onPick: () => void
}): JSX.Element {
  const anchor = useRef<HTMLButtonElement>(null)
  const limits = useApp((s) => s.settings?.usageLimits)
  const patchSettings = useApp((s) => s.patchSettings)
  const setSettingsPage = useApp((s) => s.setSettingsPage)
  const [details, setDetails] = useState(limits?.details ?? false)
  const { outer, inner } = pick(view.windows, limits?.ring ?? 'both')
  const left = (w?: ProviderWindow): number => (w ? Math.max(0, 100 - w.percent) : 0)
  // Reset since the figures were seen (liveWindow): its use since isn't known, so it isn't "100% left".
  const unseen = (w?: ProviderWindow): boolean => Boolean((w as { hasReset?: boolean } | undefined)?.hasReset)
  const label =
    [inner, outer]
      .filter((w): w is ProviderWindow => Boolean(w))
      .map((w) => (unseen(w) ? `${windowName(w)} started again, not seen since` : `${Math.round(left(w))}% of ${windowName(w)} left`))
      .join(', ') || (view.note ?? 'No limits reported')
  // A ring kept on one account says whose it is.
  const who = view.ring?.includes(':') && view.account ? `${view.name} (${view.account})` : view.name

  return (
    <>
      <button
        ref={anchor}
        className="usage-ring"
        data-open={open || undefined}
        data-off={view.windows.length === 0 || undefined}
        onClick={() => {
          setOpen(!open)
          if (!open) {
            setDetails(limits?.details ?? false)
            void refreshLimits()
          }
        }}
        // Right-click: straight to choosing what the rings show.
        onContextMenu={(event) => {
          event.preventDefault()
          onPick()
        }}
        aria-label={`${who}: ${label}`}
        title={`${who} · ${label}\nRight-click to choose what the rings show`}
      >
        <svg className="usage-ring__svg" viewBox="0 0 40 40" aria-hidden="true">
          {outer && <Arc r={17.5} left={left(outer)} tone={unseen(outer) ? 'unknown' : tone(outer, 'week')} />}
          {inner && <Arc r={outer ? 12.5 : 16} left={left(inner)} tone={unseen(inner) ? 'unknown' : tone(inner, 'session')} />}
          {!inner && !outer && <circle className="usage-ring__track" cx="20" cy="20" r="16" />}
        </svg>
        <span className="usage-ring__mark">
          <ProviderMark providerId={view.mark} size={outer ? 13 : 15} />
        </span>
        {badge && (
          <span className="usage-ring__badge" aria-hidden="true">
            {badge}
          </span>
        )}
      </button>
      <Popover
        anchor={anchor}
        open={open}
        onClose={() => setOpen(false)}
        placement={placement}
        standalone
        offset={10}
        width={320}
        className="usage-card"
      >
        <div className="usage-card__inner">
          <LimitsCard
            view={view}
            flat
            details={details}
            banked={limits?.banked ?? true}
            tokens={limits?.tokens ?? true}
            onDetailsChange={(next) => {
              setDetails(next)
              // The last choice is the next card's default.
              if (limits) void patchSettings({ usageLimits: { ...limits, details: next } })
            }}
          />
          <div className="usage-card__foot">
            <span className="usage-card__foot-start">
              <button className="usage-card__refresh" onClick={() => void refreshLimits()} aria-label="Read usage again" title="Read usage again">
                <RefreshCw size={12} strokeWidth={2} />
              </button>
              <button className="usage-card__change" onClick={onPick} title="Choose which plans and accounts the rings show">
                <Settings2 size={13} strokeWidth={2} />
                Change rings
              </button>
            </span>
            <button
              className="usage-card__more"
              onClick={() => {
                setOpen(false)
                setSettingsPage('usage')
              }}
            >
              Usage
              <ChevronRight size={13} strokeWidth={2} />
            </button>
          </div>
        </div>
      </Popover>
    </>
  )
}

/** Plenty left reads as the window's own colour; running low, as a warning. */
function tone(w: ProviderWindow, kind: 'session' | 'week'): string {
  const left = 100 - w.percent
  if (left <= 10) return 'low'
  if (left <= 25) return 'warn'
  return kind
}

function Arc({ r, left, tone }: { r: number; left: number; tone: string }): JSX.Element {
  const length = 2 * Math.PI * r
  const shown = Math.max(0, Math.min(100, left))
  return (
    <>
      <circle className="usage-ring__track" cx="20" cy="20" r={r} />
      <circle
        className="usage-ring__arc"
        data-tone={tone}
        cx="20"
        cy="20"
        r={r}
        strokeDasharray={`${(length * shown) / 100} ${length}`}
        // From twelve o'clock, clockwise.
        transform="rotate(-90 20 20)"
      />
    </>
  )
}
