import { createSea, type LiveWallpaperId, type Sea, type SeaPaint } from '@shared/asciiSea'

/**
 * Eaon's live wallpapers, drawn: the sea (shared/asciiSea.ts) as tiles on a
 * grid, a character on each tile, over water that is a soft gradient with a
 * faint grid of its own. Each comes light and dark, with the theme.
 *
 * It is drawn a dozen times a second, in steps, as type on a grid moves, and
 * only while it plays: it holds still on its last frame while the window is
 * hidden, with Reduce motion on, or with its Play switch off (SeeThrough.tsx).
 * Each tile is drawn once into a small sprite and stamped from then on.
 */

/** A cell of the grid, in points. */
export const CELL = 14

/** Frames a second while it plays. */
export const LIVE_FPS = 12

const MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace'

/** A part's tiles from its edge to its middle, and its characters' colour. */
interface Ink {
  fills: string[]
  ink: string
}

interface Look {
  /** The water, top to bottom. */
  water: [number, string][]
  /** Soft light in the water: where (shares of the width and height), how far (a share of the width), what colour. */
  glows: { x: number; y: number; r: number; colour: string }[]
  /** The water's own grid: lines, and a dot where they cross. */
  lines: string
  dots: string | null
  shadow: string
  speck: (light: number) => string
  /** The three accent colours a few characters take. */
  accents: [string, string, string]
  inks: Record<SeaPaint, Ink>
}

const reefInks = (dark: boolean): Record<SeaPaint, Ink> => ({
  shark: { fills: ['#dfe7ea', '#c9d4d8', '#b1bfc4'], ink: '#33464d' },
  shell: dark ? { fills: ['#d8bf55', '#cdb046', '#bf9f3a', '#a98a2f'], ink: '#2b230a' } : { fills: ['#f7df70', '#f0d153', '#e5c043', '#cfa534'], ink: '#4a3910' },
  seam: dark ? { fills: ['#9a7e2c', '#866c25'], ink: '#1f1906' } : { fills: ['#c39a2e', '#a98427'], ink: '#3a2c0a' },
  skin: dark ? { fills: ['#8f9784', '#7f8775', '#6e7665'], ink: '#1d2119' } : { fills: ['#c3c8b2', '#adb49b', '#979e86'], ink: '#2f3428' },
  coral: { fills: dark ? ['#e9958d', '#de7b74', '#cf6460'] : ['#ffbbb0', '#ff978c', '#f47a72'], ink: '#6e1f2a' },
  pearl: { fills: dark ? ['#d9e2e0', '#c7d2d1', '#b4c1c0'] : ['#fdfdf9', '#ecf2f1', '#d9e3e2'], ink: '#35525b' },
  violet: { fills: dark ? ['#bba9ea', '#a690dd', '#9079cf'] : ['#ddcdff', '#c3adf8', '#a991ec'], ink: '#35236b' },
  jelly: { fills: dark ? ['#e2a9cc', '#d590bd', '#c57aac'] : ['#ffdcf1', '#f9bfe2', '#eda2d3'], ink: '#73285b' },
  petal: { fills: dark ? ['#e9e6dc', '#e2dccd', '#d8cfbb'] : ['#ffffff', '#fff6ea', '#ffead1'], ink: '#8a6a2a' },
  bloom: { fills: dark ? ['#e88aa6', '#dc6f90', '#cb587c'] : ['#ff9bbb', '#ff79a0', '#f05a88'], ink: '#6a1636' },
  pistil: { fills: dark ? ['#e8c445', '#dcb12f'] : ['#ffd84a', '#f8bd2c'], ink: '#7a5208' },
  bubble: { fills: ['rgba(0,0,0,0)'], ink: dark ? 'rgba(190,240,255,0.75)' : 'rgba(255,255,255,0.85)' }
})

const shoalInks = (dark: boolean): Record<SeaPaint, Ink> => {
  const shark: Ink = dark
    ? { fills: ['#34363a', '#3f4145', '#4a4c51', '#56585d', '#64666b'], ink: '#cfd0d2' }
    : { fills: ['#e7e6e2', '#d8d6d1', '#c6c4be', '#b1afa8', '#9a9891'], ink: '#3a3935' }
  const reef = reefInks(dark)
  return { ...reef, shark }
}

