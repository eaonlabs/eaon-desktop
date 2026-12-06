import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ReasoningEffort } from '../src/renderer/src/components/composer/ReasoningEffort'
import { RADIUS, TRACK, centerFor, shellGeom, shellPath, tickHeight } from '../src/renderer/src/components/composer/reasoningEffortShape'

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

test('the top level is marked for its deeper fill; nothing of its arrival is there until it is chosen here', () => {
  const top = html(['Low', 'Medium', 'High', 'Max'], 3)
  assert.match(top, /class="reasoning-effort" data-dragging="false" data-top=""/)
  assert.doesNotMatch(html(['Low', 'Medium', 'High', 'Max'], 2), /data-top/)
  // Opened already on it: the deeper fill, but no shine, ring, pop or flash.
  assert.doesNotMatch(top, /reasoning-effort__shine|reasoning-effort__ring|data-pop|data-flash/)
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
