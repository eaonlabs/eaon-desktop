/**
 * The pixels of dictation: a field of small square lights along the bottom
 * of the message box that rises with your voice, and the pixels that fly up
 * out of it to become each word as it is written out. The maths is pure and
 * tested; PixelField paints it.
 *
 * Painted for smoothness: every pixel is the field's one colour at one of a
 * few dozen brightnesses, drawn as one path per brightness (a couple of
 * dozen draw calls a frame, not thousands); every change eases by the
 * time since the last frame, so it moves the same at 60 and 120 Hz; and
 * the box's size comes from a ResizeObserver, never from layout mid-frame.
 */
import { levelFromSamples } from './voiceLevel'

/** From one pixel to the next, in CSS pixels. */
export const PITCH = 4
/** A pixel's side; the rest of the pitch is the gap. */
export const CELL = 3
/** How many pixels tall the field can stand: up to about the middle of the buttons, so their words stay readable. */
export const ROWS = 9
/** Brightnesses a pixel can have; each is one path, one fill. */
export const LEVELS = 24

/** How many pixels tall the field stands in a box `height` CSS pixels tall: under half of it, at most ROWS. */
export function rowsFor(height: number): number {
  return Math.max(3, Math.min(ROWS, Math.floor((height * 0.42) / PITCH)))
}

export interface Point {
  x: number
  y: number
}

/** A bump centred on `centre`, `width` wide (a Gaussian, 1 at its peak). */
function bump(x: number, centre: number, width: number): number {
  return Math.exp(-((x - centre) ** 2) / (2 * width * width))
}

/**
 * The shape the voice fills at `x` (0..1 across the box) at `t` seconds: two
 * crests drifting apart and together over a low base, so the field rises in
 * waves rather than as a block.
 */
export function crest(x: number, t: number): number {
  const a = 0.5 + 0.28 * Math.sin(t * 0.41)
  const b = 0.5 + 0.34 * Math.sin(t * 0.27 + 2.1)
  return Math.min(1, 0.18 + 0.82 * Math.max(bump(x, a, 0.16), 0.8 * bump(x, b, 0.22)))
}

/** While the last words are written out: one crest sweeping from side to side. */
export function sweep(x: number, t: number): number {
  return 0.12 + 0.88 * bump(x, 0.5 + 0.42 * Math.sin(t * 1.9), 0.13)
}

/** The ends of the field fade out rather than stop at the box's corners. */
export function edgeFade(x: number): number {
  return Math.max(0, Math.min(1, Math.min(x, 1 - x) / 0.08))
}

/** A steady 0..1 per pixel, for the twinkle at the field's top edge. */
export function noise(a: number, b: number, c: number): number {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 2246822519)) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/** How far to close the gap to a target in `dt` seconds at `rate` per second: the same feel at any frame rate. */
export function ease(dt: number, rate: number): number {
  return 1 - Math.exp(-dt * rate)
}

/** Which of the LEVELS brightnesses an alpha (0..1) is drawn at; -1 for too faint to draw. */
export function levelOf(alpha: number): number {
  if (alpha <= 0.012) return -1
  return Math.min(LEVELS - 1, Math.max(1, Math.round(alpha * (LEVELS - 1))))
}

/**
 * Where a word is inked: every `step`-th CSS pixel of an RGBA image (one
 * pixel per CSS pixel) whose alpha passes `threshold`, inside `box`.
 */
export function inkPoints(
  data: Uint8ClampedArray,
  width: number,
  box: { left: number; top: number; right: number; bottom: number },
  step: number,
  threshold = 110
): Point[] {
  const points: Point[] = []
  const height = data.length / 4 / width
  const left = Math.max(0, Math.floor(box.left))
  const right = Math.min(width, Math.ceil(box.right))
  const top = Math.max(0, Math.floor(box.top))
  const bottom = Math.min(height, Math.ceil(box.bottom))
  for (let y = top; y < bottom; y += step)
    for (let x = left; x < right; x += step) if (data[(y * width + x) * 4 + 3] >= threshold) points.push({ x, y })
  return points
}

