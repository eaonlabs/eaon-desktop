/**
 * The tones a worker's body is lit with, from its one colour: a soft, matte
 * figure like a puff of cotton or a vinyl toy, lit broadly from above. The
 * top goes pale and a touch warm, the colour itself sits a shade lighter than
 * picked, and the underside and the creases between its lobes fall into a
 * cooler, deeper shade, the way soft white things go lavender in shadow. A
 * flat mix with white or black reads as plastic or mud instead.
 */

export interface FaceTones {
  /** The broad pale light across the top. */
  top: string
  /** The body's own colour, across the middle. */
  base: string
  /** Turning away from the light, round the underside and far edge. */
  shade: string
  /** The soft shadow that gathers in creases and under the lobes. */
  crease: string
}

interface Hsl {
  h: number
  s: number
  l: number
}

function hexToHsl(hex: string): Hsl | null {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!match) return null
  const n = parseInt(match[1], 16)
  const r = ((n >> 16) & 255) / 255
  const g = ((n >> 8) & 255) / 255
  const b = (n & 255) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return { h: 0, s: 0, l }
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return { h: h * 60, s, l }
}

function hslToHex({ h, s, l }: Hsl): string {
  const hue = ((h % 360) + 360) % 360
  const sat = Math.min(1, Math.max(0, s))
  const lum = Math.min(1, Math.max(0, l))
  const c = (1 - Math.abs(2 * lum - 1)) * sat
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1))
  const m = lum - c / 2
  const [r, g, b] =
    hue < 60 ? [c, x, 0] : hue < 120 ? [x, c, 0] : hue < 180 ? [0, c, x] : hue < 240 ? [0, x, c] : hue < 300 ? [x, 0, c] : [c, 0, x]
  const hex = (v: number): string =>
    Math.round((v + m) * 255)
      .toString(16)
      .padStart(2, '0')
  return `#${hex(r)}${hex(g)}${hex(b)}`
}

/** Turns a hue a few degrees toward another, the short way round. */
function lean(hue: number, toward: number, amount: number): number {
  const diff = ((toward - hue + 540) % 360) - 180
  return hue + Math.sign(diff) * Math.min(Math.abs(diff), amount)
}

/** Shadows lean toward this hue: a soft violet, as shade on white cotton does. */
const SHADE_HUE = 255

const cache = new Map<string, FaceTones>()

export function faceTones(color: string): FaceTones {
  const cached = cache.get(color)
  if (cached) return cached
  const { h, s, l } = hexToHsl(color) ?? { h: 210, s: 0.5, l: 0.5 }
  // A grey or white body has no hue to lean: its shade takes the violet outright, gently.
  const tint = s > 0.08
  const tones: FaceTones = {
    top: hslToHex({ h: tint ? lean(h, 50, 6) : h, s: s * 0.9, l: l + (1 - l) * 0.55 }),
    base: hslToHex({ h, s: s * 0.98, l: l + (1 - l) * 0.08 }),
    shade: hslToHex({ h: tint ? lean(h, SHADE_HUE, 14) : SHADE_HUE, s: tint ? s * 1.05 : 0.22, l: l * 0.8 }),
    crease: hslToHex({ h: tint ? lean(h, SHADE_HUE, 18) : SHADE_HUE, s: tint ? s : 0.25, l: l * 0.62 })
  }
  cache.set(color, tones)
  return tones
}
