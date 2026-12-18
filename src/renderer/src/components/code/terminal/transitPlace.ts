/**
 * Where the run transit card sits over a terminal (TerminalTransit.tsx), so
 * it never hides output the person is reading.
 *
 * The card goes where the terminal's rows are empty under it: the top right
 * corner first, else the bottom right, below the output and clear of the
 * prompt. When both would cover text it folds into a one-line strip in the
 * pane's header, which covers nothing. Pure, so the tests read it as the pane
 * does: the caller measures the screen in cells and hands over how far each
 * row's text reaches.
 *
 * It moves only once a change has lasted: away from a spot that now covers
 * text after a moment, back to a roomier one only after a longer wait, so
 * output streaming past doesn't make the card hop.
 */

export type TransitSpot = 'top' | 'bottom' | 'header'

/** The terminal's screen as cells: how far each row's text reaches, and the cursor's row. */
export interface ScreenGrid {
  cols: number
  rows: number
  /** For each row on screen, the cells its text takes from the left (0 for an empty row). */
  used: number[]
  /** The cursor's row on screen, or -1 when it is scrolled out of view. */
  cursor: number
}

/** The cells a card would cover: rows `fromRow` to `toRow`, from column `fromCol` to the right edge. */
export interface CellBox {
  fromRow: number
  toRow: number
  fromCol: number
}

/** Rows kept clear below the cursor at the bottom: the next lines of output land there. */
export const ROWS_BELOW_CURSOR = 2

/** Whether a card over `box` would hide nothing: every row under it ends a cell short of it, and none is the cursor's. */
export function boxIsClear(grid: ScreenGrid, box: CellBox): boolean {
  if (box.fromRow < 0 || box.toRow >= grid.rows || box.fromRow > box.toRow || box.fromCol < 1) return false
  for (let row = box.fromRow; row <= box.toRow; row++) {
    if (row === grid.cursor) return false
    if ((grid.used[row] ?? 0) > box.fromCol - 1) return false
  }
  // At the bottom, the rows just below the cursor are where output is about to appear.
  if (grid.cursor >= 0 && box.fromRow > grid.cursor && box.fromRow - grid.cursor <= ROWS_BELOW_CURSOR) return false
  return true
}

/** The best spot right now: the top right if it is clear, else the bottom right, else the header. */
export function bestSpot(grid: ScreenGrid, boxes: { top: CellBox; bottom: CellBox }): TransitSpot {
  if (boxIsClear(grid, boxes.top)) return 'top'
  if (boxIsClear(grid, boxes.bottom)) return 'bottom'
  return 'header'
}

/** Where the card is, and a move it is waiting to make. */
export interface Placement {
  spot: TransitSpot
  /** The spot it would rather be in, and since when it has; null when it is where it wants to be. */
  want: { spot: TransitSpot; since: number } | null
}

/** Leaving a spot that now hides text waits this long, so a line flashing past doesn't move it. */
export const LEAVE_COVERED_MS = 400
/** Moving to a roomier spot waits this long, so the card doesn't hop back and forth as output comes and goes. */
export const MOVE_BETTER_MS = 2500

/**
 * The placement after looking again at `now`: `best` is where it would go
 * now, `covering` whether where it is hides text.
 */
export function settlePlacement(previous: Placement | null, best: TransitSpot, covering: boolean, now: number): Placement {
  if (!previous) return { spot: best, want: null }
  if (best === previous.spot) return previous.want ? { spot: previous.spot, want: null } : previous
  const since = previous.want?.spot === best ? previous.want.since : now
  const wait = covering ? LEAVE_COVERED_MS : MOVE_BETTER_MS
  if (now - since >= wait) return { spot: best, want: null }
  return previous.want?.spot === best ? previous : { spot: previous.spot, want: { spot: best, since } }
}

/** A box in pixels, measured from the screen's top left, as the cells it covers. */
export function cellsUnder(px: { top: number; height: number; right: number; width: number }, screen: { width: number; height: number }, grid: Pick<ScreenGrid, 'cols' | 'rows'>): CellBox {
  const cellW = screen.width / Math.max(1, grid.cols)
  const cellH = screen.height / Math.max(1, grid.rows)
  return {
    fromRow: Math.floor(px.top / cellH),
    toRow: Math.min(grid.rows - 1, Math.ceil((px.top + px.height) / cellH) - 1),
    fromCol: Math.floor((screen.width - px.right - px.width) / cellW)
  }
}
