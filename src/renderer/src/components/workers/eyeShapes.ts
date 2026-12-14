import type { WorkerMood } from '@shared/workers'

/**
 * A worker's eyes: two short, dark pills, set high and a little to one side
 * and leaning together, as if glancing up at you. Every expression is the
 * same kind of outline (POINTS points round it, starting at its top, going
 * clockwise, drawn as one smooth closed curve), so changing mood morphs one
 * shape into the next instead of swapping it: a slit rounds out into
 * surprise, bends into a smile, flattens shut into sleep, pinches into a
 * heart.
 *
 * Shapes are in the eye's own coordinates, centre (0, 0), y down, on the
 * face's 100-unit grid before the shape's eye scale. A pose is the shape
 * plus how far it leans and how big it is, both baked into the path, so the
 * face eases between moods with one CSS transition on `d` (workers.css).
 */

type Point = [number, number]

/** Points round every eye outline: enough that a heart keeps its dip, few enough to morph smoothly. */
const POINTS = 48

/* ------------------------------------------------------------- outlines */

/** A capsule: two half-circles joined by straight sides, `w` wide and `h` tall. */
function capsule(w: number, h: number): Point[] {
  const r = Math.min(w, h) / 2
  const vertical = h >= w
  const half = (vertical ? h : w) / 2 - r
  const points: Point[] = []
  const steps = 60
  // One half-circle at each end; the straight sides join them (resample runs along them).
  const end = (cx: number, cy: number, from: number): void => {
    for (let i = 0; i <= steps; i++) {
      const a = from + (i / steps) * Math.PI
      points.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r])
    }
  }
  if (vertical) {
    end(0, -half, Math.PI)
    end(0, half, 0)
  } else {
    end(half, 0, -Math.PI / 2)
    end(-half, 0, Math.PI / 2)
  }
  return points
}

/** An oval `w` wide and `h` tall. */
function oval(w: number, h: number): Point[] {
  return Array.from({ length: 120 }, (_, i) => {
    const a = -Math.PI / 2 + (i / 120) * Math.PI * 2
    return [(Math.cos(a) * w) / 2, (Math.sin(a) * h) / 2] as Point
  })
}

/**
 * A smiling eye: a thick arch, ∩, `w` wide and `h` tall, `t` thick. Its
 * ends are rounded so it reads as a closed, happy eye, not a bracket.
 */
function arch(w: number, h: number, t: number): Point[] {
  const outer: Point[] = []
  const inner: Point[] = []
  const steps = 50
  for (let i = 0; i <= steps; i++) {
    const a = Math.PI + (i / steps) * Math.PI
    outer.push([(Math.cos(a) * w) / 2, h / 2 + Math.sin(a) * h])
    inner.push([(Math.cos(a) * (w - 2 * t)) / 2, h / 2 + Math.sin(a) * (h - t)])
  }
  // Out along the top, a round cap at the right end, back along the underside, a cap at the left.
  const cap = (from: Point, to: Point): Point[] => {
    const cx = (from[0] + to[0]) / 2
    const cy = (from[1] + to[1]) / 2
    const r = Math.hypot(to[0] - from[0], to[1] - from[1]) / 2
    const start = Math.atan2(from[1] - cy, from[0] - cx)
    return Array.from({ length: 10 }, (_, i) => {
      const a = start + ((i + 1) / 11) * Math.PI
      return [cx + Math.cos(a) * r, cy + Math.sin(a) * r] as Point
    })
  }
  return [...outer, ...cap(outer[outer.length - 1], inner[inner.length - 1]), ...inner.reverse(), ...cap(inner[inner.length - 1], outer[0])]
}

/**
 * A chevron, >, drawn as a thick stroke `t` wide with round ends: squeezed
 * shut with laughter. `pointRight` false gives <.
 */
function chevron(w: number, h: number, t: number, pointRight: boolean): Point[] {
  const r = t / 2
  const A: Point = [-w / 2, -h / 2]
  const B: Point = [w / 2, 0]
  const C: Point = [-w / 2, h / 2]
  const unit = (p: Point, q: Point): Point => {
    const len = Math.hypot(q[0] - p[0], q[1] - p[1])
    return [(q[0] - p[0]) / len, (q[1] - p[1]) / len]
  }
  const d1 = unit(A, B)
  const d2 = unit(B, C)
  // Normals on the outside of the bend.
  const n1: Point = [d1[1], -d1[0]]
  const n2: Point = [d2[1], -d2[0]]
  const mid = unit([0, 0], [n1[0] + n2[0], n1[1] + n2[1]])
  const miter = r / (mid[0] * n1[0] + mid[1] * n1[1])
  const at = (p: Point, n: Point, k: number): Point => [p[0] + n[0] * k, p[1] + n[1] * k]
  const cap = (centre: Point, from: Point): Point[] => {
    const start = Math.atan2(from[1], from[0])
    return Array.from({ length: 9 }, (_, i) => {
      const angle = start + ((i + 1) / 10) * Math.PI
      return [centre[0] + Math.cos(angle) * r, centre[1] + Math.sin(angle) * r] as Point
    })
  }
  const outline = dense([at(A, n1, r), at(B, mid, miter), at(C, n2, r), at(C, n2, -r), at(B, mid, -miter), at(A, n1, -r)])
  // Round ends: swap the two short straight runs across each end for half-circles.
  const per = 12
  const points = [...outline.slice(0, 2 * per), ...cap(C, n2), ...outline.slice(3 * per, 5 * per), ...cap(A, [-n1[0], -n1[1]])]
  return pointRight ? points : points.map(([x, y]) => [-x, y] as Point)
}

