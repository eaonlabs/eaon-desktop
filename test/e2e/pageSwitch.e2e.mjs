/**
 * Opening a page (Settings, Plugins, Models…) and going back is one motion
 * (App.tsx usePageOnScreen, lib/oneMotion.ts): the window crossfades to the
 * new page, which arrives whole, its entrances already played, while the
 * crossfade runs its full length. Settings' own controls keep working
 * straight away, clicks made while it lands included.
 */
import assert from 'node:assert/strict'
import { scenario } from './fixtures.mjs'

/** Watches the next page change: whether it ran as a motion, how long its crossfade ran, and what was still arriving when it ended. @param {import('./harness.mjs').Page} page */
const watch = (page) =>
  page.eval(() => {
    const w = /** @type {any} */ (window)
    const root = document.documentElement
    w.__page = { ran: false, startedAt: 0, ranMs: 0, arrivingAtEnd: null }
    const observer = new MutationObserver(() => {
      if (root.dataset.pageSwitch !== undefined) {
        if (!w.__page.ran) w.__page.startedAt = performance.now()
        w.__page.ran = true
        return
      }
      if (!w.__page.ran || w.__page.arrivingAtEnd) return
      w.__page.ranMs = Math.round(performance.now() - w.__page.startedAt)
      w.__page.arrivingAtEnd = document
        .getAnimations()
        .filter((a) => a instanceof CSSAnimation && a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity)
        .map((a) => /** @type {Element | null} */ (/** @type {KeyframeEffect} */ (a.effect).target))
        .filter((el) => el && el !== root)
        .map((el) => `${el?.tagName.toLowerCase()}.${String(el?.className).split(' ')[0]}`)
      observer.disconnect()
    })
    observer.observe(root, { attributes: true, attributeFilter: ['data-page-switch'] })
  })

/** @param {import('./harness.mjs').Page} page @param {string} what */
async function landed(page, what) {
  await page.waitFor(() => /** @type {any} */ (window).__page.arrivingAtEnd !== null, { message: `${what} to land` })
  const seen = await page.eval(() => /** @type {any} */ (window).__page)
  assert.equal(seen.ran, true, `${what} ran as one motion`)
  // The crossfade is 240ms: one that ended in a frame or two was cut short.
  assert.ok(seen.ranMs >= 200, `${what}: the crossfade ran ${seen.ranMs}ms, not its full length`)
  assert.deepEqual(seen.arrivingAtEnd, [], `${what}: still arriving after it landed`)
}

scenario('opening Settings and pages is one motion, and their controls work at once', { timeout: 120_000 }, async (s) => {
  const app = await s.launch({ seed: { 'settings.json': { general: { tabs: ['chat', 'workers', 'ade'] } } } })
  const page = app.page
  await page.find('.mode-switch__option[data-tab="chat"][data-active]')

  // Settings, then straight to another of its pages while it lands.
  await watch(page)
  await page.click('.sidebar .foot-bar__btn[title="Settings"]')
  await page.find('.settings__nav')
  await page.click('.settings__nav .nav-item', { text: /^Appearance$/ })
  await page.waitFor(() => document.querySelector('.settings__h1')?.textContent?.trim() === 'Appearance', { message: 'Settings → Appearance' })
  await landed(page, 'opening Settings')

  // Back to the app.
  await watch(page)
  await page.click('.settings__back')
  await page.find('.sidebar .nav-item', { text: /^Plugins$/ })
  await landed(page, 'leaving Settings')

  // A page beside the sidebar, and back by its tab.
  await watch(page)
  await page.click('.sidebar .nav-item', { text: /^Plugins$/ })
  await page.waitFor(() => document.querySelector('.sidebar .nav-item[data-active="true"]')?.textContent?.trim() === 'Plugins', { message: 'Plugins open' })
  await landed(page, 'opening Plugins')
  await page.click('.mode-switch__option[data-tab="chat"]')
  await page.find('.composer__input')
  await page.waitFor(() => document.documentElement.dataset.tabSwitch === undefined && document.documentElement.dataset.pageSwitch === undefined, { message: 'back on Chat' })
  await s.shot(page, 'back-on-chat')
  assert.deepEqual(page.errors, [], 'no page errors')
})
