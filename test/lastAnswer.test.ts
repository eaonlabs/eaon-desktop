import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lastAnswer } from '@main/lastAnswer'

/**
 * See-through asks the OS which picture the desktop shows whenever a window
 * comes forward. On a busy machine the ask can run out of time; that must not
 * swap the picture behind the app for Eaon's until the next ask.
 */

/** An ask whose answers are scripted: a string answers, an Error fails. */
function scripted(...replies: (string | null | Error)[]): { ask: (display: number) => Promise<string | null>; calls: () => number } {
  let calls = 0
  return {
    ask: async () => {
      const reply = replies[Math.min(calls++, replies.length - 1)]
      if (reply instanceof Error) throw reply
      return reply
    },
    calls: () => calls
  }
}

const byDisplay = (display: number): string => String(display)

test('a failed ask is answered with the last answer for that display', async () => {
  const { ask } = scripted('/Users/me/car.jpg', new Error('osascript timed out'))
  const desktop = lastAnswer(ask, byDisplay)
  assert.equal(await desktop(1), '/Users/me/car.jpg')
  assert.equal(await desktop(1), '/Users/me/car.jpg')
})

test('one that has never answered still fails, for the caller to decide', async () => {
  const { ask } = scripted(new Error('osascript timed out'), '/Users/me/car.jpg')
  const desktop = lastAnswer(ask, byDisplay)
  await assert.rejects(desktop(1), /timed out/)
  assert.equal(await desktop(1), '/Users/me/car.jpg')
})

test('a new answer replaces the one kept, a picture changed on purpose included', async () => {
  const { ask } = scripted('/Users/me/car.jpg', '/Users/me/coast.jpg', new Error('busy'))
  const desktop = lastAnswer(ask, byDisplay)
  await desktop(1)
  assert.equal(await desktop(1), '/Users/me/coast.jpg')
  assert.equal(await desktop(1), '/Users/me/coast.jpg')
})

test('an answer of no picture is kept like any other', async () => {
  const { ask } = scripted(null, new Error('busy'))
  const desktop = lastAnswer(ask, byDisplay)
  assert.equal(await desktop(1), null)
  assert.equal(await desktop(1), null)
})

test('each display keeps its own answer', async () => {
  let display2 = 0
  const desktop = lastAnswer(async (display: number) => {
    if (display === 1) return '/Users/me/car.jpg'
    if (display2++ === 0) return '/Users/me/coast.jpg'
    throw new Error('busy')
  }, byDisplay)
  assert.equal(await desktop(1), '/Users/me/car.jpg')
  assert.equal(await desktop(2), '/Users/me/coast.jpg')
  assert.equal(await desktop(2), '/Users/me/coast.jpg')
})

test('windows asking at once share one ask, and the next ask is a new one', async () => {
  const { ask, calls } = scripted('/Users/me/car.jpg')
  const desktop = lastAnswer(ask, byDisplay)
  const answers = await Promise.all([desktop(1), desktop(1), desktop(1)])
  assert.deepEqual(answers, ['/Users/me/car.jpg', '/Users/me/car.jpg', '/Users/me/car.jpg'])
  assert.equal(calls(), 1)
  await desktop(1)
  assert.equal(calls(), 2)
})
