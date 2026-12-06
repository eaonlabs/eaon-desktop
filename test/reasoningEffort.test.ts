import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ReasoningEffort } from '../src/renderer/src/components/composer/ReasoningEffort'
import { RADIUS, TRACK, centerFor, shellGeom, shellPath, tickHeight } from '../src/renderer/src/components/composer/reasoningEffortShape'
import { CHARGE_MS, grid, pixelFrame, type PixelScene } from '../src/renderer/src/components/composer/reasoningEffortPixels'

/** The stepped reasoning slider in the model picker (composer/ReasoningEffort.tsx). */
const html = (labels: string[], value: number): string =>
  renderToStaticMarkup(createElement(ReasoningEffort, { labels, value, model: 'Opus 4.7', onChange: () => {} }))

test('it reads as a slider with the model and the level, a tick for each level, the label folded away at rest', () => {
  const out = html(['Low', 'Medium', 'High', 'Extra high'], 1)
  assert.match(out, /role="slider"/)
  assert.match(out, /aria-valuemax="3"/)
  assert.match(out, /aria-valuenow="1"/)
  assert.match(out, /aria-valuetext="Opus 4.7 Medium"/)
  assert.equal(out.match(/reasoning-effort__tick/g)?.length, 4)
  assert.match(out, /data-dragging="false"/)
  assert.match(out, /reasoning-effort__label" style="[^"]*opacity:0/)
  assert.match(out, /reasoning-effort__model">Opus 4.7</)
  assert.match(out, /reasoning-effort__level">Medium</)
})

test('a model with two or seven levels gets that many ticks, rising from the lowest to the highest', () => {
  assert.match(html(['Off', 'High'], 0), /aria-valuemax="1"/)
  const seven = html(['Off', 'Minimal', 'Low', 'Medium', 'High', 'Extra high', 'Max'], 6)
  assert.match(seven, /aria-valuemax="6"/)
  assert.match(seven, /aria-valuetext="Opus 4.7 Max"/)
  assert.equal(seven.match(/reasoning-effort__tick/g)?.length, 7)
  assert.deepEqual([0, 1, 2, 3].map((i) => tickHeight(i, 4)), [4.8, 6.4, 8, 9.6])
  assert.equal(tickHeight(6, 7), 9.6)
})

test('the top level is marked, with a canvas for its pixels; below it, not', () => {
  const top = html(['Low', 'Medium', 'High', 'Max'], 3)
  assert.match(top, /class="reasoning-effort" data-dragging="false" data-top=""/)
  assert.match(top, /<canvas class="reasoning-effort__pixels"/)
  assert.doesNotMatch(html(['Low', 'Medium', 'High', 'Max'], 2), /data-top/)
})

// A control drawn 1.2× on a 2× screen: 2.4 device pixels to a unit, the fill at the top level.
const scene: PixelScene = { width: Math.round(224 * 2.4), height: Math.round(52 * 2.4), scale: 2.4, fillW: 224, thumbX: 205 }

test('the pixels sit on a grid of whole device pixels, inside the track, while the fill charges and once it has', () => {
  const { cell, top, rows } = grid(scene)
  assert.equal(cell, 6)
  for (const t of [100, 300, 600, CHARGE_MS]) {
    for (const px of pixelFrame(scene, t).filter((p) => p.inFill)) {
      assert.equal(px.x % cell, 0, `on the grid across at ${t}ms`)
      assert.ok(Number.isInteger(px.y) && px.y >= top && px.y < top + rows * cell, `inside the track at ${t}ms`)
    }
  }
})

test('charging: nothing past the front yet, and the front itself all lit, white', () => {
  const { cell, cols, rows } = grid(scene)
  const t = CHARGE_MS * 0.2
  const front = (0.2 / 0.45) * cols
  const pixels = pixelFrame(scene, t)
  assert.ok(pixels.every((p) => !p.inFill || p.x / cell <= front), 'nothing past the front')
  const atFront = pixels.filter((p) => p.inFill && p.x / cell === Math.floor(front))
  assert.equal(atFront.length, rows)
  assert.ok(atFront.every((p) => p.color === '#ffffff' && p.alpha === 1))
})

test('sparks jump out above the track from by the handle, then are gone', () => {
  const { top } = grid(scene)
  const mid = pixelFrame(scene, CHARGE_MS * 0.6).filter((p) => !p.inFill)
  assert.ok(mid.length > 0, 'sparks mid-charge')
  assert.ok(mid.some((p) => p.y < top), 'some above the track')
  assert.ok(mid.every((p) => Math.abs(p.x - scene.thumbX * scene.scale) < 120), 'near the handle')
  assert.equal(pixelFrame(scene, CHARGE_MS * 0.2).filter((p) => !p.inFill).length, 0, 'none before the charge reaches the handle')
  assert.equal(pixelFrame(scene, CHARGE_MS).filter((p) => !p.inFill).length, 0, 'none once settled')
})

test('settled: a still texture, denser toward the handle, the same every time it is drawn', () => {
  const { cell, cols } = grid(scene)
  const settled = pixelFrame(scene, CHARGE_MS)
  const left = settled.filter((p) => p.x / cell < cols / 2).length
  const right = settled.length - left
  assert.ok(right > left * 2, `denser toward the handle: ${left} | ${right}`)
  assert.deepEqual(pixelFrame(scene, CHARGE_MS + 5000), settled, 'it does not move')
})

test('the levels run from one end cap to the other', () => {
  assert.equal(centerFor(0, 4), RADIUS)
  assert.equal(centerFor(3, 4), TRACK - RADIUS)
  assert.equal(centerFor(1, 3), TRACK / 2)
})

test('at rest the outline is the plain pill; dragged, the shoulder rises out of its top over the handle', () => {
  const rest = shellPath(100, 0, 60)
  assert.doesNotMatch(rest, /C/, 'no curves: just the pill')
  const up = shellPath(100, 1, 60)
  assert.match(up, /C/)
  // Fully up, its flat top is at the top of the box, 20 above the track.
  assert.match(up, / 0\.00C| 0\.00H|0\.00$/)
  const half = shellPath(100, 0.5, 60)
  assert.match(half, / 10\.00/, 'half up, half as high')
})

test('near either end the shoulder stays on the track, its feet tilting onto the end caps', () => {
  for (const cx of [RADIUS, TRACK - RADIUS]) {
    const g = shellGeom(cx, 60)
    assert.ok(g.topL >= RADIUS - 1 && g.topR <= TRACK - RADIUS + 1, `on the track at ${cx}: ${g.topL}..${g.topR}`)
    assert.ok(g.phiL > 0 || g.phiR > 0, 'a foot tilts onto the cap')
  }
  const middle = shellGeom(TRACK / 2, 60)
  assert.equal(middle.phiL, 0)
  assert.equal(middle.phiR, 0)
  assert.equal((middle.topL + middle.topR) / 2, TRACK / 2, 'centred over the handle')
})
