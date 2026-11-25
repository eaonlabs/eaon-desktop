/**
 * The IDE is Code now, and the ADE is legacy: a new install has Chat, Workers
 * and Code, and an install that used the ADE keeps it. Sent to the ADE
 * without its tab (an issue's Start, a review), the top bar shows it while
 * it's in front; Settings → ADE turns the tab back on.
 */
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { openSettings, scenario } from './fixtures.mjs'

/** The top bar's tabs: each one's name, and whether it's only visited. @param {import('./harness.mjs').Page} page */
const bar = (page) =>
  page.eval(() => [...document.querySelectorAll('.mode-switch__option')].map((tab) => `${tab.textContent?.trim()}${tab.hasAttribute('data-visiting') ? ' (visiting)' : ''}`))

scenario('a new install has Chat, Workers and Code; the legacy ADE is visited, and turned back on in Settings', { timeout: 90_000 }, async (s) => {
  const app = await s.launch()
  const page = app.page
  await page.find('.mode-switch__option[data-tab="ide"]')
  assert.deepEqual(await bar(page), ['Chat', 'Workers', 'Code'])
  assert.equal(await page.eval(() => document.querySelector('.mode-switch__option[data-tab="ide"]')?.getAttribute('title')?.startsWith('Code: ')), true)

  // Sent to the ADE, as an issue's Start, a review or Eaon CLI does: a tab after the rest while it's in front.
  await app.main(() => {
    const { webContents } = require('electron')
    for (const contents of webContents.getAllWebContents()) contents.send('control:action', { type: 'navigate', to: 'ade' })
  })
  await page.find('.mode-switch__option[data-tab="ade"][data-active][data-visiting]')
  assert.deepEqual(await bar(page), ['Chat', 'Workers', 'Code', 'ADE (visiting)'])
  await s.shot(page, 'ade-visited')
  await page.click('.mode-switch__option[data-tab="chat"]')
  await page.waitFor(() => !document.querySelector('.mode-switch__option[data-tab="ade"]'), { message: 'the ADE gone from the bar once left' })

  // Settings → ADE: the legacy tab, back on.
  await openSettings(page, 'ADE')
  await page.find('.settings__section-label', { text: 'Legacy' })
  await s.shot(page, 'settings-ade')
  await page.click('.settings [aria-label="Show the ADE tab"]')
  await page.waitFor(async () => (await window.api.settings.get()).general.tabs?.join() === 'chat,workers,ide,ade', { message: 'the ADE tab saved' })

  // In Settings → General → Tabs, marked legacy, and in the top bar for good.
  await page.click('.settings__nav .nav-item', { text: /^General$/ })
  await page.waitFor(() => document.querySelector('.tabs-pick__row:last-child .tabs-pick__tag')?.textContent === 'Legacy', { message: 'the ADE marked legacy in Tabs' })
  await s.shot(page, 'settings-tabs')
  await page.click('.settings__back')
  await page.find('.mode-switch__option[data-tab="ade"]')
  assert.deepEqual(await bar(page), ['Chat', 'Workers', 'Code', 'ADE'])
})

scenario('an install that used the ADE keeps its tab after the update', { timeout: 90_000 }, async (s) => {
  // Terminals saved in the ADE: it was used.
  const app = await s.launch({ seed: { 'ade-terminals.json': { [join(s.homeDir, 'shop-app')]: [{ id: 'pane-1', name: 'Shell', agent: 'shell' }] } } })
  const page = app.page
  await page.find('.mode-switch__option[data-tab="ade"]')
  assert.deepEqual(await bar(page), ['Chat', 'Workers', 'Code', 'ADE'])
  assert.deepEqual((await page.eval(() => window.api.settings.get())).general.tabs, ['chat', 'workers', 'ide', 'ade'], 'written down as all four')
})
