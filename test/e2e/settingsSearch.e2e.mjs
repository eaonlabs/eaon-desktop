/**
 * Settings search finds a single setting, not only a page: a setting's name
 * (or the words in its description) lists it under the pages found, with the
 * page and heading it is on, and picking it opens that page with the setting
 * scrolled into view and lit up. One in a folded section (General's Advanced
 * agent controls) is found by opening the fold.
 */
import assert from 'node:assert/strict'
import { openSettings, scenario } from './fixtures.mjs'

/** In the page: whether the row of that name is wholly on screen in the page's scroller (the light fades after a moment; the row stays). */
function onScreen(title) {
  const row = [...document.querySelectorAll('.settings__body .row')].find((el) => el.querySelector('.row__title')?.textContent?.trim() === title)
  const view = row?.closest('.settings__scroll')?.getBoundingClientRect()
  const box = row?.getBoundingClientRect()
  return Boolean(box && view && box.top >= view.top - 1 && box.bottom <= view.bottom + 1)
}

async function search(page, text) {
  await page.fill('.settings__search input', text)
}

scenario('Settings search finds a single setting and takes you to it', { timeout: 150_000 }, async (s) => {
  const app = await s.launch()
  const page = app.page
  await openSettings(page, 'General')

  // A setting's name: listed under Settings, with where it is; Enter opens the first result.
  await search(page, 'smoothing')
  const hit = await page.find('.settings__hit', { text: /Font smoothing/ })
  assert.ok(hit, 'Font smoothing is listed')
  assert.equal(await page.eval(() => document.querySelector('.settings__hit .settings__hit-where')?.textContent?.trim()), 'Appearance · Preferences')
  assert.equal(await page.eval(() => document.querySelector('.settings__hit mark')?.textContent), 'smoothing', 'the word searched for is marked')
  await s.shot(page, 'search-smoothing')
  await page.press('Enter')
  await page.waitFor(() => document.querySelector('.settings__h1')?.textContent?.trim() === 'Appearance', { message: 'Appearance opened' })
  await page.waitFor(() => document.querySelector('.settings__body .row[data-found] .row__title')?.textContent?.trim() === 'Font smoothing', { message: 'Font smoothing lit' })
  // The scroll is smooth; give it time to land.
  await page.waitFor(onScreen, { args: ['Font smoothing'], message: 'Font smoothing on screen' })
  await s.shot(page, 'font-smoothing-lit')

  // A setting far down a long page, in a section that starts folded.
  await search(page, 'sandbox')
  await page.click('.settings__hit', { text: /commands in a sandbox/ })
  await page.waitFor(() => document.querySelector('.settings__h1')?.textContent?.trim() === 'General', { message: 'General opened' })
  await page.waitFor(() => document.querySelector('.settings__body .row[data-found] .row__title')?.textContent?.trim() === 'Run the agent’s commands in a sandbox', {
    message: 'the sandbox switch lit, its fold opened'
  })
  await page.waitFor(onScreen, { args: ['Run the agent’s commands in a sandbox'], message: 'the sandbox switch on screen' })
  assert.ok(await page.eval(() => Boolean(document.querySelector('.settings__fold[data-open]'))), 'Advanced agent controls opened')
  await s.shot(page, 'sandbox-lit')

  // A page's name lists the page, not each of its settings; nothing found says so.
  await search(page, 'appearance')
  await page.find('.settings__nav .nav-item', { text: /^Appearance$/ })
  assert.ok(!(await page.eval(() => [...document.querySelectorAll('.settings__hit')].some((el) => /Font smoothing/.test(el.textContent ?? '')))))
  await search(page, 'zzqx')
  await page.find('.settings__no-match')

  // The light goes out on its own.
  await page.waitFor(() => !document.querySelector('.row[data-found]'), { timeout: 6000, message: 'the light fades' })

  // Light theme: one name under two headings is two results, each saying where.
  await page.eval(async () => {
    const { appearance } = await window.api.settings.get()
    await window.api.settings.patch({ appearance: { ...appearance, mode: 'light' } })
  })
  await page.reload()
  await page.waitFor(() => document.documentElement.dataset.theme === 'light', { message: 'light theme' })
  if (!(await page.eval(() => Boolean(document.querySelector('.settings__nav'))))) await openSettings(page)
  await search(page, 'blur')
  await page.find('.settings__hit', { text: /ADE background/ })
  await page.click('.settings__hit', { text: /Blur\s*Appearance · Glass/ })
  await page.waitFor(onScreen, { args: ['Blur'], message: 'Blur on screen' })
  await new Promise((r) => setTimeout(r, 700))
  await s.shot(page, 'blur-light')
})