/** A word to write out of the field: its text, where it lands (CSS pixels in the field), and its font. */
export interface WordTarget {
  text: string
  left: number
  top: number
  width: number
  height: number
  font: string
}

interface Particle {
  sx: number
  sy: number
  cx: number
  cy: number
  tx: number
  ty: number
  start: number
  duration: number
}

export type FieldMode = 'listening' | 'thinking' | 'leaving'

/** No more than this many pixels fly at once; long runs of words take a coarser grid. */
const MAX_PARTICLES = 1600
/** Spectrum bands the field's shape is read from, low notes in the middle and high ones at the ends. */
const BANDS = 48

export function reducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.body.dataset.reduceMotion === 'on'
}

/**
 * Paints the field and its flying pixels on one canvas laid over the
 * message box, in the canvas's own CSS colour (white on a dark box). Every
 * frame reads the microphone: its loudness for how high the field stands,
 * its spectrum for the shape across it. With reduced motion it holds still
 * and words simply appear.
 */
export class PixelField {
  private readonly paint: CanvasRenderingContext2D | null
  private readonly reduce = reducedMotion()
  private readonly ink: string
  private readonly resize: ResizeObserver
  private width = 0
  private height = 0
  private analyser: AnalyserNode | null = null
  private samples: Float32Array<ArrayBuffer> | null = null
  private spectrum: Uint8Array<ArrayBuffer> | null = null
  private readonly bands = new Float32Array(BANDS)
  private mode: FieldMode = 'listening'
  private level = 0
  private presence = 0
  private heights = new Float32Array(0)
  private particles: Particle[] = []
  private raf = 0
  private last = 0
  private readonly born = performance.now()
  /** Called once the field has sunk away and nothing is flying. */
  onGone: (() => void) | null = null

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.paint = canvas.getContext('2d')
    this.ink = getComputedStyle(canvas).color || '#ffffff'
    this.resize = new ResizeObserver(() => this.measure())
    this.resize.observe(canvas)
    this.measure()
    this.raf = requestAnimationFrame(this.frame)
  }

  /** The box's size, read when it changes rather than in every frame. */
  private measure(): void {
    const ratio = window.devicePixelRatio || 1
    this.width = this.canvas.clientWidth
    this.height = this.canvas.clientHeight
    const w = Math.round(this.width * ratio)
    const h = Math.round(this.height * ratio)
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w
      this.canvas.height = h
    }
  }

  setSource(analyser: AnalyserNode | null): void {
    this.analyser = analyser
    this.samples = analyser ? new Float32Array(analyser.fftSize) : null
    this.spectrum = analyser ? new Uint8Array(analyser.frequencyBinCount) : null
  }

  setMode(mode: FieldMode): void {
    this.mode = mode
    if (!this.raf) this.raf = requestAnimationFrame(this.frame)
  }

  /**
   * Writes `words` out of the field: pixels rise from it and settle into
   * each word's letters, one word after another. `onWord(i)` comes as word
   * i's pixels arrive (to show the real text there), `onDone` once all have.
   * Timed by the clock rather than by frames, so the words always appear,
   * even in a window that isn't being painted. Returns a stop.
   */
  land(words: WordTarget[], onWord: (index: number) => void, onDone: () => void): () => void {
    const timers: ReturnType<typeof setTimeout>[] = []
    const later = (fn: () => void, ms: number): void => {
      timers.push(setTimeout(fn, ms))
    }
    if (this.reduce || !this.paint || words.length === 0 || this.width === 0) {
      words.forEach((_, i) => later(() => onWord(i), 0))
      later(onDone, 0)
      return () => timers.forEach(clearTimeout)
    }
    const { width, height } = this
    const ink = document.createElement('canvas')
    ink.width = Math.max(1, Math.ceil(width))
    ink.height = Math.max(1, Math.ceil(height))
    const pen = ink.getContext('2d', { willReadFrequently: true })
    const rows = rowsFor(height)
    const shapes: Point[][] = words.map(() => [])
    if (pen) {
      // Every word's letters as points, on a grid coarse enough to keep the count down.
      pen.textBaseline = 'alphabetic'
      pen.fillStyle = '#000'
      for (const word of words) {
        pen.font = word.font
        const metrics = pen.measureText(word.text)
        const ascent = metrics.fontBoundingBoxAscent || word.height * 0.8
        const descent = metrics.fontBoundingBoxDescent || word.height * 0.2
        pen.fillText(word.text, word.left, word.top + (word.height - (ascent + descent)) / 2 + ascent)
      }
      const data = pen.getImageData(0, 0, ink.width, ink.height).data
      const box = (w: WordTarget): { left: number; top: number; right: number; bottom: number } => ({
        left: w.left - 2,
        top: w.top - 2,
        right: w.left + w.width + 4,
        bottom: w.top + w.height + 2
      })
      let step = 2
      for (;;) {
        words.forEach((w, i) => (shapes[i] = inkPoints(data, ink.width, box(w), step)))
        if (step >= 5 || shapes.reduce((n, s) => n + s.length, 0) <= MAX_PARTICLES) break
        step++
      }
    }
    // Each word's pixels leave the field a little after the one before; the
    // left of a word a moment before its right, so it writes itself out.
    const now = performance.now()
    let end = 0
    words.forEach((word, i) => {
      const startAt = i * 60
      let arrive = startAt
      for (const point of shapes[i]) {
        const sx = Math.max(0, Math.min(width, point.x + (Math.random() - 0.5) * 90))
        const sy = height - 2 - Math.random() * rows * PITCH * 0.7
        const delay = startAt + ((point.x - word.left) / Math.max(1, word.width)) * 90 + Math.random() * 50
        const duration = 460 + Math.random() * 180
        this.particles.push({
          sx,
          sy,
          cx: (sx + point.x) / 2 + (Math.random() - 0.5) * 50,
          // Up and over into place, without leaving the box.
          cy: Math.max(2, Math.min(sy, point.y) - 14 - Math.random() * 22),
          tx: point.x,
          ty: point.y,
          start: now + delay,
          duration
        })
        arrive = Math.max(arrive, delay + duration * 0.82)
      }
      later(() => onWord(i), arrive)
      end = Math.max(end, arrive)
    })
    later(onDone, end + 220)
    if (!this.raf) this.raf = requestAnimationFrame(this.frame)
    return () => timers.forEach(clearTimeout)
  }

  destroy(): void {
    cancelAnimationFrame(this.raf)
    this.raf = 0
    this.resize.disconnect()
    this.particles = []
  }

  private readonly frame = (now: number): void => {
    this.raf = 0
    const paint = this.paint
    if (!paint) return
    if (this.reduce && now - this.last < 240 && this.mode !== 'leaving') {
      this.raf = requestAnimationFrame(this.frame)
      return
    }
    const dt = Math.min(0.1, this.last ? (now - this.last) / 1000 : 1 / 60)
    this.last = now
    const t = (now - this.born) / 1000
    const { width, height } = this
    const ratio = this.canvas.width / Math.max(1, width)
    paint.setTransform(ratio, 0, 0, ratio, 0, 0)
    paint.clearRect(0, 0, width, height)

    // The field comes up when dictation starts and sinks away when it ends.
    const target = this.mode === 'leaving' ? 0 : 1
    this.presence += (target - this.presence) * ease(dt, target ? 6 : 8)
    if (Math.abs(target - this.presence) < 0.005) this.presence = target

    // How loud, and the shape of the sound across the field, each eased so
    // the field flows with the voice rather than flickering with every frame.
    let listening = false
    if (this.mode === 'listening' && this.analyser && this.samples && this.spectrum) {
      listening = true
      this.analyser.getFloatTimeDomainData(this.samples)
      const heard = levelFromSamples(this.samples)
      this.level += (heard - this.level) * ease(dt, heard > this.level ? 24 : 7)
      this.analyser.getByteFrequencyData(this.spectrum)
      const bands = this.bands
      const spectrum = this.spectrum
      const k = ease(dt, 10)
      for (let i = 0; i < BANDS; i++) bands[i] += (spectrum[2 + i] / 255 - bands[i]) * k
    } else {
      this.level += ((this.mode === 'thinking' ? 0.5 : 0) - this.level) * ease(dt, 5)
    }

    const rows = rowsFor(height)
    const columns = Math.max(1, Math.floor(width / PITCH))
    const offset = (width - columns * PITCH) / 2
    if (this.heights.length !== columns) this.heights = new Float32Array(columns)
    const loud = Math.min(1, this.level * 1.5)
    const rise = ease(dt, 20)
    const fall = ease(dt, 6)
    const paths: (Path2D | undefined)[] = new Array(LEVELS)
    const dot = (alpha: number, x: number, y: number, size: number): void => {
      const level = levelOf(alpha)
      if (level < 0) return
      ;(paths[level] ??= new Path2D()).rect(x, y, size, size)
    }
    for (let c = 0; c < columns; c++) {
      const x = (c + 0.5) / columns
      const fade = edgeFade(x)
      let shape: number
      if (this.mode === 'thinking') shape = sweep(x, t)
      else if (listening) {
        // The spectrum read smoothly across the columns, mirrored about the middle.
        const at = Math.abs(x - 0.5) * 2 * (BANDS - 1)
        const i = Math.floor(at)
        const band = this.bands[i] + (this.bands[Math.min(BANDS - 1, i + 1)] - this.bands[i]) * (at - i)
        shape = crest(x, t) * (0.62 + 0.55 * band)
      } else shape = crest(x, t)
      const goal = Math.min(rows, rows * this.level * shape * 1.15) * fade
      const h = this.heights[c]
      this.heights[c] = h + (goal - h) * (goal > h ? rise : fall)
      const stand = this.heights[c] * this.presence
      const full = Math.floor(stand)
      const part = stand - full
      const px = offset + c * PITCH + (PITCH - CELL) / 2
      const strength = fade * this.presence
      for (let r = 0; r <= Math.min(rows - 1, full + 1); r++) {
        // White is bright: the lowest row at 85%, fading to a glimmer at the top.
        const falloff = 0.85 * (1 - (r / rows) * 0.85)
        // Whole pixels below the top; the top one as bright as far as the
        // field reaches into it, so heights glide instead of stepping; and
        // just above it, a faint twinkle that comes and goes slowly.
        let alpha = r < full ? falloff : r === full ? part * falloff : part * 0.22 * (0.5 + 0.5 * Math.sin(t * 2.2 + noise(c, r, 3) * 6.283))
        // The line along the bottom: always there while listening, so silence still reads as listening.
        if (r === 0) alpha = Math.max(alpha, 0.3)
        dot(alpha * strength * (r === 0 ? 1 : 0.55 + 0.45 * loud), px, height - (r + 1) * PITCH + (PITCH - CELL) / 2, CELL)
      }
    }

    // The pixels on their way to becoming words.
    if (this.particles.length > 0) {
      const flying: Particle[] = []
      for (const p of this.particles) {
        const k = (now - p.start) / p.duration
        if (k >= 1) continue
        flying.push(p)
        if (k <= 0) continue
        const e = 1 - (1 - k) ** 3
        const u = 1 - e
        const x = u * u * p.sx + 2 * u * e * p.cx + e * e * p.tx
        const y = u * u * p.sy + 2 * u * e * p.cy + e * e * p.ty
        const size = CELL - (CELL - 1.6) * e
        dot(k < 0.8 ? Math.min(1, 0.45 + k * 1.8) : Math.max(0, 1 - (k - 0.8) / 0.2), x - size / 2, y - size / 2, size)
      }
      this.particles = flying
    }

    paint.fillStyle = this.ink
    for (let i = 1; i < LEVELS; i++) {
      const path = paths[i]
      if (!path) continue
      paint.globalAlpha = i / (LEVELS - 1)
      paint.fill(path)
    }
    paint.globalAlpha = 1

    if (this.mode === 'leaving' && this.presence === 0 && this.particles.length === 0) {
      paint.clearRect(0, 0, width, height)
      this.onGone?.()
      return
    }
    this.raf = requestAnimationFrame(this.frame)
  }
}