/** An ×: two bars crossing, `t` thick, for a worker that stopped. */
function cross(size: number, t: number): Point[] {
  const a = size / 2
  const b = t / 2
  const pts: Point[] = [
    [0, -b * 1.4],
    [a - b, -a],
    [a, -a + b],
    [b * 1.4, 0],
    [a, a - b],
    [a - b, a],
    [0, b * 1.4],
    [-a + b, a],
    [-a, a - b],
    [-b * 1.4, 0],
    [-a, -a + b],
    [-a + b, -a]
  ]
  return dense(pts)
}

/** A heart `size` across, for love. */
function heart(size: number): Point[] {
  const k = size / 32
  return Array.from({ length: 160 }, (_, i) => {
    const t = (i / 160) * Math.PI * 2
    const x = 16 * Math.sin(t) ** 3
    const y = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))
    return [x * k, (y + 2) * k] as Point
  })
}

/** Straight-sided outlines, filled in so resampling has points along every edge. */
function dense(corners: Point[]): Point[] {
  const out: Point[] = []
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i]
    const b = corners[(i + 1) % corners.length]
    for (let j = 0; j < 12; j++) out.push([a[0] + ((b[0] - a[0]) * j) / 12, a[1] + ((b[1] - a[1]) * j) / 12])
  }
  return out
}

/* ------------------------------------------------- resampled and smooth */

/** Clockwise on screen (y down), so every outline runs the same way round. */
function clockwise(points: Point[]): Point[] {
  let area = 0
  for (let i = 0; i < points.length; i++) {
    const [x1, y1] = points[i]
    const [x2, y2] = points[(i + 1) % points.length]
    area += x1 * y2 - x2 * y1
  }
  return area < 0 ? [...points].reverse() : points
}

/** POINTS points evenly along the outline, starting from the one straight above the centre. */
function resample(raw: Point[]): Point[] {
  const points = clockwise(raw)
  const closed = [...points, points[0]]
  const lengths = [0]
  for (let i = 1; i < closed.length; i++) lengths.push(lengths[i - 1] + Math.hypot(closed[i][0] - closed[i - 1][0], closed[i][1] - closed[i - 1][1]))
  const total = lengths[lengths.length - 1]
  const even: Point[] = []
  let j = 1
  for (let i = 0; i < POINTS; i++) {
    const target = (i / POINTS) * total
    while (lengths[j] < target) j++
    const t = (target - lengths[j - 1]) / (lengths[j] - lengths[j - 1] || 1)
    even.push([closed[j - 1][0] + (closed[j][0] - closed[j - 1][0]) * t, closed[j - 1][1] + (closed[j][1] - closed[j - 1][1]) * t])
  }
  const cx = even.reduce((s, p) => s + p[0], 0) / even.length
  const cy = even.reduce((s, p) => s + p[1], 0) / even.length
  let start = 0
  let best = Infinity
  even.forEach(([x, y], i) => {
    const off = Math.abs(Math.atan2(x - cx, cy - y))
    if (off < best) {
      best = off
      start = i
    }
  })
  return [...even.slice(start), ...even.slice(0, start)]
}

/** One smooth closed curve through every point (Catmull–Rom, as cubic Béziers). */
function smooth(points: Point[]): string {
  const n = points.length
  const at = (i: number): Point => points[(i + n) % n]
  const f = (v: number): string => (Math.round(v * 100) / 100).toString()
  let d = `M${f(points[0][0])} ${f(points[0][1])}`
  for (let i = 0; i < n; i++) {
    const p0 = at(i - 1)
    const p1 = at(i)
    const p2 = at(i + 1)
    const p3 = at(i + 2)
    d += `C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])} ${f(p2[1])}`
  }
  return `${d}Z`
}

/* ---------------------------------------------------------------- poses */

/** The resting slit: what every other look is measured against. */
const SLIT: [number, number] = [9.4, 16]
/** How far the slits lean at rest, degrees: the top toward the face's left, as if glancing up and aside. */
const LEAN = -16

