/**
 * Liquid glass, with see-through on: the edge of each card, panel, control
 * and floating surface curves the picture behind it, the way the rounded rim
 * of thick glass does, while its middle is frosted like the rest of
 * see-through's glass. Appearance → Glass sets how strong it is (0 is plain
 * frosted glass) and how it looks (`LiquidLook`).
 *
 * Chromium does the drawing. A surface's backdrop-filter starts with an SVG
 * filter whose maps are drawn here for its size and corners, so the bend
 * happens on the compositor, live: when the window moves and the picture
 * slides behind it, or a video plays, nothing is repainted here. One filter
 * per kind, size and corner radius, shared by every surface that has them; a
 * surface that changes size moves to the filter for its new one, and a filter
 * nobody uses any more is removed.
 *
 * The maps are drawn a few at a time and made into pictures off to the side,
 * never waiting on the GPU, and kept once drawn: a page opening shows its
 * frosted glass straight away and turns liquid a moment later (at once for
 * sizes drawn before), rather than standing still while they are drawn.
 *
 * A surface gets `data-liquid` (its kind) and its filter in `--liquid`; the
 * stylesheet does the rest (seeThrough.css, "liquid glass"). One inside
 * another glass surface is left as it is: a backdrop filter there sees only
 * the outer glass's own tint, so it would bend nothing and cost a filter.
 */

import type { LiquidLook } from '@shared/types'

/** What a surface is, which sets how frosted its middle is and how it is lit. */
export type LiquidKind = 'card' | 'panel' | 'control' | 'float'

/**
 * The surfaces that become liquid glass, by kind. Cards keep in step with
 * seeThrough.css's card list; the rest are the see-through panels, the
 * controls that sit straight on the picture, and what floats over the page.
 */
export const LIQUID_SURFACES: Record<LiquidKind, string[]> = {
  card: [
    '.plugin-list', '.skills__list', '.card', '.cfiles', '.worker-card', '.worker-memory', '.worker-trading', '.worker-fact',
    '.tasks', '.tr-panel', '.tr-strip', '.ca-feature', '.ca-app', '.plan-card', '.code-stats', '.code-queue', '.code-checks',
    '.code-failure', '.code-dialog__option', '.mlib-card', '.mlib-banner', '.model-card',
    '.provider-signin', '.usage-hero', '.usage-tile', '.usage-chart', '.usage-heat', '.usage-table', '.usage-split', '.usage-plan', '.limits-card', '.la-row', '.la__note',
    '.template-card', '.term-agent-card', '.ch-app', '.purchase__receipt',
    '.browser__banner', '.team-hint', '.bx-status', '.credits-hero', '.credits-project', '.model-notice',
    '.team-table', '.team-table__new', '.tool-activity', '.envs', '.prov-tile', '.wd-card'
  ],
  panel: ['.sidebar__panel', '.settings__nav-panel', '.composer', '.queued', '.providers-shell'],
  control: [
    '.composer__above .composer-pill', '.thread-jump', ".mode-switch[data-place='top']", '.usage-pill',
    ".term-tab[aria-selected='true']", ".usage-tabs__tab[aria-selected='true']", '.segment', '.input', '.select', '.search-field input',
    '.btn:not(.btn--primary, .btn--accent, .btn--ghost, .btn--danger, .btn--provider, .btn--provider-ghost)',
    // Plugins' own pills: its search, Custom server, the kinds of app and each app's Connect.
    '.apps-search', '.apps-side', '.apps-chip', '.apps-btn', '.envs-start',
    // A worker's page: its name over the thread and the round buttons and switch in its bars.
    '.worker-pill', '.wk-side-switch', '.wk-connect', '.wk-round:not([data-primary], [data-active])'
  ],
  float: ['.modal', '.approval', '.usage-card', '.update-toast', '.peek', '.menu', '.star-card', '.code-search', '.html-preview', '.ide-ask', '.elsewhere-ask']
}
/**
 * Glass that stays plain frosted glass, with no lens at its rim and no light
 * along its top: the dock, which runs flush to the window's edges and to what
 * it sits beside, and the band under the message box on the start page,
 * which hangs flush from the box's bottom edge. A lit, bending rim on those
 * straight edges read as a seam rather than a slab. What is inside them is
 * left as it is, as inside any other glass.
 */
export const FROSTED_HOLDERS = ['.dock', '.composer__tray']

