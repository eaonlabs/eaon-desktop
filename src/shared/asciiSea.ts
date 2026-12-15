/**
 * Eaon's live wallpapers (See-through → Eaon → Reef, Shoal, Pond, Fathom,
 * Pines and Meadow): creatures and things that move across the screen,
 * drawn as characters on small tinted tiles, one tile to a cell of a grid.
 * This is the part with no drawing in it: where each one is, how it moves,
 * and which cells it covers in a frame, with what shade and character. The
 * page paints the cells in the theme's colours (renderer
 * seeThrough/liveWallpaper.ts).
 *
 * Every creature is built from three shapes: a tapered segment (a round
 * cone), an oval and a ring. A shark, a koi or a whale is a chain of cones
 * along the path its head took, so its body bends where it turned; a turtle,
 * a fish, a flower or a tree is a set of them that moves as a whole. A cell
 * belongs to a creature as far as its middle lies inside one of its shapes,
 * measured in cells, so a cell the creature only grazes is drawn faint and
 * the outline steps smoothly. Motes are smaller: a bubble, a snowflake or a
 * firefly is a cell of its own.
 *
 * The sea scenes are seen from above; Pines and Meadow from the side, with
 * the ground along the bottom.
 *
 * It runs on a seed, so the same seed and the same steps give the same frames.
 */

export type LiveWallpaperId = 'reef' | 'shoal' | 'pond' | 'fathom' | 'pines' | 'meadow'

/** What a cell is part of: the page picks its colours by this, for the theme. */
export type SeaPaint =
  | 'shark'
  | 'shell'
  | 'seam'
  | 'skin'
  | 'coral'
  | 'pearl'
  | 'violet'
  | 'jelly'
  | 'petal'
  | 'bloom'
  | 'pistil'
  | 'bubble'
  // Pond
  | 'koi'
  | 'kohaku'
  | 'sumi'
  | 'ogon'
  | 'fin'
  | 'pad'
  | 'ripple'
  // Fathom
  | 'whale'
  | 'flipper'
  | 'snow'
  // Pines
  | 'pine'
  | 'pineMid'
  | 'pineFar'
  | 'frost'
  | 'drift'
  | 'trunk'
  // Meadow
  | 'grass'
  | 'grassFar'
  | 'firefly'

export interface SeaCell {
  col: number
  row: number
  paint: SeaPaint
  /** 0 at a creature's edge to 1 along its middle: the page shades a tile darker (or richer) toward 1. */
  tone: number
  /** How much of the cell the creature covers, 0–1: a cell it only grazes is drawn faint. */
  cover: number
  glyph: string
  /** A few cells give their character one of three accent colours; 0 is none. */
  accent: 0 | 1 | 2 | 3
}

export interface SeaSpeck {
  col: number
  row: number
  glyph: string
  /** How bright it is now, 0–1: specks come and go. */
  light: number
}

export interface SeaFrame {
  cols: number
  rows: number
  /** The creatures' cells, the topmost creature's where two overlap. */
  cells: SeaCell[]
  /** Cells the creatures' shadows fall on (none a creature covers), as row × cols + col. */
  shadow: number[]
  /** Specks in the water. */
  specks: SeaSpeck[]
  /** Soft lights, drawn under the tiles: a firefly's. */
  glows: SeaGlow[]
}

/** A soft round light about (x, y), radius r, in cells, as bright as `light` (0–1). */
export interface SeaGlow {
  x: number
  y: number
  r: number
  light: number
}

export interface Sea {
  readonly id: LiveWallpaperId
  readonly cols: number
  readonly rows: number
  /** Seconds since it started. */
  readonly time: number
  /** Moves everything on by `dt` seconds (a long gap counts as half a second). */
  step(dt: number): void
  frame(): SeaFrame
  /** Where each creature's head is now, in cells: for the tests. */
  heads(): { x: number; y: number }[]
}

/** A long step is taken in pieces this long, so creatures steer as smoothly after a stall. */
const MAX_PIECE = 0.1
/** Past this, a pause (the window hidden) counts only as this much. */
const MAX_STEP = 0.5
/** A cell the creature covers less of than this isn't drawn. */
const LEAST_COVER = 0.22

/** A small, fast generator of numbers in [0, 1), from a seed. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** A number in [0, 1) for three integers, the same every time: a cell's character and accent come from it. */
function hash(a: number, b: number, c: number): number {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x2545f491)
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  h ^= h >>> 16
  return (h >>> 0) / 4294967296
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

/** The turn from `from` to `to`, the short way round, in (−π, π]. */
function turnTo(from: number, to: number): number {
  let d = (to - from) % (Math.PI * 2)
  if (d > Math.PI) d -= Math.PI * 2
  if (d <= -Math.PI) d += Math.PI * 2
  return d
}

/** Characters for each part, from its edge to its middle. */
const RAMPS: Record<SeaPaint, string> = {
  shark: ':;tt%SSX8',
  shell: ':;;tt%%S',
  seam: '%%SS88',
  skin: ';tt%SX',
  coral: ':;t%S',
  pearl: ':;t%S',
  violet: ':;t%S',
  jelly: '.:;;~',
  petal: '.:;o*',
  bloom: ':;t%S',
  pistil: '%S8@',
  bubble: 'oo°',
  koi: ':;t%%S8',
  kohaku: ':;t%SS8',
  sumi: ':;t%SX',
  ogon: ':;t%S8@',
  fin: '.::;',
  pad: ':;tt%S',
  ripple: '.:~~',
  whale: ':;tt%SSX8',
  flipper: '.:;t%',
  snow: '.·:',
  pine: ':;tt%%S',
  pineMid: ':;t%%S',
  pineFar: '.:;t%',
  frost: '.:;oo',
  drift: '.:;;~',
  trunk: ':;|',
  grass: ':;tt|%',
  grassFar: '.:;t|',
  firefly: '+**'
}

/** How many cells in a hundred take an accent colour for their character. */
const ACCENT_SHARE = 0.035

/** Parts the light passes through, which cast no shadow: a koi's fins. */
const SHEER = new Set<SeaPaint>(['fin'])

// —— Shapes ———————————————————————————————————————————————————————————————

/** A tapered segment from a (radius ar) to b (radius br), in cells. */
interface Cone {
  kind: 'cone'
  ax: number
  ay: number
  ar: number
  bx: number
  by: number
  br: number
  paint: SeaPaint
  /** The shade at `t` along it (0 at a, 1 at b) and `across` it (0 in the middle, 1 at the edge); unset is 1 − across. */
  shade?: (t: number, across: number) => number
  /** Its own paint and shade at `t` along it and `side` across it (−1 at its left edge to 1 at its right); wins over `shade`. */
  pattern?: (t: number, side: number) => Own
  layer?: number
}

/** A part's own paint and shade at a point; `hole` leaves the point out, as a notch in a leaf. */
interface Own {
  paint: SeaPaint
  tone: number
  hole?: boolean
  /** Its character, in place of one from its paint's ramp: a blade of grass leaning right is a /. */
  glyph?: string
}

/** An oval about (x, y) with radii rx (along `angle`) and ry. */
interface Oval {
  kind: 'oval'
  x: number
  y: number
  rx: number
  ry: number
  angle: number
  paint: SeaPaint
  /** Its own paint and shade at (u, v), each −1 to 1 across it; unset is its paint, shaded 1 − distance from the middle. */
  pattern?: (u: number, v: number) => Own
  layer?: number
}

/**
 * A ring about (x, y), `width` cells across: radius r along `angle`, and r ×
 * `squash` across it, so a ring seen at a slant is an ellipse, thinner at
 * its near and far sides.
 */
interface Ring {
  kind: 'ring'
  x: number
  y: number
  r: number
  width: number
  squash: number
  angle: number
  paint: SeaPaint
  /** Its shade along its middle; less toward its edges. */
  tone: number
  /** Its shade at `a` round it (radians from `angle`), for a ring with a near side and a far one; wins over `tone`. */
  shade?: (a: number) => number
  layer?: number
}

/**
 * A creature's parts. Where two parts both cover a cell, the one on the
 * higher `layer` shows (unset is 0); on the same layer, the one the cell
 * lies deeper in.
 */
type Shape = Cone | Oval | Ring

interface Hit {
  /** How far inside, in cells; negative outside. */
  depth: number
  paint: SeaPaint
  tone: number
  layer: number
  glyph?: string
}

/** How far outside a part a cell can lie and still be drawn, faintly: where its cover is LEAST_COVER. */
const EDGE = 0.5 - 0.22

function hitCone(c: Cone, px: number, py: number): Hit {
  const dx = c.bx - c.ax
  const dy = c.by - c.ay
  const len2 = dx * dx + dy * dy
  const t = len2 > 0 ? clamp(((px - c.ax) * dx + (py - c.ay) * dy) / len2, 0, 1) : 0
  const r = c.ar + (c.br - c.ar) * t
  const qx = c.ax + dx * t - px
  const qy = c.ay + dy * t - py
  const dist = Math.sqrt(qx * qx + qy * qy)
  const across = r > 0 ? clamp(dist / r, 0, 1) : 1
  const depth = r - dist
  const layer = c.layer ?? 0
  if (c.pattern && depth >= -1) {
    // Which side of the line from a to b the point is on.
    const side = dx * (py - c.ay) - dy * (px - c.ax) < 0 ? -across : across
    const own = c.pattern(t, side)
    return { depth: own.hole ? -2 : depth, paint: own.paint, tone: own.tone, layer, glyph: own.glyph }
  }
  return { depth, paint: c.paint, tone: c.shade ? c.shade(t, across) : 1 - across, layer }
}

