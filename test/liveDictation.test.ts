import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanTranscript, PauseCutter, SegmentQueue } from '../src/renderer/src/components/composer/liveTranscript'
import { crest, ease, edgeFade, inkPoints, LEVELS, levelOf, noise, ROWS, rowsFor, sweep } from '../src/renderer/src/components/composer/pixelField'

/**
 * Live dictation: the message fills in a pause at a time while you talk
 * (composer/liveTranscript.ts), and the pixels along the bottom of the box
 * that the words rise out of (composer/pixelField.ts).
 */

/** Feeds `cutter` a level every 50 ms from `from` for `ms`, and says when it cut. */
function feed(cutter: PauseCutter, from: number, ms: number, level: number): number[] {
  const cuts: number[] = []
  for (let at = from; at < from + ms; at += 50) if (cutter.push(at, level)) cuts.push(at)
  return cuts
}

test('a stretch of speech is cut at the pause after it, not in it, and not before anything was said', () => {
  const cutter = new PauseCutter()
  assert.deepEqual(feed(cutter, 0, 2000, 0.02), [], 'silence alone never cuts')
  assert.equal(cutter.heard, false)
  assert.deepEqual(feed(cutter, 2000, 1500, 0.7), [], 'nor does speech while it goes on')
  assert.equal(cutter.heard, true)
  const cuts = feed(cutter, 3500, 1500, 0.03)
  assert.equal(cuts.length, 1, 'one cut in the pause')
  assert.ok(cuts[0] - 3500 >= 600 && cuts[0] - 3500 <= 800, `about 0.7 s into the pause, at ${cuts[0] - 3500} ms`)
  assert.equal(cutter.heard, false, 'the next stretch starts empty')
  assert.deepEqual(feed(cutter, 5000, 3000, 0.03), [], 'and more silence after the cut is not a stretch')
})

test('a cough, a click or a short breath between words is not a stretch of its own', () => {
  const cutter = new PauseCutter()
  feed(cutter, 0, 500, 0.02)
  assert.deepEqual(feed(cutter, 500, 150, 0.8), [], 'a 150 ms click')
  assert.deepEqual(feed(cutter, 650, 2000, 0.02), [], 'is not enough speech to send')
  // Words with short gaps between them stay together.
  const cuts: number[] = []
  let at = 2650
  for (let i = 0; i < 6; i++) {
    cuts.push(...feed(cutter, at, 400, 0.7), ...feed(cutter, at + 400, 300, 0.05))
    at += 700
  }
  assert.deepEqual(cuts, [], 'gaps of 0.3 s between words')
  assert.equal(feed(cutter, at, 1000, 0.05).length, 1, 'then the real pause')
})

test('a long run of talk is cut at a shorter breath, and a very long one wherever it is', () => {
  const cutter = new PauseCutter({ longMs: 5000, longSilenceMs: 250, maxMs: 9000 })
  // Talk with only 0.3 s breaths: no cut until the stretch is long, then at the next breath.
  let at = 0
  const cuts: number[] = []
  while (at < 8000) {
    cuts.push(...feed(cutter, at, 1000, 0.7), ...feed(cutter, at + 1000, 300, 0.05))
    at += 1300
  }
  assert.equal(cuts.length, 1, `one cut, at ${cuts}`)
  assert.ok(cuts[0] > 5000 && cuts[0] < 6600, `at the first breath past 5 s: ${cuts[0]}`)
  // No breath long enough (only the dips between syllables): cut at the cap.
  const nonstop = new PauseCutter({ longMs: 5000, longSilenceMs: 250, maxMs: 9000 })
  const capped: number[] = []
  for (let at = 0; at < 12_000; at += 50) if (nonstop.push(at, at % 450 < 400 ? 0.7 : 0.1)) capped.push(at)
  assert.deepEqual(capped, [9000])
})

test('speech is what stands above the room: a noisy room’s hum is never taken for words', () => {
  const cutter = new PauseCutter()
  feed(cutter, 0, 2000, 0.3)
  assert.equal(cutter.isSpeech(0.32), false, 'the hum, a little louder')
  assert.equal(cutter.isSpeech(0.6), true, 'a voice over it')
  // A quiet room: a soft voice still counts, but not the faintest noise.
  const quiet = new PauseCutter()
  feed(quiet, 0, 2000, 0)
  assert.equal(quiet.isSpeech(0.3), true)
  assert.equal(quiet.isSpeech(0.1), false)
})

test('the quiet since anyone last spoke is kept across stretches, so a silence can end dictation', () => {
  const cutter = new PauseCutter()
  feed(cutter, 0, 2000, 0.02)
  assert.equal(cutter.spoke, false)
  assert.equal(cutter.quietFor(1950), 1950, 'quiet since the start, with nothing said')
  feed(cutter, 2000, 1000, 0.7)
  assert.equal(cutter.spoke, true)
  const cuts = feed(cutter, 3000, 4000, 0.02)
  assert.equal(cuts.length, 1, 'the stretch is cut at its pause')
  assert.equal(cutter.quietFor(6950), 6950 - 2950, 'and the quiet keeps counting from the last word, past the cut')
  feed(cutter, 7000, 200, 0.7)
  assert.equal(cutter.quietFor(7200), 50, 'speaking again starts it over')
})

