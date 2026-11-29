/**
 * The ADE's row of agents is off until turned on (Settings → ADE → Row of
 * agents); New terminal in the top bar opens agents meanwhile. On, the row
 * takes New terminal's place, and right-clicking it hides it again.
 */
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { openAde, openSettings, scenario } from './fixtures.mjs'

const newTerminal = (page) => page.eval(() => Boolean(document.querySelector('.code-header [aria-label="New terminal"]')))

scenario('the row of agents is off by default, can be turned on, and hidden again', { timeout: 90_000 }, async (s) => {
  const project = join(s.homeDir, 'shop')
  const app = await s.launch()
  mkdirSync(project, { recursive: true })
  const page = app.page
  await openAde(page, { eaonCode: { lastCwd: project } })

  // Off: New terminal opens one.
  await page.find('.code-header [aria-label="New terminal"]')
  assert.equal(await page.eval(() => Boolean(document.querySelector('.ade-launcher'))), false)
  await page.click('.code-header .header-btn', { text: /New terminal/ })
  await page.click('.menu [role="menuitem"], .menu button', { text: /^Shell/ })
  await page.find('.term-pane .xterm')

  // On from Settings → ADE: the row, and no New terminal.
  await openSettings(page, 'ADE')
  await page.click('.settings [role="switch"][aria-label="Row of agents"]')
  await page.waitFor(async () => (await window.api.settings.get()).ade.agentRow === true, { message: 'the row turned on' })
  await page.click('.settings__back')
  await page.find('.ade-launcher__agent', { text: 'Terminal' })
  assert.equal(await newTerminal(page), false)
  await page.click('.ade-launcher__agent', { text: 'Terminal' })
  await page.waitFor(() => document.querySelectorAll('.term-pane').length === 2, { message: 'a second terminal from the row' })
  await s.shot(page, 'row-on')

  // Right-click the row: Hide this row, and New terminal is back.
  await page.eval(() => {
    const row = document.querySelector('.ade-launcher')
    const r = row.getBoundingClientRect()
    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 }))
  })
  await page.click('[role="menuitem"], .menu button', { text: 'Hide this row' })
  await page.waitFor(() => !document.querySelector('.ade-launcher'), { message: 'the row hidden' })
  assert.equal(await newTerminal(page), true)
  assert.equal((await page.eval(() => window.api.settings.get())).ade.agentRow, false)
})
