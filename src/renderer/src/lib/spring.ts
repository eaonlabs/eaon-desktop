/**
 * A spring, as a CSS / Web Animations `linear()` easing and the time it takes
 * to settle: for motion with some weight to it, like a folder springing open.
 * Less damping than critical (damping < 2·√(stiffness·mass)) overshoots a
 * little and comes back; the more damping, the less it does.
 */
export interface Spring {
  easing: string
  /** Milliseconds, until it stays within 0.1% of where it ends. */
  duration: number
}

export function spring({ stiffness, damping, mass = 1, samples = 48 }: { stiffness: number; damping: number; mass?: number; samples?: number }): Spring {
  const w0 = Math.sqrt(stiffness / mass)
  const zeta = damping / (2 * Math.sqrt(stiffness * mass))
  const at = (t: number): number => {
    if (zeta < 1) {
      const wd = w0 * Math.sqrt(1 - zeta * zeta)
      return 1 - Math.exp(-zeta * w0 * t) * (Math.cos(wd * t) + ((zeta * w0) / wd) * Math.sin(wd * t))
    }
    // Critically damped (and stiffer than that, near enough).
    return 1 - Math.exp(-w0 * t) * (1 + w0 * t)
  }
  let settled = 0
  for (let t = 0; t < 5; t += 0.001) if (Math.abs(1 - at(t)) > 0.001) settled = t
  const end = settled + 0.001
  const values = Array.from({ length: samples + 1 }, (_, i) => (i === samples ? 1 : Number(at((i / samples) * end).toFixed(4))))
  return { easing: `linear(${values.join(', ')})`, duration: Math.round(end * 1000) }
}

/** Whether Eaon's Appearance → Reduce motion is on (it follows the system's when set to). */
export function motionReduced(): boolean {
  return document.body.dataset.reduceMotion === 'on'
}
