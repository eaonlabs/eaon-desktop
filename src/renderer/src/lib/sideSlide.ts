import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { usePresence } from './presence'

/**
 * What's in a side slot, kept a moment after it empties so it can slide
 * out. `side` is what to draw (the last one while closing), `enter` whether
 * it's opening onto an empty side (and so slides in), `closing` whether it's
 * on its way out. `keep` false drops it at once instead, as when the page it
 * sat beside has gone.
 *
 * `page` is the page the side sits beside (a worker's, by its id). It slides
 * in only when opened beside the page already on screen. Arriving on a page
 * with its side open (another worker, a new one, the tab) shows it in place:
 * the page comes whole, and what's on it isn't moving as it's reached for.
 */
export function useSideSlot<T>(now: T | null, keep = true, page: unknown = null): { side: T | null; enter: boolean; closing: boolean } {
  const presence = usePresence(now !== null, SIDE_SLIDE_OUT_MS)
  const last = useRef(now)
  if (now !== null) last.current = now
  const wasOpen = useRef(false)
  // Nothing was on screen before the first draw: arriving, not opening.
  const lastPage = useRef<unknown>(undefined)
  const enter = now !== null && !wasOpen.current && lastPage.current === page
  useEffect(() => {
    wasOpen.current = now !== null
    lastPage.current = page
  })
  const side = now ?? (presence.mounted && keep ? last.current : null)
  return { side, enter, closing: now === null && side !== null }
}

/**
 * A panel beside the conversation sliding in from the window's right edge
 * as it opens, and back out as it closes (`.side-slide` in pages.css).
 *
 * The panel keeps its full width the whole time and slides by its right
 * margin, from minus its width to nothing: what's inside never reflows on the
 * way, and the conversation beside it gives up the room smoothly. Only when
 * the side was empty (`enter`): swapping one panel for another while the side
 * is open, or showing another worker's, just changes what's there.
 *
 * Measured before the first paint, so the panel is never drawn at full width
 * for a frame before it starts. Off under Reduce motion, and in a window so
 * narrow that the panel goes under the conversation instead of beside it.
 */
export function useSideSlide(ref: RefObject<HTMLElement | null>, enter: boolean, closing: boolean): void {
  const entering = useRef(enter)
  useLayoutEffect(() => {
    const node = ref.current
    if (!node || !entering.current || !slides()) return
    node.style.setProperty('--slide-w', `${node.getBoundingClientRect().width}px`)
    node.dataset.slide = 'in'
    const done = (): void => {
      if (node.dataset.slide === 'in') delete node.dataset.slide
    }
    node.addEventListener('animationend', done, { once: true })
    return () => node.removeEventListener('animationend', done)
  }, [ref])
  useLayoutEffect(() => {
    const node = ref.current
    if (!node) return
    if (!closing) {
      // Opened again before it had gone: back in from where it got to.
      if (node.dataset.slide === 'out') node.dataset.slide = 'in'
      return
    }
    if (!slides()) return
    node.style.setProperty('--slide-w', `${node.getBoundingClientRect().width}px`)
    node.dataset.slide = 'out'
  }, [ref, closing])
}

/** How long a closed panel is kept: a little past its slide out (220ms in pages.css), so the last frame is drawn before it goes. */
export const SIDE_SLIDE_OUT_MS = 280

function slides(): boolean {
  if (document.body.dataset.reduceMotion === 'on') return false
  return !window.matchMedia('(max-width: 639px)').matches
}
