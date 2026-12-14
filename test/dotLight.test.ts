import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PITCH, cover, developed, lattice, light, pictureRadius, radiusFor, tint } from '../src/renderer/src/components/agent/dotLight'

test('the dots cover the whole tile, a honeycomb a pitch apart', () => {
  const dots = lattice(380, 380)
  assert.ok(dots.length > 5000 && dots.length < 8000, `${dots.length} dots`)
  assert.ok(dots.every((d) => d.d >= 0 && d.d <= 1))
  // Odd rows sit half a step over.
  const rows = [...new Set(dots.map((d) => d.y))]
  const second = dots.filter((d) => d.y === rows[1])
  assert.equal(second[0].x, PITCH / 2)
  assert.equal(lattice(0, 100).length, 0)
})

test('the light stays between dark and full, and falls away at the edges', () => {
  for (let t = 0; t < 60; t += 3.7) {
    for (let u = 0; u <= 1; u += 0.1) {
      for (let v = 0; v <= 1; v += 0.1) {
        const l = light(u, v, t)
        assert.ok(l >= 0 && l <= 1, `light ${l} at ${u},${v},${t}`)
      }
    }
    assert.equal(light(0, 0.5, t), 0, 'nothing on the very edge')
  }
  // It moves: the same spot is lit differently a few seconds apart.
  assert.notEqual(light(0.5, 0.5, 10).toFixed(3), light(0.5, 0.5, 14).toFixed(3))
  assert.ok(tint(0.3, 0.6, 5) >= -1 && tint(0.3, 0.6, 5) <= 1)
})

test('brighter dots are bigger, and none touch while the image is being made', () => {
  assert.ok(radiusFor(1) > radiusFor(0))
  assert.ok(radiusFor(1) * 2 < PITCH, 'a gap between neighbours at full light')
})

test('the picture develops from the middle out, and has reached every dot by the end', () => {
  const [middle] = lattice(100, 100).sort((a, b) => a.d - b.d)
  const corner = { x: 0, y: 0, u: 0, v: 0, d: 1 }
  assert.ok(developed(middle, 0.3) > developed(corner, 0.3))
  assert.equal(developed(corner, 0), 0)
  assert.equal(developed(corner, 1), 1)
  assert.equal(developed(middle, 1), 1)
  // Fully developed, neighbouring dots overlap, so no gap is left anywhere in the honeycomb.
  assert.ok(pictureRadius(1) > PITCH / Math.sqrt(3))
})

test('the picture is drawn the way object-fit: cover places it', () => {
  // A wide picture in a square tile: full height, cropped at the sides, centred.
  assert.deepEqual(cover(200, 100, 100, 100), { x: -50, y: 0, w: 200, h: 100 })
  // A tall one in a wide tile: full width, cropped top and bottom.
  assert.deepEqual(cover(100, 400, 200, 200), { x: 0, y: -300, w: 200, h: 800 })
  assert.deepEqual(cover(0, 0, 50, 50), { x: 0, y: 0, w: 50, h: 50 })
})
