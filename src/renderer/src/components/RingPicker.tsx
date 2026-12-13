import { useEffect, type JSX } from 'react'
import { Check } from './icons'
import { MAX_RINGS, toggleRing } from '@shared/providerUsage'
import type { Settings } from '@shared/types'
import { useApp } from '../state/store'
import { ensureLimits, ringChoices, useLimitsSources } from '../state/limits'
import { ProviderMark } from './composer/ProviderMark'
import '../styles/ringPicker.css'

/**
 * Which plans the rings show: every plan signed in on this computer, and
 * under Claude Code and Codex each of their accounts, so a ring can stay on
 * one account (a second Claude login, a work Codex) instead of following
 * whichever is in use. Up to two; a third replaces the oldest.
 *
 * Opened from the rings themselves (a card's Change rings, or a right-click
 * on a ring) and on Settings → Usage → Plan rings.
 */

const DEFAULTS: Settings['usageLimits'] = { sidebar: ['codex', 'claude'], ring: 'both', details: false, banked: true, tokens: true }

export function RingPicker(): JSX.Element {
  const limits = useApp((s) => s.settings?.usageLimits)
  const patchSettings = useApp((s) => s.patchSettings)
  const { cli, provider } = useLimitsSources()
  const chosen = limits?.sidebar ?? DEFAULTS.sidebar

  useEffect(() => ensureLimits(), [])

  const choices = ringChoices(cli, provider, chosen, Date.now())
  const toggle = (ring: string, on: boolean): void => {
    // A pick whose account was removed since can't be seen to turn off: it goes now.
    const kept = chosen.filter((r) => choices.some((c) => c.ring === r) || !r.includes(':'))
    void patchSettings({ usageLimits: { ...DEFAULTS, ...limits, sidebar: toggleRing(kept, ring, on) } })
  }

  return (
    <div className="ring-picker">
      <div className="ring-picker__head">
        <span className="ring-picker__title">Show in the rings</span>
        <span className="ring-picker__count">
          {Math.min(chosen.length, MAX_RINGS)} of {MAX_RINGS}
        </span>
      </div>
      {choices.length === 0 ? (
        <p className="ring-picker__empty">No plan is signed in on this computer yet. Sign in to Claude Code, Codex or Cursor and it shows up here.</p>
      ) : (
        <div className="ring-picker__list" role="group" aria-label="Plans the rings show">
          {choices.map((choice) => {
            const on = chosen.includes(choice.ring)
            return (
              <button
                key={choice.ring}
                type="button"
                role="checkbox"
                aria-checked={on}
                className="ring-picker__row"
                data-on={on || undefined}
                data-nested={choice.nested || undefined}
                onClick={() => toggle(choice.ring, !on)}
              >
                <span className="ring-picker__mark">
                  <ProviderMark providerId={choice.mark} size={choice.nested ? 14 : 16} />
                </span>
                <span className="ring-picker__text">
                  <span className="ring-picker__name">{choice.nested ? choice.detail : choice.name}</span>
                  {!choice.nested && choice.detail && <span className="ring-picker__detail">{choice.detail}</span>}
                </span>
                <span className="ring-picker__check" aria-hidden="true">
                  {on && <Check size={13} strokeWidth={2.4} />}
                </span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
