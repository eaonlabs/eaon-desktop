/**
 * The dot field an image develops in (DotField.tsx): a fine honeycomb of
 * dots on a dark tile, with slow folds of light washing across it, each dot
 * as big and bright as the light where it sits, and tinted a soft prism of
 * sky, lilac and peach that drifts across the tile. When the picture
 * arrives it develops through the same dots: from the middle outwards each
 * dot takes the picture's colour and swells until the dots join into the
 * whole picture, with a thin glint running along the edge of the change.
 *
 * Pure drawing, so the light and the reveal can be checked without a window.
 */

/** Space between neighbouring dots, CSS pixels. */
export const PITCH = 5
/** Rows of a honeycomb sit closer than its columns. */
const ROW = (PITCH * Math.sqrt(3)) / 2
/** How long the picture takes to develop through the dots, ms. */
export const REVEAL_MS = 1150

export interface Dot {
  x: number
  y: number
  /** Position across and down the tile, 0 to 1. */
  u: number
  v: number
  /** How far from the middle, 0 there to 1 in the corners: the order the picture develops in. */
  d: number
}

/** Dots covering a `w` by `h` tile, every other row shifted half a step: a honeycomb. */
export function lattice(w: number, h: number): Dot[] {
  const dots: Dot[] = []
  if (w <= 0 || h <= 0) return dots
  const rows = Math.ceil(h / ROW) + 1
  const cols = Math.ceil(w / PITCH) + 1
  for (let r = 0; r < rows; r++) {
    const y = r * ROW
    const shift = r % 2 === 0 ? 0 : PITCH / 2
    for (let c = 0; c < cols; c++) {
      const x = c * PITCH + shift
      const u = x / w
      const v = y / h
      dots.push({ x, y, u, v, d: Math.min(1, Math.hypot(u - 0.5, v - 0.5) / Math.SQRT1_2) })
    }
  }
  return dots
}

const smooth = (edge0: number, edge1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

/**
 * The light on the tile at (u, v) at time `t` seconds, 0 to 1: two soft
 * folds sweeping across at different angles and speeds, bent into curves,
 * and a glow wandering between them. It falls away to dark at the edges,
 * so the field sits in its tile like a picture still coming up.
 */
export function light(u: number, v: number, t: number): number {
  const a1 = 0.85 + 0.25 * Math.sin(t * 0.21)
  const bend1 = 0.09 * Math.sin(v * 3.1 + t * 0.5)
  const d1 = u * Math.cos(a1) + v * Math.sin(a1) + bend1 - (0.62 + 0.5 * Math.sin(t * 0.33))
  const fold1 = Math.exp(-(d1 * d1) / 0.03)
  const a2 = 2.35 + 0.3 * Math.sin(t * 0.17 + 1.3)
  const bend2 = 0.07 * Math.sin(u * 2.6 - t * 0.43)
  const d2 = u * Math.cos(a2) + v * Math.sin(a2) + bend2 - (0.05 + 0.42 * Math.sin(t * 0.27 + 2.1))
  const fold2 = Math.exp(-(d2 * d2) / 0.045)
  const gx = 0.5 + 0.34 * Math.sin(t * 0.23 + 0.7)
  const gy = 0.5 + 0.34 * Math.cos(t * 0.19)
  const glow = Math.exp(-((u - gx) ** 2 + (v - gy) ** 2) / 0.1)
  const edge = smooth(0, 0.18, Math.min(u, 1 - u, v, 1 - v))
  // Dark between the folds, not a dim grid everywhere: the curve keeps the
  // unlit dots out of sight and the lit ones bright.
  return Math.min(1, (0.015 + 0.78 * fold1 + 0.52 * fold2 + 0.3 * glow) * edge) ** 1.35
}

/** Where on the prism a dot sits, -1 (sky) through 0 (lilac) to 1 (peach). */
export function tint(u: number, v: number, t: number): number {
  return Math.sin(u * 2.3 - v * 1.5 + t * 0.42)
}

type Rgb = [number, number, number]
const SKY: Rgb = [150, 200, 255]
const LILAC: Rgb = [192, 174, 255]
const PEACH: Rgb = [255, 200, 172]
const mix = (a: Rgb, b: Rgb, k: number): Rgb => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]

/** Brightness steps and prism steps the dots are batched into, so a frame is a few dozen fills, not thousands. */
const LEVELS = 10
const HUES = 6

/** The prism colour at a point of it, 0 (sky) through lilac to 1 (peach). */
function prism(h: number): Rgb {
  return h < 0.5 ? mix(SKY, LILAC, h * 2) : mix(LILAC, PEACH, (h - 0.5) * 2)
}

/** The fill for a batch: its prism colour, whiter and more opaque the brighter the light. */
function fillFor(level: number, hue: number): string {
  const k = (level + 0.5) / LEVELS
  const [r, g, b] = mix(prism((hue + 0.5) / HUES), [255, 255, 255], 0.06 + 0.4 * k)
  return `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${(0.16 + 0.84 * k).toFixed(3)})`
}
const FILLS = Array.from({ length: LEVELS }, (_, l) => Array.from({ length: HUES }, (_, h) => fillFor(l, h)))

/** A dot's radius for a light level: a halftone, so brighter is bigger, but never so big the dots run together. */
export function radiusFor(lightLevel: number): number {
  return PITCH * (0.12 + 0.2 * lightLevel)
}

/** How strong the glow under the dots is, against the dots themselves. */
const GLOW = 0.26

