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

  // The banner: Eaon's mark printed in square pixels, then still; the changes counted, a square each
  // in its group's colour, and what they are. Nothing in the popup loops.
  const hero = await page.waitFor(
    () => {
      const root = document.querySelector('.notes-hero')
      const canvas = root?.querySelector('canvas')
      if (!root || !canvas || canvas.width === 0) return null
      const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
      let lit = 0
      for (let i = 3; i < data.length; i += 4) if (data[i] > 0) lit++
      const forever = document
        .querySelector('.modal.notes')
        .getAnimations({ subtree: true })
        .filter((a) => a.effect?.getTiming().iterations === Infinity).length
      const running = root.getAnimations({ subtree: true }).filter((a) => a.playState === 'running').length
      // Printed and landed: the mark's pixels there, the strip's squares all down.
      if (lit === 0 || running > 0) return null
      return {
        lit,
        number: Number(root.querySelector('.notes-hero__number')?.textContent),
        cells: [...root.querySelectorAll('.notes-hero__cell')].map((c) => c.dataset.kind),
        legend: [...root.querySelectorAll('.notes-hero__legend > span')].map((s) => s.textContent),
        badge: root.querySelector('.notes-hero__badge')?.textContent,
        forever,
        old: root.querySelectorAll('.notes-hero__aurora, .notes-hero__float, .notes-hero__ring, .notes-hero__glow').length
      }
    },
    { message: 'the banner drawn and still' }
  )
  s.t.diagnostic(JSON.stringify({ ...hero, lit: undefined }))
  assert.ok(hero.lit > 1000, 'the mark’s pixels drawn')
  assert.equal(hero.number, hero.cells.length, 'a square for each change')
  assert.ok(hero.number >= head.items, 'the count is every change, not only the first few shown')
  assert.deepEqual([...new Set(hero.cells)], ['new', 'better', 'fixed'], 'the squares by group, in their order')
  assert.ok(hero.legend.length === 3 && /^\d+ new$/.test(hero.legend[0]) && /^\d+ better$/.test(hero.legend[1]) && /^\d+ fixed$/.test(hero.legend[2]), hero.legend.join(' | '))
  assert.equal(hero.badge, 'Beta update')
  assert.equal(hero.forever, 0, 'nothing in the popup loops')
  assert.equal(hero.old, 0)
  const box = await page.eval(() => {
    const r = document.querySelector('.notes-hero').getBoundingClientRect()
    return { x: r.left, y: r.top, width: r.width, height: r.height }
  })
  const shot = await page.cdp.send('Page.captureScreenshot', { format: 'png', clip: { ...box, scale: 2 }, captureBeyondViewport: true })
  if (process.env.EAON_E2E_ARTIFACTS) {
    const { writeFileSync, mkdirSync } = await import('node:fs')
    const { join } = await import('node:path')
    mkdirSync(join(process.env.EAON_E2E_ARTIFACTS, 'screens'), { recursive: true })
    writeFileSync(join(process.env.EAON_E2E_ARTIFACTS, 'screens', 'whats-new-banner.png'), Buffer.from(shot.data, 'base64'))
  }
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
