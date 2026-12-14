import { useEffect, useRef, type JSX } from 'react'
import { drawField, drawGlow, drawReveal, lattice, REVEAL_MS, type Dot } from './dotLight'

/**
 * A tile's dot field while its image is being made, and the picture
 * developing through it once it has loaded (dotLight.ts draws both).
 *
 * `picture` is the loaded <img>; when it arrives the reveal runs once and
 * `onRevealed` fires, and the tile shows the <img> itself from then on, so
 * the canvas can go. Draws at about 30 frames a second, and not at all
 * while it's scrolled out of view or the window is hidden. Under Reduce
 * motion the field holds still and the picture just appears.
 */
export function DotField({ index, picture, onRevealed }: { index: number; picture: HTMLImageElement | null; onRevealed: () => void }): JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null)
  const latest = useRef({ picture, onRevealed })
  latest.current = { picture, onRevealed }

  useEffect(() => {
    const node = canvas.current
    const ctx = node?.getContext('2d')
    if (!node || !ctx) return
    const still = document.body.dataset.reduceMotion === 'on' || window.matchMedia('(prefers-reduced-motion: reduce)').matches
    // Each tile a little further along, so a row of them never moves in step.
    const phase = 11 + index * 1.7
    let w = 0
    let h = 0
    let dpr = 1
    let dots: Dot[] = []
    let dirty = true
    // The small canvas the glow under the dots is worked out on.
    const scratch = document.createElement('canvas')
    const measure = (): void => {
      const box = node.getBoundingClientRect()
      dpr = Math.min(2, window.devicePixelRatio || 1)
      w = box.width
      h = box.height
      node.width = Math.max(1, Math.round(w * dpr))
      node.height = Math.max(1, Math.round(h * dpr))
      dots = lattice(w, h)
      dirty = true
    }
    measure()
    const resized = new ResizeObserver(measure)
    resized.observe(node)
    let inView = true
    const seen = new IntersectionObserver(([entry]) => {
      inView = entry?.isIntersecting ?? true
    })
    seen.observe(node)

    let revealFrom: number | null = null
    let last = -Infinity
    let raf = 0
    const frame = (now: number): void => {
      raf = requestAnimationFrame(frame)
      const { picture: shown } = latest.current
      if (shown && revealFrom === null) {
        if (still) {
          cancelAnimationFrame(raf)
          latest.current.onRevealed()
          return
        }
        revealFrom = now
      }
      const revealing = revealFrom !== null
      // Developing: about 30 frames a second, only while it can be seen (and once, held still).
      if (!revealing) {
        if (still ? !dirty : !inView || document.hidden || now - last < 32) return
      }
      last = now
      dirty = false
      const t = still ? phase : now / 1000 + phase
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, w, h)
      if (!revealing || !shown) {
        drawGlow(ctx, scratch, w, h, t)
        drawField(ctx, dots, t)
        return
      }
      const p = Math.min(1, (now - (revealFrom as number)) / REVEAL_MS)
      drawReveal(ctx, dots, t, shown, { w, h, imageW: shown.naturalWidth, imageH: shown.naturalHeight }, p, scratch)
      if (p >= 1) {
        cancelAnimationFrame(raf)
        latest.current.onRevealed()
      }
    }
    raf = requestAnimationFrame(frame)
    return () => {
      cancelAnimationFrame(raf)
      resized.disconnect()
      seen.disconnect()
    }
  }, [index])

  return <canvas ref={canvas} className="imggen__dots" aria-hidden="true" />
}
