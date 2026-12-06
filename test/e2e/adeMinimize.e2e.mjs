/**
 * Minimizing ADE terminals (code/terminal/TerminalWorkspace.tsx): a terminal
 * put away goes under the grid as a chip, the others take its room, what runs
 * in it carries on, it stays put away after a reload, and the chip brings it
 * back. And while agents work, nothing on screen is a CSS animation that never
 * ends: their indicators step on the motion clock (lib/motionClock.ts), so the
 * window isn't redrawn at the screen's rate the whole time.
 */
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { openAde, scenario } from './fixtures.mjs'

scenario('ADE terminals minimize under the grid, keep running, and come back', { timeout: 150_000 }, async (s) => {
  const project = join(s.homeDir, 'shop')
  const app = await s.launch({
    seed: {
      'ade-terminals.json': {
        [project]: [
          { id: 'pane-ana', name: 'Ana', agent: 'shell' },
          { id: 'pane-ben', name: 'Ben', agent: 'shell' },
          { id: 'pane-cy', name: 'Cy', agent: 'shell' }
        ]
      }
    }
  })
  mkdirSync(project, { recursive: true })
  const page = app.page
  await openAde(page, { eaonCode: { lastCwd: project } })
  await page.waitFor(() => document.querySelectorAll('.term-pane .xterm').length === 3, { message: 'three terminals up' })

  const inGrid = () => page.eval(() => [...document.querySelectorAll('.term-grid .term-pane .term-pane__name')].map((n) => n.textContent))
  const chips = () => page.eval(() => [...document.querySelectorAll('.term-dock .term-dock__name')].map((n) => n.textContent))
  const saved = async () => (await page.eval(() => window.api.terminals.layout()))[Object.keys(await page.eval(() => window.api.terminals.layout()))[0]]
  const pane = (name) => `.term-pane:has(.term-pane__title[title$="· ${name}"])`

  // Ben runs something, then is minimized from his header.
  // His terminal can be on screen before his shell is (slow CI), and keys sent
  // before it is are dropped (ptyManager write), so it's sent again until it runs.
  await page.waitFor(
    async () => {
      if ((await window.api.terminals.running(true))['pane-ben']?.program === 'sleep') return true
      if (!(Date.now() - (window.__benTyped ?? 0) < 4000)) {
        window.__benTyped = Date.now()
        window.api.terminals.write('pane-ben', 'sleep 300\r')
      }
      return false
    },
    { timeout: 30_000, message: 'sleep running in Ben' }
  )
  await page.click(`${pane('Ben')} .term-pane__btn--minimize`)
  await page.waitFor(() => document.querySelectorAll('.term-grid .term-pane').length === 2, { message: 'Ben out of the grid' })
  assert.deepEqual(await inGrid(), ['Ana', 'Cy'])
  assert.deepEqual(await chips(), ['Ben'])
  await s.shot(page, 'ben-minimized')

  // The two left share the grid's whole width.
  const widths = await page.eval(() => {
    const grid = document.querySelector('.term-grid').getBoundingClientRect().width
    return [...document.querySelectorAll('.term-grid .term-pane')].map((p) => p.getBoundingClientRect().width / grid)
  })
  assert.ok(widths.every((w) => w > 0.45), `two terminals across the grid: ${widths}`)

  // Still running, and saved minimized.
  assert.equal((await page.eval(() => window.api.terminals.running(true)))['pane-ben']?.program, 'sleep')
  await page.waitFor(async () => {
    const layout = await window.api.terminals.layout()
    return Object.values(layout).flat().find((p) => p.id === 'pane-ben')?.minimized === true
  }, { message: 'Ben saved minimized' })

  // A reload keeps him put away, and his shell.
  await page.reload()
  await page.waitFor(() => document.querySelectorAll('.term-grid .term-pane .xterm').length === 2 && document.querySelectorAll('.term-dock__chip').length === 1, {
    message: 'after a reload: two in the grid, Ben a chip'
  })
  assert.equal((await page.eval(() => window.api.terminals.running(true)))['pane-ben']?.program, 'sleep')

  // The chip brings him back, in his place, with the keyboard.
  await page.click('.term-dock__chip', { text: /Ben/ })
  await page.waitFor(() => document.querySelectorAll('.term-grid .term-pane .xterm').length === 3, { message: 'Ben back in the grid' })
  assert.deepEqual(await inGrid(), ['Ana', 'Ben', 'Cy'])
  assert.equal(await page.eval(() => document.querySelector('.term-dock')), null, 'no row of chips with none minimized')
  await page.waitFor(() => document.activeElement?.closest('.term-pane')?.querySelector('.term-pane__name')?.textContent === 'Ben', { message: 'Ben has the keyboard' })
  await page.waitFor(async () => {
    const layout = await window.api.terminals.layout()
    return !('minimized' in (Object.values(layout).flat().find((p) => p.id === 'pane-ben') ?? {}))
  }, { message: 'Ben saved as he was' })
  assert.equal((await saved()).length, 3)

  // All of them put away (one from the menu): the grid says where they went.
  await page.click(`${pane('Ana')} .term-pane__title`)
  await page.click('.menu [role="menuitem"], .menu button', { text: /^Minimize$/ })
  await page.click(`${pane('Ben')} .term-pane__btn--minimize`)
  await page.click(`${pane('Cy')} .term-pane__btn--minimize`)
  await page.find('.term-grid__tucked', { text: /All 3 terminals are minimized and still running/ })
  assert.deepEqual(await chips(), ['Ana', 'Ben', 'Cy'])
  await s.shot(page, 'all-minimized')
  await page.click('.term-dock__chip', { text: /Ana/ })
  await page.waitFor(() => document.querySelectorAll('.term-grid .term-pane .xterm').length === 1, { message: 'Ana back alone' })

  // Agents at work: their dots move on the motion clock, and no CSS animation runs for ever.
  await page.click('.term-dock__chip', { text: /Cy/ })
  await page.waitFor(() => document.querySelectorAll('.term-grid .term-pane .xterm').length === 2, { message: 'Cy back' })
  await page.eval(() => window.api.terminals.write('pane-ana', 'while true; do date; sleep 0.1; done\r'))
  await page.waitFor(() => document.querySelector('.term-pane[data-status="working"] .term-pane__dot.motion') !== null, { timeout: 20_000, message: 'Ana working' })
  const steps = await page.eval(async () => {
    const dot = document.querySelector('.term-pane[data-status="working"] .term-pane__dot')
    const seen = new Set()
    for (let i = 0; i < 8; i++) {
      seen.add(dot.style.getPropertyValue('--motion'))
      await new Promise((r) => setTimeout(r, 110))
    }
    return [...seen]
  })
  assert.ok(steps.filter(Boolean).length >= 4, `the working dot steps on the clock: ${steps}`)
  // Eaon's own indicators, that is. Without a GPU (Linux CI) xterm draws the
  // focused terminal's cursor in the DOM and blinks it with a CSS animation of
  // its own; with WebGL, as on a Mac, it blinks on a timer in its canvas.
  const forever = await page.eval(() =>
    document
      .getAnimations()
      .filter((a) => a.effect?.getTiming().iterations === Infinity)
      .filter((a) => !a.effect?.target?.classList?.contains('xterm-cursor-blink'))
      .map((a) => `${a.animationName ?? 'animation'} on ${a.effect?.target?.className}`)
  )
  assert.deepEqual(forever, [], 'no endless CSS animation while an agent works')
  await page.eval(() => window.api.terminals.write('pane-ana', '\x03'))
})
