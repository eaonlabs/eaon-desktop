import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MARK_CELLS, cellHash, markCells, stripCells } from '../src/renderer/src/components/whatsNew/hero'

/**
 * The What's New banner (whatsNew/hero.ts): Eaon's mark as a grid of squares,
 * and one square per change, by group, for the strip under the count.
 */

// The mark's shape without a canvas: the circle, less its two slots on the right.
const inMark = (x: number, y: number): boolean => (x - 100) ** 2 + (y - 100) ** 2 < 100 ** 2 && !(x > 103 && ((y > 50 && y < 80) || (y > 120 && y < 150)))

test('the mark as squares: a round shape on the grid, with its two slots open on the right', () => {
  const cells = markCells(inMark)
  assert.ok(cells.length > 300 && cells.length < 470, `about a circle's worth of the ${MARK_CELLS ** 2}: ${cells.length}`)
  assert.ok(cells.every((c) => c.col >= 0 && c.col < MARK_CELLS && c.row >= 0 && c.row < MARK_CELLS))
  const at = (col: number, row: number): boolean => cells.some((c) => c.col === col && c.row === row)
  // A row through the upper slot is filled on the left and open on the right; the bar between the slots is whole.
  const slotRow = Math.floor((65 / 200) * MARK_CELLS)
  const barRow = Math.floor((100 / 200) * MARK_CELLS)
  assert.equal(at(4, slotRow), true)
  assert.equal(at(MARK_CELLS - 4, slotRow), false)
  assert.equal(at(MARK_CELLS - 4, barRow), true)
})

test('the order the squares print in is fixed, spread across the steps', () => {
  assert.equal(cellHash(7), cellHash(7))
  const values = Array.from({ length: 400 }, (_, i) => cellHash(i))
  assert.ok(values.every((v) => v >= 0 && v < 1))
  const early = values.filter((v) => v < 0.5).length
  assert.ok(early > 150 && early < 250, `about half print in the first half: ${early}`)
})

test('the strip: a square a change, by group in their order; a long release shares 60 in proportion, every group keeping one', () => {
  assert.deepEqual(stripCells([{ kind: 'new', count: 2 }, { kind: 'better', count: 1 }, { kind: 'fixed', count: 3 }]), ['new', 'new', 'better', 'fixed', 'fixed', 'fixed'])
  assert.deepEqual(stripCells([{ kind: 'new', count: 0 }, { kind: 'fixed', count: 1 }]), ['fixed'], 'an empty group has none')
  const long = stripCells([{ kind: 'new', count: 100 }, { kind: 'better', count: 50 }, { kind: 'fixed', count: 1 }])
  assert.ok(long.length <= 61, `about 60: ${long.length}`)
  assert.equal(long.filter((k) => k === 'fixed').length, 1, 'the one fix still shows')
  assert.ok(long.filter((k) => k === 'new').length > long.filter((k) => k === 'better').length)
})
