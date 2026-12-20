import { useEffect, useRef, useState } from 'react'
import { ExternalLink, Star, X } from './icons'
import { askAfterMs, FIRST_ASK_AFTER_MS, type StarResult } from '@shared/star'
import { useApp } from '../state/store'
import { onboardingShowing, useOnboardingShowing } from './onboarding/onboardingStore'

/** How often time in front of the app is counted. */
const TICK_MS = 15_000
/** How long the thank-you stays before the card goes. */
const THANKS_MS = 5_000
/** How long the card waits for a star pressed on github.com. */
const WAIT_FOR_STAR_MS = 90_000

/**
 * "Enjoying Eaon?" — a small card in the corner after 10 to 20 minutes of
 * using the app in a session (only time with the window in front counts).
 * The very first time it comes after half a minute, as a welcome ("Welcome to
 * Eaon" on a fresh install). Main decides whether it may ask at all
 * (main/starPrompt.ts): never once the person's GitHub account has starred
 * the repository or they went to it from here, and rarely otherwise. With
 * the GitHub CLI signed in on this computer the button stars it right there,
 * and nothing opens; without it, the button opens the repository instead.
 */
export function StarPrompt(): JSX.Element | null {
  const [card, setCard] = useState<'none' | 'first' | 'later'>('none')
  const aside = useOnboardingShowing()
  // "Welcome to Eaon" is for a fresh install; someone who updated has been here before.
  const fresh = useApp((s) => s.settings?.onboarding.fresh === true)
  useEffect(() => {
    const target = askAfterMs(Math.random())
    let used = 0
    /** Time with the window on screen, focused or not, for the first ask. */
    let seen = 0
    let last = Date.now()
    let wasShowing = true
    let triedFirst = false
    const timer = window.setInterval(() => {
      const now = Date.now()
      const step = now - last
      last = now
      // A long gap is the computer asleep, not use. A stretch the setup or a tour
      // was up for, at either end, isn't counted: time in them isn't time in the app.
      const showing = onboardingShowing()
      const counts = document.visibilityState === 'visible' && step < 3 * TICK_MS && !showing && !wasShowing
      if (counts) seen += step
      if (counts && document.hasFocus()) used += step
      wasShowing = showing
      if (!triedFirst && seen >= FIRST_ASK_AFTER_MS) {
        triedFirst = true
        void window.api.star
          .shouldAskFirst()
          .then((ask) => {
            if (!ask) return
            window.clearInterval(timer)
            setCard('first')
          })
          .catch(() => undefined)
      }
      if (used < target) return
      window.clearInterval(timer)
      void window.api.star
        .shouldAsk()
        .then((ask) => ask && setCard('later'))
        .catch(() => undefined)
    }, TICK_MS)
    return () => window.clearInterval(timer)
  }, [])
  // A tour started from Help while the card is up: the card waits under it, and comes back after.
  return card !== 'none' && !aside ? <StarCard intro={card === 'first' && fresh} onClosed={() => setCard('none')} /> : null
}

/** The corner cards' width and inset (settings.css .star-card). */
const CARD_W = 360
const CARD_INSET = 20

/**
 * Lifts the corner card above the message box while it would sit on it: in an ordinary window the box's model
 * chip, mic and send button were under the card. What stacks above the box
 * counts too (an unavailable model's notice and its buttons, queued
 * messages, the pinned goal and plan). Elsewhere they stay in the corner.
 * The card reads `--corner-card-bottom`.
 */
export function useCornerClear(active: boolean): void {
  useEffect(() => {
    if (!active) return
    const root = document.documentElement
    const place = (): void => {
      let bottom = CARD_INSET
      const cardLeft = window.innerWidth - CARD_INSET - Math.min(CARD_W, window.innerWidth - 2 * CARD_INSET)
      const parts = [...document.querySelectorAll<HTMLElement>('.composer-stack, .composer-dock__pinned')].filter(
        (el) => el.getClientRects().length > 0 && !el.closest('.onboarding')
      )
      for (const part of parts) {
        const rect = part.getBoundingClientRect()
        if (rect.height === 0 || rect.right <= cardLeft || rect.bottom < window.innerHeight - 320) continue
        bottom = Math.max(bottom, window.innerHeight - rect.top + 12)
      }
      root.style.setProperty('--corner-card-bottom', `${Math.round(bottom)}px`)
    }
    place()
    // The box grows as text is typed, and comes and goes with the page.
    const timer = window.setInterval(place, 800)
    window.addEventListener('resize', place)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('resize', place)
      root.style.removeProperty('--corner-card-bottom')
    }
  }, [active])
}