function hitOval(o: Oval, px: number, py: number): Hit {
  const cos = Math.cos(o.angle)
  const sin = Math.sin(o.angle)
  const x = px - o.x
  const y = py - o.y
  const u = (x * cos + y * sin) / o.rx
  const v = (-x * sin + y * cos) / o.ry
  const k = Math.sqrt(u * u + v * v)
  const depth = (1 - k) * Math.min(o.rx, o.ry)
  const layer = o.layer ?? 0
  if (depth < -1 || !o.pattern) return { depth, paint: o.paint, tone: clamp(1 - k, 0, 1), layer }
  const own = o.pattern(u, v)
  return { depth: own.hole ? -2 : depth, paint: own.paint, tone: own.tone, layer, glyph: own.glyph }
}

function hitRing(g: Ring, px: number, py: number): Hit {
  const cos = Math.cos(g.angle)
  const sin = Math.sin(g.angle)
  const x = px - g.x
  const y = py - g.y
  const u = x * cos + y * sin
  const v = (-x * sin + y * cos) / g.squash
  const off = Math.abs(Math.sqrt(u * u + v * v) - g.r)
  const half = g.width / 2
  const tone = g.shade ? g.shade(Math.atan2(v, u)) : g.tone
  return { depth: half - off, paint: g.paint, tone: clamp(tone * (1 - (off / half) * 0.5), 0, 1), layer: g.layer ?? 0 }
}

const hitOf = (s: Shape, px: number, py: number): Hit => (s.kind === 'cone' ? hitCone(s, px, py) : s.kind === 'oval' ? hitOval(s, px, py) : hitRing(s, px, py))

/** Whether `hit` shows over `best` in a cell both reach: the higher layer if it covers the cell at all, else the deeper. */
function over(hit: Hit, best: Hit): boolean {
  const a = hit.depth >= -EDGE ? hit.layer : -Infinity
  const b = best.depth >= -EDGE ? best.layer : -Infinity
  return a !== b ? a > b : hit.depth > best.depth
}

function boundsOf(shapes: Shape[]): { x0: number; y0: number; x1: number; y1: number } {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const s of shapes) {
    if (s.kind === 'cone') {
      x0 = Math.min(x0, s.ax - s.ar, s.bx - s.br)
      y0 = Math.min(y0, s.ay - s.ar, s.by - s.br)
      x1 = Math.max(x1, s.ax + s.ar, s.bx + s.br)
      y1 = Math.max(y1, s.ay + s.ar, s.by + s.br)
    } else {
      const r = s.kind === 'oval' ? Math.max(s.rx, s.ry) : s.r + s.width / 2
      x0 = Math.min(x0, s.x - r)
      y0 = Math.min(y0, s.y - r)
      x1 = Math.max(x1, s.x + r)
      y1 = Math.max(y1, s.y + r)
    }
  }
  return { x0, y0, x1, y1 }
}

// —— Movement ——————————————————————————————————————————————————————————————

interface World {
  cols: number
  rows: number
  rand: () => number
}

/** Somewhere to swim to: anywhere on the screen or a little past its edges, so creatures leave and come back. */
function targetIn(world: World, past = 0.14): { x: number; y: number } {
  return {
    x: (-past + world.rand() * (1 + past * 2)) * world.cols,
    y: (-past + world.rand() * (1 + past * 2)) * world.rows
  }
}

/** A creature's head: it turns toward where it's going, no faster than it can, with a little sway. */
class Swimmer {
  target: { x: number; y: number }
  constructor(
    public x: number,
    public y: number,
    public heading: number,
    public speed: number,
    /** Radians a second. */
    public turn: number,
    public sway: number,
    public phase: number,
    world: World
  ) {
    this.target = targetIn(world)
  }

  move(dt: number, time: number, world: World): void {
    const dx = this.target.x - this.x
    const dy = this.target.y - this.y
    // Close enough: on to somewhere else. Within its turning circle it would only circle the spot.
    const reach = Math.max(3, (this.speed / Math.max(0.05, this.turn)) * 1.2)
    if (dx * dx + dy * dy < reach * reach) this.target = targetIn(world)
    const want = Math.atan2(this.target.y - this.y, this.target.x - this.x)
    const most = this.turn * dt
    this.heading += clamp(turnTo(this.heading, want), -most, most) + Math.sin(time * 0.7 + this.phase) * this.sway * dt
    this.x += Math.cos(this.heading) * this.speed * dt
    this.y += Math.sin(this.heading) * this.speed * dt
  }
}

interface Creature {
  /** Its seed: its cells' characters and accents come from it. */
  seed: number
  /** Whether its cells cast a shadow. */
  shadow: boolean
  move(dt: number, time: number, world: World): void
  shapes(time: number): Shape[]
  head(): { x: number; y: number }
}

// —— Creatures —————————————————————————————————————————————————————————————

/** Points along the path a long creature's head took, this far apart, in cells. */
const TRAIL_STEP = 0.5

/**
 * The path a long creature's head took, kept as far back as its body
 * reaches, so the body can lie along it and bend where it turned.
 */
class Trail {
  private points: { x: number; y: number }[] = []
  constructor(
    x: number,
    y: number,
    heading: number,
    private length: number
  ) {
    // A straight body behind it to start, a little longer than it is.
    const n = Math.ceil(length / TRAIL_STEP) + 4
    for (let i = 0; i <= n; i++) this.points.push({ x: x - Math.cos(heading) * i * TRAIL_STEP, y: y - Math.sin(heading) * i * TRAIL_STEP })
  }

  /** The head is now at (x, y). */
  follow(x: number, y: number): void {
    const t = this.points
    t[0] = { x, y }
    // A fixed point every TRAIL_STEP of the way, behind the head.
    for (;;) {
      const dx = t[0].x - t[1].x
      const dy = t[0].y - t[1].y
      const d = Math.sqrt(dx * dx + dy * dy)
      if (d < TRAIL_STEP) break
      t.splice(1, 0, { x: t[1].x + (dx / d) * TRAIL_STEP, y: t[1].y + (dy / d) * TRAIL_STEP })
    }
    const keep = Math.ceil(this.length / TRAIL_STEP) + 4
    if (t.length > keep) t.length = keep
  }

  /** The point `a` cells back along the trail from the head, and the way the body runs there (toward the head). */
  along(a: number): { x: number; y: number; dx: number; dy: number } {
    const t = this.points
    const first = Math.hypot(t[0].x - t[1].x, t[0].y - t[1].y)
    let i: number
    let f: number
    if (a <= first && first > 0) {
      i = 0
      f = a / first
    } else {
      // Past the end of the trail, on along its last piece.
      const k = (a - first) / TRAIL_STEP
      i = Math.min(t.length - 2, 1 + Math.floor(k))
      f = k - (i - 1)
    }
    const p = t[i]
    const q = t[i + 1]
    const dx = p.x - q.x
    const dy = p.y - q.y
    const d = Math.hypot(dx, dy) || 1
    return { x: p.x + (q.x - p.x) * f, y: p.y + (q.y - p.y) * f, dx: dx / d, dy: dy / d }
  }
}

/** A point down a long body's middle, the way the body runs there, and its half-width. */
interface Vertebra {
  x: number
  y: number
  dx: number
  dy: number
  r: number
}

/**
 * A long body's middle, from the head (0) to the tail (n), lying along its
 * trail, with a swimming wave that grows toward the tail: `sway` of its
 * length at the tail, `waves` of them along it. `width` is its half-width
 * at a share of the way along it, in cells.
 */
function spineOf(trail: Trail, length: number, n: number, wave: number, sway: number, waves: number, width: (s: number) => number): Vertebra[] {
  const spine: Vertebra[] = []
  for (let i = 0; i <= n; i++) {
    const s = i / n
    const p = trail.along(s * length)
    const off = sway * length * Math.pow(s, 1.7) * Math.sin(s * Math.PI * waves - wave)
    spine.push({ x: p.x - p.dy * off, y: p.y + p.dx * off, dx: p.dx, dy: p.dy, r: width(s) })
  }
  return spine
}

/**
 * A shark seen from above: a long body that follows the path its head took
 * (so it bends where it turned), a wave running down to its tail, swept-back
 * fins at its shoulders and hips, and a narrow forked tail.
 */
class Shark implements Creature {
  shadow = true
  private trail: Trail
  private swim: Swimmer
  constructor(
    public seed: number,
    readonly length: number,
    x: number,
    y: number,
    heading: number,
    speed: number,
    world: World
  ) {
    this.swim = new Swimmer(x, y, heading, speed, 0.32, 0.18, seed % 7, world)
    this.trail = new Trail(x, y, heading, length)
  }

  head(): { x: number; y: number } {
    return { x: this.swim.x, y: this.swim.y }
  }

