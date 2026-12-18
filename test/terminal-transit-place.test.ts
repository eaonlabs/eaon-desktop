import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bestSpot, boxIsClear, cellsUnder, LEAVE_COVERED_MS, MOVE_BETTER_MS, settlePlacement, type ScreenGrid } from '../src/renderer/src/components/code/terminal/transitPlace'

/**
 * Where the run transit card sits over a terminal: only where the rows under
 * it are empty, top right first, then bottom right below the output, else the
 * header's one-line strip; and it moves only once a change has lasted.
 */

/** A 100×30 screen whose rows reach as far as `used` says (missing rows are empty). */
const grid = (used: Record<number, number>, cursor: number): ScreenGrid => ({ cols: 100, rows: 30, used: Array.from({ length: 30 }, (_, row) => used[row] ?? 0), cursor })
const top = { fromRow: 0, toRow: 7, fromCol: 64 }
const bottom = { fromRow: 22, toRow: 29, fromCol: 64 }

test('a box is clear only when every row under it ends a cell short of it, and none holds the cursor', () => {
  assert.equal(boxIsClear(grid({ 0: 40, 3: 63 }, 10), top), true)
  // Text reaching the card's first column, or its last cell up against it, is covered.
  assert.equal(boxIsClear(grid({ 3: 64 }, 10), top), false)
  assert.equal(boxIsClear(grid({ 3: 100 }, 10), top), false)
  // The cursor's row is never covered, however short: it is the prompt or the live progress line.
  assert.equal(boxIsClear(grid({}, 5), top), false)
  // Just below the cursor is where the next output lands.
  assert.equal(boxIsClear(grid({}, 20), bottom), false)
  assert.equal(boxIsClear(grid({}, 19), bottom), true)
  // Off the screen is never clear.
  assert.equal(boxIsClear(grid({}, 10), { fromRow: 25, toRow: 31, fromCol: 64 }), false)
})

test('top right if it is clear, else bottom right, else the header', () => {
  assert.equal(bestSpot(grid({ 2: 30 }, 12), { top, bottom }), 'top')
  // curl's table runs under the top corner; below the output is empty.
  assert.equal(bestSpot(grid({ 4: 80, 5: 80, 6: 80 }, 6), { top, bottom }), 'bottom')
  // A full screen: long lines everywhere, the cursor at the bottom.
  const full = Object.fromEntries(Array.from({ length: 30 }, (_, row) => [row, 95]))
  assert.equal(bestSpot(grid(full, 29), { top, bottom }), 'header')
})

test('it leaves a spot that covers text after a moment, and moves to a roomier one only after a longer wait', () => {
  let place = settlePlacement(null, 'top', false, 0)
  assert.deepEqual(place, { spot: 'top', want: null })
  // Output now runs under the card: it stays put for a moment, then moves.
  place = settlePlacement(place, 'bottom', true, 1000)
  assert.equal(place.spot, 'top')
  place = settlePlacement(place, 'bottom', true, 1000 + LEAVE_COVERED_MS - 1)
  assert.equal(place.spot, 'top')
  place = settlePlacement(place, 'bottom', true, 1000 + LEAVE_COVERED_MS)
  assert.deepEqual(place, { spot: 'bottom', want: null })
  // The top clears again: it waits the longer while before going back.
  place = settlePlacement(place, 'top', false, 5000)
  assert.equal(settlePlacement(place, 'top', false, 5000 + MOVE_BETTER_MS - 1).spot, 'bottom')
  assert.equal(settlePlacement(place, 'top', false, 5000 + MOVE_BETTER_MS).spot, 'top')
})

test('a change that doesn’t last moves nothing: the wait starts again', () => {
  let place = settlePlacement(null, 'bottom', false, 0)
  place = settlePlacement(place, 'top', false, 100)
  // Back to where it is: the wish is dropped.
  place = settlePlacement(place, 'bottom', false, 2000)
  assert.deepEqual(place, { spot: 'bottom', want: null })
  place = settlePlacement(place, 'top', false, 2100)
  assert.equal(settlePlacement(place, 'top', false, 2100 + MOVE_BETTER_MS - 1).spot, 'bottom')
  // Changing what it wants restarts the clock too.
  place = settlePlacement(place, 'header', false, 3000)
  assert.equal(settlePlacement(place, 'header', false, 3000 + MOVE_BETTER_MS - 1).spot, 'bottom')
})

test('a card in pixels is the cells it covers', () => {
  // 1000×480 px over 100 columns and 30 rows: 10 px a column, 16 px a row.
  assert.deepEqual(cellsUnder({ top: 8, height: 130, right: 10, width: 400 }, { width: 1000, height: 480 }, { cols: 100, rows: 30 }), { fromRow: 0, toRow: 8, fromCol: 59 })
  // A card taller than the rows left ends at the last row.
  assert.equal(cellsUnder({ top: 400, height: 130, right: 10, width: 400 }, { width: 1000, height: 480 }, { cols: 100, rows: 30 }).toRow, 29)
})
