import { createSea, type LiveWallpaperId, type Sea, type SeaPaint } from '@shared/asciiSea'

/**
 * Eaon's live wallpapers, drawn: the scene (shared/asciiSea.ts) as tiles on
 * a grid, a character on each tile, over water (or sky) that is a soft
 * gradient with a faint grid of its own, and soft lights under a firefly's
 * tile. Each comes light and dark, with the theme.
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

/** A tile with no fill: a bubble, a ripple or a speck is its character alone. */
const CLEAR = 'rgba(0,0,0,0)'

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
  /** The colour at the middle of a soft light (a firefly's) as bright as `light`, 0–1. */
  halo?: (light: number) => string
}

/** Every part's colours, for the theme; a look changes the few it wants otherwise. */
const inksFor = (dark: boolean): Record<SeaPaint, Ink> => ({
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
  bubble: { fills: [CLEAR], ink: dark ? 'rgba(190,240,255,0.75)' : 'rgba(255,255,255,0.85)' },
  // Pond: koi white, red, black and gold; pale fins you can see the water through; lily pads.
  koi: dark ? { fills: ['#e6e2d8', '#d9d4c8', '#cac4b6', '#b9b2a3'], ink: '#5a5244' } : { fills: ['#ffffff', '#faf7f0', '#f0ebe0', '#e4ddcf'], ink: '#7a6e58' },
  kohaku: dark ? { fills: ['#ec8a62', '#e2724c', '#d55e3b', '#c44d2e'], ink: '#5a1a0b' } : { fills: ['#ffa27a', '#fb8659', '#f06c40', '#e0582e'], ink: '#6a2410' },
  sumi: dark ? { fills: ['#4a4a4e', '#3c3c40', '#303034', '#252529'], ink: '#b9b9bd' } : { fills: ['#5a5a5e', '#48484c', '#38383c', '#2a2a2e'], ink: '#d6d6d9' },
  ogon: dark ? { fills: ['#f0cf6e', '#e6bd52', '#d9a93e', '#c79531'], ink: '#503708' } : { fills: ['#ffe28a', '#fad064', '#f0bc48', '#e0a535'], ink: '#5d410a' },
  fin: dark ? { fills: ['rgba(215,230,220,0.12)', 'rgba(215,230,220,0.2)'], ink: 'rgba(220,235,226,0.6)' } : { fills: ['rgba(255,255,255,0.45)', 'rgba(255,255,255,0.62)'], ink: 'rgba(80,110,98,0.6)' },
  pad: dark ? { fills: ['#6a9660', '#5d8a55', '#4f7b49', '#436c3e', '#375d34'], ink: '#cde8b4' } : { fills: ['#a9d690', '#9fcf86', '#8cc173', '#79b062', '#679f52'], ink: '#f0fae6' },
  ripple: { fills: [CLEAR], ink: dark ? 'rgba(190,230,215,0.6)' : 'rgba(255,255,255,0.95)' },
  // Fathom: a slate whale, pale flippers, marine snow.
  whale: dark ? { fills: ['#4b6377', '#41586b', '#374d5f', '#2e4253', '#263847'], ink: '#a7bccb' } : { fills: ['#7d95a6', '#6f889a', '#627b8e', '#556f83', '#496377'], ink: '#eef4f7' },
  flipper: dark ? { fills: ['#cfdbe2', '#bccbd4', '#a9bac5'], ink: '#3e5568' } : { fills: ['#d9e4eb', '#cbd8e1', '#bccbd6'], ink: '#566d80' },
  snow: { fills: [CLEAR], ink: dark ? 'rgba(190,215,230,0.85)' : 'rgba(70,100,125,0.6)' },
  // Pines: three greens, bluer and paler with distance, snow on them and under them.
  pine: dark ? { fills: ['#33493f', '#2c4038', '#253830', '#1f3029'], ink: '#86a596' } : { fills: ['#71877a', '#647a6d', '#586e61', '#4c6155'], ink: '#eef3ef' },
  pineMid: dark ? { fills: ['#2f4049', '#2a3941', '#24323a', '#1f2c33'], ink: '#7891a0' } : { fills: ['#8fa1a5', '#84979b', '#798c91', '#6e8187'], ink: '#f2f5f6' },
  pineFar: dark ? { fills: ['#29344a', '#252f43', '#212a3c', '#1d2535'], ink: '#61728c' } : { fills: ['#b4c0c9', '#aab7c1', '#a0aeb8', '#96a4af'], ink: '#f6f8fa' },
  frost: dark ? { fills: ['#cbd6e0', '#bac6d1'], ink: '#56677a' } : { fills: ['#ffffff', '#f6f9fb'], ink: '#8193a4' },
  drift: dark ? { fills: ['#b9c6d3', '#aebccb', '#a2b1c1', '#97a7b8'], ink: '#5a6b7d' } : { fills: ['#ffffff', '#f7f9fb', '#eef2f6', '#e5eaf0'], ink: '#9aabbb' },
  trunk: dark ? { fills: ['#3d3330', '#352c29'], ink: '#8f7c70' } : { fills: ['#7a685c', '#6d5c51'], ink: '#efe7e0' },
  // Meadow: grass near and far, and fireflies, brightest at the height of their glow.
  // Grass is strokes alone, no tiles: brighter near, dimmer far.
  grass: { fills: [CLEAR], ink: dark ? '#7fa886' : '#5f7a4f' },
  grassFar: { fills: [CLEAR], ink: dark ? '#46624f' : '#a3b394' },
  firefly: dark ? { fills: ['#a8913f', '#d4b858', '#f1d97c'], ink: '#4a3606' } : { fills: ['#c48a2c', '#d99a3b', '#e8ad4c'], ink: '#fff3dc' }
})