const LOOKS: Record<LiveWallpaperId, { light: Look; dark: Look }> = {
  reef: {
    light: {
      water: [
        [0, '#9be9df'],
        [0.45, '#45c9d6'],
        [1, '#1d8fca']
      ],
      glows: [
        { x: 0.5, y: 0.42, r: 0.55, colour: 'rgba(214, 250, 245, 0.42)' },
        { x: 0.12, y: 0.92, r: 0.45, colour: 'rgba(16, 86, 168, 0.22)' }
      ],
      lines: 'rgba(255, 255, 255, 0.07)',
      dots: null,
      shadow: 'rgba(6, 74, 118, 0.2)',
      speck: (l) => `rgba(255, 255, 255, ${(0.15 + 0.6 * l).toFixed(2)})`,
      accents: ['#d9468f', '#6b4fe0', '#0f9a72'],
      inks: reefInks(false)
    },
    dark: {
      water: [
        [0, '#0f5768'],
        [0.45, '#0a3b51'],
        [1, '#051b30']
      ],
      glows: [
        { x: 0.5, y: 0.4, r: 0.55, colour: 'rgba(40, 160, 170, 0.2)' },
        { x: 0.88, y: 0.9, r: 0.4, colour: 'rgba(0, 10, 30, 0.35)' }
      ],
      lines: 'rgba(255, 255, 255, 0.035)',
      dots: null,
      shadow: 'rgba(0, 0, 0, 0.3)',
      speck: (l) => `rgba(190, 240, 255, ${(0.1 + 0.45 * l).toFixed(2)})`,
      accents: ['#ff86c2', '#a993ff', '#5fe0b4'],
      inks: reefInks(true)
    }
  },
  shoal: {
    light: {
      water: [
        [0, '#f6f6f3'],
        [1, '#efefeb']
      ],
      glows: [{ x: 0.5, y: 0.45, r: 0.5, colour: 'rgba(255, 255, 255, 0.75)' }],
      lines: 'rgba(0, 0, 0, 0.022)',
      dots: 'rgba(0, 0, 0, 0.09)',
      shadow: 'rgba(30, 30, 28, 0.06)',
      speck: (l) => `rgba(40, 40, 38, ${(0.12 + 0.45 * l).toFixed(2)})`,
      accents: ['#a8683f', '#7a62c4', '#3f8f6c'],
      inks: shoalInks(false)
    },
    dark: {
      water: [
        [0, '#141516'],
        [1, '#0d0e0f']
      ],
      glows: [{ x: 0.5, y: 0.45, r: 0.5, colour: 'rgba(255, 255, 255, 0.035)' }],
      lines: 'rgba(255, 255, 255, 0.02)',
      dots: 'rgba(255, 255, 255, 0.07)',
      shadow: 'rgba(0, 0, 0, 0.4)',
      speck: (l) => `rgba(230, 230, 230, ${(0.08 + 0.35 * l).toFixed(2)})`,
      accents: ['#d9966b', '#a493f0', '#6cc79c'],
      inks: shoalInks(true)
    }
  }
}

/** The water at a quarter of the size: it is a gradient, and nobody can tell it was drawn small. */
function waterOf(look: Look, w: number, h: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(w / 4))
  canvas.height = Math.max(1, Math.round(h / 4))
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas
  const fall = ctx.createLinearGradient(0, 0, 0, canvas.height)
  for (const [at, colour] of look.water) fall.addColorStop(at, colour)
  ctx.fillStyle = fall
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  for (const glow of look.glows) {
    const x = glow.x * canvas.width
    const y = glow.y * canvas.height
    const r = glow.r * canvas.width
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, glow.colour)
    g.addColorStop(1, glow.colour.replace(/[\d.]+\)$/, '0)'))
    ctx.fillStyle = g
    ctx.fillRect(0, 0, canvas.width, canvas.height)
  }
  return canvas
}

/** The water's grid: a line between every cell, and a dot where they cross. */
function gridOf(cols: number, rows: number, cell: number): { lines: Path2D; dots: Path2D } {
  const lines = new Path2D()
  const dots = new Path2D()
  for (let c = 0; c <= cols; c++) {
    lines.moveTo(c * cell + 0.5, 0)
    lines.lineTo(c * cell + 0.5, rows * cell)
  }
  for (let r = 0; r <= rows; r++) {
    lines.moveTo(0, r * cell + 0.5)
    lines.lineTo(cols * cell, r * cell + 0.5)
  }
  const d = Math.max(1, cell / 12)
  for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) dots.rect(c * cell - d / 2, r * cell - d / 2, d, d)
  return { lines, dots }
}

/** Tiles drawn once and stamped: a tile's colour, its character and the character's colour. */
class Sprites {
  private cache = new Map<string, HTMLCanvasElement>()
  constructor(private cell: number) {}

  get(fill: string, ink: string, glyph: string): HTMLCanvasElement {
    const key = `${fill}\u0000${ink}\u0000${glyph}`
    let sprite = this.cache.get(key)
    if (sprite) return sprite
    // Plenty for every tile a sea has; past it, start again rather than grow.
    if (this.cache.size > 3000) this.cache.clear()
    const size = Math.max(1, Math.ceil(this.cell))
    sprite = document.createElement('canvas')
    sprite.width = size
    sprite.height = size
    const ctx = sprite.getContext('2d')
    if (ctx) {
      const gap = Math.max(1, this.cell / 11)
      if (fill !== 'rgba(0,0,0,0)') {
        ctx.fillStyle = fill
        ctx.beginPath()
        ctx.roundRect(gap / 2, gap / 2, this.cell - gap, this.cell - gap, Math.max(0.5, this.cell / 9))
        ctx.fill()
      }
      // Too small to read (a thumbnail): the tiles alone.
      if (this.cell >= 8 && glyph.trim()) {
        ctx.fillStyle = ink
        ctx.font = `600 ${Math.round(this.cell * 0.62)}px ${MONO}`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(glyph, this.cell / 2, this.cell / 2 + this.cell * 0.04)
      }
    }
    this.cache.set(key, sprite)
    return sprite
  }
}

