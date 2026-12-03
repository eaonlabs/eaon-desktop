/**
 * Where the tabs go (Settings → General → Tabs): a row of icons at the top
 * of the sidebar, the default, or the named switch in the middle of the top
 * bar, as it was before, for those who keep it.
 */
import assert from 'node:assert/strict'
import { openSettings, scenario } from './fixtures.mjs'

/** Where each tab switch on screen is, and the names it shows. @param {import('./harness.mjs').Page} page */
const switches = (page) =>
  page.eval(() =>
    [...document.querySelectorAll('.mode-switch')].map((el) => ({
      place: el.getAttribute('data-place'),
      inSidebar: Boolean(el.closest('.sidebar')),
      inTopBar: Boolean(el.closest('.topbar')),
      names: [...el.querySelectorAll('.mode-switch__label')].filter((label) => label.getBoundingClientRect().width > 1).map((label) => label.textContent)
    }))
  )

scenario('the tabs sit in the sidebar, or in the top bar as before', { timeout: 90_000 }, async (s) => {
  const app = await s.launch({ seed: { 'settings.json': { general: { tabs: ['chat', 'workers', 'ade'] } } } })
  const page = app.page

  // The default: icons in the sidebar, names only in their tooltips.
  await page.find('.sidebar .mode-switch[data-place="sidebar"]')
  assert.deepEqual(await switches(page), [{ place: 'sidebar', inSidebar: true, inTopBar: false, names: [] }])

  // Top bar: the named switch, centred, and none in the sidebar.
  await openSettings(page, 'General')
  await page.click('.segment__item', { text: 'Top bar' })
  await page.waitFor(async () => (await window.api.settings.get()).general.tabsPlace === 'top', { message: 'the choice saved' })
  // The tabs glide to their new place (ModeSwitch.tsx moveTabsTo); the page takes clicks again once they land.
  await page.waitFor(() => !document.activeViewTransition, { message: 'the tabs to land' })
  await page.click('.settings__back')
  await page.find('.topbar .mode-switch[data-place="top"]')
  assert.deepEqual(await switches(page), [{ place: 'top', inSidebar: false, inTopBar: true, names: ['Chat', 'Workers', 'ADE'] }])
  const centred = await page.eval(() => {
    const bar = document.querySelector('.topbar')?.getBoundingClientRect()
    const tabs = document.querySelector('.mode-switch')?.getBoundingClientRect()
    return bar && tabs ? Math.abs(bar.left + bar.width / 2 - (tabs.left + tabs.width / 2)) : Infinity
  })
  assert.ok(centred < 2, `the switch centred in the top bar (off by ${centred}px)`)
  await s.shot(page, 'top-bar')

  // It still switches tabs.
  await page.click('.mode-switch__option', { text: 'Workers' })
  await page.find('.mode-switch__option[data-tab="workers"][data-active]')

  // And back to the sidebar.
  await openSettings(page, 'General')
  await page.click('.segment__item', { text: 'Sidebar' })
  // The tabs glide to their new place (ModeSwitch.tsx moveTabsTo); the page takes clicks again once they land.
  await page.waitFor(() => !document.activeViewTransition, { message: 'the tabs to land' })
  await page.click('.settings__back')
  await page.find('.sidebar .mode-switch[data-place="sidebar"]')
  assert.equal((await switches(page)).length, 1)
})
