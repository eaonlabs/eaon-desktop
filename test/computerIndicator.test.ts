import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CARD_H, INDICATOR_H, indicatorBounds, indicatorHtml, indicatorMaxWidth } from '../src/main/features/computer/indicator'

/**
 * The "is using your computer" pill (main/features/computer/indicator.ts):
 * its window is as wide as the pill says, never wider than the screen, and
 * whatever it says, Stop is on it.
 */

const screen = { x: 0, y: 33, width: 1470 }
const owner = { name: 'Chat “I am planning to build a ga…”', waiting: 0 }

test('the window is as wide as the pill, centred under the menu bar', () => {
  const bounds = indicatorBounds(screen, 729, false)
  assert.equal(bounds.width, 731, 'two points over, for text that measures in fractions')
  assert.equal(bounds.x, Math.round((1470 - 731) / 2))
  assert.equal(bounds.y, 39)
  assert.equal(bounds.height, INDICATOR_H)
  assert.equal(indicatorBounds(screen, 729, true).height, INDICATOR_H + CARD_H, 'the drop-down open')
  assert.equal(indicatorBounds(screen, Number.POSITIVE_INFINITY, false).width, indicatorMaxWidth(screen), 'before the page has said: as wide as the screen allows')
})

test('a pill wider than the screen gets a window as wide as the screen allows, not wider', () => {
  const bounds = indicatorBounds({ x: 100, y: 25, width: 520 }, 900, false)
  assert.equal(bounds.width, 488)
  assert.equal(bounds.x, 116)
})

test('the pill names who is using the computer, with the name apart so only it gives way, and always has Stop', () => {
  const html = indicatorHtml({ controlling: { ...owner, waiting: 2 }, expanded: false, look: null, keys: ['⌃', '⌥', '⌘', '.'], maxWidth: 1438 })
  assert.match(html, /<span class="who">Chat “I am planning to build a ga…”<\/span><span class="what"> is using your computer<\/span><span class="hint"> · 2 waiting<\/span>/)
  assert.match(html, /href="https:\/\/eaon\.invalid\/stop">Stop</)
  assert.match(html, /Take back/)
  assert.match(html, /body \{ width: max-content; max-width: 1438px;/, 'as wide as its content, for the window to be sized to, up to what the screen leaves')
  const looking = indicatorHtml({ controlling: null, expanded: false, look: null, keys: ['Ctrl', 'Alt', 'Shift', '.'], maxWidth: 1438 })
  assert.match(looking, /Eaon is looking at your screen/)
  assert.match(looking, />Stop</)
  assert.doesNotMatch(looking, /Take back/)
  assert.match(looking, /<kbd>Shift<\/kbd>/)
})

test('a name is text, never markup', () => {
  const html = indicatorHtml({ controlling: { name: 'Chat “<img src=x onerror=alert(1)>”', waiting: 0 }, expanded: false, look: null, keys: ['.'], maxWidth: 1438 })
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/)
  assert.doesNotMatch(html, /<img src=x/)
})