const KINDS = Object.keys(LIQUID_SURFACES) as LiquidKind[]
const ALL = KINDS.flatMap((kind) => LIQUID_SURFACES[kind]).join(', ')
const HOLDING = ['[data-liquid]', ...FROSTED_HOLDERS].join(', ')
const BY_KIND = Object.fromEntries(KINDS.map((kind) => [kind, LIQUID_SURFACES[kind].join(', ')])) as Record<LiquidKind, string>

const SVG_NS = 'http://www.w3.org/2000/svg'

/**
 * The rim is a lens: within a band `BAND` of the surface's shorter side wide
 * (between `BAND_MIN` and `BAND_MAX` pixels, and never past its middle), the
 * picture is pulled in from further in, most at the very edge, falling off
 * as (1 − d / band)^CURVE. The pull stays below what would fold the picture
 * over itself (`SAFE` of band / CURVE), so what is behind curves round the
 * edge instead of mirroring in it. A stronger setting widens the band; a
 * weaker one narrows it and pulls less.
 */
const BAND = 0.2
const BAND_MIN = 10
const BAND_MAX = 24
const CURVE = 2.2
const SAFE = 0.8
/**
 * Across the band the bent picture is only softened, so the lens shows; further in it is frosted, by kind,
 * times Appearance → Glass's blur. What floats (menus, dialogs) is read rather than looked through, and
 * usually floats over text: its rim is softened further, or the page's words ran bent along its top edge.
 */
const RIM_BLUR: Record<LiquidKind, number> = { card: 2, panel: 2, control: 2, float: 6 }
const FROST: Record<LiquidKind, number> = { card: 24, panel: 36, control: 20, float: 48 }
/** What each look does to the frost in the middle and to the width of the lens. */
const LOOKS: Record<LiquidLook, { frost: number; band: number }> = {
  frosted: { frost: 1, band: 1 },
  clear: { frost: 0.3, band: 1.1 },
  crystal: { frost: 0.75, band: 1.6 }
}
/** Smaller or larger than this and a surface keeps its plain frost: too small to show a rim, too big to draw a map for. */
const MIN_SIDE = 20
const MAX_SIDE = 4096
/** Sizes are rounded to this many pixels, so a surface a pixel wider shares its neighbour's filter. */
const STEP = 2
/** Maps are drawn for this long at most at a time, so a page opening keeps its frames; the rest wait for the next turn. */
const DRAW_MS = 6
/** Drawn maps kept for shapes nothing shows any more, so a page opened again has its glass at once. */
const KEPT = 48

/** A surface's maps as pictures its filter can show (blob URLs of PNGs), and how far the bend reaches. */
interface Drawn {
  bend: string
  rim: string
  scale: number
  /** Filters showing them now: while any are, they are kept. */
  users: number
}

interface Lens {
  filter: SVGFilterElement
  users: number
  maps: Drawn
}

/**
 * Maps drawn already, by shape (size, corners, strength and how wide the
 * lens is), least recently wanted first. Drawing a map and making a picture
 * of it is the slow part of a surface turning to glass, so they are kept
 * after the surfaces that wanted them have gone: a page opened again, or a
 * window back at a size it had, has its glass at once.
 */
const drawnMaps = new Map<string, Drawn>()

/** Lets go of the least recently wanted maps nothing shows, past `KEPT`. */
function forgetMaps(): void {
  for (const [shape, maps] of drawnMaps) {
    if (drawnMaps.size <= KEPT) return
    if (maps.users > 0) continue
    URL.revokeObjectURL(maps.bend)
    URL.revokeObjectURL(maps.rim)
    drawnMaps.delete(shape)
  }
}

/**
 * A map as a picture, by URL. The canvas stays on the CPU and the PNG is made
 * off to the side (toBlob), so nothing here waits on the GPU: with a canvas of
 * the GPU's, read back with toDataURL, a page opening stood still for half a
 * second while the GPU was busy with the glass already on screen.
 */
async function pictureOf(w: number, h: number, pixels: Uint8ClampedArray): Promise<string> {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('no canvas to draw a map on')
  const image = ctx.createImageData(w, h)
  image.data.set(pixels)
  ctx.putImageData(image, 0, 0)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('the map would not make a picture')
  const url = URL.createObjectURL(blob)
  // Decoded before a filter shows it, so the filter's first frame has its map rather than none.
  const decoded = new Image()
  decoded.src = url
  await decoded.decode().catch(() => undefined)
  return url
}

