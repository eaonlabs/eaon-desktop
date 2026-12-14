/**
 * Eaon's live wallpapers (See-through → Eaon → Reef and Shoal): creatures
 * that swim across the screen, drawn as characters on small tinted tiles,
 * one tile to a cell of a grid. This is the part with no drawing in it:
 * where each creature is, how it moves, and which cells it covers in a
 * frame, with what shade and character. The page paints the cells in the
 * theme's colours (renderer seeThrough/liveWallpaper.ts).
 *
 * Every creature is built from two shapes: a tapered segment (a round cone)
 * and an oval. A shark is a chain of cones along the path its head took, so
 * its body bends where it turned; a turtle, a fish or a flower is a rigid
 * set of them that turns as a whole. A cell belongs to a creature as far as
 * its middle lies inside one of its shapes, measured in cells, so a cell the
 * creature only grazes is drawn faint and the outline steps smoothly.
 *
 * It runs on a seed, so the same seed and the same steps give the same frames.
 */

export type LiveWallpaperId = 'reef' | 'shoal'

/** What a cell is part of: the page picks its colours by this, for the theme. */
export type SeaPaint = 'shark' | 'shell' | 'seam' | 'skin' | 'coral' | 'pearl' | 'violet' | 'jelly' | 'petal' | 'bloom' | 'pistil' | 'bubble'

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
  bubble: 'oo°'
}

/** How many cells in a hundred take an accent colour for their character. */
const ACCENT_SHARE = 0.035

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
  pattern?: (u: number, v: number) => { paint: SeaPaint; tone: number }
}

type Shape = Cone | Oval

interface Hit {
  /** How far inside, in cells; negative outside. */
  depth: number
  paint: SeaPaint
  tone: number
}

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
  return { depth: r - dist, paint: c.paint, tone: c.shade ? c.shade(t, across) : 1 - across }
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
  if (depth < -1 || !o.pattern) return { depth, paint: o.paint, tone: clamp(1 - k, 0, 1) }
  const own = o.pattern(u, v)
  return { depth, paint: own.paint, tone: own.tone }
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
      const r = Math.max(s.rx, s.ry)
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

/** Points along the path a shark's head took, this far apart, in cells. */
const TRAIL_STEP = 0.5

/**
 * A shark seen from above: a long body that follows the path its head took
 * (so it bends where it turned), a wave running down to its tail, swept-back
 * fins at its shoulders and hips, and a narrow forked tail.
 */
