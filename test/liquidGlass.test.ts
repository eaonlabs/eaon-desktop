import { test } from 'node:test'
import assert from 'node:assert/strict'
import { glassMaps } from '../src/renderer/src/components/seeThrough/liquidGlass'
import { GLASS_DEFAULT, liquidFactors } from '@shared/glass'
import { repairSettings } from '../src/main/storeRepair'

/*
 * Liquid glass's maps (components/seeThrough/liquidGlass.ts): what the
 * card's filter bends by, and where its rim is. Pure, so driven directly.
 */

const W = 200
const H = 100
const R = 20
const { bend, rim, scale } = glassMaps(W, H, R)
const at = (pixels: Uint8ClampedArray, x: number, y: number): number[] => [...pixels.slice((y * W + x) * 4, (y * W + x) * 4 + 4)]
/** How far, in pixels, the picture under (x, y) comes from, as feDisplacementMap reads the map. */
const offset = (x: number, y: number): [number, number] => {
  const [r, g] = at(bend, x, y)
  return [scale * (r / 255 - 0.5), scale * (g / 255 - 0.5)]
}

test('the middle of the card does not move, and is grey, which colour management leaves as it is', () => {
  assert.deepEqual(at(bend, W / 2, H / 2), [128, 128, 128, 255])
  assert.deepEqual(at(rim, W / 2, H / 2), [0, 0, 0, 255])
  const [dx, dy] = offset(W / 2, H / 2)
  assert.ok(Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5, `still in the middle (${dx}, ${dy})`)
})

test('at each edge the picture comes from further in, most at the very edge', () => {
  const mid = Math.floor(H / 2)
  assert.ok(offset(0, mid)[0] > 5, 'the left edge shows what is to its right')
  assert.ok(offset(W - 1, mid)[0] < -5, 'the right edge, what is to its left')
  assert.ok(offset(W / 2, 0)[1] > 5, 'the top edge, what is below it')
  assert.ok(offset(W / 2, H - 1)[1] < -5, 'the bottom edge, what is above it')
  assert.ok(offset(0, mid)[0] > offset(4, mid)[0], 'the bend falls off going in')
  assert.ok(offset(0, mid)[0] < 12, 'a gentle pull, a few pixels, not a smear from far in')
  // A corner bends along its diagonal, in toward the middle.
  const [cx, cy] = offset(3, 3)
  assert.ok(cx > 0 && cy > 0, `the top left corner pulls in both ways (${cx}, ${cy})`)
})

test('the rim map is grey, white at the edge and black a little way in', () => {
  for (const [x, y] of [[0, H / 2], [6, H / 2], [W / 2, 3], [30, 30]]) {
    const [r, g, b] = at(rim, x, y)
    assert.ok(r === g && g === b, `grey at (${x}, ${y})`)
  }
  assert.ok(at(rim, 0, H / 2)[0] > 200, 'white at the edge')
  assert.equal(at(rim, 20, H / 2)[0], 0, 'black further in')
})

test('the picture curves round the edge but never folds over itself: where it comes from keeps moving in', () => {
  const mid = Math.floor(H / 2)
  let last = -Infinity
  for (let x = 0; x < 40; x++) {
    const from = x + offset(x, mid)[0]
    assert.ok(from > last - 0.75, `at ${x}px in, the picture comes from ${from.toFixed(2)}, after ${last.toFixed(2)}`)
    last = from
  }
})

test('a small card gets a lens of its own size, not one that reaches past its middle', () => {
  const small = glassMaps(30, 30, 8)
  assert.ok(small.scale / 2 < 15, `${small.scale}`)
})

test('the setting: 50 is the design’s own, 0 is off, 100 the most; an unknown look is Frosted', () => {
  assert.deepEqual(liquidFactors({ blur: 50, transparency: 50 }), { strength: 1, look: 'frosted' })
  assert.deepEqual(liquidFactors({ blur: 50, transparency: 50, liquid: 0, liquidLook: 'clear' }), { strength: 0, look: 'clear' })
  assert.deepEqual(liquidFactors({ blur: 50, transparency: 50, liquid: 100, liquidLook: 'crystal' }), { strength: 2, look: 'crystal' })
  assert.equal(liquidFactors({ blur: 50, transparency: 50, liquid: 400 }).strength, 2, 'held to the slider’s range')
  assert.equal(liquidFactors({ blur: 50, transparency: 50, liquidLook: 'wobbly' as never }).look, 'frosted')
  assert.equal(GLASS_DEFAULT.liquid, 50)
})

test('a weaker setting pulls less; a stronger one, or Crystal, widens the lens; none of them fold the picture', () => {
  const pullAt = (maps: ReturnType<typeof glassMaps>, x: number): number => maps.scale * (maps.bend[(50 * W + x) * 4] / 255 - 0.5)
  const weak = glassMaps(W, H, R, 0.25)
  const normal = glassMaps(W, H, R)
  const strong = glassMaps(W, H, R, 2)
  const crystal = glassMaps(W, H, R, 1, 1.6)
  assert.ok(pullAt(weak, 0) < pullAt(normal, 0), 'weaker pulls less at the edge')
  assert.ok(pullAt(strong, 12) > pullAt(normal, 12), 'stronger reaches further in')
  assert.ok(pullAt(crystal, 14) > pullAt(normal, 14), 'Crystal reaches further in')
  for (const maps of [weak, normal, strong, crystal]) {
    let last = -Infinity
    for (let x = 0; x < 45; x++) {
      const from = x + pullAt(maps, x)
      assert.ok(from > last - 0.75, `no fold at ${x}px`)
      last = from
    }
  }
})

test('saved settings out of range or unknown are dropped, so the defaults fill in', () => {
  const repaired = repairSettings({ appearance: { glass: { blur: 50, transparency: 50, liquid: 900, liquidLook: 'wobbly' } } }, { appearance: { glass: { ...GLASS_DEFAULT } } })
  const glass = (repaired?.value as { appearance: { glass: Record<string, unknown> } }).appearance.glass
  assert.equal(glass.liquid, undefined)
  assert.equal(glass.liquidLook, undefined)
  assert.equal(glass.blur, 50)
})
