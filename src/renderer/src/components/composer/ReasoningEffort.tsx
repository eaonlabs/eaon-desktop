// Adapted from an MIT-licensed component; see composer/LICENSES.txt.
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import {
  BUMP_H,
  DRAG_W,
  EDGE_PAD,
  HEIGHT,
  REST_H,
  REST_W,
  RADIUS,
  TRACK,
  centerFor,
  clamp,
  easeOut,
  plateauFor,
  shellGeom,
  shellPath,
  tickHeight
} from './reasoningEffortShape'
import { CHARGE_MS, STEP_MS, drawPixels, type PixelScene } from './reasoningEffortPixels'
import './reasoning-effort.css'

/** Motion is off: the system setting or Eaon's own (Settings → Appearance). */
function still(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.body.dataset.reduceMotion === 'on'
}

/**
 * Reasoning effort in the model picker, stepped: a blue fill up to a white
 * handle, a tick for each level the model takes (lowest first, two or more:
 * `labels`), taller as they go up. While it is dragged, the model and the
 * level merge out of the track's top edge over the handle, then fold back
 * in when it is let go and it settles on the nearest level. ← → ↑ ↓, Home
 * and End step it. `onChange` fires once it settles on a different level.
 * Choosing the top level supercharges it, in square pixels drawn in steps
 * (reasoningEffortPixels.ts): the fill lights up column by column, the
 * pixels by the handle flicker and spark out from behind it, and it settles
 * into a still pixel texture that stays while the top level is chosen.
 */
