/**
 * "Here's what's new" comes up once after an update, with what changed in
 * the version updated to and any it skipped (CHANGELOG.md), and not again.
 */
import assert from 'node:assert/strict'
import { openSettings, scenario } from './fixtures.mjs'

scenario('after an update, what’s new comes up once with what changed', { timeout: 120_000 }, async (s) => {
  const app = await s.launch()
  const page = app.page
  const version = await page.eval(() => window.api.app.version())
  s.t.diagnostic(`version: ${version}`)
  // The suite's profile has seen this version's (EAON_ONBOARDING=off): nothing comes up.
  await new Promise((r) => setTimeout(r, 1500))
  assert.equal(await page.eval(() => Boolean(document.querySelector('.modal.notes'))), false, 'no popup on a version already seen')

  // As if updated to 2026.7.9-beta.4 (2026.7.12-beta.4 underneath) from two betas back: the popup takes in the one between.
  // The suite runs the build, not a packaged app, so it reports Electron's version until told otherwise.
  await app.main(async () => {
    const { app } = require('electron')
    app.getVersion = () => '2026.7.12-beta.4'
    return true
  })
  const updated = '2026.7.12-beta.4'
  await page.eval(() => window.api.settings.patch({ onboarding: { notesSeen: '2026.7.12-beta.2' } }))
  await page.reload()
  await page.find('.modal.notes', { timeout: 15_000 })
  const head = await page.eval(() => ({
    kicker: document.querySelector('.notes__kicker')?.textContent ?? '',
    title: document.querySelector('.notes .modal__title')?.textContent ?? '',
    groups: [...document.querySelectorAll('.notes__group-label')].map((el) => el.textContent),
    items: document.querySelectorAll('.notes__item').length,
    all: document.querySelector('.notes__all')?.textContent ?? ''
  }))
  s.t.diagnostic(JSON.stringify(head))
  assert.match(head.kicker, /^Updated to 2026\.7\.9-beta\.4/)
  assert.match(head.kicker, /with 2026\.7\.9-beta\.3/)
  assert.equal(head.title, 'Here’s what’s new')
  assert.deepEqual(head.groups, ['New', 'Better', 'Fixed'])
  assert.equal(head.items, 5)
  assert.match(head.all, /^See all \d+ changes$/)
  await s.shot(page, 'whats-new')

  // See all: every change, and one opens to the whole of what it says.
  await page.click('.notes__all')
  const total = Number(/\d+/.exec(head.all)[0])
  await page.waitFor((n) => document.querySelectorAll('.notes__item').length === n, { args: [total], message: 'every change to show' })
  await page.click('button.notes__row')
  await page.find('button.notes__row[aria-expanded="true"]')
  await s.shot(page, 'whats-new-all')

  // Got it: closed, and the version counts as seen.
  await page.click('.notes__done')
  await page.waitFor(() => !document.querySelector('.modal.notes'), { message: 'the popup to close' })
  await page.waitFor(async (v) => (await window.api.settings.get()).onboarding.notesSeen === v, { args: [updated], message: 'this version to count as seen' })
  await page.reload()
  await new Promise((r) => setTimeout(r, 1500))
  assert.equal(await page.eval(() => Boolean(document.querySelector('.modal.notes'))), false, 'not shown twice')

  // Settings → General brings it back for the version running.
  await openSettings(page, 'General')
  await page.click('.settings__inner button', { text: 'What’s new' })
  await page.find('.modal.notes')
  assert.match(await page.eval(() => document.querySelector('.notes__kicker')?.textContent ?? ''), /^Eaon 2026\.7\.9-beta\.4$/)
  await page.press('Escape')
  await page.waitFor(() => !document.querySelector('.modal.notes'), { message: 'Escape to close it' })
})