/** One pixel of the map: how far the picture under it comes from, as the two channels feDisplacementMap reads. */
export const channel = (offset: number, scale: number): number => Math.max(0, Math.min(255, Math.round(255 * (offset / scale + 0.5))))

/**
 * The lens of a surface `w` × `h`: how wide its band is, the most it pulls
 * (at the very edge), the scale feDisplacementMap reads its map at, and how
 * the pull falls off going in, (1 − d / band)^curve.
 */
export function lensOf(w: number, h: number, strength = 1, widen = 1): { band: number; most: number; scale: number; curve: number } {
  const wider = widen * (0.6 + 0.4 * Math.min(2, Math.max(0, strength)))
  const band = Math.min(BAND_MAX * wider, Math.max(BAND_MIN * wider, Math.min(w, h) * BAND * wider), Math.min(w, h) / 2)
  const most = Math.max(0.5, (SAFE * Math.min(1, strength) * band) / CURVE)
  return { band, most, scale: most * 2, curve: CURVE }
}

/**
 * The maps of a rounded rectangle `w` × `h` with corners of `r`, for a
 * setting of `strength` (1 the design's own, up to 2) and a lens `widen`
 * times the usual width. In `bend`, red and green say how far (−scale/2 to
 * +scale/2) each pixel's picture comes from along x and y: inside the rim it
 * points in, along the edge's normal, so the edge shows what is a little
 * further in. `rim` is grey, how much of the rim a pixel is: white at the
 * edge, black from the band in.
 *
 * Wherever nothing moves, `bend` is mid-grey, and `rim` is only ever grey:
 * the screen's colour management converts a filter's images to the display's
 * colours, which leaves a grey as it is but shifts every channel of a colour,
 * so a blue of 0 beside a red and green of 128 came out as a haze over the
 * whole card and a red and green off the middle moved all of it.
 */
export function glassMaps(w: number, h: number, r: number, strength = 1, widen = 1): { bend: Uint8ClampedArray; rim: Uint8ClampedArray; scale: number } {
  const { band, most, scale } = lensOf(w, h, strength, widen)
  const bend = new Uint8ClampedArray(w * h * 4)
  const rim = new Uint8ClampedArray(w * h * 4)
  // Further in than the band (and the corners' curve) nothing moves and nothing is rim: those
  // pixels are mid-grey and black, filled in one go, and only a strip round the edge is looked at.
  new Uint32Array(bend.buffer).fill(STILL)
  new Uint32Array(rim.buffer).fill(NO_RIM)
  const strip = Math.min(Math.ceil(Math.max(band, r)) + 1, Math.ceil(w / 2), Math.ceil(h / 2))
  const innerX = w / 2 - r
  const innerY = h / 2 - r
  /** How much of the rim a point `depth` in from the edge is: 1 at the edge, 0 from the band in. */
  const lens = (depth: number): number => (depth <= 0 ? 1 : Math.max(0, 1 - depth / band))
  const rimOf = (t: number): number => Math.round(255 * t ** 1.2)
  /** A pixel in a corner, where the edge curves: worked out on its own. */
  const corner = (x: number, y: number): void => {
    const py = y + 0.5 - h / 2
    const qy = Math.abs(py) - innerY
    const px = x + 0.5 - w / 2
    const qx = Math.abs(px) - innerX
    // Distance in from the curved edge, and the edge's outward normal.
    const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0))
    const depth = -(outside + Math.min(Math.max(qx, qy), 0) - r)
    const length = Math.hypot(qx, qy) || 1
    const nx = (qx / length) * Math.sign(px)
    const ny = (qy / length) * Math.sign(py)
    const t = lens(depth)
    const pull = most * t ** CURVE
    const i = (y * w + x) * 4
    bend[i] = channel(-nx * pull, scale)
    bend[i + 1] = channel(-ny * pull, scale)
    rim[i] = rim[i + 1] = rim[i + 2] = rimOf(t)
  }
  // Along a straight edge a pixel k pixels in is k + 0.5 from it, and its values depend on
  // that alone: pulled in (toward + on the left and top, toward − on the right and bottom).
  // Worked out once a depth, they are the very numbers working each pixel out on its own gives.
  const plus = new Uint8ClampedArray(strip)
  const minus = new Uint8ClampedArray(strip)
  const rims = new Uint8ClampedArray(strip)
  for (let k = 0; k < strip; k++) {
    const t = lens(k + 0.5)
    const pull = most * t ** CURVE
    plus[k] = channel(pull, scale)
    minus[k] = channel(-pull, scale)
    rims[k] = rimOf(t)
  }
  const paint = (x: number, y: number): void => {
    const kx = Math.min(x, w - 1 - x)
    const ky = Math.min(y, h - 1 - y)
    // In a corner's square the edge curves.
    if (kx < r && ky < r) return corner(x, y)
    const i = (y * w + x) * 4
    // Nearer a side than the top or bottom, the pull is across; otherwise up or down. On the
    // middle line itself, which side's pull is a tie, so it has none.
    if (kx < ky) {
      bend[i] = 2 * x + 1 < w ? plus[kx] : 2 * x + 1 > w ? minus[kx] : 128
      rim[i] = rim[i + 1] = rim[i + 2] = rims[kx]
    } else {
      bend[i + 1] = 2 * y + 1 < h ? plus[ky] : 2 * y + 1 > h ? minus[ky] : 128
      rim[i] = rim[i + 1] = rim[i + 2] = rims[ky]
    }
  }
  for (let y = 0; y < h; y++) {
    if (y < strip || y >= h - strip) {
      for (let x = 0; x < w; x++) paint(x, y)
      continue
    }
    for (let x = 0; x < strip; x++) paint(x, y)
    for (let x = Math.max(strip, w - strip); x < w; x++) paint(x, y)
  }
  return { bend, rim, scale }
}

