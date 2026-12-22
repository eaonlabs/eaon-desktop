/**
 * Menus over see-through: a menu is liquid glass (seeThrough/liquidGlass.ts),
 * and what is behind it must come out frosted, never sharp. Run with the
 * Glass settings a user reported it with: blur 74, transparency 100, liquid
 * 100 (frosted), over the Pines wallpaper, dithered, with Fade out.
 */
import assert from 'node:assert/strict'
import { scenario, useFakeModel } from './fixtures.mjs'

scenario('glass menus: the model menu over see-through frosts what is behind it', { timeout: 120_000 }, async (s) => {
  const fake = await s.fake()
  const app = await s.launch()
  const page = app.page
  await useFakeModel(page, fake)
  await page.eval(async () => {
    const { appearance } = await window.api.settings.get()
    await window.api.settings.patch({
      appearance: {
        ...appearance,
        seeThrough: { ...appearance.seeThrough, enabled: true, source: 'eaon', wallpaper: 'pines', style: 'dither', fade: true, tint: 0, texture: false },
        glass: { blur: 74, transparency: 100, liquid: 100, liquidLook: 'frosted' }
      }
    })
  })
  await page.reload()
  await page.waitFor(() => document.body.dataset.seeThrough === 'on', { timeout: 30_000, message: 'see-through on' })
  await page.waitFor(() => document.querySelector('.composer')?.getAttribute('data-liquid') === 'panel', { timeout: 15_000, message: 'the message box as glass' })
  await new Promise((r) => setTimeout(r, 1500))
  await s.shot(page, 'home')

  await page.click('.chip--model')
  await page.waitFor(() => document.querySelector('.menu.mp')?.hasAttribute('data-liquid'), { timeout: 15_000, message: 'the model menu open, as glass' })
  await new Promise((r) => setTimeout(r, 2500))

  const menu = await page.eval(() => {
    const el = document.querySelector('.menu.mp')
    const id = /url\("?#([^")]+)"?\)/.exec(el.style.getPropertyValue('--liquid'))?.[1] ?? ''
    const filter = id ? document.getElementById(id) : null
    const frost = filter?.querySelector('[result="frost"]')
    const blurred = frost && filter.querySelector(`[result="${frost.getAttribute('in')}"]`)
    return {
      liquid: el.dataset.liquid ?? null,
      filter: Boolean(filter),
      frost: frost ? { tag: frost.tagName, values: frost.getAttribute('values')?.replace(/\s+/g, ' ').trim(), from: blurred?.tagName } : null,
      rim: filter?.querySelector('[result="soft"]')?.getAttribute('stdDeviation') ?? null
    }
  })
  await s.shot(page, 'model-menu')
  assert.equal(menu.liquid, 'float', 'the menu is liquid glass')
  assert.ok(menu.filter, 'it points at a filter that is on the page')
  // The blur sees nothing past the menu's box and takes in clear from beyond it; made opaque after,
  // the frost hides the page under the menu rather than laying a thin copy over it.
  assert.deepEqual(menu.frost, { tag: 'feColorMatrix', values: '1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 0 1', from: 'feGaussianBlur' }, 'the frost is made opaque after its blur')
  assert.equal(menu.rim, '6', 'a menu’s rim is softened more than a card’s')
})
