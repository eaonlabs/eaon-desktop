/**
 * Liquid glass: with see-through on, the cards on a page bend the picture
 * behind them at their rims (components/seeThrough/liquidGlass.ts). Each card
 * gets the filter drawn for its size, cards of one size share it, and turning
 * see-through off puts every card back. The picture is one of Eaon's own
 * wallpapers, so the test needs no desktop; they are JPEGs, which every
 * platform reads (Linux can't read a .webp, so see-through never came on there).
 */
import assert from 'node:assert/strict'
import { openSettings, scenario } from './fixtures.mjs'

scenario('liquid glass: see-through’s cards bend the picture at their rims, share a filter per size, and let go when it is off', { timeout: 120_000 }, async (s) => {
  const app = await s.launch()
  const page = app.page
  const seeThrough = (enabled) =>
    page.eval(async (enabled) => {
      const { appearance } = await window.api.settings.get()
      await window.api.settings.patch({
        appearance: { ...appearance, seeThrough: { ...appearance.seeThrough, enabled, source: 'eaon', style: 'photo', fade: false, blur: 0 } }
      })
    }, enabled)
  await seeThrough(true)
  await page.reload()
  await page.waitFor(() => document.body.dataset.seeThrough === 'on', { timeout: 30_000, message: 'see-through on' })

  // The small pieces too: the message box is a panel of glass. The tray hangs flush from its
  // bottom edge, so it stays plain frosted glass (a lit rim there read as a seam), and it starts
  // at the box's edge rather than tucked under it, where the glass box showed it through.
  await page.waitFor(() => document.querySelector('.composer')?.getAttribute('data-liquid') === 'panel', { timeout: 15_000, message: 'the message box as glass' })
  assert.equal(await page.eval(() => document.querySelector('.composer__tray')?.getAttribute('data-liquid') ?? null), null, 'the tray under it is frosted, not liquid')
  const overlap = await page.eval(() => {
    const box = document.querySelector('.composer')?.getBoundingClientRect()
    const tray = document.querySelector('.composer__tray')?.getBoundingClientRect()
    return box && tray ? Math.round(box.bottom - tray.top) : null
  })
  assert.ok(overlap !== null && overlap <= 0, `the tray starts at the box's bottom edge, not under it (overlap ${overlap}px)`)
  assert.equal(await page.eval(() => document.querySelector('.composer [data-liquid]')), null, 'nothing inside it is glass again')
  await new Promise((r) => setTimeout(r, 1200))
  await s.shot(page, 'home')

  /** The cards on screen: how many are glass, their filters, and what each one's backdrop does. */
  const glass = () =>
    page.eval(() => {
      const cards = [...document.querySelectorAll('[data-liquid]')]
      const ids = cards.map((el) => /url\("?#([^")]+)"?\)/.exec(el.style.getPropertyValue('--liquid'))?.[1] ?? '')
      return {
        cards: cards.length,
        filters: document.querySelectorAll('filter[id^="liquid-"]').length,
        resolved: ids.every((id) => id && document.getElementById(id)?.querySelector('feDisplacementMap')),
        backdrop: cards[0] ? getComputedStyle(cards[0]).backdropFilter : '',
        sizes: new Set(cards.map((el) => `${el.offsetWidth}x${el.offsetHeight}`)).size
      }
    })

  await openSettings(page, 'Usage')
  await page.waitFor(() => document.querySelectorAll('[data-liquid]').length > 0, { timeout: 15_000, message: 'the cards on Usage to turn to glass' })
  // A size not drawn before turns liquid once its maps are drawn, off to the
  // side, a moment after the card shows (frosted until then).
  await page.waitFor(() => [...document.querySelectorAll('.usage-plan')].every((el) => el.hasAttribute('data-liquid')), {
    timeout: 15_000,
    message: 'the accounts’ cards to turn to glass'
  })
  // The page may still be swapping its cards for the loaded ones: the filters of
  // the ones it took away are let go on the next frame, so wait for that.
  await page.waitFor(
    () => {
      const filters = document.querySelectorAll('filter[id^="liquid-"]').length
      return filters > 0 && filters <= document.querySelectorAll('[data-liquid]').length
    },
    { timeout: 15_000, message: 'one filter per size on Usage, none left from cards it took away' }
  )
  const usage = await glass()
  assert.ok(usage.resolved, 'every card points at a filter that is on the page')
  assert.match(usage.backdrop, /^url\("?#liquid-\d+"?\) saturate\(/, 'its own bend and frost first, then the finish')
  assert.ok(usage.filters <= usage.cards, 'one filter per size, not per card')
  assert.ok(await page.eval(() => [...document.querySelectorAll('.usage-plan')].every((el) => el.hasAttribute('data-liquid'))), 'the accounts’ cards are glass too')
  await new Promise((r) => setTimeout(r, 1500))
  await s.shot(page, 'usage')

  await page.click('.settings__nav .nav-item', { text: /^Plugins$/ })
  await page.waitFor(() => document.querySelectorAll('[data-liquid]').length > 0, { timeout: 15_000, message: 'the cards on Plugins' })
  await new Promise((r) => setTimeout(r, 1500))
  await s.shot(page, 'plugins')
  // Leaving a page lets go of the filters only its cards used.
  await page.waitFor(
    () => {
      const cards = [...document.querySelectorAll('[data-liquid]')]
      const sizes = new Set(cards.map((el) => `${el.offsetWidth}x${el.offsetHeight}`)).size
      return document.querySelectorAll('filter[id^="liquid-"]').length <= sizes + 1
    },
    { timeout: 15_000, message: 'Usage’s filters let go on Plugins' }
  )
  const plugins = await glass()
  assert.ok(plugins.filters <= plugins.sizes + 1, `filters follow the cards on screen (${plugins.filters} for ${plugins.sizes} sizes)`)

  // Appearance → Glass: the strength and the look.
  await page.click('.settings__nav .nav-item', { text: /^Appearance$/ })
  await page.waitFor(() => [...document.querySelectorAll('.row__title, .settings-row__title, h3, span')].some((el) => el.textContent?.trim() === 'Liquid look'), { message: 'the Liquid glass rows' })
  await page.eval(() => [...document.querySelectorAll('span, h3, div')].find((el) => el.textContent?.trim() === 'Liquid glass')?.scrollIntoView({ block: 'center' }))
  await new Promise((r) => setTimeout(r, 1000))
  await s.shot(page, 'appearance')
  const glassSetting = (patch) =>
    page.eval(async (patch) => {
      const { appearance } = await window.api.settings.get()
      await window.api.settings.patch({ appearance: { ...appearance, glass: { ...appearance.glass, ...patch } } })
    }, patch)
  for (const look of ['clear', 'crystal']) {
    await glassSetting({ liquid: 100, liquidLook: look })
    await page.reload()
    await page.waitFor((look) => document.documentElement.dataset.liquidLook === look && document.body.dataset.seeThrough === 'on', { args: [look], timeout: 30_000, message: `the ${look} look` })
    await page.waitFor(() => document.querySelector('.composer')?.hasAttribute('data-liquid'), { timeout: 15_000, message: 'glass again' })
    assert.equal(await page.eval(() => getComputedStyle(document.documentElement).getPropertyValue('--liquid-k').trim()), '2', 'full strength')
    await new Promise((r) => setTimeout(r, 1200))
    await s.shot(page, `home-${look}`)
  }
  // 0 is off: plain frosted glass everywhere, and no filters.
  await glassSetting({ liquid: 0 })
  await page.reload()
  await page.waitFor(() => document.body.dataset.seeThrough === 'on' && Boolean(document.querySelector('.composer')), { timeout: 30_000, message: 'back with it off' })
  await new Promise((r) => setTimeout(r, 800))
  assert.deepEqual(await page.eval(() => [document.querySelectorAll('[data-liquid]').length, document.querySelectorAll('filter[id^="liquid-"]').length]), [0, 0], 'off at 0')
  await glassSetting({ liquid: 50, liquidLook: 'frosted' })

  // Off: no card keeps the attribute or its filter, and the filters are gone.
  // (Set from here, the page takes the setting when it loads, as it did turning it on.)
  await seeThrough(false)
  await page.reload()
  await page.waitFor(() => document.readyState === 'complete' && document.body.dataset.seeThrough !== 'on', { timeout: 30_000, message: 'see-through off' })
  await new Promise((r) => setTimeout(r, 500))
  const off = await glass()
  assert.deepEqual([off.cards, off.filters], [0, 0])
})
