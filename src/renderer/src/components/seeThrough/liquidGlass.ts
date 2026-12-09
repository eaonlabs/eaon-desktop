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
    '.template-card', '.term-agent-card', '.imggen__tile', '.ch-app', '.purchase__receipt',
    '.browser__banner', '.team-hint', '.bx-status', '.credits-hero', '.credits-project', '.model-notice'
  ],
  panel: ['.sidebar__panel', '.settings__nav-panel', '.dock', '.composer', '.queued'],
  control: [
    '.composer__tray', '.composer__above .composer-pill', '.thread-jump', ".mode-switch[data-place='top']", '.usage-pill',
    ".term-tab[aria-selected='true']", '.segment', '.input', '.select', '.search-field input',
    '.btn:not(.btn--primary, .btn--accent, .btn--ghost, .btn--danger, .btn--provider, .btn--provider-ghost)'
  ],
  float: ['.modal', '.approval', '.usage-card', '.update-toast', '.peek', '.menu', '.star-card', '.code-search', '.html-preview', '.ide-ask', '.elsewhere-ask']
}
const KINDS = Object.keys(LIQUID_SURFACES) as LiquidKind[]
const ALL = KINDS.flatMap((kind) => LIQUID_SURFACES[kind]).join(', ')
const BY_KIND = Object.fromEntries(KINDS.map((kind) => [kind, LIQUID_SURFACES[kind].join(', ')])) as Record<LiquidKind, string>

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