/** Draws one frame of `sea` into `ctx`, `cell` pixels to a cell. */
function paint(ctx: CanvasRenderingContext2D, sea: Sea, look: Look, water: HTMLCanvasElement, grid: { lines: Path2D; dots: Path2D }, sprites: Sprites, cell: number): void {
  const { width, height } = ctx.canvas
  ctx.globalAlpha = 1
  ctx.imageSmoothingEnabled = true
  ctx.drawImage(water, 0, 0, width, height)
  ctx.lineWidth = 1
  ctx.strokeStyle = look.lines
  ctx.stroke(grid.lines)
  if (look.dots) {
    ctx.fillStyle = look.dots
    ctx.fill(grid.dots)
  }
  const frame = sea.frame()
  const gap = Math.max(1, cell / 11)
  ctx.fillStyle = look.shadow
  for (const i of frame.shadow) {
    const col = i % frame.cols
    const row = (i - col) / frame.cols
    ctx.fillRect(col * cell + gap / 2, row * cell + gap / 2, cell - gap, cell - gap)
  }
  const speckFill = 'rgba(0,0,0,0)'
  for (const s of frame.specks) {
    // A speck's brightness in a few steps, so their sprites stay few.
    const light = Math.round(s.light * 4) / 4
    if (light <= 0) continue
    ctx.drawImage(sprites.get(speckFill, look.speck(light), s.glyph), s.col * cell, s.row * cell)
  }
  for (const c of frame.cells) {
    const ink = look.inks[c.paint]
    const fill = ink.fills[Math.min(ink.fills.length - 1, Math.round(c.tone * (ink.fills.length - 1)))]
    const glyphInk = c.accent ? look.accents[c.accent - 1] : ink.ink
    ctx.globalAlpha = c.cover >= 0.6 ? 1 : 0.35 + c.cover * 0.5
    ctx.drawImage(sprites.get(fill, glyphInk, c.glyph), c.col * cell, c.row * cell)
  }
  ctx.globalAlpha = 1
}

export interface LiveWallpaper {
  /** What to show: a canvas the display's size in points (at `scale` pixels a point), drawn over and over while it plays. */
  canvas: HTMLCanvasElement
  /** Plays, or holds still on the frame it's on. */
  setPlaying(on: boolean): void
  stop(): void
}

/**
 * One of Eaon's live wallpapers for a display `width` × `height` points, at
 * `scale` pixels a point. It holds still until told to play.
 */
export function startLiveWallpaper(id: LiveWallpaperId, width: number, height: number, scale: number, light: boolean): LiveWallpaper {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const ctx = canvas.getContext('2d')
  const cell = CELL * scale
  const cols = Math.ceil(canvas.width / cell)
  const rows = Math.ceil(canvas.height / cell)
  const sea = createSea(id, cols, rows)
  const look = LOOKS[id][light ? 'light' : 'dark']
  const water = waterOf(look, canvas.width, canvas.height)
  const grid = gridOf(cols, rows, cell)
  const sprites = new Sprites(cell)
  const draw = (): void => {
    if (ctx) paint(ctx, sea, look, water, grid, sprites, cell)
  }
  // A little way in, so it opens with everything moving rather than lined up.
  sea.step(0.5)
  draw()

  let playing = false
  let handle = 0
  let last = 0
  const every = 1000 / LIVE_FPS
  const tick = (now: number): void => {
    if (!playing) return
    if (!last) last = now
    else if (now - last >= every - 4) {
      sea.step((now - last) / 1000)
      last = now
      draw()
    }
    handle = requestAnimationFrame(tick)
  }
  return {
    canvas,
    setPlaying(on) {
      if (on === playing) return
      playing = on
      if (on) {
        last = 0
        handle = requestAnimationFrame(tick)
      } else cancelAnimationFrame(handle)
    },
    stop() {
      playing = false
      cancelAnimationFrame(handle)
    }
  }
}

/**
 * A still of a live wallpaper for Settings: drawn into `canvas` as a screen
 * `screenWidth` points wide would show it, `seconds` in.
 */
export function drawLiveStill(id: LiveWallpaperId, canvas: HTMLCanvasElement, light: boolean, screenWidth = 1000, seconds = 6): void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const cell = (CELL * canvas.width) / screenWidth
  const cols = Math.ceil(canvas.width / cell)
  const rows = Math.ceil(canvas.height / cell)
  const sea = createSea(id, cols, rows)
  // A step counts as half a second at most, as after a pause: in halves.
  for (let t = 0; t < seconds; t += 0.5) sea.step(0.5)
  const look = LOOKS[id][light ? 'light' : 'dark']
  paint(ctx, sea, look, waterOf(look, canvas.width, canvas.height), gridOf(cols, rows, cell), new Sprites(cell), cell)
}