/**
 * The card itself, once main has said it may ask, with `intro` for a first
 * launch: "If it helped today" says nothing to someone who just started.
 */
export function StarCard({ intro = false, onClosed }: { intro?: boolean; onClosed: () => void }): JSX.Element {
  useCornerClear(true)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<StarResult | null>(null)
  // Whether the GitHub CLI here can star it (it answers "not yet"); until it says, the button offers GitHub.
  const [canStar, setCanStar] = useState(false)
  const closing = useRef<number | null>(null)

  useEffect(() => {
    let live = true
    void window.api.star
      .status()
      .then((status) => live && setCanStar(status === 'not-starred'))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [])

  useEffect(
    () => () => {
      if (closing.current) window.clearTimeout(closing.current)
    },
    []
  )

  // Opened GitHub without a CLI to star it: when they come back having pressed the star, the card says so.
  const waiting = result !== null && !result.starred
  useEffect(() => {
    if (!waiting) return
    const check = (): void => {
      void window.api.star
        .status()
        .then((status) => {
          if (status !== 'starred') return
          if (closing.current) window.clearTimeout(closing.current)
          setResult({ starred: true })
          closing.current = window.setTimeout(onClosed, THANKS_MS)
        })
        .catch(() => undefined)
    }
    window.addEventListener('focus', check)
    return () => window.removeEventListener('focus', check)
  }, [waiting, onClosed])

  const later = (): void => {
    if (closing.current) window.clearTimeout(closing.current)
    if (!result) void window.api.star.answer('later')
    onClosed()
  }

  const openGitHub = (): void => {
    setBusy(true)
    void window.api.star
      .answer('star')
      .then((outcome) => outcome ?? { starred: false, reason: 'failed' as const })
      .catch(() => ({ starred: false, reason: 'failed' as const }))
      .then((outcome) => {
        setResult(outcome)
        setBusy(false)
        // Not starred from here: it waits longer, for them to press the star on GitHub and come back.
        closing.current = window.setTimeout(onClosed, outcome.starred ? THANKS_MS : WAIT_FOR_STAR_MS)
      })
  }

  return (
    <div className="star-card" role="dialog" aria-labelledby="star-card-title">
      <div className="star-card__head">
        <Star className="star-card__icon" size={16} strokeWidth={2} fill="currentColor" aria-hidden />
        <span id="star-card-title" className="star-card__title">
          {result ? (result.starred ? 'Starred. Thank you!' : 'Thanks for stopping by') : intro ? 'Welcome to Eaon' : 'Enjoying Eaon?'}
        </span>
        <button type="button" className="star-card__close" aria-label="Close" onClick={later}>
          <X size={14} strokeWidth={2} />
        </button>
      </div>
      <p className="star-card__text">
        {result
          ? result.starred
            ? 'Your star is on the repository. It helps other developers find Eaon.'
            : 'The repository is open in your browser. Press ★ there to star it.'
          : intro
            ? 'Eaon is free, and its source is on GitHub. If you can, star it there; it helps other developers find it.'
            : 'Eaon’s source is on GitHub. If it helped today, a star there helps other developers find it.'}
      </p>
      {!result && (
        <div className="star-card__actions">
          <button type="button" className="star-card__btn star-card__btn--github" disabled={busy} onClick={openGitHub}>
            {canStar ? <Star size={14} strokeWidth={2} /> : <ExternalLink size={14} strokeWidth={2} />}
            {busy ? (canStar ? 'Starring…' : 'Opening…') : canStar ? 'Star on GitHub' : 'Open GitHub'}
          </button>
          <button type="button" className="star-card__btn" disabled={busy} onClick={later}>
            Later
          </button>
        </div>
      )}
    </div>
  )
}