  move(dt: number, time: number, world: World): void {
    this.swim.move(dt, time, world)
    this.trail.follow(this.swim.x, this.swim.y)
  }

  shapes(time: number): Shape[] {
    const L = this.length
    const N = 16
    const wave = time * (2.4 + this.swim.speed * 0.6) + this.seed
    const spine = spineOf(this.trail, L, N, wave, 0.05, 2.4, (s) => 0.085 * L * bodyWidth(s) + 0.3)
    const shapes: Shape[] = []
    for (let i = 0; i < N; i++) {
      const a = spine[i]
      const b = spine[i + 1]
      const s0 = i / N
      shapes.push({
        kind: 'cone',
        ax: a.x,
        ay: a.y,
        ar: a.r,
        bx: b.x,
        by: b.y,
        br: b.r,
        paint: 'shark',
        // Darkest down the back, darker still along the dorsal fin's base.
        shade: (t, across) => {
          const s = s0 + t / N
          const ridge = s > 0.34 && s < 0.5 && across < 0.35 ? 0.25 : 0
          return clamp(1 - across * 0.85 + ridge - s * 0.15, 0, 1)
        }
      })
    }
    // Fins: from a point on the body, swept back toward the tail, on both sides.
    const fin = (s: number, sweep: number, reach: number, root: number, flap: number): void => {
      const p = spine[Math.round(s * N)]
      const back = Math.atan2(-p.dy, -p.dx)
      for (const side of [-1, 1]) {
        const angle = back + side * (Math.PI / 2 - sweep + flap)
        shapes.push({
          kind: 'cone',
          ax: p.x,
          ay: p.y,
          ar: root,
          bx: p.x + Math.cos(angle) * reach,
          by: p.y + Math.sin(angle) * reach,
          br: 0.35,
          paint: 'shark',
          shade: (t) => 0.55 - t * 0.35
        })
      }
    }
    const beat = Math.sin(time * 1.3 + this.seed) * 0.08
    fin(0.31, 0.62, 0.26 * L, 0.055 * L, beat)
    fin(0.62, 0.7, 0.085 * L, 0.025 * L, -beat)
    // The tail: two narrow lobes, the upper one longer.
    const tip = spine[N]
    const back = Math.atan2(-tip.dy, -tip.dx)
    for (const [side, reach] of [
      [-1, 0.13 * L],
      [1, 0.09 * L]
    ]) {
      const angle = back + side * 0.42
      shapes.push({
        kind: 'cone',
        ax: tip.x,
        ay: tip.y,
        ar: 0.035 * L,
        bx: tip.x + Math.cos(angle) * reach,
        by: tip.y + Math.sin(angle) * reach,
        br: 0.3,
        paint: 'shark',
        shade: (t) => 0.6 - t * 0.4
      })
    }
    return shapes
  }
}

/** A shark's half-width along its body (0 at the nose, 1 at the tail), as a share of its widest. */
function bodyWidth(s: number): number {
  if (s < 0.27) return Math.pow(Math.sin((s / 0.27) * (Math.PI / 2)), 0.75)
  if (s < 0.88) return 1 - 0.82 * Math.pow((s - 0.27) / 0.61, 1.15)
  return 0.18 - (s - 0.88) * 0.6
}

/** Where a turtle's shell plates meet, in the shell's own coordinates (−1 to 1 along and across). */
const PLATES = [
  [0.52, 0],
  [0.02, 0],
  [-0.48, 0],
  [0.36, 0.56],
  [0.36, -0.56],
  [-0.08, 0.64],
  [-0.08, -0.64],
  [-0.5, 0.5],
  [-0.5, -0.5]
] as const

/** A turtle's shell: plates, with darker seams where they meet and a ring of small plates round the rim. */
function shellPattern(u: number, v: number): { paint: SeaPaint; tone: number } {
  const k = Math.sqrt(u * u + v * v)
  if (k > 0.84) return { paint: 'seam', tone: 0.45 }
  let d1 = Infinity
  let d2 = Infinity
  for (const [pu, pv] of PLATES) {
    const d = Math.hypot(u - pu, v - pv)
    if (d < d1) {
      d2 = d1
      d1 = d
    } else if (d < d2) d2 = d
  }
  if (d2 - d1 < 0.13) return { paint: 'seam', tone: 0.85 }
  return { paint: 'shell', tone: clamp(0.25 + 0.6 * (1 - d1 / 0.55), 0, 1) }
}

/** A sea turtle from above: a plated shell, a head, long front flippers that sweep slowly, small back ones. */
class Turtle implements Creature {
  shadow = true
  private swim: Swimmer
  constructor(
    public seed: number,
    private length: number,
    x: number,
    y: number,
    heading: number,
    speed: number,
    world: World
  ) {
    this.swim = new Swimmer(x, y, heading, speed, 0.22, 0.12, seed % 5, world)
  }

  head(): { x: number; y: number } {
    return { x: this.swim.x, y: this.swim.y }
  }

  move(dt: number, time: number, world: World): void {
    this.swim.move(dt, time, world)
  }

  shapes(time: number): Shape[] {
    const L = this.length
    const { x, y, heading } = this.swim
    const cos = Math.cos(heading)
    const sin = Math.sin(heading)
    /** A point `a` ahead and `b` to the side, in shell lengths, to cells. */
    const at = (a: number, b: number): [number, number] => [x + (a * cos - b * sin) * L, y + (a * sin + b * cos) * L]
    const stroke = time * 1.5 + this.seed
    const shapes: Shape[] = [{ kind: 'oval', x, y, rx: 0.5 * L, ry: 0.4 * L, angle: heading, paint: 'shell', pattern: shellPattern }]
    const limb = (root: [number, number], angle: number, reach: number, r0: number, r1: number): Cone => {
      const world = heading + angle
      return {
        kind: 'cone',
        ax: root[0],
        ay: root[1],
        ar: r0,
        bx: root[0] + Math.cos(world) * reach,
        by: root[1] + Math.sin(world) * reach,
        br: r1,
        paint: 'skin',
        shade: (t, across) => clamp(0.75 - across * 0.4 - t * 0.2, 0, 1)
      }
    }
    for (const side of [-1, 1]) {
      shapes.push(limb(at(0.2, side * 0.3), side * ((112 + 28 * Math.sin(stroke)) * Math.PI) / 180, 0.6 * L, 0.11 * L, 0.03 * L + 0.3))
      shapes.push(limb(at(-0.36, side * 0.24), side * ((150 + 14 * Math.sin(stroke + Math.PI)) * Math.PI) / 180, 0.26 * L, 0.08 * L, 0.3))
    }
    const neck = at(0.42, 0)
    const nose = at(0.58, 0)
    shapes.push({ kind: 'cone', ax: neck[0], ay: neck[1], ar: 0.11 * L, bx: nose[0], by: nose[1], br: 0.13 * L, paint: 'skin', shade: (_t, across) => 0.85 - across * 0.5 })
    const tail = at(-0.5, 0)
    const end = at(-0.62, 0)
    shapes.push({ kind: 'cone', ax: tail[0], ay: tail[1], ar: 0.06 * L, bx: end[0], by: end[1], br: 0.25, paint: 'skin' })
    return shapes
  }
}

/** A school of small fish following one leader, each in its place, tails flicking. */
class School implements Creature {
  shadow = true
  private swim: Swimmer
  private fish: { dx: number; dy: number; size: number; phase: number }[] = []
  constructor(
    public seed: number,
    private paint: SeaPaint,
    x: number,
    y: number,
    heading: number,
    speed: number,
    world: World
  ) {
    this.swim = new Swimmer(x, y, heading, speed, 0.7, 0.4, seed % 3, world)
    const r = seeded(seed)
    const count = 4 + Math.floor(r() * 4)
    for (let i = 0; i < count; i++) {
      // Behind and beside the leader, in a loose wedge, each with room round it.
      const back = i === 0 ? 0 : 4 + r() * 13
      this.fish.push({ dx: -back, dy: (r() - 0.5) * (5 + back * 1.3), size: 5 + r() * 3, phase: r() * Math.PI * 2 })
    }
  }

  head(): { x: number; y: number } {
    return { x: this.swim.x, y: this.swim.y }
  }

  move(dt: number, time: number, world: World): void {
    this.swim.move(dt, time, world)
  }

  shapes(time: number): Shape[] {
    const { x, y, heading } = this.swim
    const cos = Math.cos(heading)
    const sin = Math.sin(heading)
    const shapes: Shape[] = []
    for (const f of this.fish) {
      const drift = Math.sin(time * 0.9 + f.phase) * 0.8
      const px = x + f.dx * cos - (f.dy + drift) * sin
      const py = y + f.dx * sin + (f.dy + drift) * cos
      const h = heading + Math.sin(time * 7 + f.phase) * 0.12
      shapes.push({ kind: 'oval', x: px, y: py, rx: f.size * 0.45, ry: Math.max(0.9, f.size * 0.25), angle: h, paint: this.paint })
      // A forked tail, wide enough to read at a few cells.
      const rx = px - Math.cos(h) * f.size * 0.4
      const ry = py - Math.sin(h) * f.size * 0.4
      const flick = Math.sin(time * 9 + f.phase) * 0.25
      for (const side of [-1, 1]) {
        const a = h + Math.PI + side * 0.6 + flick
        shapes.push({ kind: 'cone', ax: rx, ay: ry, ar: f.size * 0.14, bx: rx + Math.cos(a) * f.size * 0.48, by: ry + Math.sin(a) * f.size * 0.48, br: 0.45, paint: this.paint, shade: () => 0.3 })
      }
    }
    return shapes
  }
}

