/**
 * Switching tabs is one motion (ModeSwitch.tsx switchTab): the new page is
 * built while the old one holds still, then it arrives whole, its entrances
 * (rows cascading in, the title rising) already played, while the pill glides
 * over. Clicks made while a switch lands are passed on, so quick switching
 * ends on the tab clicked last.
 */
import assert from 'node:assert/strict'
import { scenario } from './fixtures.mjs'

/** Watches the page from now on: whether a switch ran, and what was still arriving when it ended. @param {import('./harness.mjs').Page} page */
const watch = (page) =>
  page.eval(() => {
    const w = /** @type {any} */ (window)
    const root = document.documentElement
    w.__switch = { ran: false, startedAt: 0, ranMs: 0, arrivingAtEnd: null }
    const observer = new MutationObserver(() => {
      if (root.dataset.tabSwitch !== undefined) {
        if (!w.__switch.ran) w.__switch.startedAt = performance.now()
        w.__switch.ran = true
        return
      }
      if (!w.__switch.ran || w.__switch.arrivingAtEnd) return
      // Ended: entrances still under way on the page would play after the crossfade.
      w.__switch.ranMs = Math.round(performance.now() - w.__switch.startedAt)
      w.__switch.arrivingAtEnd = document
        .getAnimations()
        .filter((a) => a instanceof CSSAnimation && a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity)
        .map((a) => /** @type {Element | null} */ (/** @type {KeyframeEffect} */ (a.effect).target))
        .filter((el) => el?.closest('.main, .sidebar__body, .sidebar__menu'))
        .map((el) => `${el?.tagName.toLowerCase()}.${String(el?.className).split(' ')[0]}`)
      observer.disconnect()
    })
    observer.observe(root, { attributes: true, attributeFilter: ['data-tab-switch'] })
  })

scenario('switching tabs: one motion, the new page whole, and quick clicks land', { timeout: 120_000 }, async (s) => {
  const app = await s.launch({ seed: { 'settings.json': { general: { tabs: ['chat', 'workers', 'ade'], tabsPlace: 'sidebar' } } } })
  const page = app.page
  await page.find('.mode-switch__option[data-tab="chat"][data-active]')

  for (const tab of ['workers', 'chat', 'ade', 'chat']) {
    await watch(page)
    await page.click(`.mode-switch__option[data-tab="${tab}"]`)
    await page.waitFor((tab) => document.querySelector('.mode-switch__option[data-active]')?.getAttribute('data-tab') === tab, { args: [tab], message: `${tab} in front` })
    await page.waitFor(() => /** @type {any} */ (window).__switch.arrivingAtEnd !== null, { message: `the switch to ${tab} to land` })
    const seen = await page.eval(() => /** @type {any} */ (window).__switch)
    assert.equal(seen.ran, true, `the switch to ${tab} ran as one transition`)
    // The pill glides for 360ms: a switch over in a frame or two was cut short.
    assert.ok(seen.ranMs >= 300, `the switch to ${tab} ran ${seen.ranMs}ms, not its full length`)
    assert.deepEqual(seen.arrivingAtEnd, [], `${tab}: still arriving after the switch landed`)
    assert.equal(await page.eval(() => document.documentElement.style.getPropertyValue('--tab-thumb-bg')), '', 'the pill look is cleared after it lands')
  }
  await s.shot(page, 'after-switching')

  // Three tabs clicked in quick succession: each click made while the last
  // switch lands is passed on, and it ends on the one clicked last.
  for (const tab of ['workers', 'ade', 'chat']) {
    await page.click(`.mode-switch__option[data-tab="${tab}"]`)
    await new Promise((done) => setTimeout(done, 40))
  }
  await page.waitFor(() => !(/** @type {any} */ (document).activeViewTransition) && document.documentElement.dataset.tabSwitch === undefined, { message: 'the switches to land' })
  assert.equal(await page.eval(() => document.querySelector('.mode-switch__option[data-active]')?.getAttribute('data-tab')), 'chat', 'quick switching ends on the tab clicked last')
  assert.deepEqual(page.errors, [], 'no page errors')
})
