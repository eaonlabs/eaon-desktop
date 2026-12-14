import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createSea, type SeaFrame, type SeaPaint } from '../src/shared/asciiSea'

/**
 * Eaon's live wallpapers, without the drawing (shared/asciiSea.ts): the
 * creatures, how they move, and which cells they cover. A screen of about
 * 1500 × 950 points is 108 × 68 cells.
 */

const COLS = 108
const ROWS = 68

/** Runs a sea on for `seconds`, a twelfth of a second at a time, as the page does. */
function run(sea: ReturnType<typeof createSea>, seconds: number, each?: (frame: SeaFrame) => void): void {
  for (let t = 0; t < seconds; t += 1 / 12) {
    sea.step(1 / 12)
    if (each) each(sea.frame())
  }
}

test('the same seed and the same steps give the same frames', () => {
  const a = createSea('shoal', COLS, ROWS, 42)
  const b = createSea('shoal', COLS, ROWS, 42)
  run(a, 5)
  run(b, 5)
  assert.deepEqual(a.frame(), b.frame())
  const c = createSea('shoal', COLS, ROWS, 43)
  run(c, 5)
  assert.notDeepEqual(c.frame().cells, a.frame().cells, 'another seed, another sea')
})

test('every cell is on the grid, once, with one character, a shade and how much is covered', () => {
  for (const id of ['reef', 'shoal'] as const) {
    const sea = createSea(id, COLS, ROWS)
    run(sea, 8, (frame) => {
      const seen = new Set<number>()
      for (const c of frame.cells) {
        assert.ok(c.col >= 0 && c.col < COLS && c.row >= 0 && c.row < ROWS, `${id}: ${c.col},${c.row} on the grid`)
        const i = c.row * COLS + c.col
        assert.ok(!seen.has(i), `${id}: one creature's cell where two overlap`)
        seen.add(i)
        assert.equal([...c.glyph].length, 1)
        assert.ok(c.tone >= 0 && c.tone <= 1 && c.cover > 0 && c.cover <= 1)
      }
      for (const i of frame.shadow) assert.ok(!seen.has(i) && i >= 0 && i < COLS * ROWS, 'a shadow lies only where no creature is')
      for (const s of frame.specks) assert.ok(s.light >= 0 && s.light <= 1)
    })
  }
})

test('Shoal is sharks; Reef is turtles, fish, jellyfish, flowers and bubbles', () => {
  const paints = (id: 'reef' | 'shoal'): Set<SeaPaint> => {
    const sea = createSea(id, COLS, ROWS)
    const found = new Set<SeaPaint>()
    run(sea, 30, (frame) => frame.cells.forEach((c) => found.add(c.paint)))
    return found
  }
  assert.deepEqual([...paints('shoal')], ['shark'])
  const reef = paints('reef')
  for (const part of ['shell', 'seam', 'skin', 'jelly', 'petal', 'pistil', 'bubble'] as const) assert.ok(reef.has(part), `Reef has ${part}`)
  assert.ok(['coral', 'pearl', 'violet'].some((p) => reef.has(p as SeaPaint)), 'and fish')
})

test('a shark is a creature-sized shape on screen: tens of cells, wider in the middle than at the edge', () => {
  const sea = createSea('shoal', COLS, ROWS)
  run(sea, 2)
  const frame = sea.frame()
  const solid = frame.cells.filter((c) => c.cover >= 0.6)
  assert.ok(solid.length > 60, `sharks cover a fair few cells (${solid.length})`)
  assert.ok(solid.length < COLS * ROWS * 0.35, 'but leave most of the screen to the water')
  // Their middles are shaded deeper than their edges.
  const middle = solid.filter((c) => c.tone > 0.6).length
  const edge = frame.cells.filter((c) => c.tone < 0.3).length
  assert.ok(middle > 0 && edge > 0)
})

test('creatures leave the screen and come back, but never wander off for good', () => {
  for (const id of ['reef', 'shoal'] as const) {
    const sea = createSea(id, COLS, ROWS, 5)
    const onScreen = sea.heads().map(() => 0)
    let frames = 0
    // Ten minutes.
    for (let t = 0; t < 600; t += 0.25) {
      sea.step(0.25)
      frames++
      sea.heads().forEach((h, i) => {
        assert.ok(h.x > -COLS * 0.6 && h.x < COLS * 1.6 && h.y > -ROWS * 0.6 && h.y < ROWS * 1.6, `${id}: creature ${i} stays near (${h.x.toFixed(1)}, ${h.y.toFixed(1)})`)
        if (h.x >= 0 && h.x < COLS && h.y >= 0 && h.y < ROWS) onScreen[i]++
      })
    }
    onScreen.forEach((n, i) => assert.ok(n / frames > 0.4, `${id}: creature ${i} is on screen most of the time (${Math.round((n / frames) * 100)}%)`))
  }
})

test('it moves: frames a second apart differ, and a long pause counts as only half a second', () => {
  const sea = createSea('shoal', COLS, ROWS)
  run(sea, 1)
  const before = JSON.stringify(sea.frame().cells)
  run(sea, 1)
  assert.notEqual(JSON.stringify(sea.frame().cells), before)
  const at = sea.time
  sea.step(60)
  assert.ok(Math.abs(sea.time - at - 0.5) < 1e-9, `a minute away moves it on half a second (${sea.time - at})`)
  sea.step(-1)
  assert.ok(Math.abs(sea.time - at - 0.5) < 1e-9, 'and never back')
})

test('a frame is cheap enough to draw a dozen times a second', () => {
  for (const id of ['reef', 'shoal'] as const) {
    // A large screen: 2560 × 1440 points.
    const sea = createSea(id, 183, 103)
    run(sea, 1)
    const start = performance.now()
    for (let i = 0; i < 60; i++) {
      sea.step(1 / 12)
      sea.frame()
    }
    const each = (performance.now() - start) / 60
    assert.ok(each < 20, `${id}: ${each.toFixed(1)} ms a frame`)
  }
})
