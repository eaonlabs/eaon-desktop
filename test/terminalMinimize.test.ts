import { test } from 'node:test'
import assert from 'node:assert/strict'
import { minimizedPanes, openPanes, withMinimized, type TerminalPaneSpec } from '../src/shared/terminals'
import { CYCLE_MS, STEP_MS, phaseAt } from '../src/renderer/src/lib/motionClock'

/**
 * Minimizing an ADE terminal (it goes under the grid as a chip and keeps
 * running), and the clock the working indicators move on instead of CSS
 * animations that redrew the window at the screen's rate.
 */

const panes: TerminalPaneSpec[] = [
  { id: 'a', name: 'Ana', agent: 'claude' },
  { id: 'b', name: 'Ben', agent: 'codex', minimized: true },
  { id: 'c', name: 'Cy', agent: 'shell', tab: 'review' }
]

test('the grid has the terminals that are not minimized, the chips the rest, each in its order', () => {
  assert.deepEqual(
    openPanes(panes).map((p) => p.id),
    ['a', 'c']
  )
  assert.deepEqual(
    minimizedPanes(panes).map((p) => p.id),
    ['b']
  )
})

test('minimizing marks the one terminal; bringing it back takes the mark off rather than saving false', () => {
  const tucked = withMinimized(panes, 'a', true)
  assert.equal(tucked.find((p) => p.id === 'a')?.minimized, true)
  // Everything else is the same object, its place in the grid unchanged.
  assert.equal(tucked[1], panes[1])
  assert.equal(tucked[2], panes[2])
  assert.deepEqual(
    tucked.map((p) => p.id),
    ['a', 'b', 'c']
  )

  const back = withMinimized(panes, 'b', false)
  assert.equal('minimized' in back[1], false, 'a pane brought back saves as it was before it was ever minimized')
  assert.deepEqual(back[1], { id: 'b', name: 'Ben', agent: 'codex' })
})

test('minimizing what is already minimized, or a pane that is not there, changes nothing', () => {
  assert.equal(withMinimized(panes, 'b', true), panes)
  assert.equal(withMinimized(panes, 'a', false), panes)
  assert.equal(withMinimized(panes, 'nobody', true), panes)
})

test('the motion clock steps through its cycle ten times a second, every indicator on the same step', () => {
  assert.equal(STEP_MS, 100)
  const steps = CYCLE_MS / STEP_MS
  assert.equal(phaseAt(0), 0)
  assert.equal(phaseAt(STEP_MS - 1), 0, 'within a step it holds still')
  assert.equal(phaseAt(STEP_MS), Math.round((1 / steps) * 10_000) / 10_000)
  assert.equal(phaseAt(CYCLE_MS / 2), 0.5)
  assert.equal(phaseAt(CYCLE_MS - 1), Math.round(((steps - 1) / steps) * 10_000) / 10_000)
  assert.equal(phaseAt(CYCLE_MS), 0, 'and starts the cycle again')
  assert.equal(phaseAt(5 * CYCLE_MS + STEP_MS * 3), phaseAt(STEP_MS * 3))
  // Only so many distinct values, so a frame is drawn only when one changes.
  const seen = new Set<number>()
  for (let t = 0; t < CYCLE_MS * 3; t += 7) seen.add(phaseAt(t))
  assert.equal(seen.size, steps)
  for (const v of seen) assert.ok(v >= 0 && v < 1)
})
