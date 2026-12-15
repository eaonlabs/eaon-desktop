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
/** Across the band the bent picture is only softened, so the lens shows; further in it is frosted, by kind, times Appearance → Glass's blur. */
const RIM_BLUR = 2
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

interface Lens {
  filter: SVGFilterElement
  users: number
}

/** One pixel of the map: how far the picture under it comes from, as the two channels feDisplacementMap reads. */
const channel = (offset: number, scale: number): number => Math.max(0, Math.min(255, Math.round(255 * (offset / scale + 0.5))))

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
  const wider = widen * (0.6 + 0.4 * Math.min(2, Math.max(0, strength)))
  const band = Math.min(BAND_MAX * wider, Math.max(BAND_MIN * wider, Math.min(w, h) * BAND * wider), Math.min(w, h) / 2)
  const most = Math.max(0.5, (SAFE * Math.min(1, strength) * band) / CURVE)
  const scale = most * 2
  const bend = new Uint8ClampedArray(w * h * 4)
  const rim = new Uint8ClampedArray(w * h * 4)
  const innerX = w / 2 - r
  const innerY = h / 2 - r
  for (let y = 0; y < h; y++) {
    const py = y + 0.5 - h / 2
    const qy = Math.abs(py) - innerY
    for (let x = 0; x < w; x++) {
      const px = x + 0.5 - w / 2
      const qx = Math.abs(px) - innerX
      // Distance in from the edge of the rounded rectangle, and the edge's outward normal.
      const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0))
      const depth = -(outside + Math.min(Math.max(qx, qy), 0) - r)
      let nx = 0
      let ny = 0
      if (qx > 0 && qy > 0) {
        const length = Math.hypot(qx, qy) || 1
        nx = (qx / length) * Math.sign(px)
        ny = (qy / length) * Math.sign(py)
      } else if (qx > qy) nx = Math.sign(px)
      else ny = Math.sign(py)
      const t = depth <= 0 ? 1 : Math.max(0, 1 - depth / band)
      const pull = most * t ** CURVE
      const i = (y * w + x) * 4
      bend[i] = channel(-nx * pull, scale)
      bend[i + 1] = channel(-ny * pull, scale)
      bend[i + 2] = 128
      bend[i + 3] = 255
      const edge = Math.round(255 * t ** 1.2)
      rim[i] = rim[i + 1] = rim[i + 2] = edge
      rim[i + 3] = 255
    }
  }
  return { bend, rim, scale }
}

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
  const glassed = new Map<HTMLElement, string>()
  let settings = readSettings()
  let serial = 0

  const lensFor = (key: string, kind: LiquidKind, w: number, h: number, r: number): string => {
    const known = lenses.get(key)
    if (known) {
      known.users++
      return known.filter.id
    }
    const look = LOOKS[settings.look]
    const maps = glassMaps(w, h, r, settings.strength, look.band)
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    const png = (pixels: Uint8ClampedArray): string => {
      if (!ctx) return ''
      const image = ctx.createImageData(w, h)
      image.data.set(pixels)
      ctx.putImageData(image, 0, 0)
      return canvas.toDataURL('image/png')
    }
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
    filter.append(
      step('feImage', { href: png(maps.bend), preserveAspectRatio: 'none', result: 'map' }),
      step('feImage', { href: png(maps.rim), preserveAspectRatio: 'none', result: 'rimMap' }),
      step('feDisplacementMap', { in: 'SourceGraphic', in2: 'map', scale: `${maps.scale}`, xChannelSelector: 'R', yChannelSelector: 'G', result: 'bent' }),
      step('feGaussianBlur', { in: 'bent', stdDeviation: `${FROST[kind] * look.frost * settings.blur}`, result: 'frost' }),
      step('feGaussianBlur', { in: 'bent', stdDeviation: `${RIM_BLUR}`, result: 'soft' }),
      step('feColorMatrix', { in: 'rimMap', type: 'matrix', values: '0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  1 0 0 0 0', result: 'edge' }),
      step('feComposite', { in: 'soft', in2: 'edge', operator: 'in', result: 'rim' }),
      merge
    )
    defs.append(filter)
    lenses.set(key, { filter, users: 1 })
    return filter.id
  }

  const release = (key: string): void => {
    const lens = lenses.get(key)
    if (!lens || --lens.users > 0) return
    lens.filter.remove()
    lenses.delete(key)
  }

  const plain = (el: HTMLElement): void => {
    const key = glassed.get(el)
    if (key) release(key)
    glassed.delete(el)
    el.removeAttribute('data-liquid')
    el.style.removeProperty('--liquid')
  }

  const kindOf = (el: HTMLElement): LiquidKind | null => KINDS.find((kind) => el.matches(BY_KIND[kind])) ?? null

  /** Gives a surface the filter for its kind, size and the setting now, or takes it away when it has none. */
  const fit = (el: HTMLElement): void => {
    const kind = el.isConnected ? kindOf(el) : null
    const w = Math.round(el.offsetWidth / STEP) * STEP
    const h = Math.round(el.offsetHeight / STEP) * STEP
    if (!kind || settings.strength <= 0 || w < MIN_SIDE || h < MIN_SIDE || w > MAX_SIDE || h > MAX_SIDE) {
      if (glassed.has(el)) plain(el)
      return
    }
    const r = Math.round(Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, w / 2, h / 2))
    const key = `${kind}:${w}x${h}r${r}:${settings.strength}:${settings.look}:${settings.blur}`
    if (glassed.get(el) === key) return
    const id = lensFor(key, kind, w, h, r)
    const old = glassed.get(el)
    if (old) release(old)
    glassed.set(el, key)
    el.style.setProperty('--liquid', `url(#${id})`)
    el.setAttribute('data-liquid', kind)
  }

  const sizes = new ResizeObserver((entries) => {
    for (const entry of entries) fit(entry.target as HTMLElement)
  })

  const scan = (): void => {
    // The setting moved: every surface takes a filter for the new one.
    const now = readSettings()
    if (now.blur !== settings.blur || now.strength !== settings.strength || now.look !== settings.look) {
      settings = now
      for (const el of [...glassed.keys()]) fit(el)
    }
    const present = settings.strength > 0 ? [...root.querySelectorAll<HTMLElement>(ALL)] : []
    const keep = new Set(present)
    for (const el of [...glassed.keys()]) {
      if (keep.has(el) && el.isConnected) continue
      sizes.unobserve(el)
      plain(el)
    }
    // In page order, so an outer surface is glass before what is inside it is looked at.
    for (const el of present) {
      const inside = el.parentElement?.closest(HOLDING)
      if (inside) {
        if (glassed.has(el)) {
          sizes.unobserve(el)
          plain(el)
        }
        continue
      }
      if (glassed.has(el)) continue
      sizes.observe(el)
      fit(el)
    }
  }

  // Pages change what is on screen often (a reply streaming in, a menu opening), so the look is taken once a frame at most.
  let pending = 0
  const later = (): void => {
    if (pending) return
    pending = requestAnimationFrame(() => {
      pending = 0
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
    changes.disconnect()
    setting.disconnect()
    sizes.disconnect()
    if (pending) cancelAnimationFrame(pending)
    for (const el of [...glassed.keys()]) plain(el)
    svg.remove()
  }
}