/** A jellyfish drifting up: a bell that pulses and tentacles that wave behind it. It comes back in from the bottom. */
class Jelly implements Creature {
  shadow = false
  private x: number
  private y: number
  private heading: number
  constructor(
    public seed: number,
    private radius: number,
    x: number,
    y: number,
    private speed: number,
    world: World
  ) {
    this.x = x
    this.y = y
    this.heading = -Math.PI / 2 + (world.rand() - 0.5) * 0.9
  }

  head(): { x: number; y: number } {
    return { x: this.x, y: this.y }
  }

  move(dt: number, time: number, world: World): void {
    // It moves on each pulse, drifting between them.
    const push = 0.55 + 0.45 * Math.max(0, Math.sin(time * 1.8 + this.seed))
    this.heading += Math.sin(time * 0.31 + this.seed) * 0.05 * dt
    this.x += Math.cos(this.heading) * this.speed * push * dt
    this.y += Math.sin(this.heading) * this.speed * push * dt
    const R = this.radius
    if (this.y < -R * 6 || this.x < -R * 6 || this.x > world.cols + R * 6) {
      this.x = world.rand() * world.cols
      this.y = world.rows + R * 3
      this.heading = -Math.PI / 2 + (world.rand() - 0.5) * 0.9
    }
  }

  shapes(time: number): Shape[] {
    const R = this.radius
    const pulse = Math.sin(time * 1.8 + this.seed)
    const fx = Math.cos(this.heading)
    const fy = Math.sin(this.heading)
    const shapes: Shape[] = [
      {
        kind: 'oval',
        x: this.x,
        y: this.y,
        rx: R * (0.82 - 0.08 * pulse),
        ry: R * (1 + 0.1 * pulse),
        angle: this.heading,
        paint: 'jelly',
        // Lighter at the rim, as a bell is where it's thinnest.
        pattern: (u, v) => ({ paint: 'jelly', tone: clamp(0.9 - Math.hypot(u, v) * 0.7, 0, 1) })
      }
    ]
    for (let k = 0; k < 4; k++) {
      // Far enough apart to read as four, a cell or two between them.
      const across = (k / 3 - 0.5) * 1.55 * R
      let px = this.x - fx * R * 0.5 - fy * across
      let py = this.y - fy * R * 0.5 + fx * across
      for (let j = 1; j <= 3; j++) {
        const sway = Math.sin(time * 2.2 + j * 1.1 + k * 0.9 + this.seed) * 0.35 * R
        const qx = this.x - fx * (R * 0.5 + j * 0.8 * R) - fy * (across + sway)
        const qy = this.y - fy * (R * 0.5 + j * 0.8 * R) + fx * (across + sway)
        shapes.push({ kind: 'cone', ax: px, ay: py, ar: 0.36, bx: qx, by: qy, br: 0.24, paint: 'jelly', shade: () => 0.2 })
        px = qx
        py = qy
      }
    }
    return shapes
  }
}

/** A flower floating on the water, turning slowly as it drifts. */
class Flower implements Creature {
  shadow = true
  private x: number
  private y: number
  private vx: number
  private vy: number
  constructor(
    public seed: number,
    private radius: number,
    private petals: SeaPaint,
    x: number,
    y: number,
    world: World
  ) {
    this.x = x
    this.y = y
    const a = world.rand() * Math.PI * 2
    const speed = 0.25 + world.rand() * 0.25
    this.vx = Math.cos(a) * speed
    this.vy = Math.sin(a) * speed
  }

  head(): { x: number; y: number } {
    return { x: this.x, y: this.y }
  }

  move(dt: number, _time: number, world: World): void {
    this.x += this.vx * dt
    this.y += this.vy * dt
    // Off one side, it floats back in on the other.
    const m = this.radius * 2
    if (this.x < -m) this.x = world.cols + m
    if (this.x > world.cols + m) this.x = -m
    if (this.y < -m) this.y = world.rows + m
    if (this.y > world.rows + m) this.y = -m
  }

  shapes(time: number): Shape[] {
    const r = this.radius
    const turn = time * 0.15 + this.seed
    const shapes: Shape[] = []
    for (let k = 0; k < 5; k++) {
      const a = turn + (k * Math.PI * 2) / 5
      shapes.push({
        kind: 'oval',
        x: this.x + Math.cos(a) * r * 0.55,
        y: this.y + Math.sin(a) * r * 0.55,
        rx: r * 0.55,
        ry: r * 0.36,
        angle: a,
        paint: this.petals,
        // Deeper toward the middle of the flower.
        pattern: (u) => ({ paint: this.petals, tone: clamp(0.65 - u * 0.4, 0, 1) })
      })
    }
    shapes.push({ kind: 'oval', x: this.x, y: this.y, rx: r * 0.3, ry: r * 0.3, angle: 0, paint: 'pistil' })
    return shapes
  }
}

/** Turns a head toward (x, y), no faster than it can, and moves it on: a creature keeping to a place that moves, like a calf by its mother. */
function steer(swim: Swimmer, x: number, y: number, dt: number): void {
  const most = swim.turn * dt
  swim.heading += clamp(turnTo(swim.heading, Math.atan2(y - swim.y, x - swim.x)), -most, most)
  swim.x += Math.cos(swim.heading) * swim.speed * dt
  swim.y += Math.sin(swim.heading) * swim.speed * dt
}

/** A fin: a cone from a point on a body's spine, `angle` round from the way back along it. */
function finAt(p: Vertebra, angle: number, reach: number, root: number, tip: number, paint: SeaPaint, shade: (t: number) => number): Cone {
  const a = Math.atan2(-p.dy, -p.dx) + angle
  return { kind: 'cone', ax: p.x, ay: p.y, ar: root, bx: p.x + Math.cos(a) * reach, by: p.y + Math.sin(a) * reach, br: tip, paint, shade }
}

/** A pair of fins or limbs, `angle` either side of the way back. */
function pairOf(p: Vertebra, angle: number, reach: number, root: number, tip: number, paint: SeaPaint, shade: (t: number) => number): Cone[] {
  return [finAt(p, -angle, reach, root, tip, paint, shade), finAt(p, angle, reach, root, tip, paint, shade)]
}

/** A long body as cones down its spine, each part coloured by `skin` at its share of the way along and across. */
function bodyOf(spine: Vertebra[], paint: SeaPaint, skin: (s: number, side: number) => Own): Cone[] {
  const n = spine.length - 1
  const cones: Cone[] = []
  for (let i = 0; i < n; i++) {
    const a = spine[i]
    const b = spine[i + 1]
    const s0 = i / n
    cones.push({ kind: 'cone', ax: a.x, ay: a.y, ar: a.r, bx: b.x, by: b.y, br: b.r, paint, pattern: (t, side) => skin(s0 + t / n, side) })
  }
  return cones
}

// —— Pond ——————————————————————————————————————————————————————————————————

/** A koi's half-width along its body (0 at the nose, 1 where its tail fin starts), as a share of its widest. */
function koiWidth(s: number): number {
  if (s < 0.25) return 0.62 + 0.38 * Math.sin((s / 0.25) * (Math.PI / 2))
  return 1 - 0.78 * Math.pow((s - 0.25) / 0.75, 1.3)
}

type KoiKind = 'kohaku' | 'sanke' | 'showa' | 'ogon' | 'tancho'

/** A patch of colour on a koi's back: about `s` along it and `side` across it, `rs` long and `rw` wide. */
interface Patch {
  s: number
  side: number
  rs: number
  rw: number
  paint: SeaPaint
}

/**
 * A koi's markings, by its variety: red on white (kohaku); red and black on
 * white (sanke); red and white on black (showa); all gold (ogon); or white
 * with one red spot on its head (tancho).
 */
function koiMarkings(kind: KoiKind, r: () => number): { base: SeaPaint; patches: Patch[] } {
  const patches: Patch[] = []
  const add = (n: number, paint: SeaPaint, size: number, spread: number): void => {
    for (let i = 0; i < n; i++)
      patches.push({ s: 0.06 + r() * 0.64, side: (r() - 0.5) * spread, rs: size * (0.6 + r() * 0.8), rw: size * 5 * (0.7 + r() * 0.6), paint })
  }
  switch (kind) {
    case 'kohaku':
      add(2 + Math.floor(r() * 3), 'kohaku', 0.11, 0.7)
      return { base: 'koi', patches }
    case 'sanke':
      add(2 + Math.floor(r() * 2), 'kohaku', 0.1, 0.7)
      add(3 + Math.floor(r() * 3), 'sumi', 0.035, 1.3)
      return { base: 'koi', patches }
    case 'showa':
      add(2, 'kohaku', 0.11, 0.6)
      add(2 + Math.floor(r() * 2), 'koi', 0.06, 1.2)
      return { base: 'sumi', patches }
    case 'tancho':
      patches.push({ s: 0.09, side: 0, rs: 0.065, rw: 0.5, paint: 'kohaku' })
      return { base: 'koi', patches }
    default:
      return { base: 'ogon', patches }
  }
}