const shoalInks = (dark: boolean): Record<SeaPaint, Ink> => {
  const shark: Ink = dark
    ? { fills: ['#34363a', '#3f4145', '#4a4c51', '#56585d', '#64666b'], ink: '#cfd0d2' }
    : { fills: ['#e7e6e2', '#d8d6d1', '#c6c4be', '#b1afa8', '#9a9891'], ink: '#3a3935' }
  return { ...inksFor(dark), shark }
}

/** Pines' snow: white against the night, a blue-grey you can see against a pale sky. */
const pinesInks = (dark: boolean): Record<SeaPaint, Ink> => ({
  ...inksFor(dark),
  snow: { fills: [CLEAR], ink: dark ? 'rgba(232,240,248,0.92)' : 'rgba(104,130,156,0.85)' }
})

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
      inks: inksFor(false)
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
      inks: inksFor(true)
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
  },
  pond: {
    light: {
      water: [
        [0, '#e6f0e6'],
        [0.5, '#d5e7da'],
        [1, '#c0dccf']
      ],
      glows: [{ x: 0.3, y: 0.25, r: 0.55, colour: 'rgba(255, 255, 245, 0.55)' }],
      lines: 'rgba(0, 40, 30, 0.035)',
      dots: null,
      shadow: 'rgba(30, 70, 55, 0.14)',
      speck: (l) => `rgba(60, 100, 85, ${(0.12 + 0.4 * l).toFixed(2)})`,
      accents: ['#d9643a', '#c2457a', '#2f8f6a'],
      inks: inksFor(false)
    },
    dark: {
      water: [
        [0, '#123630'],
        [0.5, '#0d2a26'],
        [1, '#081c1a']
      ],
      glows: [
        { x: 0.28, y: 0.22, r: 0.55, colour: 'rgba(150, 200, 150, 0.12)' },
        { x: 0.85, y: 0.9, r: 0.45, colour: 'rgba(0, 8, 6, 0.35)' }
      ],
      lines: 'rgba(255, 255, 255, 0.025)',
      dots: null,
      shadow: 'rgba(0, 0, 0, 0.32)',
      speck: (l) => `rgba(200, 230, 200, ${(0.1 + 0.4 * l).toFixed(2)})`,
      accents: ['#ffb36b', '#ff8fa3', '#9fe0b0'],
      inks: inksFor(true)
    }
  },
  fathom: {
    light: {
      water: [
        [0, '#eef4f7'],
        [0.5, '#dfe9ef'],
        [1, '#cbdbe5']
      ],
      glows: [{ x: 0.5, y: 0.05, r: 0.7, colour: 'rgba(255, 255, 255, 0.6)' }],
      lines: 'rgba(20, 50, 80, 0.03)',
      dots: 'rgba(20, 50, 80, 0.06)',
      shadow: 'rgba(30, 60, 90, 0.12)',
      speck: (l) => `rgba(60, 90, 120, ${(0.1 + 0.4 * l).toFixed(2)})`,
      accents: ['#b08d4a', '#3f7fb8', '#7a62c4'],
      inks: inksFor(false)
    },
    dark: {
      water: [
        [0, '#0d2236'],
        [0.5, '#08182a'],
        [1, '#040c18']
      ],
      // Light from the surface, far above.
      glows: [
        { x: 0.5, y: 0.05, r: 0.7, colour: 'rgba(80, 140, 190, 0.16)' },
        { x: 0.15, y: 0.95, r: 0.4, colour: 'rgba(0, 0, 10, 0.35)' }
      ],
      lines: 'rgba(255, 255, 255, 0.02)',
      dots: 'rgba(255, 255, 255, 0.04)',
      shadow: 'rgba(0, 0, 0, 0.35)',
      speck: (l) => `rgba(170, 200, 225, ${(0.08 + 0.35 * l).toFixed(2)})`,
      accents: ['#e8d6a0', '#9fd3ff', '#c9b8ff'],
      inks: inksFor(true)
    }
  },
  pines: {
    light: {
      water: [
        [0, '#eef1f4'],
        [0.6, '#f3f5f7'],
        [1, '#e8edf2']
      ],
      glows: [{ x: 0.78, y: 0.14, r: 0.35, colour: 'rgba(255, 250, 235, 0.6)' }],
      lines: 'rgba(20, 40, 60, 0.03)',
      dots: null,
      shadow: 'rgba(0, 0, 0, 0)',
      speck: (l) => `rgba(120, 140, 160, ${(0.08 + 0.3 * l).toFixed(2)})`,
      accents: ['#c4873a', '#4f78b0', '#4f8a6e'],
      inks: pinesInks(false)
    },
    dark: {
      water: [
        [0, '#0b111d'],
        [0.6, '#121a29'],
        [1, '#1b2537']
      ],
      // Moonlight, high on the right.
      glows: [{ x: 0.8, y: 0.14, r: 0.35, colour: 'rgba(200, 215, 240, 0.08)' }],
      lines: 'rgba(255, 255, 255, 0.02)',
      dots: null,
      shadow: 'rgba(0, 0, 0, 0)',
      speck: (l) => `rgba(220, 228, 240, ${(0.1 + 0.45 * l).toFixed(2)})`,
      accents: ['#ffcf7a', '#a9c7ff', '#bfe3d0'],
      inks: pinesInks(true)
    }
  },
  meadow: {
    light: {
      water: [
        [0, '#f4f1e8'],
        [0.65, '#f1ece0'],
        [1, '#e9e2d1']
      ],
      glows: [{ x: 0.5, y: 1, r: 0.6, colour: 'rgba(230, 200, 140, 0.25)' }],
      lines: 'rgba(60, 50, 30, 0.03)',
      dots: null,
      shadow: 'rgba(0, 0, 0, 0)',
      speck: (l) => `rgba(120, 110, 90, ${(0.08 + 0.3 * l).toFixed(2)})`,
      accents: ['#c4873a', '#7a62c4', '#4f8a6e'],
      inks: inksFor(false),
      halo: (l) => `rgba(217, 154, 59, ${(0.24 * l).toFixed(3)})`
    },
    dark: {
      water: [
        [0, '#0a0f0d'],
        [0.65, '#0e1512'],
        [1, '#141d18']
      ],
      glows: [{ x: 0.5, y: 1, r: 0.6, colour: 'rgba(90, 130, 90, 0.08)' }],
      lines: 'rgba(255, 255, 255, 0.018)',
      dots: null,
      shadow: 'rgba(0, 0, 0, 0)',
      speck: (l) => `rgba(225, 232, 220, ${(0.08 + 0.4 * l).toFixed(2)})`,
      accents: ['#f1d97c', '#b7a6ff', '#9fe0c0'],
      inks: inksFor(true),
      halo: (l) => `rgba(240, 215, 120, ${(0.3 * l).toFixed(3)})`
    }
  }
}

