/**
 * Changing what the window shows (another tab, Settings, a page such as
 * Plugins) as one motion, with a view transition: the window holds still
 * while the new screen is built, then the two crossfade, the new one whole.
 * Its entrances (rows cascading in, a title rising) are finished at once, so
 * it never arrives piece by piece. How each kind of change moves is in
 * app.css, under the root attribute it sets while it runs.
 *
 * Without view transitions, with motion reduced, in a window that isn't on
 * screen, or while another transition runs (the message box's glide, the
 * theme's reveal), the change is simply made.
 */

export type ViewTransition = { finished: Promise<void>; ready?: Promise<void>; skipTransition?: () => void }
type ViewTransitionDocument = Document & {
  startViewTransition?: (update: () => void) => ViewTransition
  activeViewTransition?: unknown
}

/**
 * How long a change may wait for its first frame before it is simply made.
 * A busy window starts within a frame or two; one that draws no frames
 * (hidden as it starts) never does, and until then takes no clicks.
 */
const WAIT_MS = 300

/** Motion is wanted and the window can show it: it draws frames, and nothing covers it. */
export const canAnimate = (): boolean =>
  typeof (document as ViewTransitionDocument).startViewTransition === 'function' &&
  document.visibilityState === 'visible' &&
  document.body.dataset.reduceMotion !== 'on' &&
  !window.matchMedia('(prefers-reduced-motion: reduce)').matches &&
  // The setup covers the window: there is nothing of it to see move.
  !document.querySelector('.onboarding')

/** A view transition is running. */
export const anyTransition = (): boolean => Boolean((document as ViewTransitionDocument).activeViewTransition)

/** A view transition other than `own` is running. */
export const otherTransition = (own: unknown): boolean => {
  const active = (document as ViewTransitionDocument).activeViewTransition
  return Boolean(active) && active !== own
}

/**
 * A screen arriving plays its entrances: chat rows cascading in, the start
 * page's mark and title rising, each worker dropping in, a settings page's
 * parts rising a beat apart. Arriving by a motion, they are finished at once,
 * so it comes whole and in one motion with the rest. Ones that loop (a face
 * breathing, a spinner) carry on.
 */
export function settleEntrances(scope: Element): void {
  for (const animation of document.getAnimations()) {
    const effect = animation.effect as KeyframeEffect | null
    const target = effect?.target
    if (!target || !scope.contains(target)) continue
    // The transition's own crossfade and glides, drawn on the root's pseudo-elements, play on.
    if (effect?.pseudoElement?.startsWith('::view-transition')) continue
    if (animation.effect?.getTiming().iterations === Infinity) continue
    try {
      animation.finish()
    } catch {
      // One that can't be finished (paused at a rate of 0) plays as it would.
    }
  }
}

/** The motion landing now, if any, and the root attribute it set. */
let landing: ViewTransition | null = null
let landingAttr = ''
/** When the last one finished landing. */
let landedAt = 0
/** Counts the motions started, so one taken over before it showed its change never shows it late. */
let turns = 0
let passingOn = false

/**
 * While a view transition runs, every click lands on the page itself
 * (<html>), not on what's under the pointer, whatever `pointer-events` says.
 * A click made while a motion lands (on the next tab, on a row of the new
 * page), or just as it ends, ends it and is passed to what it was aimed at.
 */
function passOnClicks(): void {
  if (passingOn) return
  passingOn = true
  document.addEventListener(
    'click',
    (event) => {
      if (event.target !== document.documentElement || !event.isTrusted) return
      if (!landing && performance.now() - landedAt > 500) return
      const { clientX, clientY } = event
      const current = landing
      current?.skipTransition?.()
      void (current?.finished ?? Promise.resolve()).finally(() => {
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

/**
 * Makes `change` (which must update the screen synchronously, e.g. through
 * flushSync) as one motion, styled by app.css under `:root[data-<attr>]`.
 *
 * `takesOver`: a change of this kind made while another of ours lands takes
 * over from where things are, and one taken over before it showed its change
 * never shows it (the tabs: the last one picked wins). Without it, a change
 * made while any transition runs is simply made, and the change always runs.
 * `before` and `after` set up and clear what the motion needs (the pill's look).
 * `arrive` starts a motion of the new screen's own, once its entrances are
 * settled (the page rising into place under the crossfade).
 */
export function inOneMotion(
  attr: string,
  change: () => void,
  { takesOver = false, before, after, arrive }: { takesOver?: boolean; before?: () => void; after?: () => void; arrive?: () => void } = {}
): void {
  // Only the kinds that take over count: a page shown meanwhile doesn't drop a tab picked.
  const turn = takesOver ? ++turns : turns
  const animate = canAnimate() && (takesOver ? !otherTransition(landing) : !anyTransition())
  if (!animate) return change()
  const root = document.documentElement
  before?.()
  root.dataset[attr] = ''
  // Entrances that start while the new screen shows (what it loads a moment
  // later) are finished too, rather than playing under the crossfade.
  const arriving = (event: AnimationEvent): void => {
    // Not the transition's own animations, which start on the root's pseudo-elements.
    if (event.pseudoElement || !(event.target instanceof Element) || event.target === document.documentElement) return
    settleEntrances(event.target)
  }
  let shown = false
  const show = (): void => {
    if (shown) return
    shown = true
    // Taken over before it got to show its change: the newer one shows its own.
    if (takesOver && turn !== turns) return
    change()
    settleEntrances(document.body)
    arrive?.()
    document.addEventListener('animationstart', arriving, true)
  }
  passOnClicks()
  const transition = (document as ViewTransitionDocument).startViewTransition!(show)
  landing = transition
  landingAttr = attr
  // A motion skipped (taken over, or past its wait for a frame) says so by
  // rejecting `ready`. That's expected, not a fault for the page to report.
  transition.ready?.catch(() => undefined)
  const late = window.setTimeout(() => {
    if (shown) return
    transition.skipTransition?.()
    show()
  }, WAIT_MS)
  void transition.finished.finally(() => {
    window.clearTimeout(late)
    document.removeEventListener('animationstart', arriving, true)
    if (landing === transition) {
      landing = null
      landedAt = performance.now()
    }
    // Taken over by a newer one of the same kind: the attribute and what it set up are that one's now.
    if (landing && landingAttr === attr) return
    delete root.dataset[attr]
    after?.()
  })
}
