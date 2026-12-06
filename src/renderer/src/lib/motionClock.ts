/**
 * The indicators that move for as long as something works (a working
 * agent's spinner in the ADE's sidebar, the pulsing dot on its terminal, a
 * chat's turning ring, a worker's dot) move on one shared clock, ten steps a
 * second, rather than as CSS animations.
 *
 * A CSS animation that never ends has Chromium draw the window sixty times a
 * second for as long as it runs, every terminal and pane of frosted glass
 * with it, and with agents at work that is most of the day. Measured with
 * six agents streaming in the ADE, those frames were about half the
 * renderer's work and more than half the GPU's. A step of this clock is one
 * small frame, ten a second, and still reads as motion.
 *
 * An element takes part with the class `motion`. This sets `--motion` on it,
 * where it is in a cycle of CYCLE_MS from 0 to 1, and its CSS turns that into
 * a turn, a pulse or a blink. Every element is on the same step, so two
 * spinners side by side turn together. Nothing is set while the window is
 * hidden, or with Reduce motion on, where the CSS holds them still.
 */

/** One cycle of `--motion`, 0 to 1: a dashed ring's turn, two of a spinner's. */
export const CYCLE_MS = 2400
/** How often the indicators move: often enough to read as motion, rarely enough to keep the window quiet. */
export const STEP_MS = 100

/** Where `now` is in the cycle, at the start of its step: 0, 1/24, 2/24… */
export function phaseAt(now: number, cycleMs = CYCLE_MS, stepMs = STEP_MS): number {
  const steps = Math.max(1, Math.round(cycleMs / stepMs))
  const step = Math.floor((((now % cycleMs) + cycleMs) % cycleMs) / stepMs) % steps
  return Math.round((step / steps) * 10_000) / 10_000
}

let timer: number | null = null

/** Starts the clock (once; later calls do nothing). */
export function startMotionClock(): void {
  if (timer !== null || typeof document === 'undefined') return
  // Live: an element added to the page is in the next step without being registered.
  const moving = document.getElementsByClassName('motion') as HTMLCollectionOf<HTMLElement>
  timer = window.setInterval(() => {
    if (moving.length === 0 || document.hidden || document.body.dataset.reduceMotion === 'on') return
    const value = String(phaseAt(performance.now()))
    for (let i = 0; i < moving.length; i++) {
      const el = moving[i]
      if (el.style.getPropertyValue('--motion') !== value) el.style.setProperty('--motion', value)
    }
  }, STEP_MS)
}

/** Stops the clock (tests). */
export function stopMotionClock(): void {
  if (timer !== null) window.clearInterval(timer)
  timer = null
}
