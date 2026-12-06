import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isInside, isShown, parentOf, topLevel, treeKey, type TreeRowInfo } from '../src/renderer/src/components/ide/surfaces/treeKeys'
import { spring } from '../src/renderer/src/lib/spring'

/**
 * The file tree (ide/surfaces/FilesView.tsx): its keys, which rows are on
 * screen, and the spring its folders open on.
 */

// src/ (open) › lib/ (shut), app.ts; README.md
const rows: TreeRowInfo[] = [
  { level: 1, dir: true, open: true },
  { level: 2, dir: true, open: false },
  { level: 2, dir: false, open: false },
  { level: 1, dir: false, open: false }
]

test('↑ ↓ move a row, Home and End go to the ends, and nothing moves past them', () => {
  assert.deepEqual(treeKey(rows, 0, 'ArrowDown'), { kind: 'focus', index: 1 })
  assert.deepEqual(treeKey(rows, 2, 'ArrowUp'), { kind: 'focus', index: 1 })
  assert.deepEqual(treeKey(rows, 1, 'End'), { kind: 'focus', index: 3 })
  assert.deepEqual(treeKey(rows, 3, 'Home'), { kind: 'focus', index: 0 })
  assert.equal(treeKey(rows, 0, 'ArrowUp'), null)
  assert.equal(treeKey(rows, 3, 'ArrowDown'), null)
  assert.equal(treeKey(rows, 0, 'Home'), null, 'already there')
  assert.equal(treeKey(rows, 0, 'a'), null)
})

test('→ opens a shut folder, then goes into it; on a file it does nothing', () => {
  assert.deepEqual(treeKey(rows, 1, 'ArrowRight'), { kind: 'toggle' })
  assert.deepEqual(treeKey(rows, 0, 'ArrowRight'), { kind: 'focus', index: 1 })
  assert.equal(treeKey(rows, 2, 'ArrowRight'), null)
  // An open folder with nothing in it (or not read yet): nowhere to go.
  assert.equal(treeKey([{ level: 1, dir: true, open: true }, { level: 1, dir: false, open: false }], 0, 'ArrowRight'), null)
})

test('← shuts an open folder, or goes up to the folder a row is in', () => {
  assert.deepEqual(treeKey(rows, 0, 'ArrowLeft'), { kind: 'toggle' })
  assert.deepEqual(treeKey(rows, 2, 'ArrowLeft'), { kind: 'focus', index: 0 })
  assert.deepEqual(treeKey(rows, 1, 'ArrowLeft'), { kind: 'focus', index: 0 }, 'a shut folder goes up too')
  assert.equal(treeKey(rows, 3, 'ArrowLeft'), null, 'at the top already')
})

test('which rows are on screen: every folder between them and the top is open', () => {
  const root = '/p'
  assert.equal(parentOf('/p/src/app.ts'), '/p/src')
  assert.equal(parentOf('C:\\p\\src\\app.ts'), 'C:\\p\\src')
  assert.equal(isInside('/p/src/app.ts', '/p/src'), true)
  assert.equal(isInside('/p/srcs/app.ts', '/p/src'), false, 'a folder whose name starts the same is another folder')
  assert.equal(isInside('/p/src', '/p/src'), false)
  assert.equal(isShown('/p/README.md', root, new Set()), true)
  assert.equal(isShown('/p/src/lib/util.ts', root, new Set(['/p/src'])), false)
  assert.equal(isShown('/p/src/lib/util.ts', root, new Set(['/p/src', '/p/src/lib'])), true)
  assert.equal(isShown('/elsewhere/x.ts', root, new Set(['/elsewhere'])), false)
  assert.equal(topLevel('/p/src/lib/util.ts', root), '/p/src')
  assert.equal(topLevel('/p/README.md', root), '/p/README.md')
})

test('the spring starts still, overshoots a little when it is under-damped, and ends exactly', () => {
  const read = (easing: string): number[] => easing.slice('linear('.length, -1).split(', ').map(Number)
  const bouncy = spring({ stiffness: 340, damping: 25 })
  const values = read(bouncy.easing)
  assert.equal(values[0], 0)
  assert.equal(values.at(-1), 1)
  const peak = Math.max(...values)
  assert.ok(peak > 1 && peak < 1.06, `a small overshoot: ${peak}`)
  assert.ok(bouncy.duration > 250 && bouncy.duration < 700, `settles in a moment: ${bouncy.duration}ms`)

  const firm = read(spring({ stiffness: 400, damping: 40 }).easing)
  assert.ok(Math.max(...firm) <= 1, 'critically damped: no overshoot')
  for (let i = 1; i < firm.length; i++) assert.ok(firm[i] >= firm[i - 1], 'and it only goes one way')
})