/** The water at a quarter of the size: it is a gradient, and nobody can tell it was drawn small. */
function waterOf(look: Look, w: number, h: number, cpu = false): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(w / 4))
  canvas.height = Math.max(1, Math.round(h / 4))
  const ctx = canvas.getContext('2d', cpu ? { willReadFrequently: true } : undefined)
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
  /** `cpu`: kept off the GPU, for a copy that is read back (LiveWallpaper.still). */
  constructor(
    private cell: number,
    private cpu = false
  ) {}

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
    const ctx = sprite.getContext('2d', this.cpu ? { willReadFrequently: true } : undefined)
    if (ctx) {
      const gap = Math.max(1, this.cell / 11)
      if (fill !== CLEAR) {
        ctx.fillStyle = fill
        ctx.beginPath()
        ctx.roundRect(gap / 2, gap / 2, this.cell - gap, this.cell - gap, Math.max(0.5, this.cell / 9))
        ctx.fill()
      }
      // Too small to read (a thumbnail): the tiles alone, and a character with no tile (grass, snow) a dot.
      if (this.cell >= 8 && glyph.trim()) {
        ctx.fillStyle = ink
        ctx.font = `600 ${Math.round(this.cell * 0.62)}px ${MONO}`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(glyph, this.cell / 2, this.cell / 2 + this.cell * 0.04)
      } else if (fill === CLEAR && glyph.trim()) {
        const dot = Math.max(1, this.cell * 0.45)
        ctx.fillStyle = ink
        ctx.fillRect((this.cell - dot) / 2, (this.cell - dot) / 2, dot, dot)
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
  if (look.halo) {
    for (const g of frame.glows) {
      const x = g.x * cell
      const y = g.y * cell
      const r = g.r * cell
      const light = ctx.createRadialGradient(x, y, 0, x, y, r)
      light.addColorStop(0, look.halo(g.light))
      light.addColorStop(1, look.halo(0))
      ctx.fillStyle = light
      ctx.fillRect(x - r, y - r, r * 2, r * 2)
    }
  }
  ctx.fillStyle = look.shadow
  for (const i of frame.shadow) {
    const col = i % frame.cols
    const row = (i - col) / frame.cols
    ctx.fillRect(col * cell + gap / 2, row * cell + gap / 2, cell - gap, cell - gap)
  }
  const speckFill = CLEAR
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

/** How wide the small copy for reading colours is, in pixels: enough to tell how bright it is behind the text. */
const STILL_WIDTH = 320

export interface LiveWallpaper {
  /** What to show: a canvas the display's size in points (at `scale` pixels a point), drawn over and over while it plays. */
  canvas: HTMLCanvasElement
  /**
   * The frame it's on, drawn again small on a canvas kept on the CPU, for
   * reading its colours. `canvas` is the GPU's: reading it back waits for the
   * GPU, which with liquid glass over a moving wallpaper held the window still
   * for a third of a second every time the text's legibility was checked.
   */
  still(): HTMLCanvasElement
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

  // The small copy, set up the first time it's asked for, every canvas it is drawn from kept on the CPU
  // too. Its tiles are too small for characters, which a reading of how bright it is can do without, and
  // it has no grid: a line a pixel wide there would cover half of it, where on screen the faint grid is
  // a few hundredths of the water.
  let small: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D | null; water: HTMLCanvasElement; grid: { lines: Path2D; dots: Path2D }; sprites: Sprites; cell: number } | null = null
  const still = (): HTMLCanvasElement => {
    if (!small) {
      const k = Math.min(1, STILL_WIDTH / canvas.width)
      const copy = document.createElement('canvas')
      copy.width = Math.max(1, Math.round(canvas.width * k))
      copy.height = Math.max(1, Math.round(canvas.height * k))
      small = {
        canvas: copy,
        ctx: copy.getContext('2d', { willReadFrequently: true }),
        water: waterOf(look, copy.width, copy.height, true),
        grid: { lines: new Path2D(), dots: new Path2D() },
        sprites: new Sprites(cell * k, true),
        cell: cell * k
      }
    }
    if (small.ctx) paint(small.ctx, sea, look, small.water, small.grid, small.sprites, small.cell)
    return small.canvas
  }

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
    still,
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