/**
 * The soft light under the dots: the same light worked out on a coarse grid
 * and stretched smooth across the tile (`scratch` is a small canvas to draw
 * it on), so the lit folds glow rather than being only dots on black.
 * `fade(u, v)` turns it down where the picture has come through.
 */
export function drawGlow(ctx: CanvasRenderingContext2D, scratch: HTMLCanvasElement, w: number, h: number, t: number, fade?: (u: number, v: number) => number): void {
  const cols = 32
  const rows = Math.max(8, Math.min(96, Math.round((cols * h) / Math.max(1, w))))
  if (scratch.width !== cols || scratch.height !== rows) {
    scratch.width = cols
    scratch.height = rows
  }
  const small = scratch.getContext('2d')
  if (!small) return
  const image = small.createImageData(cols, rows)
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const u = (x + 0.5) / cols
      const v = (y + 0.5) / rows
      const lit = light(u, v, t) * (fade ? fade(u, v) : 1)
      const [r, g, b] = prism((tint(u, v, t) + 1) / 2)
      const i = (y * cols + x) * 4
      image.data[i] = r
      image.data[i + 1] = g
      image.data[i + 2] = b
      image.data[i + 3] = Math.round(lit * 255 * GLOW)
    }
  }
  small.putImageData(image, 0, 0)
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(scratch, 0, 0, w, h)
}

/**
 * Draws the field at time `t`, each dot's light scaled by `fade(dot)`
 * (1 everywhere while developing; the reveal turns it down where the
 * picture has come through).
 */
export function drawField(ctx: CanvasRenderingContext2D, dots: Dot[], t: number, fade?: (dot: Dot) => number): void {
  const paths: (Path2D | undefined)[] = new Array(LEVELS * HUES)
  for (const dot of dots) {
    const lit = light(dot.u, dot.v, t) * (fade ? fade(dot) : 1)
    if (lit < 0.07) continue
    const level = Math.min(LEVELS - 1, Math.floor(lit * LEVELS))
    const hue = Math.min(HUES - 1, Math.floor(((tint(dot.u, dot.v, t) + 1) / 2) * HUES))
    const key = level * HUES + hue
    const path = (paths[key] ??= new Path2D())
    const r = radiusFor((level + 0.5) / LEVELS)
    path.moveTo(dot.x + r, dot.y)
    path.arc(dot.x, dot.y, r, 0, Math.PI * 2)
  }
  paths.forEach((path, key) => {
    if (!path) return
    ctx.fillStyle = FILLS[Math.floor(key / HUES)][key % HUES]
    ctx.fill(path)
  })
}

/** Where the picture is drawn to fill a `w` by `h` tile the way `object-fit: cover` does: centred, cropped, never stretched. */
export function cover(imageW: number, imageH: number, w: number, h: number): { x: number; y: number; w: number; h: number } {
  if (imageW <= 0 || imageH <= 0) return { x: 0, y: 0, w, h }
  const scale = Math.max(w / imageW, h / imageH)
  const dw = imageW * scale
  const dh = imageH * scale
  return { x: (w - dw) / 2, y: (h - dh) / 2, w: dw, h: dh }
}

const easeInOut = (x: number): number => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2)

/**
 * How far the picture has come through at a dot, 0 to 1, when the reveal
 * is `p` (0 to 1) of the way along: a soft front moving out from the
 * middle, which has passed every dot by the end.
 */
export function developed(dot: Dot, p: number): number {
  return developedAt(dot.d, p)
}

/** The same, for a point `d` from the middle (0 there, 1 in the corners). */
function developedAt(d: number, p: number): number {
  const front = smooth(0, 1, p) * 1.5
  return Math.min(1, Math.max(0, (front - d) / 0.45))
}

/** A dot's radius once the picture shows through it: swelling until neighbours overlap and the dots are gone. */
export function pictureRadius(q: number): number {
  return PITCH * (0.18 + 0.62 * easeInOut(q))
}

/**
 * One frame of the picture developing through the dots, `p` of the way
 * (0 to 1): the field dimming where the picture has come through, the
 * picture drawn inside dots that swell as it does, and a glint on the
 * dots along the front.
 */
export function drawReveal(
  ctx: CanvasRenderingContext2D,
  dots: Dot[],
  t: number,
  picture: CanvasImageSource,
  size: { w: number; h: number; imageW: number; imageH: number },
  p: number,
  scratch?: HTMLCanvasElement
): void {
  if (scratch) drawGlow(ctx, scratch, size.w, size.h, t, (u, v) => 1 - developedAt(Math.min(1, Math.hypot(u - 0.5, v - 0.5) / Math.SQRT1_2), p))
  drawField(ctx, dots, t, (dot) => 1 - developed(dot, p))
  const holes = new Path2D()
  const glint = new Path2D()
  for (const dot of dots) {
    const q = developed(dot, p)
    if (q <= 0) continue
    const r = pictureRadius(q)
    holes.moveTo(dot.x + r, dot.y)
    holes.arc(dot.x, dot.y, r, 0, Math.PI * 2)
    if (q > 0.08 && q < 0.6) {
      const g = PITCH * 0.16
      glint.moveTo(dot.x + g, dot.y)
      glint.arc(dot.x, dot.y, g, 0, Math.PI * 2)
    }
  }
  const box = cover(size.imageW, size.imageH, size.w, size.h)
  ctx.save()
  ctx.clip(holes)
  ctx.drawImage(picture, box.x, box.y, box.w, box.h)
  ctx.restore()
  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)'
  ctx.fill(glint)
}
