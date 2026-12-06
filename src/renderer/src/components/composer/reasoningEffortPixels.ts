import { BUMP_H, HEIGHT } from './reasoningEffortShape'

/**
 * The top reasoning level's supercharge (ReasoningEffort.tsx), as square
 * pixels on a grid, drawn in hard steps like a sprite: no blur, no gradient.
 *
 * Charge: the fill lights up column by column, a white front racing to the
 * handle. Overcharge: the pixels by the handle flicker, and sparks jump out
 * from behind it and arc up, snapped to the grid. Settle: a still, dithered
 * texture, denser toward the handle, which stays while the top level is
 * chosen (drawn once, so it costs nothing).
 *
 * Everything here is in device pixels, so the squares land on whole pixels.
 */

/** How long the supercharge takes, and how often it steps. */
export const CHARGE_MS = 960
export const STEP_MS = 40

/** What there is to draw on: the canvas, in device pixels, and where the fill ends and the handle is, in the control's units. */
export interface PixelScene {
  width: number
  height: number
  /** Device pixels per control unit. */
  scale: number
  fillW: number
  thumbX: number
}

export interface Pixel {
  x: number
  y: number
  size: number
  alpha: number
  color: string
  /** Kept inside the fill's pill (the sparks go anywhere). */
  inFill: boolean
}

const WHITE = '#ffffff'
const ICE = '#bfe3ff'
const SPARK = '#8ec8ff'

/** A fixed number in [0, 1) for a cell (and a step), so each keeps its own look. */
export function hash(a: number, b: number, c = 0): number {
  const n = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453
  return n - Math.floor(n)
}

/** The grid: square cells with a gap between them, as on an LED bar, over the track's height. */
export function grid(scene: PixelScene): { cell: number; gap: number; top: number; rows: number; cols: number } {
  const cell = Math.max(3, Math.round(2.5 * scene.scale))
  const gap = Math.max(1, Math.round(0.5 * scene.scale))
  const trackTop = BUMP_H * scene.scale
  const trackH = HEIGHT * scene.scale
  const rows = Math.floor(trackH / cell)
  const top = Math.round(trackTop + (trackH - rows * cell) / 2)
  const cols = Math.max(1, Math.floor((scene.fillW * scene.scale) / cell))
  return { cell, gap, top, rows, cols }
}

/** How dense the settled texture is in a column: next to nothing at the start, densest by the handle. */
function density(col: number, cols: number): number {
  return Math.pow(col / Math.max(1, cols - 1), 1.5)
}

function settled(col: number, row: number, cols: number): { alpha: number } | null {
  const d = density(col, cols)
  if (hash(col, row) >= 0.12 + d * 0.6) return null
  return { alpha: d > 0.66 ? 0.42 : d > 0.33 ? 0.3 : 0.2 }
}

/** The pixels to draw `t` ms into the supercharge (`CHARGE_MS` or more: the settled texture). `seed` varies the sparks. */
export function pixelFrame(scene: PixelScene, t: number, seed = 1): Pixel[] {
  const { cell, gap, top, rows, cols } = grid(scene)
  const size = cell - gap
  const out: Pixel[] = []
  const at = (col: number, row: number, alpha: number, color: string): void => {
    out.push({ x: col * cell, y: top + row * cell, size, alpha, color, inFill: true })
  }
  if (t >= CHARGE_MS) {
    for (let col = 0; col < cols; col++) for (let row = 0; row < rows; row++) {
      const s = settled(col, row, cols)
      if (s) at(col, row, s.alpha, WHITE)
    }
    return out
  }
  const p = t / CHARGE_MS
  const step = Math.floor(t / STEP_MS)
  const front = p < 0.45 ? (p / 0.45) * cols : Infinity
  // Flicker by the handle, from the end of the charge, dying out over the settle.
  const flicker = p < 0.45 ? 0 : p < 0.8 ? 1 : Math.max(0, 1 - (p - 0.8) / 0.2)
  for (let col = 0; col < cols && col <= front; col++) {
    const behind = front - col
    for (let row = 0; row < rows; row++) {
      if (behind < 1.5) at(col, row, 1, WHITE)
      else if (behind < 4) {
        if (hash(col, row, 7) < 0.8) at(col, row, 0.7, ICE)
      } else if (flicker > 0 && col > cols * 0.6 && hash(col, row, step) < (0.35 + density(col, cols) * 0.3) * flicker) at(col, row, 0.85, WHITE)
      else {
        const s = settled(col, row, cols)
        if (s) at(col, row, s.alpha, WHITE)
      }
    }
  }
  // Sparks: out from behind the handle once the charge reaches it, up and back, a cell a step.
  if (p >= 0.4) {
    const since = step - Math.floor((0.4 * CHARGE_MS) / STEP_MS)
    const originX = scene.thumbX * scene.scale
    const originY = top + (rows * cell) / 2
    for (let i = 0; i < 14; i++) {
      const life = 5 + Math.floor(hash(i, seed, 3) * 6)
      if (since > life) continue
      const vx = -(0.4 + hash(i, seed, 1) * 1.6)
      const vy = -(0.6 + hash(i, seed, 2) * 1.4)
      const x = originX + vx * since * cell + (hash(i, seed, 4) - 0.5) * 2 * cell
      const y = originY + (vy * since + 0.12 * since * since) * cell
      const big = hash(i, seed, 5) < 0.3 ? 2 : 1
      out.push({
        x: Math.round(x / cell) * cell,
        y: Math.round(y / cell) * cell,
        size: big * cell - gap,
        alpha: since >= life - 1 ? 0.5 : 1,
        color: i % 3 === 0 ? SPARK : WHITE,
        inFill: false
      })
    }
  }
  return out
}

/** Draws a frame: the fill's pixels kept to its pill, the sparks over everything (under the handle, which is above the canvas). */
export function drawPixels(ctx: CanvasRenderingContext2D, scene: PixelScene, t: number, seed = 1): void {
  ctx.clearRect(0, 0, scene.width, scene.height)
  const pixels = pixelFrame(scene, t, seed)
  const trackTop = BUMP_H * scene.scale
  const trackH = HEIGHT * scene.scale
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(0, trackTop, scene.fillW * scene.scale, trackH, trackH / 2)
  ctx.clip()
  for (const px of pixels) if (px.inFill) paint(ctx, px)
  ctx.restore()
  for (const px of pixels) if (!px.inFill) paint(ctx, px)
  ctx.globalAlpha = 1
}

function paint(ctx: CanvasRenderingContext2D, px: Pixel): void {
  ctx.globalAlpha = px.alpha
  ctx.fillStyle = px.color
  ctx.fillRect(px.x, px.y, px.size, px.size)
}