/** A pixel as one number, whatever order the machine keeps a number's bytes in. */
const pixelOf = (r: number, g: number, b: number, a: number): number => new Uint32Array(Uint8ClampedArray.of(r, g, b, a).buffer)[0]
/** The bend map where nothing moves, and the rim map where there is no rim. */
const STILL = pixelOf(128, 128, 128, 255)
const NO_RIM = pixelOf(0, 0, 0, 255)

/** What the page says the setting is: Appearance → Glass's blur, and liquid glass's strength and look (App.tsx sets them). */
function readSettings(): { blur: number; strength: number; look: LiquidLook } {
  const root = document.documentElement
  const style = getComputedStyle(root)
  const number = (name: string, fallback: number): number => {
    const value = parseFloat(style.getPropertyValue(name))
    return Number.isFinite(value) && value >= 0 ? Math.round(value * 20) / 20 : fallback
  }
  const look = root.dataset.liquidLook
  return { blur: number('--glass-blur-k', 1), strength: Math.min(2, number('--liquid-k', 1)), look: look === 'clear' || look === 'crystal' ? look : 'frosted' }
}

/** Starts liquid glass on the page's surfaces; the returned function stops it and puts every surface back. */
export function startLiquidGlass(root: HTMLElement = document.body): () => void {
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('width', '0')
  svg.setAttribute('height', '0')
  svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none'
  const defs = document.createElementNS(SVG_NS, 'defs')
  svg.append(defs)
  document.body.append(svg)

  const lenses = new Map<string, Lens>()
  /** The surfaces looked after, whether or not they are glass yet. */
  const watched = new Set<HTMLElement>()
  /** The surfaces that are glass, and their lens. */
  const glassed = new Map<HTMLElement, string>()
  /** Surfaces waiting for their maps to be drawn: until then they keep the look they had. */
  const waiting = new Set<HTMLElement>()
  /** Shapes waiting to be drawn, in the order the page asked for them, and those being made into pictures. */
  const queue = new Map<string, { w: number; h: number; r: number; strength: number; band: number }>()
  const asked = new Set<string>()
  /** Shapes whose maps would not draw: their surfaces stay frosted rather than ask again. */
  const failed = new Set<string>()
  let settings = readSettings()
  let serial = 0
  let stopped = false

  const lensFor = (key: string, kind: LiquidKind, maps: Drawn): string => {
    const known = lenses.get(key)
    if (known) {
      known.users++
      return known.filter.id
    }
    const look = LOOKS[settings.look]
    const filter = document.createElementNS(SVG_NS, 'filter')
    filter.id = `liquid-${++serial}`
    // The surface's own box: a backdrop filter is laid over the element it belongs to.
    for (const [name, value] of Object.entries({ x: '0', y: '0', width: '100%', height: '100%', 'color-interpolation-filters': 'sRGB' })) {
      filter.setAttribute(name, value)
    }
    const step = (tag: string, attributes: Record<string, string>): SVGElement => {
      const el = document.createElementNS(SVG_NS, tag)
      for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, value)
      return el
    }
    const merge = step('feMerge', {})
    merge.append(step('feMergeNode', { in: 'frost' }), step('feMergeNode', { in: 'rim' }))
    // The picture bent at the rim; frosted in the middle and only softened at the rim, as the rim map says.
    //
    // The frost is made opaque again after its blur. The filter sees nothing past the surface's own box,
    // so the blur takes in clear from beyond its edges: a 48px frost on a menu 142px tall came out a
    // third clear in its middle and more at its edges. Chromium lays a backdrop filter's result over
    // the page rather than in its place, so the page showed through it sharp: the words behind a menu
    // ran under its rows. feColorMatrix works on colour before alpha is applied, so alpha 1 keeps the
    // average of what was inside the box, the frost a blur with no edges would give.
    filter.append(
      step('feImage', { href: maps.bend, preserveAspectRatio: 'none', result: 'map' }),
      step('feImage', { href: maps.rim, preserveAspectRatio: 'none', result: 'rimMap' }),
      step('feDisplacementMap', { in: 'SourceGraphic', in2: 'map', scale: `${maps.scale}`, xChannelSelector: 'R', yChannelSelector: 'G', result: 'bent' }),
      step('feGaussianBlur', { in: 'bent', stdDeviation: `${FROST[kind] * look.frost * settings.blur}`, result: 'blurred' }),
      step('feColorMatrix', { in: 'blurred', type: 'matrix', values: '1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 0 1', result: 'frost' }),
      step('feGaussianBlur', { in: 'bent', stdDeviation: `${RIM_BLUR[kind]}`, result: 'soft' }),
      step('feColorMatrix', { in: 'rimMap', type: 'matrix', values: '0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  1 0 0 0 0', result: 'edge' }),
      step('feComposite', { in: 'soft', in2: 'edge', operator: 'in', result: 'rim' }),
      merge
    )
    defs.append(filter)
    maps.users++
    lenses.set(key, { filter, users: 1, maps })
    return filter.id
  }

  const release = (key: string): void => {
    const lens = lenses.get(key)
    if (!lens || --lens.users > 0) return
    lens.filter.remove()
    lens.maps.users--
    lenses.delete(key)
  }

  const plain = (el: HTMLElement): void => {
    const key = glassed.get(el)
    if (key) release(key)
    glassed.delete(el)
    waiting.delete(el)
    el.removeAttribute('data-liquid')
    el.style.removeProperty('--liquid')
  }

  /** Draws what is queued, a few milliseconds at a time; each shape's pictures are made off to the side. */
  let drawing = 0
  const drawSome = (): void => {
    drawing = 0
    const start = performance.now()
    for (const [shape, s] of queue) {
      if (performance.now() - start > DRAW_MS) break
      queue.delete(shape)
      const maps = glassMaps(s.w, s.h, s.r, s.strength, s.band)
      void Promise.allSettled([pictureOf(s.w, s.h, maps.bend), pictureOf(s.w, s.h, maps.rim)]).then(([bend, rim]) => {
        asked.delete(shape)
        if (bend.status === 'fulfilled' && rim.status === 'fulfilled' && drawnMaps.has(shape)) {
          // Drawn meanwhile for glass started again (see-through off and on): that copy stands.
          URL.revokeObjectURL(bend.value)
          URL.revokeObjectURL(rim.value)
        } else if (bend.status === 'fulfilled' && rim.status === 'fulfilled') {
          drawnMaps.set(shape, { bend: bend.value, rim: rim.value, scale: maps.scale, users: 0 })
        } else {
          for (const made of [bend, rim]) if (made.status === 'fulfilled') URL.revokeObjectURL(made.value)
          failed.add(shape)
        }
        if (!stopped) {
          drawn = true
          later()
        }
      })
    }
    if (queue.size > 0) drawing = window.setTimeout(drawSome, 0)
  }

  /** The maps for a shape when they are drawn; when not, they are asked for and the surface waits. */
  const mapsFor = (shape: string, w: number, h: number, r: number): Drawn | null => {
    const known = drawnMaps.get(shape)
    if (known) {
      // Wanted again: the last to be let go.
      drawnMaps.delete(shape)
      drawnMaps.set(shape, known)
      return known
    }
    if (!asked.has(shape) && !failed.has(shape)) {
      asked.add(shape)
      queue.set(shape, { w, h, r, strength: settings.strength, band: LOOKS[settings.look].band })
      if (!drawing) drawing = window.setTimeout(drawSome, 0)
    }
    return null
  }

  const kindOf = (el: HTMLElement): LiquidKind | null => KINDS.find((kind) => el.matches(BY_KIND[kind])) ?? null

  /**
   * Gives a surface the filter for its kind, size and the setting now, or takes it away when it
   * has none. A filter whose maps aren't drawn yet is asked for, and the surface keeps the look it
   * has (frosted, or the filter of its last size, stretched) until they are.
   */
  const fit = (el: HTMLElement): void => {
    const kind = el.isConnected ? kindOf(el) : null
    const w = Math.round(el.offsetWidth / STEP) * STEP
    const h = Math.round(el.offsetHeight / STEP) * STEP
    if (!kind || settings.strength <= 0 || w < MIN_SIDE || h < MIN_SIDE || w > MAX_SIDE || h > MAX_SIDE) {
      plain(el)
      return
    }
    const r = Math.round(Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, w / 2, h / 2))
    const shape = `${w}x${h}r${r}:${settings.strength}:${LOOKS[settings.look].band}`
    const key = `${kind}:${shape}:${settings.look}:${settings.blur}`
    if (glassed.get(el) === key) {
      waiting.delete(el)
      return
    }
    const maps = mapsFor(shape, w, h, r)
    if (!maps) {
      if (!failed.has(shape)) waiting.add(el)
      else waiting.delete(el)
      return
    }
    waiting.delete(el)
    const id = lensFor(key, kind, maps)
    const old = glassed.get(el)
    if (old) release(old)
    glassed.set(el, key)
    el.style.setProperty('--liquid', `url(#${id})`)
    el.setAttribute('data-liquid', kind)
  }

  const sizes = new ResizeObserver((entries) => {
    for (const entry of entries) if (watched.has(entry.target as HTMLElement)) fit(entry.target as HTMLElement)
  })

  const unwatch = (el: HTMLElement): void => {
    watched.delete(el)
    sizes.unobserve(el)
    plain(el)
  }

  /** Whether glass (or glass on its way) or a frosted holder is round this element: then it stays as it is. */
  const held = (el: HTMLElement): boolean => {
    for (let up = el.parentElement; up; up = up.parentElement) if (glassed.has(up) || waiting.has(up)) return true
    return Boolean(el.parentElement?.closest(HOLDING))
  }

  const scan = (): void => {
    // The setting moved: every surface takes a filter for the new one.
    const now = readSettings()
    if (now.blur !== settings.blur || now.strength !== settings.strength || now.look !== settings.look) {
      settings = now
      for (const el of [...watched]) fit(el)
    }
    const present = settings.strength > 0 ? [...root.querySelectorAll<HTMLElement>(ALL)] : []
    const keep = new Set(present)
    for (const el of [...watched]) {
      if (keep.has(el) && el.isConnected) continue
      unwatch(el)
    }
    // In page order, so an outer surface is glass (or waiting to be) before what is inside it is looked at.
    for (const el of present) {
      if (held(el)) {
        if (watched.has(el)) unwatch(el)
        continue
      }
      if (watched.has(el)) continue
      watched.add(el)
      sizes.observe(el)
      fit(el)
    }
  }

  // Pages change what is on screen often (a reply streaming in, a menu opening), so the look is taken once a frame at most.
  let pending = 0
  /** Maps came in: the surfaces waiting for them turn to glass. */
  let drawn = false
  const later = (): void => {
    if (pending) return
    pending = requestAnimationFrame(() => {
      pending = 0
      if (drawn) {
        drawn = false
        for (const el of [...waiting]) fit(el)
        forgetMaps()
      }
      scan()
    })
  }
  const changes = new MutationObserver(later)
  // Which tab is the open one, where the tabs sit, and which round button is lit change by attribute rather than by what is on the page.
  changes.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-selected', 'data-place', 'data-active'] })
  // Appearance → Glass changing: App.tsx sets its values on the page's root.
  const setting = new MutationObserver(later)
  setting.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'data-liquid-look'] })
  scan()

  return () => {
    stopped = true
    changes.disconnect()
    setting.disconnect()
    sizes.disconnect()
    if (pending) cancelAnimationFrame(pending)
    if (drawing) window.clearTimeout(drawing)
    queue.clear()
    for (const el of [...watched]) plain(el)
    watched.clear()
    svg.remove()
  }
}