export function ReasoningEffort({
  labels,
  value,
  model,
  onChange
}: {
  labels: string[]
  value: number
  model: string
  onChange: (index: number) => void
}): JSX.Element {
  const count = labels.length
  const max = count - 1
  const initial = clamp(Math.round(value), 0, max)
  const trackRef = useRef<HTMLDivElement>(null)
  const labelRef = useRef<HTMLDivElement>(null)
  const valueRef = useRef(initial)
  const displayRef = useRef(initial)
  const openRef = useRef(0)
  const draggingRef = useRef(false)
  const settledRef = useRef(initial)
  /** The level last chosen here, until it comes back as `value`. */
  const pendingRef = useRef<{ level: number; at: number } | null>(null)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const [settle, setSettle] = useState(0)
  const [display, setDisplay] = useState(initial)
  const [open, setOpen] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [textW, setTextW] = useState(64)
  /** How many times the top level has been chosen here: each one plays its supercharge. */
  const [burst, setBurst] = useState(0)
  const playedRef = useRef(0)
  const pixelsRef = useRef<HTMLCanvasElement>(null)
  /** Where the fill ends and the handle is, for the pixels, read afresh each frame of the supercharge. */
  const sceneRef = useRef({ fillW: 0, thumbX: 0 })
  const plateauTarget = plateauFor(textW)
  const plateauRef = useRef(plateauTarget)
  const [plateauW, setPlateauW] = useState(plateauTarget)
  const revealRef = useRef(0)
  const [reveal, setReveal] = useState(0)
  const gradId = `re-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`

  // The shoulder rises while dragged and folds back after; let go, the handle glides to its level.
  useEffect(() => {
    const toOpen = dragging ? 1 : 0
    const fromOpen = openRef.current
    const fromValue = displayRef.current
    const targetValue = dragging ? fromValue : Math.round(valueRef.current)
    if (still()) {
      openRef.current = toOpen
      setOpen(toOpen)
      if (!dragging) {
        valueRef.current = targetValue
        displayRef.current = targetValue
        setDisplay(targetValue)
      }
      return
    }
    const start = performance.now()
    let raf = 0
    const step = (now: number): void => {
      const t = Math.min(1, (now - start) / 220)
      const e = easeOut(t)
      const nextOpen = fromOpen + (toOpen - fromOpen) * e
      openRef.current = nextOpen
      setOpen(nextOpen)
      if (!dragging) {
        const nextValue = fromValue + (targetValue - fromValue) * e
        displayRef.current = nextValue
        setDisplay(nextValue)
        if (t === 1) {
          valueRef.current = targetValue
          displayRef.current = targetValue
        }
      }
      if (t < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [dragging, settle])

  // A level chosen elsewhere (another window, another model) glides to its stop, like a released drag.
  // One chosen here is saved by way of the main process and comes back a moment later: while it is on
  // its way, an older level coming back (the one before a quick second step) is not the answer, so the
  // handle doesn't jump back to it.
  const controlled = clamp(Math.round(value), 0, max)
  useEffect(() => {
    if (draggingRef.current) return
    const pending = pendingRef.current
    if (pending) {
      if (controlled !== pending.level && performance.now() - pending.at < 1500) return
      pendingRef.current = null
    }
    settledRef.current = controlled
    if (Math.round(valueRef.current) === controlled && displayRef.current === controlled) return
    valueRef.current = controlled
    setSettle((n) => n + 1)
  }, [controlled])

  /** Reports a settled level once, only when it actually changed. */
  function report(next: number): void {
    if (next === settledRef.current) return
    settledRef.current = next
    pendingRef.current = { level: next, at: performance.now() }
    // Chosen the top level (from a lower one): it plays its arrival once.
    if (next === max) setBurst((b) => b + 1)
    onChangeRef.current(next)
  }

  // The shoulder's top widens or narrows with the level's name.
  useEffect(() => {
    const from = plateauRef.current
    const to = plateauTarget
    if (still() || Math.abs(to - from) < 0.3) {
      plateauRef.current = to
      setPlateauW(to)
      return
    }
    const start = performance.now()
    let raf = 0
    const step = (now: number): void => {
      const t = Math.min(1, (now - start) / 90)
      const next = from + (to - from) * easeOut(t)
      plateauRef.current = next
      setPlateauW(next)
      if (t < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [plateauTarget])

  // The label fades in out of a blur once the shoulder is most of the way up, and out first when it folds.
  useEffect(() => {
    const to = dragging ? 1 : 0
    const from = revealRef.current
    if (still()) {
      revealRef.current = to
      setReveal(to)
      return
    }
    const delay = dragging ? 85 : 0
    const dur = dragging ? 132 : 90
    const start = performance.now()
    let raf = 0
    const step = (now: number): void => {
      const elapsed = now - start - delay
      if (elapsed < 0) {
        raf = requestAnimationFrame(step)
        return
      }
      const t = Math.min(1, elapsed / dur)
      const next = from + (to - from) * easeOut(t)
      revealRef.current = next
      setReveal(next)
      if (t < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [dragging])

  function commit(next: number): void {
    valueRef.current = next
    displayRef.current = next
    setDisplay(next)
  }

  function valueFrom(clientX: number): number {
    const rect = trackRef.current?.getBoundingClientRect()
    if (!rect) return valueRef.current
    // Drawn larger (a CSS zoom where it sits), the end caps are larger on screen too.
    const radius = RADIUS * (rect.width / TRACK)
    const t = (clientX - rect.left - radius) / (rect.width - radius * 2)
    return clamp(t * max, 0, max)
  }

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>): void {
    if (event.button !== 0) return
    draggingRef.current = true
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      /* Pointer capture needs a trusted event. */
    }
    setDragging(true)
    commit(valueFrom(event.clientX))
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>): void {
    if (!draggingRef.current) return
    commit(valueFrom(event.clientX))
  }

  function onPointerUp(event: ReactPointerEvent<HTMLDivElement>): void {
    if (!draggingRef.current) return
    draggingRef.current = false
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    } catch {
      /* Not captured: the event wasn't trusted. */
    }
    setDragging(false)
    report(Math.round(valueRef.current))
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    const current = Math.round(valueRef.current)
    let next = current
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') next = Math.min(max, current + 1)
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') next = Math.max(0, current - 1)
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = max
    else return
    event.preventDefault()
    commit(next)
    // A glide still on its way (a drag let go a moment ago) would carry the handle back to where it was heading.
    setSettle((n) => n + 1)
    report(next)
  }

  const center = centerFor(display, count)
  const thumbW = REST_W + (DRAG_W - REST_W) * open
  const thumbH = REST_H
  let thumbLeft = center - thumbW / 2
  let thumbRight = thumbLeft + thumbW
  if (thumbLeft < EDGE_PAD) {
    thumbLeft = EDGE_PAD
    thumbRight = thumbLeft + thumbW
  }
  if (thumbRight > TRACK - EDGE_PAD) {
    thumbRight = TRACK - EDGE_PAD
    thumbLeft = thumbRight - thumbW
  }
  const fillW = Math.min(TRACK, thumbRight + EDGE_PAD)
  const active = clamp(Math.round(display), 0, max)
  const level = labels[active]
  const plateau = shellGeom(center, plateauW)
  const labelX = (plateau.topL + plateau.topR) / 2 + (plateau.insetL - plateau.insetR) / 2

  useLayoutEffect(() => {
    // In the control's own units, however large it is drawn.
    const scale = (trackRef.current?.getBoundingClientRect().width ?? TRACK) / TRACK || 1
    const w = (labelRef.current?.getBoundingClientRect().width ?? 0) / scale
    if (w > 0 && Math.abs(w - textW) > 0.4) setTextW(w)
  }, [level, model, textW])

  // The top level's pixels: the supercharge when it has just been chosen here, then (or straight
  // away, opened already on it, or with motion turned down) the still texture; nothing below it.
  const top = active === max && !dragging
  sceneRef.current = { fillW, thumbX: (thumbLeft + thumbRight) / 2 }
  useLayoutEffect(() => {
    const canvas = pixelsRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const rect = canvas.getBoundingClientRect()
    const dpr = window.devicePixelRatio || 1
    canvas.width = Math.round(rect.width * dpr)
    canvas.height = Math.round(rect.height * dpr)
    const scene = (): PixelScene => ({ width: canvas.width, height: canvas.height, scale: canvas.width / TRACK, ...sceneRef.current })
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    if (!top) return
    const fresh = burst > playedRef.current
    playedRef.current = burst
    if (!fresh || still()) return drawPixels(ctx, scene(), CHARGE_MS, burst)
    const root = canvas.parentElement
    if (root) root.dataset.charging = ''
    const start = performance.now()
    let raf = 0
    let drawn = -1
    const step = (now: number): void => {
      const t = Math.min(CHARGE_MS, now - start)
      const frame = Math.floor(t / STEP_MS)
      // In steps, like a sprite: a new frame only when the step moves on.
      if (frame !== drawn || t >= CHARGE_MS) {
        drawn = frame
        drawPixels(ctx, scene(), t, burst)
      }
      if (t < CHARGE_MS) raf = requestAnimationFrame(step)
      else if (root) delete root.dataset.charging
    }
    raf = requestAnimationFrame(step)
    return () => {
      cancelAnimationFrame(raf)
      if (root) delete root.dataset.charging
    }
  }, [burst, top])

  return (
    <div className="reasoning-effort" data-dragging={dragging ? 'true' : 'false'} data-top={top ? '' : undefined}>
      {/* The top level's pixels: over the fill, under the handle and the ticks. */}
      <canvas ref={pixelsRef} className="reasoning-effort__pixels" aria-hidden />
      <svg className="reasoning-effort__shell" viewBox={`0 0 ${TRACK} ${BUMP_H + HEIGHT}`} aria-hidden>
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--re-shell)" />
            <stop offset="1" stopColor="var(--re-shell-2)" />
          </linearGradient>
        </defs>
        <path
          d={shellPath(center, open, plateauW)}
          fill={`url(#${gradId})`}
          stroke="var(--re-line)"
          strokeWidth="0.5"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <div
        ref={labelRef}
        className="reasoning-effort__label"
        style={{
          left: labelX,
          opacity: reveal,
          filter: reveal > 0.98 ? undefined : `blur(${((1 - reveal) * 3).toFixed(2)}px)`,
          transform: `translate(-50%, ${3 * (1 - open)}px)`
        }}
      >
        <span key={level} className="reasoning-effort__swap">
          <span className="reasoning-effort__model">{model}</span>
          <span className="reasoning-effort__level">{level}</span>
        </span>
      </div>
      <div
        ref={trackRef}
        className="reasoning-effort__track"
        role="slider"
        tabIndex={0}
        aria-label="Reasoning effort"
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={active}
        aria-valuetext={`${model} ${level}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={onKeyDown}
      >
        <div className="reasoning-effort__fill" style={{ width: fillW }} />
        <div className="reasoning-effort__thumb" style={{ left: thumbLeft, width: thumbW, height: thumbH, marginTop: -thumbH / 2 }} />
        {labels.map((label, index) => {
          const x = centerFor(index, count)
          const onThumb = x >= thumbLeft + 0.5 && x <= thumbRight - 0.5
          return (
            <span
              key={label}
              className="reasoning-effort__tick"
              data-on-thumb={onThumb ? 'true' : 'false'}
              data-active={index === active && !onThumb ? 'true' : 'false'}
              style={{ left: x, height: tickHeight(index, count) }}
            />
          )
        })}
      </div>
    </div>
  )
}
