/**
 * See-through with Fade out over a still wallpaper: the fade's steps are
 * copies of the picture blurred once, ahead of time, not frosted layers. The
 * compositor blurred those again on every frame anything frosted moved over
 * them, and scrolling a long chat (its top and foot veils are frosted) dropped
 * frames. And they are drawn into one canvas the window's size, not kept as
 * six masked copies of the picture, which held hundreds of megabytes in the
 * GPU process. One of Eaon's own wallpapers, so the test needs no desktop.
 */
import assert from 'node:assert/strict'
import { scenario } from './fixtures.mjs'

scenario('See-through Fade out over a still picture is baked, not blurred again as the page moves', { timeout: 120_000 }, async (s) => {
  const app = await s.launch()
  const page = app.page
  await page.eval(async () => {
    const { appearance } = await window.api.settings.get()
    await window.api.settings.patch({
      appearance: { ...appearance, seeThrough: { ...appearance.seeThrough, enabled: true, source: 'eaon', style: 'photo', fade: true } }
    })
  })
  await page.reload()

  await page.waitFor(() => (document.querySelector('.see-through[data-ready] .see-through__faded')?.width ?? 0) === Math.round(innerWidth), {
    timeout: 30_000,
    message: 'Fade out, baked into one canvas the window’s size'
  })
  /** Alpha down the middle of the fade's canvas, at these shares of its height, and a fingerprint of what it holds. */
  const read = () =>
    page.eval(() => {
      const el = /** @type {HTMLCanvasElement} */ (document.querySelector('.see-through__faded'))
      const ctx = /** @type {CanvasRenderingContext2D} */ (el.getContext('2d', { willReadFrequently: true }))
      const at = (share) => ctx.getImageData(Math.floor(el.width / 2), Math.min(el.height - 1, Math.floor(el.height * share)), 1, 1).data[3]
      const row = ctx.getImageData(0, el.height - 2, el.width, 1).data
      let print = 0
      for (let i = 0; i < row.length; i += 16) print = (print * 31 + row[i] + row[i + 1] * 3 + row[i + 2] * 7) % 1_000_003
      return {
        alpha: [0.1, 0.25, 0.35, 0.6, 0.97].map(at),
        print,
        frosted: [...document.querySelectorAll('.see-through *')].filter((e) => getComputedStyle(e).backdropFilter !== 'none').length,
        veil: Boolean(document.querySelector('.see-through__fade > i')),
        layers: document.querySelectorAll('.see-through canvas').length
      }
    })
  const fade = await read()
  assert.equal(fade.frosted, 0, 'no frosted layer is left behind the page to blur on every frame')
  assert.ok(fade.veil, "the page's colour still dims the lower part")
  assert.equal(fade.layers, 2, 'the picture and one canvas for the fade, not a copy per step')
  const [top, above, easing, middle, foot] = fade.alpha
  assert.equal(top, 0, 'the top of the window shows the picture sharp')
  assert.equal(above, 0, 'nothing of the fade before it begins')
  assert.ok(easing > 0 && easing < 255, `its first step eases in (alpha ${easing})`)
  assert.equal(middle, 255, 'whole lower down')
  assert.equal(foot, 255, 'and at the foot')

  // The window moves: the fade is drawn again for where the picture is under it.
  await app.main(() => {
    const { BrowserWindow } = require('electron')
    const win = BrowserWindow.getAllWindows()[0]
    const [x, y] = win.getPosition()
    win.setPosition(x + 160, y)
  })
  await page.waitFor((was) => {
    const el = /** @type {HTMLCanvasElement} */ (document.querySelector('.see-through__faded'))
    const row = /** @type {CanvasRenderingContext2D} */ (el.getContext('2d', { willReadFrequently: true })).getImageData(0, el.height - 2, el.width, 1).data
    let print = 0
    for (let i = 0; i < row.length; i += 16) print = (print * 31 + row[i] + row[i + 1] * 3 + row[i + 2] * 7) % 1_000_003
    return print !== was
  }, { args: [fade.print], message: 'the fade drawn again for the new place' })

  // Fade out off: the steps go with it.
  await page.eval(async () => {
    const { appearance } = await window.api.settings.get()
    await window.api.settings.patch({ appearance: { ...appearance, seeThrough: { ...appearance.seeThrough, fade: false } } })
  })
  await page.reload()
  await page.waitFor(() => Boolean(document.querySelector('.see-through[data-ready]')), { timeout: 30_000, message: 'the picture again' })
  await page.waitFor(() => !document.querySelector('.see-through__faded') && !document.querySelector('.see-through__fade'), {
    message: 'Fade out gone with its setting'
  })
})
