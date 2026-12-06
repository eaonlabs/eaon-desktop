import type { NoteGroupKind } from '@shared/releaseNotes'

/**
 * The What's New banner's drawing (UpdateNotes.tsx): Eaon's mark as a grid of
 * squares, and one square per change for the strip under the count.
 */

/** Eaon's mark (its 200 × 200 drawing), filled even-odd. */
export const MARK = 'M186.6 50A100 100 0 1 0 186.6 150H103A15 15 0 0 1 103 120H197.98A100 100 0 0 0 197.98 80H103A15 15 0 0 1 103 50Z'
/** The mark as a grid of this many squares a side, printed in this many steps this far apart. */
export const MARK_CELLS = 24
export const PRINT_STEPS = 12
export const PRINT_STEP_MS = 40
/** At most this many squares in the strip; a long release's groups share them in proportion. */
export const STRIP_MAX = 60

/** A fixed number in [0, 1) for a cell, so each keeps its place in the order it prints in. */
export function cellHash(i: number): number {
  const n = Math.sin(i * 127.1 + 311.7) * 43758.5453
  return n - Math.floor(n)
}

/** Which of the grid's cells are inside the mark, given a test for a point in its drawing. */
export function markCells(inside: (x: number, y: number) => boolean, cells = MARK_CELLS): { col: number; row: number }[] {
  const out: { col: number; row: number }[] = []
  const size = 200 / cells
  for (let row = 0; row < cells; row++) for (let col = 0; col < cells; col++) if (inside((col + 0.5) * size, (row + 0.5) * size)) out.push({ col, row })
  return out
}

/** One square per change, by group, in the order the groups come; a long release's scaled down to `max`, every group keeping one at least. */
export function stripCells(groups: { kind: NoteGroupKind; count: number }[], max = STRIP_MAX): NoteGroupKind[] {
  const total = groups.reduce((n, g) => n + g.count, 0)
  const scale = total > max ? max / total : 1
  return groups.flatMap((g) => (g.count > 0 ? Array<NoteGroupKind>(Math.max(1, Math.round(g.count * scale))).fill(g.kind) : []))
}