interface PoseSpec {
  shape: () => Point[]
  /** Lean of the left eye; the right eye's is `tiltRight`, or the same. */
  tilt: number
  tiltRight?: number
  scale?: number
}

/**
 * How each mood looks, as a pose per eye. Nothing here squints one eye at
 * you: a worker waiting on you (curious) looks up bright and wide, not
 * suspicious.
 */
const POSES: Record<Exclude<WorkerMood, 'dizzy' | 'cool'>, PoseSpec | [PoseSpec, PoseSpec]> = {
  neutral: { shape: () => capsule(...SLIT), tilt: LEAN },
  // Bright and attentive: a little bigger and more upright, looking at you.
  curious: { shape: () => capsule(10.2, 17.6), tilt: -8, scale: 1.04 },
  // Smiling eyes: the slits bend into arches.
  happy: { shape: () => arch(14.5, 8.6, 5.6), tilt: -6 },
  // Delight: taller, rounder arches, upright (wf-delight bounces them).
  excited: { shape: () => arch(15, 11, 5.8), tilt: 0 },
  // Wide open: round, a size up.
  surprised: { shape: () => oval(11.6, 16), tilt: -8, scale: 1.06 },
  // Focused, as at work: the slits shorten into a steady look.
  serious: { shape: () => capsule(9.4, 11.6), tilt: LEAN },
  // Pondering: narrowed and leaning further, eyes up and aside (GAZE_BIAS).
  thinking: { shape: () => capsule(9, 12.6), tilt: -28 },
  // The inner ends raised, / \, and smaller: a hurt look.
  sad: { shape: () => capsule(9, 12), tilt: 20, tiltRight: -20 },
  // Like sad, taller and more upright: anxious.
  worried: { shape: () => capsule(9.4, 15), tilt: 22, tiltRight: -22 },
  // The inner ends pulled down, \ /.
  angry: { shape: () => capsule(9.6, 12), tilt: -28, tiltRight: 28 },
  // Heavy-lidded: the slits sink to short, flat ovals.
  sleepy: { shape: () => capsule(12.6, 6), tilt: -6 },
  // Shut, content: thin curves dipping down, ∪, so falling asleep is the
  // sleepy ovals closing.
  asleep: { shape: () => arch(13, 4.4, 3.4), tilt: 180 },
  // Stopped: an × each.
  dead: { shape: () => cross(12.6, 4.4), tilt: 0 },
  // A heart each (wf-beat beats them).
  love: { shape: () => heart(16.5), tilt: 0 },
  // Squeezed shut with laughter: > <.
  laughing: [
    { shape: () => chevron(11.6, 14.6, 4.6, true), tilt: 0 },
    { shape: () => chevron(11.6, 14.6, 4.6, false), tilt: 0 }
  ]
}

const cache = new Map<string, string>()

/**
 * A mood's outline for one eye (side 0 the left, 1 the right), leaned and
 * sized, as an SVG path. Every mood's path has the same commands, so the
 * face can ease one into the next (a CSS transition on `d`). Dizzy and cool
 * are drawn their own way.
 */
export function eyePath(mood: WorkerMood, side: number): string {
  const key = `${mood}:${side}`
  const cached = cache.get(key)
  if (cached) return cached
  const spec = POSES[mood as keyof typeof POSES] ?? POSES.neutral
  const one = Array.isArray(spec) ? spec[side] : spec
  const tilt = ((side === 1 && one.tiltRight !== undefined ? one.tiltRight : one.tilt) * Math.PI) / 180
  const k = one.scale ?? 1
  const cos = Math.cos(tilt) * k
  const sin = Math.sin(tilt) * k
  // Leaned before resampling, so every outline starts from the point on top
  // as it is finally drawn: then a slit and the ∪ of closed eyes morph point
  // to nearby point, instead of each point crossing the eye to its partner.
  const d = smooth(resample(one.shape().map(([x, y]) => [x * cos - y * sin, x * sin + y * cos] as Point)))
  cache.set(key, d)
  return d
}

/** Where the eyes sit: the left eye's centre and size, and the right's. */
export interface SlitPlacement {
  x: [number, number]
  y: [number, number]
  scale: [number, number]
}

/**
 * Where the two eyes sit on a body whose own eye line is `eyes`: drawn in
 * close, set high and toward the right, the right eye a touch higher and
 * smaller, as on a face turned a little up and away, glancing at you.
 */
export function slitPlacement(eyes: { x: [number, number]; y: number; scale: number }): SlitPlacement {
  const s = eyes.scale
  const cx = (eyes.x[0] + eyes.x[1]) / 2 + 6 * s
  const gap = 18.5 * s
  const y = eyes.y - 5 * s
  return { x: [cx - gap / 2, cx + gap / 2], y: [y + 2 * s, y - 2 * s], scale: [s * 1.08, s * 1.02] }
}
