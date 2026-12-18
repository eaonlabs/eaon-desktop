import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Backlog, HELD_MAX, PENDING_MAX, RESYNC } from '../src/renderer/src/components/code/terminal/backlog'

/**
 * A pane's terminal is given at most PENDING_MAX characters it hasn't parsed
 * (code/terminal/backlog.ts): a window in the background parses a slice a
 * minute while its agents keep printing, and the queue used to grow to gigabytes.
 */

const chunk = (n: number, fill = 'x'): string => fill.repeat(n)

test('output goes straight to the terminal while it keeps up', () => {
  const b = new Backlog()
  assert.equal(b.take('hello'), true)
  assert.equal(b.pending, 5)
  assert.equal(b.parsed(5), null)
  assert.equal(b.pending, 0)
  assert.equal(b.holding, false)
})

test('past PENDING_MAX unparsed, output is kept back, then given whole once the terminal catches up', () => {
  const b = new Backlog()
  const written: string[] = []
  while (b.take(chunk(100_000))) written.push('w')
  assert.ok(b.pending > PENDING_MAX, 'it stops only once over')
  assert.ok(b.pending <= PENDING_MAX + 100_000, 'by no more than one chunk')
  assert.equal(b.holding, true)
  assert.equal(b.take('more\n'), false, 'held, not written')
  // Parsing part of the queue releases nothing yet.
  assert.equal(b.parsed(100_000), null)
  assert.equal(b.take('again'), false, 'still held until the terminal has nothing waiting')
  const left = b.pending
  const released = b.parsed(left)
  assert.deepEqual(released, { data: chunk(100_000) + 'more\nagain', dropped: false })
  assert.equal(b.holding, false)
  assert.equal(b.take(released!.data), true, 'what was kept back is written like any output')
})

test('while held, only the newest HELD_MAX is kept; it is drawn on a clean screen from its first whole line', () => {
  const b = new Backlog()
  while (b.take(chunk(200_000))) {}
  // A long stretch in the background: far more than is kept.
  for (let i = 0; i < 50; i++) b.take(`\x1b[38;5;2mpartial-${i}\nline ${i}\n` + chunk(50_000, 'y'))
  const released = b.parsed(b.pending)
  assert.ok(released)
  assert.equal(released.dropped, true)
  assert.ok(released.data.startsWith(RESYNC), 'plain attributes and a clear screen first')
  assert.ok(released.data.length <= HELD_MAX + 60_000 + RESYNC.length, `at most about HELD_MAX (${released.data.length})`)
  const body = released.data.slice(RESYNC.length)
  assert.match(body, /^line \d+\n/, 'from the start of a line, not partway through one')
  assert.ok(body.endsWith(chunk(50_000, 'y')), 'the newest output is all there')
  assert.ok(body.includes('line 49\n'))
  assert.ok(!body.includes('line 0\n'), 'the oldest went')
})

test('the memory a pane can hold stays bounded however long its window is in the background', () => {
  const b = new Backlog()
  let given = 0
  // A slow terminal: it parses a tenth of what arrives.
  for (let i = 0; i < 20_000; i++) {
    const data = chunk(4096, 'z')
    if (b.take(data)) given += data.length
    if (i % 10 === 0) b.parsed(Math.min(b.pending, 4096))
  }
  assert.ok(b.pending <= PENDING_MAX + 4096, `unparsed stays capped (${b.pending})`)
  assert.ok(given <= PENDING_MAX + 4096 + 2000 * 4096, 'the terminal was never handed more than it could take')
})