/**
 * A koi from above: a stout body that follows the path its head took, a
 * blunt head, round fins it paddles with and a long tail fin that trails
 * and waves, marked by its variety.
 */
class Koi implements Creature {
  shadow = true
  private trail: Trail
  private swim: Swimmer
  private base: SeaPaint
  private patches: Patch[]
  constructor(
    public seed: number,
    readonly length: number,
    kind: KoiKind,
    x: number,
    y: number,
    heading: number,
    speed: number,
    world: World
  ) {
    this.swim = new Swimmer(x, y, heading, speed, 0.5, 0.3, seed % 5, world)
    this.trail = new Trail(x, y, heading, length)
    const marks = koiMarkings(kind, seeded(seed))
    this.base = marks.base
    this.patches = marks.patches
  }

  head(): { x: number; y: number } {
    return { x: this.swim.x, y: this.swim.y }
  }

  move(dt: number, time: number, world: World): void {
    this.swim.move(dt, time, world)
    this.trail.follow(this.swim.x, this.swim.y)
  }

  /** Its colour at `s` along it and `side` across it: its markings, richest down its back and along its dorsal fin. */
  private skin(s: number, side: number): Own {
    let paint = this.base
    for (const p of this.patches) {
      // A ragged edge, as markings have.
      const ragged = 0.25 * Math.sin(s * 31 + p.s * 17) * Math.sin(side * 5 + p.side * 11)
      const ds = (s - p.s) / p.rs
      const dw = (side - p.side) / p.rw
      if (ds * ds + dw * dw < 1 + ragged) paint = p.paint
    }
    const ridge = s > 0.3 && s < 0.66 && Math.abs(side) < 0.16 ? 0.15 : 0
    return { paint, tone: clamp(0.92 - Math.abs(side) * 0.75 - s * 0.12 + ridge, 0, 1) }
  }

  shapes(time: number): Shape[] {
    const L = this.length
    const wave = time * (2 + this.swim.speed * 0.5) + this.seed
    const spine = spineOf(this.trail, L, 12, wave, 0.07, 2, (s) => 0.13 * L * koiWidth(s) + 0.3)
    const paddle = Math.sin(time * 2.1 + this.seed) * 0.28
    const fin = (t: number): number => 0.35 - t * 0.2
    const shapes: Shape[] = [
      // Pectoral fins, round at their ends, paddling; small pelvic fins further back.
      ...pairOf(spine[3], 1.0 + paddle, 0.16 * L, 0.03 * L, 0.055 * L, 'fin', fin),
      ...pairOf(spine[6], 0.75 - paddle * 0.5, 0.07 * L, 0.02 * L, 0.03 * L + 0.2, 'fin', fin),
      ...bodyOf(spine, this.base, (s, side) => this.skin(s, side))
    ]
    // The tail fin: two long lobes that open toward their ends, swinging after the body's wave.
    const swing = Math.sin(wave - 1.6) * 0.3
    for (const side of [-1, 1]) shapes.push(finAt(spine[12], side * 0.34 + swing, 0.24 * L, 0.035 * L, 0.075 * L, 'fin', fin))
    return shapes
  }
}

/** A lily pad's veins and notch, in its own coordinates. */
function padPattern(u: number, v: number): Own {
  const k = Math.sqrt(u * u + v * v)
  const a = Math.atan2(v, u)
  // The notch: a narrow wedge from near the middle out through the rim.
  if (Math.abs(a) < 0.22 && k > 0.1) return { paint: 'pad', tone: 0, hole: true }
  if (k > 0.2 && Math.abs(Math.sin(a * 4.5)) < 0.16) return { paint: 'pad', tone: 0.18 }
  return { paint: 'pad', tone: clamp(0.85 - k * 0.6, 0, 1) }
}

/** A few lily pads drifting slowly together, each turning a little, some with a lotus open on it. */
class LilyPads implements Creature {
  shadow = true
  private x: number
  private y: number
  private vx: number
  private vy: number
  private pads: { dx: number; dy: number; r: number; turn: number; spin: number; flower: SeaPaint | null }[] = []
  constructor(
    public seed: number,
    x: number,
    y: number
  ) {
    const r = seeded(seed)
    this.x = x
    this.y = y
    const a = r() * Math.PI * 2
    const speed = 0.06 + r() * 0.08
    this.vx = Math.cos(a) * speed
    this.vy = Math.sin(a) * speed
    const count = 2 + Math.floor(r() * 3)
    let last = { dx: 0, dy: 0, r: 0 }
    for (let i = 0; i < count; i++) {
      const radius = 2.8 + r() * 2.6
      // Each beside the one before, just touching it.
      const dir = r() * Math.PI * 2
      const gap = i === 0 ? 0 : last.r + radius * 0.92
      const pad = {
        dx: last.dx + Math.cos(dir) * gap,
        dy: last.dy + Math.sin(dir) * gap * 0.8,
        r: radius,
        turn: r() * Math.PI * 2,
        spin: (r() - 0.5) * 0.05,
        flower: r() < 0.35 ? ((r() < 0.5 ? 'bloom' : 'petal') as SeaPaint) : null
      }
      this.pads.push(pad)
      last = pad
    }
  }

  head(): { x: number; y: number } {
    return { x: this.x, y: this.y }
  }

  move(dt: number, _time: number, world: World): void {
    this.x += this.vx * dt
    this.y += this.vy * dt
    // Off one side, it floats back in on the other.
    const m = 16
    if (this.x < -m) this.x = world.cols + m
    if (this.x > world.cols + m) this.x = -m
    if (this.y < -m) this.y = world.rows + m
    if (this.y > world.rows + m) this.y = -m
  }

  shapes(time: number): Shape[] {
    const shapes: Shape[] = []
    for (const p of this.pads) {
      const x = this.x + p.dx
      const y = this.y + p.dy
      const turn = p.turn + p.spin * time
      shapes.push({ kind: 'oval', x, y, rx: p.r, ry: p.r, angle: turn, paint: 'pad', pattern: padPattern })
      if (!p.flower) continue
      // A lotus: six petals about a golden middle, over the pad.
      const petals = p.flower
      for (let k = 0; k < 6; k++) {
        const a = turn + (k * Math.PI * 2) / 6
        shapes.push({
          kind: 'oval',
          x: x + Math.cos(a) * p.r * 0.3,
          y: y + Math.sin(a) * p.r * 0.3,
          rx: p.r * 0.34,
          ry: p.r * 0.2,
          angle: a,
          paint: petals,
          layer: 1,
          pattern: (u) => ({ paint: petals, tone: clamp(0.6 - u * 0.4, 0, 1) })
        })
      }
      shapes.push({ kind: 'oval', x, y, rx: p.r * 0.17, ry: p.r * 0.17, angle: 0, paint: 'pistil', layer: 2 })
    }
    return shapes
  }
}

/** How long a ripple spreads before it is gone, in seconds. */
const RIPPLE_LIFE = 5.5

/** Rings spreading on the water now and then, where something touched it: two from each touch, the second a little behind. */
class Ripples implements Creature {
  shadow = false
  private touches: { x: number; y: number; at: number }[] = []
  private next: number
  constructor(
    public seed: number,
    world: World
  ) {
    this.next = 1 + world.rand() * 3
  }

  head(): { x: number; y: number } {
    return this.touches[this.touches.length - 1] ?? { x: 0, y: 0 }
  }

  move(_dt: number, time: number, world: World): void {
    if (time >= this.next) {
      this.touches.push({ x: (0.1 + world.rand() * 0.8) * world.cols, y: (0.1 + world.rand() * 0.8) * world.rows, at: time })
      this.next = time + 5 + world.rand() * 7
    }
    this.touches = this.touches.filter((t) => time - t.at < RIPPLE_LIFE + 1)
  }

  shapes(time: number): Shape[] {
    const shapes: Shape[] = []
    for (const touch of this.touches) {
      for (const k of [0, 1]) {
        const age = time - touch.at - k * 0.8
        if (age <= 0 || age > RIPPLE_LIFE) continue
        // It eases in rather than popping up, and thins as it spreads until it's gone.
        const width = (0.95 * Math.pow(1 - age / RIPPLE_LIFE, 0.8) + 0.05) * Math.min(1, age / 0.6)
        shapes.push({ kind: 'ring', x: touch.x, y: touch.y, r: 0.8 + age * 1.7, width, squash: 1, angle: 0, paint: 'ripple', tone: 0.5 })
      }
    }
    return shapes
  }
}

// —— Fathom ————————————————————————————————————————————————————————————————

/** A whale's half-width along its body (0 at its snout, 1 where its flukes start), as a share of its widest. */
function whaleWidth(s: number): number {
  if (s < 0.2) return 0.5 + 0.5 * Math.sin((s / 0.2) * (Math.PI / 2))
  if (s < 0.84) return 1 - 0.8 * Math.pow((s - 0.2) / 0.64, 1.5)
  return 0.2 - (s - 0.84) * 0.5
}

