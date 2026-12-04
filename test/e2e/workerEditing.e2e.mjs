/**
 * A worker's model and settings, where people look for them: the model
 * picked when it is made, a Settings tab in its Details panel, and a model chip on its
 * message box as in Chat. And its face: a click winks, the same every time.
 * Reported in 2026.6.2 Beta 2 as "you can't choose a model per worker" and
 * "you can't edit workers" (both were only in the More menu), and "worker
 * expressions when clicked on don't feel consistent" (a random pick).
 */
import assert from 'node:assert/strict'
import { scenario, useFakeModel, workers } from './fixtures.mjs'

/** @param {import('./harness.mjs').Page} page */
async function pickIn(page, trigger, label) {
  await page.click(trigger)
  await page.click('.ms__row[role="option"]', { text: label })
}

scenario('a new worker starts on Auto (Chat’s model); its own is chosen from its message box and from its settings; a click on its face always winks', { timeout: 150_000 }, async (s) => {
  const fake = await s.fake()
  fake.setModels(['fake-model', 'fake-model-two'])
  const app = await s.launch()
  const page = app.page
  await useFakeModel(page, fake)

  // Made in the new-worker dialog (a name is all it asks): on Auto, Chat's model, until it is given one.
  await page.click('.mode-switch__option', { text: 'Workers' })
  await page.click('[aria-label="New worker"]')
  await page.fill('.worker-create__input[placeholder="Name your worker"]', 'Ada')
  await page.click('.wc-btn--go', { text: 'Create' })
  await page.waitFor(() => document.querySelector('.worker-pill__name')?.textContent?.trim() === 'Ada', { message: "the new worker's page" })
  let ada = (await workers(page)).find((w) => w.name === 'Ada')
  assert.equal(ada?.model, null, 'Auto until it is given one')

  // The message box shows its model, and changes it.
  const chip = '.composer-stack .ms__trigger.chip--model'
  await pickIn(page, chip, /two/i)
  await page.waitFor(async () => (await window.api.workers.list()).find((w) => w.name === 'Ada')?.model?.modelId === 'fake-model-two', { message: 'the chip’s first choice to be saved' })
  assert.match((await page.eval((sel) => document.querySelector(sel)?.textContent, chip)) ?? '', /fake model two/i)
  await s.shot(page, 'worker-model-chip')
  await pickIn(page, chip, /^fake model$/i)
  await page.waitFor(async () => (await window.api.workers.list()).find((w) => w.name === 'Ada')?.model?.modelId === 'fake-model', { message: 'the chip’s choice to be saved' })
  await pickIn(page, chip, /^Auto/)
  await page.waitFor(async () => (await window.api.workers.list()).find((w) => w.name === 'Ada')?.model === null, { message: '“Auto” to clear it' })

  // The header keeps a few round buttons, all on screen: the header clips what
  // doesn't fit, and at an ordinary window size it once pushed Edit and More out of sight.
  const reach = await page.eval(() => {
    const side = document.querySelector('.worker-actions')?.closest('.topbar__side')?.getBoundingClientRect()
    const inside = (label) => {
      const r = document.querySelector(`.worker-actions [aria-label="${label}"]`)?.getBoundingClientRect()
      return Boolean(r && side && r.width > 0 && r.left >= side.left - 1 && r.right <= side.right + 1 && r.right <= window.innerWidth)
    }
    return { window: window.innerWidth, details: inside('Details'), more: inside('More'), activity: inside('Activity'), browser: inside('Browser') }
  })
  s.t.diagnostic(`header actions on screen: ${JSON.stringify(reach)}`)
  assert.deepEqual([reach.details, reach.more, reach.activity, reach.browser], [true, true, true, true])
  // Its settings are a tab of its Details panel (which opens from the header when it is closed),
  // changed in place and saved as they change.
  if (!(await page.eval(() => Boolean(document.querySelector('.worker-details'))))) await page.click('.worker-actions [aria-label="Details"]')
  await page.click('.worker-details__bar [aria-label="Ada’s settings"]')
  await page.fill('.worker-details button[title="Rename Ada"]', 'Ada Two')
  await page.press('Enter')
  await page.waitFor(async () => (await window.api.workers.list()).some((w) => w.name === 'Ada Two'), { message: 'the new name to be saved' })
  await s.shot(page, 'settings-in-details')
  await pickIn(page, '.worker-details .ms__trigger[aria-label^="Ada Two’s model"]', /two/i)
  await page.waitFor(async () => (await window.api.workers.list()).find((w) => w.name === 'Ada Two')?.model?.modelId === 'fake-model-two', { message: 'the model chosen in Settings to be saved' })
  ada = (await workers(page)).find((w) => w.id === ada?.id)
  assert.equal(ada?.name, 'Ada Two')
  assert.deepEqual(ada?.model, { providerId: 'lm-studio', modelId: 'fake-model-two' })

  // Its face winks at every click, not a random look each time.
  const face = '.worker-details__hero svg.wf'
  for (let i = 0; i < 3; i++) {
    await page.click(face)
    const look = await page.waitFor(
      (sel) => {
        const svg = document.querySelector(sel)
        return svg?.querySelector('.wf-focus[data-wink]') ? svg.getAttribute('data-mood') : null
      },
      { args: [face], message: `wink ${i + 1}`, timeout: 3000 }
    )
    assert.equal(look, 'happy', `click ${i + 1}`)
    await page.waitFor((sel) => !document.querySelector(sel)?.querySelector('.wf-focus[data-wink]'), { args: [face], message: 'the wink to end', timeout: 4000 })
  }
  assert.deepEqual(app.pageErrors().filter((e) => /exception/i.test(e)), [])
})

scenario('a long purpose wraps inside its row of the team table, two lines at most, and a long name is cut short', { timeout: 90_000 }, async (s) => {
  const app = await s.launch()
  const page = app.page
  await page.eval(() =>
    window.api.workers.save({
      name: 'Matic, the household purchasing helper',
      color: '#E8944A',
      personality: 'Calm.',
      purpose:
        'Here is your task. Every 2 weeks you will buy a 12-pack HEPA Bag Bundle from the store, check the price against the last order and tell me about it.'
    })
  )
  await page.click('.mode-switch__option', { text: 'Workers' })
  await page.find('.team-row__purpose', { text: /Here is your task/ })
  const fit = await page.eval(() => {
    const row = [...document.querySelectorAll('.team-row')].find((c) => c.textContent?.includes('Here is your task'))
    // Inside its own column: the worker's cell, left of what it's doing.
    const cell = row.querySelector('.team-row__who').getBoundingClientRect()
    const inside = (el) => {
      const a = el.getBoundingClientRect()
      return a.left >= cell.left - 0.5 && a.right <= cell.right + 0.5
    }
    const purpose = row.querySelector('.team-row__purpose')
    const lines = Math.round(purpose.getBoundingClientRect().height / parseFloat(getComputedStyle(purpose).lineHeight))
    return { purpose: inside(purpose), name: inside(row.querySelector('.team-row__name')), lines }
  })
  assert.deepEqual(fit, { purpose: true, name: true, lines: 2 })
  await s.shot(page, 'long-purpose-row')
})