class Shark implements Creature {
  shadow = true
  private trail: { x: number; y: number }[] = []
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
    // A straight body behind it to start, a little longer than it is.
    const n = Math.ceil(length / TRAIL_STEP) + 4
    for (let i = 0; i <= n; i++) this.trail.push({ x: x - Math.cos(heading) * i * TRAIL_STEP, y: y - Math.sin(heading) * i * TRAIL_STEP })
  }

  head(): { x: number; y: number } {
    return { x: this.swim.x, y: this.swim.y }
  }

  move(dt: number, time: number, world: World): void {
    this.swim.move(dt, time, world)
    const t = this.trail
    t[0] = { x: this.swim.x, y: this.swim.y }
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
  private along(a: number): { x: number; y: number; dx: number; dy: number } {
    const t = this.trail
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

  shapes(time: number): Shape[] {
    const L = this.length
    const N = 16
    const wave = time * (2.4 + this.swim.speed * 0.6) + this.seed
    const spine: { x: number; y: number; dx: number; dy: number; r: number }[] = []
    for (let i = 0; i <= N; i++) {
      const s = i / N
      const p = this.along(s * L)
      // The swimming wave: nothing at the nose, most at the tail.
      const off = 0.05 * L * Math.pow(s, 1.7) * Math.sin(s * Math.PI * 2.4 - wave)
      spine.push({ x: p.x - p.dy * off, y: p.y + p.dx * off, dx: p.dx, dy: p.dy, r: 0.085 * L * bodyWidth(s) + 0.3 })
    }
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

// —— The sea ———————————————————————————————————————————————————————————————

interface Bubble {
  x: number
  y: number
  speed: number
  phase: number
}

/**
 * A new sea `cols` × `rows` cells, with as many creatures as fit it: Shoal
 * is sharks; Reef is turtles, schools of fish, jellyfish, flowers floating
 * on top, and bubbles rising.
 */
export function createSea(id: LiveWallpaperId, cols: number, rows: number, seed = 7): Sea {
  const rand = seeded(seed)
  const world: World = { cols, rows, rand }
  const area = cols * rows
  const creatures: Creature[] = []
  const at = (): { x: number; y: number; heading: number } => ({
    x: (0.08 + rand() * 0.84) * cols,
    y: (0.08 + rand() * 0.84) * rows,
    heading: rand() * Math.PI * 2
  })

  if (id === 'shoal') {
    const count = clamp(Math.round(area / 2600), 2, 4)
    const sharks: Shark[] = []
    for (let i = 0; i < count; i++) {
      const p = at()
      const length = 22 + rand() * 14
      sharks.push(new Shark(Math.floor(rand() * 1e9), length, p.x, p.y, p.heading, 3.8 - length * 0.04 + rand() * 0.6, world))
    }
    // The small ones deeper, under the big.
    sharks.sort((a, b) => a.length - b.length)
    creatures.push(...sharks)
  } else {
    const jellies = clamp(Math.round(area / 4500), 1, 3)
    for (let i = 0; i < jellies; i++) {
      const p = at()
      creatures.push(new Jelly(Math.floor(rand() * 1e9), 3 + rand() * 1.4, p.x, p.y, 0.6 + rand() * 0.4, world))
    }
    const schools = clamp(Math.round(area / 3200), 1, 4)
    const kinds: SeaPaint[] = ['coral', 'pearl', 'violet']
    for (let i = 0; i < schools; i++) {
      const p = at()
      creatures.push(new School(Math.floor(rand() * 1e9), kinds[i % kinds.length], p.x, p.y, p.heading, 3 + rand() * 1.4, world))
    }
    const turtles = clamp(Math.round(area / 4000), 1, 3)
    for (let i = 0; i < turtles; i++) {
      const p = at()
      creatures.push(new Turtle(Math.floor(rand() * 1e9), 9 + rand() * 4, p.x, p.y, p.heading, 1 + rand() * 0.5, world))
    }
    const flowers = clamp(Math.round(area / 2600), 2, 5)
    for (let i = 0; i < flowers; i++) {
      const p = at()
      creatures.push(new Flower(Math.floor(rand() * 1e9), 3.2 + rand() * 1.4, i % 2 ? 'bloom' : 'petal', p.x, p.y, world))
    }
  }

  const bubbles: Bubble[] = []
  if (id === 'reef') {
    const count = Math.round(area / 700)
    for (let i = 0; i < count; i++) bubbles.push({ x: rand() * cols, y: rand() * rows, speed: 0.8 + rand() * 0.9, phase: rand() * Math.PI * 2 })
  }

  // Specks: fixed cells that come and go, a few in a hundred.
  const specks: { col: number; row: number; glyph: string; rate: number; phase: number }[] = []
  const speckGlyphs = id === 'shoal' ? '--·.' : '··.:'
  const speckCount = Math.round(area * 0.016)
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
      for (const b of bubbles) {
        b.y -= b.speed * piece
        b.x += Math.sin(time * 1.6 + b.phase) * 0.6 * piece
        if (b.y < -2) {
          b.y = rows + 2 + rand() * 6
          b.x = rand() * cols
        }
      }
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
            const hit = s.kind === 'cone' ? hitCone(s, px, py) : hitOval(s, px, py)
            if (!best || hit.depth > best.depth) best = hit
          }
          if (!best) continue
          const cover = clamp(0.5 + best.depth, 0, 1)
          if (cover < LEAST_COVER) continue
          const i = row * cols + col
          const jitter = hash(col, row, creature.seed + tick)
          const ramp = RAMPS[best.paint]
          const glyph =
            cover < 0.6 ? (jitter < 0.5 ? ':' : '.') : ramp[Math.min(ramp.length - 1, Math.floor(clamp(best.tone * 0.85 + jitter * 0.3, 0, 0.999) * ramp.length))]
          const pick = hash(row, col, creature.seed)
          const accent = cover >= 0.6 && pick < ACCENT_SHARE ? ((1 + Math.floor((pick / ACCENT_SHARE) * 3)) as 1 | 2 | 3) : 0
          top.set(i, { col, row, paint: best.paint, tone: clamp(best.tone, 0, 1), cover, glyph, accent })
          if (creature.shadow && cover >= 0.5 && col + 1 < cols && row + 1 < rows) shade.add(i + cols + 1)
        }
      }
    })
    for (const b of bubbles) {
      const col = Math.floor(b.x)
      const row = Math.floor(b.y)
      if (col < 0 || row < 0 || col >= cols || row >= rows) continue
      const i = row * cols + col
      if (top.has(i)) continue
      top.set(i, { col, row, paint: 'bubble', tone: 0.5, cover: 0.55 + 0.4 * Math.abs(Math.sin(time + b.phase)), glyph: b.speed > 1.3 ? 'o' : '°', accent: 0 })
    }
    for (const i of top.keys()) shade.delete(i)
    return {
      cols,
      rows,
      cells: [...top.values()],
      shadow: [...shade],
      specks: specks.map((s) => ({ col: s.col, row: s.row, glyph: s.glyph, light: 0.5 + 0.5 * Math.sin(time * s.rate + s.phase) }))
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