/**
 * A humpback from above: a long body that bends along the path it took,
 * very long pale flippers, and broad flukes that beat slowly. A calf keeps
 * beside its mother, a little behind her head.
 */
class Whale implements Creature {
  shadow = true
  private trail: Trail
  readonly swim: Swimmer
  constructor(
    public seed: number,
    readonly length: number,
    x: number,
    y: number,
    heading: number,
    speed: number,
    world: World,
    private mother: Whale | null = null
  ) {
    this.swim = new Swimmer(x, y, heading, speed, mother ? 0.35 : 0.12, 0.05, seed % 7, world)
    this.trail = new Trail(x, y, heading, length)
  }

  head(): { x: number; y: number } {
    return { x: this.swim.x, y: this.swim.y }
  }

  /** Where her calf keeps to: off her left side, a third of her length back. */
  escort(): { x: number; y: number } {
    const { x, y, heading } = this.swim
    const back = this.length * 0.33
    const out = this.length * 0.26
    return { x: x - Math.cos(heading) * back + Math.sin(heading) * out, y: y - Math.sin(heading) * back - Math.cos(heading) * out }
  }

  move(dt: number, time: number, world: World): void {
    if (this.mother) {
      const goal = this.mother.escort()
      // Quicker when it has fallen behind, slower when it's ahead.
      const gap = Math.hypot(goal.x - this.swim.x, goal.y - this.swim.y)
      this.swim.speed = this.mother.swim.speed * clamp(0.7 + gap * 0.07, 0.7, 1.8)
      steer(this.swim, goal.x, goal.y, dt)
    } else this.swim.move(dt, time, world)
    this.trail.follow(this.swim.x, this.swim.y)
  }

  /** Its back: darkest down the middle, with paler mottling. */
  private skin(s: number, side: number): Own {
    const mottle = Math.sin(s * 37 + this.seed) * Math.sin(side * 7 + s * 9 + this.seed * 0.5)
    return { paint: 'whale', tone: clamp(0.95 - Math.abs(side) * 0.7 - (mottle > 0.72 ? 0.4 : 0), 0, 1) }
  }

  shapes(time: number): Shape[] {
    const L = this.length
    const wave = time * (1.1 + this.swim.speed * 0.3) + this.seed
    const spine = spineOf(this.trail, L, 18, wave, 0.03, 1.6, (s) => 0.12 * L * whaleWidth(s) + 0.3)
    const stroke = Math.sin(time * 0.6 + this.seed) * 0.12
    // The flukes beat up and down: from above, their span shortens and grows.
    const beat = 0.82 + 0.18 * Math.cos(wave)
    return [
      ...pairOf(spine[5], 1.05 + stroke, 0.3 * L, 0.045 * L, 0.015 * L + 0.45, 'flipper', (t) => 0.7 - t * 0.35),
      ...bodyOf(spine, 'whale', (s, side) => this.skin(s, side)),
      // Broad flukes, nearly square to the body, pointed at their tips.
      ...pairOf(spine[18], Math.PI / 2 - 0.22, 0.17 * L * beat, 0.06 * L, 0.012 * L + 0.35, 'whale', (t) => 0.8 - t * 0.45)
    ]
  }
}

// —— Pines —————————————————————————————————————————————————————————————————

/** The wind through the pines: a light, steady breeze, and a gust about once a minute that rises and dies over a few seconds. */
function windAt(time: number, seed: number): number {
  const period = 58
  const phase = (((time + (seed % 40)) % period) + period) % period / period
  const gust = phase < 0.12 ? Math.pow(Math.sin((phase / 0.12) * Math.PI), 2) : 0
  return 0.25 + Math.sin(time * 0.13 + seed) * 0.1 + gust * 1.1
}

/**
 * A pine from the side: tiers of branches, narrowest at the top, snow along
 * their edges, bending from the top as the wind blows.
 */
class Pine implements Creature {
  shadow = false
  constructor(
    public seed: number,
    private x: number,
    /** Where it stands: the row its foot is on. */
    private base: number,
    private height: number,
    private paint: SeaPaint,
    private wind: number
  ) {}

  head(): { x: number; y: number } {
    return { x: this.x, y: this.base - this.height / 2 }
  }

  move(): void {}

  shapes(time: number): Shape[] {
    const H = this.height
    const W = H * 0.32
    const tiers = H > 18 ? 5 : H > 11 ? 4 : 3
    const sway = windAt(time, this.wind) * 0.045 * H + Math.sin(time * 0.7 + this.seed) * 0.03 * H
    // How far it leans at a share of its height: none at the foot, most at the top.
    const at = (h: number): [number, number] => [this.x + sway * h * h, this.base - h * H]
    const paint = this.paint
    const [tx, ty] = at(0.3)
    const shapes: Shape[] = [{ kind: 'cone', ax: this.x, ay: this.base + 1, ar: Math.max(0.45, W * 0.07), bx: tx, by: ty, br: 0.4, paint: 'trunk', shade: () => 0.6 }]
    const step = 0.84 / tiers
    for (let k = 0; k < tiers; k++) {
      const low = 1 - (k + 1) * step
      const high = k === 0 ? 1 : Math.min(1, low + step * 1.75)
      const [ax, ay] = at(high)
      const [bx, by] = at(low)
      const width = W * (0.35 + (0.65 * (k + 1)) / tiers)
      shapes.push({
        kind: 'cone',
        ax,
        ay,
        ar: 0.35,
        bx,
        by,
        br: width,
        paint,
        // Flat underneath, as a tier of branches is, with snow along its upper edges.
        pattern: (t, side) => {
          if (t >= 0.999) return { paint, tone: 0, hole: true }
          if (Math.abs(side) > 0.78 && t > 0.3) return { paint: 'frost', tone: 0.6 }
          return { paint, tone: clamp(0.85 - Math.abs(side) * 0.5 - k * 0.04, 0, 1) }
        }
      })
    }
    return shapes
  }
}

/** Snow lying along the bottom of the screen, in soft drifts. */
class SnowBank implements Creature {
  shadow = false
  private drifts: { x: number; y: number; rx: number; ry: number }[] = []
  constructor(
    public seed: number,
    private world: World
  ) {
    const r = seeded(seed)
    for (let x = -6; x < world.cols + 6; x += 9 + r() * 8) {
      this.drifts.push({ x, y: world.rows + 0.5 + r() * 1.5, rx: 9 + r() * 8, ry: 2.4 + r() * 1.6 })
    }
  }

  head(): { x: number; y: number } {
    return { x: this.world.cols / 2, y: this.world.rows - 1 }
  }

  move(): void {}

  shapes(): Shape[] {
    return this.drifts.map((d) => ({ kind: 'oval', x: d.x, y: d.y, rx: d.rx, ry: d.ry, angle: 0, paint: 'drift' }))
  }
}

// —— Meadow ————————————————————————————————————————————————————————————————

/** A tuft of grass from the side: blades fanning out of one root, bending most at their tips in a breeze that rolls across the meadow. */
class Tuft implements Creature {
  shadow = false
  private blades: { lean: number; height: number; phase: number }[] = []
  constructor(
    public seed: number,
    private x: number,
    private base: number,
    height: number,
    private paint: SeaPaint,
    /** A wildflower on its tallest blade, or none. */
    private flower: SeaPaint | null = null
  ) {
    const r = seeded(seed)
    const count = 3 + Math.floor(r() * 3)
    // Fanned out from the middle, the outer blades leaning furthest and standing lowest.
    for (let i = 0; i < count; i++) {
      const out = i / (count - 1) - 0.5
      this.blades.push({ lean: out * 1.3 + (r() - 0.5) * 0.3, height: height * (1 - Math.abs(out) * 0.6) * (0.75 + r() * 0.25), phase: r() * Math.PI * 2 })
    }
  }

  head(): { x: number; y: number } {
    return { x: this.x, y: this.base }
  }

  move(): void {}

  shapes(time: number): Shape[] {
    // The breeze reaches each tuft as it crosses the meadow.
    const breeze = Math.sin(time * 0.5 - this.x * 0.07) * 0.22 + 0.1
    const paint = this.paint
    const shapes: Shape[] = []
    const tallest = Math.max(...this.blades.map((b) => b.height))
    for (const blade of this.blades) {
      let x = this.x
      let y = this.base
      const part = blade.height / 3
      for (let j = 0; j < 3; j++) {
        // Bending further at each joint, the most at the tip.
        const bend = blade.lean * (0.5 + j * 0.5) + (breeze + Math.sin(time * 1.3 + blade.phase) * 0.05) * (j + 1) * 0.5
        const nx = x + Math.sin(bend) * part
        const ny = y - Math.cos(bend) * part
        // Drawn in strokes that lean the way it does, deepest at the root.
        const own: Own = { paint, tone: 0.85 - j * 0.3, glyph: bend > 0.32 ? '/' : bend < -0.32 ? '\\' : '|' }
        shapes.push({ kind: 'cone', ax: x, ay: y, ar: 0.52, bx: nx, by: ny, br: 0.48, paint, pattern: () => own })
        x = nx
        y = ny
      }
      // Set in the middle of the cell its tip is in, so it is one tile, not two halves.
      if (this.flower && blade.height === tallest) shapes.push({ kind: 'oval', x: Math.floor(x) + 0.5, y: Math.floor(y) + 0.5, rx: 0.6, ry: 0.6, angle: 0, paint: this.flower, layer: 1 })
    }
    return shapes
  }
}

