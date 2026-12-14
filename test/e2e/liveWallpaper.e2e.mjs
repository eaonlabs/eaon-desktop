/**
 * Eaon's live wallpapers (See-through → Eaon → Reef, Shoal): creatures of
 * characters on tiles, drawn behind the app as they swim
 * (seeThrough/liveWallpaper.ts). It plays, holds still with its Play switch
 * off or with Reduce motion on, shows in Settings as a still of itself with
 * no Style to pick, and picking a picture, then a live one, then the picture
 * again draws each in turn.
 */
import assert from 'node:assert/strict'
import { openSettings, scenario } from './fixtures.mjs'

/** A fingerprint of what the live wallpaper shows now, or null without one. */
const printOf = (page) =>
  page.eval(() => {
    const el = /** @type {HTMLCanvasElement | null} */ (document.querySelector('.see-through .see-through__live'))
    if (!el) return null
    const ctx = /** @type {CanvasRenderingContext2D} */ (el.getContext('2d'))
    const data = ctx.getImageData(0, 0, el.width, el.height).data
    let print = 0
    for (let i = 0; i < data.length; i += 4 * 97) print = (print * 31 + data[i] + data[i + 1] * 3 + data[i + 2] * 7) % 1_000_003
    return print
  })

/**
 * Patches See-through and the theme, and reloads: main tells every window
 * but the one that changed a setting, so the page takes it up on reload.
 */
async function patch(page, seeThrough, appearance = {}) {
  await page.eval(
    async (see, extra) => {
      const { appearance } = await window.api.settings.get()
      await window.api.settings.patch({ appearance: { ...appearance, ...extra, seeThrough: { ...appearance.seeThrough, ...see } } })
    },
    seeThrough,
    appearance
  )
  await page.reload()
  await page.waitFor(() => Boolean(document.querySelector('.see-through[data-ready]')), { timeout: 30_000, message: 'the wallpaper drawn' })
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Whether the layer shows the live wallpaper (true) or a picture (false), once one is drawn. */
const drawnLive = (page, live, message) =>
  page.waitFor(
    (want) => {
      const child = document.querySelector('.see-through[data-ready] .see-through__layer')?.firstElementChild
      return Boolean(child && child.classList.contains('see-through__live') === want)
    },
    { args: [live], timeout: 30_000, message }
  )

scenario('a live wallpaper swims behind the app, holds still when asked, and has a still of itself in Settings', { timeout: 150_000 }, async (s) => {
  const app = await s.launch()
  const page = app.page
  await patch(page, { enabled: true, source: 'eaon', wallpaper: 'reef', style: 'halftone', videoPlays: true, tint: 30 }, { mode: 'light', reduceMotion: 'off' })

  await drawnLive(page, true, 'Reef drawn behind the app')
  const size = await page.eval(() => {
    const el = /** @type {HTMLCanvasElement} */ (document.querySelector('.see-through__live'))
    const layer = /** @type {HTMLElement} */ (document.querySelector('.see-through__layer'))
    return {
      width: el.width,
      shown: Math.round(el.getBoundingClientRect().width),
      layer: Math.round(layer.getBoundingClientRect().width),
      dpr: devicePixelRatio,
      pictures: layer.children.length
    }
  })
  assert.equal(size.pictures, 1, 'one picture in the layer: the live one')
  assert.equal(size.shown, size.layer, 'it fills the display-sized layer')
  assert.equal(size.width, Math.round(size.layer * Math.min(2, size.dpr)), 'at up to two pixels a point')
  await wait(400)
  await s.shot(page, 'reef-light')

  // It plays.
  const first = await printOf(page)
  await wait(700)
  assert.notEqual(await printOf(page), first, 'the creatures moved')

  // Its Play switch off: it holds still.
  await patch(page, { videoPlays: false })
  await drawnLive(page, true, 'Reef again')
  const held = await printOf(page)
  await wait(800)
  assert.equal(await printOf(page), held, 'held still with Play off')

  // Play on, Reduce motion on: still.
  await patch(page, { videoPlays: true }, { reduceMotion: 'on' })
  await drawnLive(page, true, 'Reef again')
  await page.waitFor(() => document.body.dataset.reduceMotion === 'on', { message: 'Reduce motion on' })
  await wait(200)
  const reduced = await printOf(page)
  await wait(800)
  assert.equal(await printOf(page), reduced, 'held still with Reduce motion on')
  await patch(page, {}, { reduceMotion: 'off' })
  await drawnLive(page, true, 'Reef again')

  // Settings: a still of each live one among Eaon's, a Play switch, and no Style to pick.
  await openSettings(page, 'Appearance')
  await page.find('.wallpaper-styles[aria-label="Eaon wallpaper"] .wallpaper-styles__canvas[data-live="reef"]')
  await page.find('.wallpaper-styles[aria-label="Eaon wallpaper"] .wallpaper-styles__canvas[data-live="shoal"]')
  const settings = await page.eval(() => {
    const still = /** @type {HTMLCanvasElement} */ (document.querySelector('.wallpaper-styles__canvas[data-live="shoal"]'))
    const data = /** @type {CanvasRenderingContext2D} */ (still.getContext('2d')).getImageData(0, 0, still.width, still.height).data
    const colours = new Set()
    for (let i = 0; i < data.length; i += 4 * 13) colours.add(`${data[i] >> 4},${data[i + 1] >> 4},${data[i + 2] >> 4}`)
    return {
      colours: colours.size,
      play: document.body.textContent?.includes('Play the animation') ?? false,
      styles: Boolean(document.querySelector('.wallpaper-styles[aria-label="Style"]'))
    }
  })
  assert.ok(settings.colours > 4, `the still is drawn, not blank (${settings.colours} colours)`)
  assert.ok(settings.play, 'Play the animation is there')
  assert.equal(settings.styles, false, 'no Style to pick for a live wallpaper')
  await page.eval(() => document.querySelector('.wallpaper-styles[aria-label="Eaon wallpaper"]')?.scrollIntoView({ block: 'center' }))
  await wait(300)
  await s.shot(page, 'settings')

  // Picked from Settings: a picture, a live one, then the picture again. Each is drawn, and Style comes and goes.
  for (const [name, live] of /** @type {const} */ ([
    ['Dusk', false],
    ['Shoal', true],
    ['Dusk', false]
  ])) {
    await page.click('.wallpaper-styles[aria-label="Eaon wallpaper"] .wallpaper-styles__item', { text: new RegExp(`^${name}$`) })
    await drawnLive(page, live, `${name} drawn`)
    await page.waitFor((want) => Boolean(document.querySelector('.wallpaper-styles[aria-label="Style"]')) === !want, { args: [live], message: `Style ${live ? 'gone' : 'back'} for ${name}` })
  }

  // Shoal, light and dark, and Reef dark, behind the app.
  await patch(page, { wallpaper: 'shoal' }, { mode: 'light' })
  await drawnLive(page, true, 'Shoal drawn')
  await wait(1200)
  await s.shot(page, 'shoal-light')
  await patch(page, {}, { mode: 'dark' })
  await drawnLive(page, true, 'Shoal drawn')
  await wait(1200)
  await s.shot(page, 'shoal-dark')
  await patch(page, { wallpaper: 'reef' })
  await drawnLive(page, true, 'Reef drawn')
  await wait(1200)
  await s.shot(page, 'reef-dark')
})