test('words go into the message in the order they were said, whatever order they come back in', () => {
  const written: string[] = []
  const queue = new SegmentQueue((text) => written.push(text))
  const a = queue.add()
  const b = queue.add()
  const c = queue.add()
  assert.equal(queue.pending, 3)
  queue.settle(c, 'third')
  queue.settle(b, ' second ')
  assert.deepEqual(written, [], 'nothing until the first is back')
  queue.settle(a, 'first')
  assert.deepEqual(written, ['first second third'], 'then all three at once, in order')
  assert.equal(queue.pending, 0)
  assert.equal(queue.heardAny, true)
  queue.settle(b, 'again')
  assert.deepEqual(written, ['first second third'], 'a stretch settled twice counts once')
})

test('a stretch with nothing in it (silence, or a failed request) keeps its place and writes nothing', () => {
  const written: string[] = []
  const queue = new SegmentQueue((text) => written.push(text))
  const a = queue.add()
  const b = queue.add()
  queue.settle(a, '')
  assert.deepEqual(written, [])
  assert.equal(queue.heardAny, false)
  queue.settle(b, 'hello')
  assert.deepEqual(written, ['hello'])
  const c = queue.add()
  queue.settle(c, '   ')
  assert.deepEqual(written, ['hello'])
  assert.equal(queue.pending, 0)
})

test('what the transcriber writes for silence and noise is left out', () => {
  assert.equal(cleanTranscript(' [BLANK_AUDIO] '), '')
  assert.equal(cleanTranscript('Book a [Music] table'), 'Book a table')
  assert.equal(cleanTranscript('(silence)'), '')
  assert.equal(cleanTranscript('Call Sam (my brother) now'), 'Call Sam (my brother) now', 'brackets in what was said stay')
  assert.equal(cleanTranscript('  two   spaces '), 'two spaces')
})

test('the field moves the same at any frame rate: easing goes by the time between frames', () => {
  // Two frames at 120 Hz close the same gap as one at 60 Hz.
  const at60 = ease(1 / 60, 20)
  const at120 = 1 - (1 - ease(1 / 120, 20)) ** 2
  assert.ok(Math.abs(at60 - at120) < 1e-9)
  assert.equal(ease(0, 20), 0)
  assert.ok(ease(10, 20) > 0.999)
})

test('pixels are drawn at a few dozen brightnesses, one path each; the faintest not at all', () => {
  assert.equal(levelOf(0), -1)
  assert.equal(levelOf(0.01), -1)
  assert.equal(levelOf(1), LEVELS - 1)
  assert.equal(levelOf(3), LEVELS - 1, 'clamped')
  assert.equal(levelOf(0.02), 1, 'faint but drawn')
  let previous = 0
  for (let a = 0.05; a <= 1; a += 0.05) {
    const level = levelOf(a)
    assert.ok(level >= previous, 'brighter never draws dimmer')
    assert.ok(Math.abs(level / (LEVELS - 1) - a) <= 0.5 / (LEVELS - 1) + 1e-9, `${a} drawn close to itself`)
    previous = level
  }
})

test('the field is shaped like a voice: crests across the middle, faded to nothing at the ends', () => {
  for (let i = 0; i <= 100; i++) {
    const x = i / 100
    for (const t of [0, 1.7, 9.3]) {
      assert.ok(crest(x, t) >= 0.18 && crest(x, t) <= 1, `crest ${x} ${t}`)
      assert.ok(sweep(x, t) >= 0.12 && sweep(x, t) <= 1, `sweep ${x} ${t}`)
    }
  }
  assert.equal(edgeFade(0), 0)
  assert.equal(edgeFade(1), 0)
  assert.equal(edgeFade(0.5), 1)
  assert.ok(edgeFade(0.04) > 0 && edgeFade(0.04) < 1)
  assert.ok(ROWS >= 8, 'tall enough to read as a glow')
})

test('the field stands under half the box: a tall message box gets the whole glow, a one-line one a low band', () => {
  assert.equal(rowsFor(140), ROWS, 'the start page’s box')
  assert.ok(rowsFor(46) <= 4 && rowsFor(46) >= 3, `a worker’s one-line box: ${rowsFor(46)}`)
  for (const height of [10, 46, 80, 140, 400]) assert.ok(rowsFor(height) * 4 <= Math.max(12, height * 0.42), `${height}px`)
})

test('the twinkle along the top is steady per pixel and different from pixel to pixel', () => {
  assert.equal(noise(3, 4, 5), noise(3, 4, 5))
  const values = new Set<number>()
  for (let c = 0; c < 50; c++) values.add(Math.round(noise(c, 2, 9) * 1000))
  assert.ok(values.size > 40, 'spread out')
  for (let c = 0; c < 200; c++) assert.ok(noise(c, c * 7, c * 13) >= 0 && noise(c, c * 7, c * 13) < 1)
})

test('a word’s letters become the points its pixels fly to: where it is inked, on a grid, inside its box', () => {
  // A 20×10 image with an inked 6×4 block at (4, 3).
  const width = 20
  const data = new Uint8ClampedArray(width * 10 * 4)
  for (let y = 3; y < 7; y++) for (let x = 4; x < 10; x++) data[(y * width + x) * 4 + 3] = 255
  const every = inkPoints(data, width, { left: 0, top: 0, right: 20, bottom: 10 }, 1)
  assert.equal(every.length, 24)
  assert.ok(every.every((p) => p.x >= 4 && p.x < 10 && p.y >= 3 && p.y < 7))
  assert.equal(inkPoints(data, width, { left: 0, top: 0, right: 20, bottom: 10 }, 2).length, 6, 'every other pixel each way')
  assert.equal(inkPoints(data, width, { left: 7, top: 0, right: 20, bottom: 5 }, 1).length, 6, 'only inside the box')
  assert.equal(inkPoints(data, width, { left: -5, top: -5, right: 99, bottom: 99 }, 1).length, 24, 'a box past the edges is clipped')
})