// —— Scenes ————————————————————————————————————————————————————————————————

/** A particle too small to be a creature: a bubble, a snowflake, a firefly. */
interface Mote {
  x: number
  y: number
  speed: number
  phase: number
  /** How near it is, 0 (far) to 1 (near): what that means is up to its scene. */
  near: number
}

/** How a scene's motes move and show. */
interface Motes {
  list: Mote[]
  /** Moves one on by `dt` seconds; one that has gone can start again elsewhere, from `world.rand`. */
  drift(m: Mote, dt: number, time: number, world: World): void
  /** The cell one shows as now, or null for none. */
  look(m: Mote, time: number): MoteLook | null
}

interface MoteLook {
  paint: SeaPaint
  glyph: string
  cover: number
  tone: number
  /** Drawn over the creatures; otherwise only where none is. */
  front?: boolean
  /** A soft light round it, this many cells across: a firefly's. */
  glow?: number
}

/** What a scene puts in the sea: its creatures, the last on top; its motes; and its specks. */
interface Scene {
  creatures: Creature[]
  motes?: Motes
  /** The specks' characters. */
  specks: string
  /** How many cells in a hundred have a speck. */
  speckShare?: number
}

/** What a scene's builder has to work with: the sea, and somewhere to start a creature. */
interface Setting {
  world: World
  area: number
  at: () => { x: number; y: number; heading: number }
}

const id9 = (rand: () => number): number => Math.floor(rand() * 1e9)

/** Shoal: sharks, the small ones deeper, under the big. */
function shoal({ world, area, at }: Setting): Scene {
  const { rand } = world
  const count = clamp(Math.round(area / 2600), 2, 4)
  const sharks: Shark[] = []
  for (let i = 0; i < count; i++) {
    const p = at()
    const length = 22 + rand() * 14
    sharks.push(new Shark(id9(rand), length, p.x, p.y, p.heading, 3.8 - length * 0.04 + rand() * 0.6, world))
  }
  sharks.sort((a, b) => a.length - b.length)
  return { creatures: sharks, specks: '--·.' }
}

/** Reef: turtles, schools of fish, jellyfish, flowers floating on top, and bubbles rising. */
function reef({ world, area, at }: Setting): Scene {
  const { rand, cols, rows } = world
  const creatures: Creature[] = []
  const jellies = clamp(Math.round(area / 4500), 1, 3)
  for (let i = 0; i < jellies; i++) {
    const p = at()
    creatures.push(new Jelly(id9(rand), 3 + rand() * 1.4, p.x, p.y, 0.6 + rand() * 0.4, world))
  }
  const schools = clamp(Math.round(area / 3200), 1, 4)
  const kinds: SeaPaint[] = ['coral', 'pearl', 'violet']
  for (let i = 0; i < schools; i++) {
    const p = at()
    creatures.push(new School(id9(rand), kinds[i % kinds.length], p.x, p.y, p.heading, 3 + rand() * 1.4, world))
  }
  const turtles = clamp(Math.round(area / 4000), 1, 3)
  for (let i = 0; i < turtles; i++) {
    const p = at()
    creatures.push(new Turtle(id9(rand), 9 + rand() * 4, p.x, p.y, p.heading, 1 + rand() * 0.5, world))
  }
  const flowers = clamp(Math.round(area / 2600), 2, 5)
  for (let i = 0; i < flowers; i++) {
    const p = at()
    creatures.push(new Flower(id9(rand), 3.2 + rand() * 1.4, i % 2 ? 'bloom' : 'petal', p.x, p.y, world))
  }
  const bubbles: Mote[] = []
  const count = Math.round(area / 700)
  for (let i = 0; i < count; i++) bubbles.push({ x: rand() * cols, y: rand() * rows, speed: 0.8 + rand() * 0.9, phase: rand() * Math.PI * 2, near: 0 })
  return {
    creatures,
    specks: '··.:',
    motes: {
      list: bubbles,
      drift(b, dt, time, w) {
        b.y -= b.speed * dt
        b.x += Math.sin(time * 1.6 + b.phase) * 0.6 * dt
        if (b.y < -2) {
          b.y = rows + 2 + w.rand() * 6
          b.x = w.rand() * cols
        }
      },
      look: (b, time) => ({ paint: 'bubble', tone: 0.5, cover: 0.55 + 0.4 * Math.abs(Math.sin(time + b.phase)), glyph: b.speed > 1.3 ? 'o' : '°' })
    }
  }
}

/** Pond: koi of every variety under drifting lily pads, and rings spreading where something touched the water. */
function pond({ world, area, at }: Setting): Scene {
  const { rand } = world
  const ripples = new Ripples(id9(rand), world)
  const kinds: KoiKind[] = ['kohaku', 'ogon', 'sanke', 'tancho', 'showa', 'kohaku']
  const first = Math.floor(rand() * kinds.length)
  const count = clamp(Math.round(area / 2000), 3, 6)
  const koi: Koi[] = []
  for (let i = 0; i < count; i++) {
    const p = at()
    koi.push(new Koi(id9(rand), 15 + rand() * 6, kinds[(first + i) % kinds.length], p.x, p.y, p.heading, 2 + rand() * 0.8, world))
  }
  koi.sort((a, b) => a.length - b.length)
  const pads: LilyPads[] = []
  const clusters = clamp(Math.round(area / 3000), 2, 4)
  for (let i = 0; i < clusters; i++) {
    const p = at()
    pads.push(new LilyPads(id9(rand), p.x, p.y))
  }
  // The ripples on the water under the koi, so a koi is never cut by one; the pads float over both.
  return { creatures: [ripples, ...koi, ...pads], specks: '··.', speckShare: 0.01 }
}

/** Fathom: a humpback and her calf crossing the deep, through marine snow drifting in the current. */
function fathom({ world, area }: Setting): Scene {
  const { rand, cols, rows } = world
  const creatures: Creature[] = []
  const pairs = area > 12000 ? 2 : 1
  for (let i = 0; i < pairs; i++) {
    // Starting well in, so a whale this long opens on screen.
    const p = { x: (0.3 + rand() * 0.4) * cols, y: (0.3 + rand() * 0.4) * rows, heading: rand() * Math.PI * 2 }
    const length = clamp(cols * 0.4, 30, 58) * (0.9 + rand() * 0.2)
    const mother = new Whale(id9(rand), length, p.x, p.y, p.heading, 1.5 + rand() * 0.3, world)
    const spot = mother.escort()
    // The calf under her, where they pass close.
    creatures.push(new Whale(id9(rand), length * 0.5, spot.x, spot.y, p.heading, 1.5, world, mother), mother)
  }
  const flakes: Mote[] = []
  const count = Math.round(area / 160)
  for (let i = 0; i < count; i++) flakes.push({ x: rand() * cols, y: rand() * rows, speed: 0.12 + rand() * 0.25, phase: rand() * Math.PI * 2, near: rand() })
  return {
    creatures,
    specks: '··.',
    speckShare: 0.012,
    motes: {
      list: flakes,
      drift(m, dt, time) {
        m.x += (m.speed + Math.sin(time * 0.2 + m.phase) * 0.08) * dt
        m.y += Math.sin(time * 0.3 + m.phase * 1.3) * 0.12 * dt
        if (m.x > cols + 1) m.x = -1
        if (m.y < -1) m.y = rows + 1
        if (m.y > rows + 1) m.y = -1
      },
      look(m, time) {
        // Each comes and goes slowly, as it sinks out of the light and another drifts up into it.
        const light = 0.5 + 0.5 * Math.sin(time * 0.45 + m.phase)
        if (light < 0.12) return null
        return { paint: 'snow', tone: m.near, cover: 0.3 + 0.4 * light * (0.4 + 0.6 * m.near), glyph: m.near > 0.7 ? ':' : m.near > 0.35 ? '·' : '.' }
      }
    }
  }
}

