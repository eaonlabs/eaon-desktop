/**
 * Where the tabs go (Settings → General → Tabs): a track at the top of the
 * sidebar, the tab in front a pill with its name, the default, or the named
 * switch in the middle of the top bar, as it was before, for those who keep it.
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

/**
 * The sidebar's pill has landed on `tab`, which shows its name and no other does.
 * @param {import('./harness.mjs').Page} page @param {string} tab @param {string} name
 */
const pillOn = (page, tab, name) =>
  page.waitFor(
    (tab, name) => {
      const row = document.querySelector('.sidebar .mode-switch')
      const pill = row?.querySelector('.mode-switch__thumb')?.getBoundingClientRect()
      const on = row?.querySelector(`.mode-switch__option[data-tab="${tab}"]`)?.getBoundingClientRect()
      const named = [...(row?.querySelectorAll('.mode-switch__label') ?? [])].filter((label) => label.getBoundingClientRect().width > 1)
      return (
        Boolean(pill && on) &&
        Math.abs(pill.left - on.left) < 1 &&
        Math.abs(pill.width - on.width) < 1 &&
        named.length === 1 &&
        named[0].textContent === name &&
        // The name is shown whole, not cut off.
        named[0].getBoundingClientRect().width >= named[0].scrollWidth
      )
    },
    { args: [tab, name], message: `the pill on ${name}` }
  )

scenario('the tabs sit in the sidebar, or in the top bar as before', { timeout: 90_000 }, async (s) => {
  const app = await s.launch({ seed: { 'settings.json': { general: { tabs: ['chat', 'workers', 'ade'] } } } })
  const page = app.page

  // The default: in the sidebar, the tab in front a pill with its name, the others icons.
  await page.find('.sidebar .mode-switch[data-place="sidebar"]')
  assert.deepEqual(await switches(page), [{ place: 'sidebar', inSidebar: true, inTopBar: false, names: ['Chat'] }])
  await pillOn(page, 'chat', 'Chat')

  // Switching slides the pill along and opens the new tab to its name.
  await page.click('.sidebar .mode-switch__option', { text: 'ADE' })
  await pillOn(page, 'ade', 'ADE')
  await page.click('.sidebar .mode-switch__option', { text: 'Workers' })
  await pillOn(page, 'workers', 'Workers')
  await s.shot(page, 'sidebar')
  await page.click('.sidebar .mode-switch__option', { text: 'Chat' })
  await pillOn(page, 'chat', 'Chat')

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