/** Pines: three rows of snowy pines, nearest at the sides, snow falling at three depths, and a gust now and then. */
function pines({ world, area }: Setting): Scene {
  const { rand, cols, rows } = world
  const wind = id9(rand)
  const row = (base: number, height: number, paint: SeaPaint, spacing: number): Pine[] => {
    const trees: Pine[] = []
    for (let x = rand() * 4 - 2; x < cols + 4; ) {
      const h = height * (0.7 + rand() * 0.6)
      trees.push(new Pine(id9(rand), x, base + rand() * 1.5, h, paint, wind))
      x += h * spacing * (0.8 + rand() * 0.8)
    }
    return trees
  }
  const far = row(rows * 0.83, rows * 0.14, 'pineFar', 0.42)
  const mid = row(rows * 0.94, rows * 0.24, 'pineMid', 0.55)
  // The nearest stand at the sides, leaving the middle, where the app's text is, to the sky.
  const near = [0.03, 0.15, 0.85, 0.97].map((share) => new Pine(id9(rand), (share + (rand() - 0.5) * 0.04) * cols, rows + 2, rows * 0.5 * (0.8 + rand() * 0.35), 'pine', wind))
  const flakes: Mote[] = []
  const count = Math.round(area / 55)
  for (let i = 0; i < count; i++) {
    const near = rand()
    flakes.push({ x: rand() * cols, y: rand() * rows, speed: 0.8 + near * 1.6, phase: rand() * Math.PI * 2, near })
  }
  return {
    creatures: [...far, ...mid, new SnowBank(id9(rand), world), ...near],
    // A snowy sky has no stars: only a little fine snow, glinting.
    specks: '.',
    speckShare: 0.004,
    motes: {
      list: flakes,
      drift(m, dt, time, w) {
        m.y += m.speed * dt
        m.x += (windAt(time, wind) * (0.8 + m.near * 1.6) + Math.sin(time * 0.9 + m.phase) * 0.35) * dt
        if (m.y > rows + 1) {
          m.y = -1 - w.rand() * 3
          m.x = w.rand() * cols
        }
        if (m.x > cols + 2) m.x -= cols + 4
        if (m.x < -2) m.x += cols + 4
      },
      // The nearest fall in front of the trees, the rest behind them.
      look: (m) => ({ paint: 'snow', tone: m.near, cover: 0.35 + 0.55 * m.near, glyph: m.near > 0.72 ? '*' : m.near > 0.4 ? '·' : '.', front: m.near > 0.55 })
    }
  }
}

/** Meadow: grass along the bottom swaying in a breeze, and fireflies over it, each glowing for a moment every few seconds. */
function meadow({ world, area }: Setting): Scene {
  const { rand, cols, rows } = world
  const tufts: Tuft[] = []
  for (let x = rand() * 3; x < cols + 3; x += 3 + rand() * 2.5) tufts.push(new Tuft(id9(rand), x, rows * 0.94 + rand(), rows * 0.1 * (0.6 + rand() * 0.8), 'grassFar'))
  for (let x = rand() * 4; x < cols + 4; x += 3 + rand() * 3) {
    // One in four with a wildflower open on it.
    const flower = rand() < 0.25 ? (rand() < 0.6 ? 'petal' : 'bloom') : null
    tufts.push(new Tuft(id9(rand), x, rows + 0.5, rows * 0.2 * (0.5 + rand() * 0.9), 'grass', flower))
  }
  const flies: Mote[] = []
  const count = clamp(Math.round(area / 320), 10, 40)
  for (let i = 0; i < count; i++) flies.push({ x: rand() * cols, y: rows * (0.4 + rand() * 0.52), speed: 0.5 + rand() * 0.6, phase: rand() * Math.PI * 2, near: rand() })
  return {
    creatures: tufts,
    specks: '··.',
    speckShare: 0.01,
    motes: {
      list: flies,
      drift(m, dt, time) {
        // A wandering course, never the same twice, kept over the grass.
        const a = Math.sin(time * 0.37 + m.phase) * 2.2 + Math.sin(time * 0.11 + m.phase * 2) * 1.5
        m.x += Math.cos(a) * m.speed * dt
        m.y += Math.sin(a) * m.speed * 0.6 * dt
        if (m.y < rows * 0.35) m.y += (rows * 0.35 - m.y) * Math.min(1, dt)
        if (m.y > rows * 0.97) m.y -= (m.y - rows * 0.97) * Math.min(1, dt)
        if (m.x > cols + 2) m.x -= cols + 4
        if (m.x < -2) m.x += cols + 4
      },
      look(m, time) {
        // Dark most of the time, then a glow that swells and fades over a second or two.
        const period = 3 + m.near * 2.5
        const p = (((time + (m.phase / (Math.PI * 2)) * period) % period) + period) % period / period
        const light = p < 0.4 ? Math.sin((p / 0.4) * Math.PI) : 0
        if (light < 0.08) return null
        return { paint: 'firefly', tone: light, cover: 0.35 + 0.65 * light, glyph: light > 0.66 ? '*' : light > 0.33 ? '+' : '.', front: true, glow: 2 + light * 5 }
      }
    }
  }
}

const SCENES: Record<LiveWallpaperId, (setting: Setting) => Scene> = { reef, shoal, pond, fathom, pines, meadow }

/**
 * A new sea `cols` × `rows` cells, with as many creatures as fit it, in the
 * scene `id`.
 */
export function createSea(id: LiveWallpaperId, cols: number, rows: number, seed = 7): Sea {
  const rand = seeded(seed)
  const world: World = { cols, rows, rand }
  const area = cols * rows
  const at = (): { x: number; y: number; heading: number } => ({
    x: (0.08 + rand() * 0.84) * cols,
    y: (0.08 + rand() * 0.84) * rows,
    heading: rand() * Math.PI * 2
  })
  const scene = (SCENES[id] ?? reef)({ world, area, at })
  const { creatures, motes } = scene

  // Specks: fixed cells that come and go, a few in a hundred.
  const specks: { col: number; row: number; glyph: string; rate: number; phase: number }[] = []
  const speckGlyphs = scene.specks
  const speckCount = Math.round(area * (scene.speckShare ?? 0.016))
  for (let i = 0; i < speckCount; i++) {
    specks.push({
      col: Math.floor(rand() * cols),
      row: Math.floor(rand() * rows),
      glyph: speckGlyphs[Math.floor(rand() * speckGlyphs.length)],
      rate: 0.3 + rand() * 0.9,
      phase: rand() * Math.PI * 2
    })
  }

  let time = 0

  const step = (dt: number): void => {
    let left = clamp(dt, 0, MAX_STEP)
    while (left > 1e-6) {
      const piece = Math.min(MAX_PIECE, left)
      left -= piece
      time += piece
      for (const c of creatures) c.move(piece, time, world)
      if (motes) for (const m of motes.list) motes.drift(m, piece, time, world)
    }
  }

  const frame = (): SeaFrame => {
    const top = new Map<number, SeaCell>()
    const shade = new Set<number>()
    const tick = Math.floor(time * 2)
    creatures.forEach((creature) => {
      const shapes = creature.shapes(time)
      const box = boundsOf(shapes)
      const c0 = Math.max(0, Math.floor(box.x0))
      const c1 = Math.min(cols - 1, Math.ceil(box.x1))
      const r0 = Math.max(0, Math.floor(box.y0))
      const r1 = Math.min(rows - 1, Math.ceil(box.y1))
      for (let row = r0; row <= r1; row++) {
        for (let col = c0; col <= c1; col++) {
          const px = col + 0.5
          const py = row + 0.5
          let best: Hit | null = null
          for (const s of shapes) {
            const hit = hitOf(s, px, py)
            if (!best || over(hit, best)) best = hit
          }
          if (!best) continue
          const cover = clamp(0.5 + best.depth, 0, 1)
          // A part drawn in strokes of its own shows only where it lies squarely, so a stroke stays a cell wide.
          if (cover < (best.glyph ? 0.6 : LEAST_COVER)) continue
          const i = row * cols + col
          const jitter = hash(col, row, creature.seed + tick)
          const ramp = RAMPS[best.paint]
          const glyph =
            cover < 0.6
              ? jitter < 0.5
                ? ':'
                : '.'
              : (best.glyph ?? ramp[Math.min(ramp.length - 1, Math.floor(clamp(best.tone * 0.85 + jitter * 0.3, 0, 0.999) * ramp.length))])
          const pick = hash(row, col, creature.seed)
          const accent = cover >= 0.6 && pick < ACCENT_SHARE ? ((1 + Math.floor((pick / ACCENT_SHARE) * 3)) as 1 | 2 | 3) : 0
          top.set(i, { col, row, paint: best.paint, tone: clamp(best.tone, 0, 1), cover, glyph, accent })
          if (creature.shadow && cover >= 0.5 && !SHEER.has(best.paint) && col + 1 < cols && row + 1 < rows) shade.add(i + cols + 1)
        }
      }
    })
    const glows: SeaGlow[] = []
    for (const m of motes?.list ?? []) {
      const col = Math.floor(m.x)
      const row = Math.floor(m.y)
      if (col < 0 || row < 0 || col >= cols || row >= rows) continue
      const look = motes!.look(m, time)
      if (!look) continue
      if (look.glow) glows.push({ x: m.x, y: m.y, r: look.glow / 2, light: look.cover })
      const i = row * cols + col
      if (!look.front && top.has(i)) continue
      top.set(i, { col, row, paint: look.paint, tone: look.tone, cover: look.cover, glyph: look.glyph, accent: 0 })
    }
    for (const i of top.keys()) shade.delete(i)
    return {
      cols,
      rows,
      cells: [...top.values()],
      shadow: [...shade],
      specks: specks.map((s) => ({ col: s.col, row: s.row, glyph: s.glyph, light: 0.5 + 0.5 * Math.sin(time * s.rate + s.phase) })),
      glows
    }
  }

  return {
    id,
    cols,
    rows,
    get time() {
      return time
    },
    step,
    frame,
    heads: () => creatures.map((c) => c.head())
  }
}
