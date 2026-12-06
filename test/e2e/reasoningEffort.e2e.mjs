/**
 * The model picker's reasoning slider, stepped (composer/ReasoningEffort.tsx),
 * the default look: dragged, the model and the level rise out of the track's
 * top over a wider handle, then fold back in as it settles on the nearest
 * level; the keys step it; the level chosen is kept. The other looks
 * (Settings → Appearance → Reasoning slider) still draw the old track.
 * Against the fake Codex (test/fixtures/fake-codex.mjs), whose models take
 * three to six levels.
 */
import assert from 'node:assert/strict'
import { chmodSync, copyFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { scenario } from './fixtures.mjs'

const FAKE_CODEX = fileURLToPath(new URL('../fixtures/fake-codex.mjs', import.meta.url))

function fakeCodex(s) {
  const base = join(dirname(s.homeDir), 'codex')
  const bin = join(base, 'bin', 'codex')
  mkdirSync(dirname(bin), { recursive: true })
  copyFileSync(FAKE_CODEX, bin)
  chmodSync(bin, 0o755)
  const state = join(base, 'state')
  mkdirSync(state, { recursive: true })
  return { EAON_CODEX_BIN: bin, FAKE_CODEX_STATE: state, FAKE_CODEX_ACCOUNT: 'chatgpt:plus' }
}

/** @param {import('./harness.mjs').Page} page */
async function openPicker(page) {
  for (let attempt = 0; ; attempt++) {
    await page.click('.chip--model')
    const opened = await page
      .waitFor(() => Boolean(document.querySelector('.mp')), { message: 'the model picker to open', timeout: 3000 })
      .then(() => true, () => false)
    if (opened) break
    if (attempt === 2) assert.fail('the model picker never opened')
  }
  await page.waitFor(() => {
    const picker = document.querySelector('.mp')
    return picker && picker.getAnimations({ subtree: true }).every((a) => a.playState !== 'running')
  }, { message: 'the model picker to finish opening' })
}

scenario('the reasoning slider: stepped, the level rising out of the track while dragged, the keys step it', { timeout: 150_000 }, async (s) => {
  const app = await s.launch({ env: fakeCodex(s) })
  const page = app.page
  await page.waitFor(async () => (await window.api.engines.refresh()).find((e) => e.id === 'codex')?.auth.state === 'signed-in', { timeout: 30_000, message: 'the fake Codex signed in' })
  await page.click('.chip--model.chip--connect', { text: /Use Codex/ })
  await page.waitFor(async () => (await window.api.settings.get()).selectedEngine === 'codex', { message: 'Chat on Codex' })
  await page.waitFor(() => !document.querySelector('.chip--connect'), { message: 'the button to show the model' })
  await openPicker(page)
  await page.find('.mp__foot .reasoning-effort')
  assert.equal(await page.eval(() => document.querySelector('.effort-track')), null, 'the old track is not the default any more')
  // A size up (224 wide on its own), with no line over it.
  const fit = await page.eval(() => {
    const foot = document.querySelector('.mp__foot')
    return {
      line: getComputedStyle(foot).borderTopWidth,
      slider: document.querySelector('.reasoning-effort__track').getBoundingClientRect().width,
      menu: document.querySelector('.mp').getBoundingClientRect().width
    }
  })
  assert.equal(fit.line, '0px', 'no line between the list and the slider')
  assert.ok(Math.abs(fit.slider - 224 * 1.2) < 2, `the slider a size up: ${fit.slider}`)
  assert.ok(fit.slider < fit.menu - 40, `with room either side in the menu: ${fit.slider} of ${fit.menu}`)

  // The list of models fades at an edge with more rows past it, rather than cutting a row off:
  // at the top only the bottom fades, in the middle both, at the end only the top. (Made short
  // here so the fake Codex's few models scroll.)
  const fadesAt = (where, expected) =>
    page.waitFor(
      (where, expected) => {
        const list = document.querySelector('.mp__list')
        list.style.maxHeight = '40px'
        const end = list.scrollHeight - list.clientHeight
        list.scrollTop = where === 'top' ? 0 : where === 'end' ? end : end / 2
        // Shortened by hand rather than by the app, so tell the list to look again.
        list.dispatchEvent(new Event('scroll'))
        const style = getComputedStyle(list)
        const got = [style.getPropertyValue('--mp-fade-top').trim(), style.getPropertyValue('--mp-fade-bottom').trim()]
        return end > 48 && got[0] === expected[0] && got[1] === expected[1] ? got : false
      },
      { args: [where, expected], message: `the list's fades with it scrolled to the ${where}: ${expected}` }
    )
  await fadesAt('top', ['0px', '18px'])
  await fadesAt('middle', ['18px', '18px'])
  await fadesAt('end', ['18px', '0px'])
  assert.match(await page.eval(() => getComputedStyle(document.querySelector('.mp__list')).maskImage), /linear-gradient/)
  await page.eval(() => {
    const list = document.querySelector('.mp__list')
    list.style.maxHeight = ''
    list.scrollTop = 0
  })
  // The menu takes its place again a frame or so later, its list long again: wait for it to hold
  // still, or the drag below is measured where the slider was and presses outside the menu.
  await page.waitFor(
    () => {
      const r = document.querySelector('.reasoning-effort__track').getBoundingClientRect()
      const at = `${Math.round(r.left)},${Math.round(r.top)}`
      const still = window.__trackAt === at
      window.__trackAt = at
      return still
    },
    { interval: 150, message: 'the menu holding still' }
  )

  const state = () =>
    page.eval(() => {
      const root = document.querySelector('.reasoning-effort')
      const track = root.querySelector('[role="slider"]')
      return {
        dragging: root.dataset.dragging,
        now: Number(track.getAttribute('aria-valuenow')),
        max: Number(track.getAttribute('aria-valuemax')),
        text: track.getAttribute('aria-valuetext'),
        label: Number(getComputedStyle(root.querySelector('.reasoning-effort__label')).opacity),
        shoulder: root.querySelector('path').getAttribute('d').includes('C'),
        thumb: root.querySelector('.reasoning-effort__thumb').getBoundingClientRect().width
      }
    })
  const rest = await state()
  assert.ok(rest.max >= 2, `the model takes ${rest.max + 1} levels`)
  assert.equal(rest.label, 0, 'the label folded away at rest')
  assert.equal(rest.shoulder, false, 'the plain pill at rest')
  const before = (await page.eval(() => window.api.settings.get())).effort

  // Drag from the handle to the far end, and hold.
  const box = await page.eval(() => {
    const r = document.querySelector('.reasoning-effort__track').getBoundingClientRect()
    const t = document.querySelector('.reasoning-effort__thumb').getBoundingClientRect()
    return { left: r.left, right: r.right, y: r.top + r.height / 2, thumb: t.left + t.width / 2 }
  })
  const mouse = (type, x, buttons = 1) => page.cdp.send('Input.dispatchMouseEvent', { type, x, y: box.y, button: 'left', buttons, clickCount: type === 'mouseMoved' ? 0 : 1 })
  await mouse('mouseMoved', box.thumb, 0)
  await mouse('mousePressed', box.thumb)
  for (let i = 1; i <= 8; i++) await mouse('mouseMoved', box.thumb + ((box.right - 4 - box.thumb) * i) / 8)
  await page.waitFor(() => {
    const root = document.querySelector('.reasoning-effort')
    return root.dataset.dragging === 'true' && Number(getComputedStyle(root.querySelector('.reasoning-effort__label')).opacity) > 0.99
  }, { message: 'the model and the level risen out of the track' })
  const held = await state()
  assert.equal(held.shoulder, true, 'the shoulder is up')
  assert.ok(held.thumb > rest.thumb + 4, `the handle widens while held: ${rest.thumb} → ${held.thumb}`)
  assert.equal(held.now, held.max)
  await s.shot(page, 'dragging')

  // Let go: it folds back in and settles on the top level, which is kept.
  await mouse('mouseReleased', box.right - 4, 0)
  await page.waitFor(() => {
    const root = document.querySelector('.reasoning-effort')
    return root.dataset.dragging === 'false' && Number(getComputedStyle(root.querySelector('.reasoning-effort__label')).opacity) === 0 && !root.querySelector('path').getAttribute('d').includes('C')
  }, { message: 'folded back into the track' })
  assert.equal((await state()).now, rest.max)
  await page.waitFor(async (before) => (await window.api.settings.get()).effort !== before, { args: [before], message: 'the top level kept' })
  const top = (await page.eval(() => window.api.settings.get())).effort

  // At the top: a supercharge in square pixels on the canvas (the fill lighting up, flicker, sparks
  // above the track), then a still pixel texture in the track only, for as long as it's chosen.
  const pixels = () =>
    page.eval(() => {
      const root = document.querySelector('.reasoning-effort')
      const canvas = root.querySelector('.reasoning-effort__pixels')
      const { width, height } = canvas
      const data = canvas.getContext('2d').getImageData(0, 0, width, height).data
      const trackTop = Math.round((20 / 52) * height)
      let above = 0
      let inTrack = 0
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
          if (data[(y * width + x) * 4 + 3] === 0) continue
          if (y < trackTop) above++
          else inTrack++
        }
      return { top: root.hasAttribute('data-top'), charging: root.hasAttribute('data-charging'), above, inTrack }
    })
  const settledTexture = (message) =>
    page.waitFor(
      () => {
        const root = document.querySelector('.reasoning-effort')
        if (root.hasAttribute('data-charging') || !root.hasAttribute('data-top')) return false
        const canvas = root.querySelector('.reasoning-effort__pixels')
        const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
        for (let i = 3; i < data.length; i += 4) if (data[i] > 0) return true
        return false
      },
      { message }
    )
  await settledTexture('the pixel texture settled in after the drag')
  const settled = await pixels()
  assert.ok(settled.inTrack > 0, 'pixels in the fill')
  assert.equal(settled.above, 0, 'no sparks left above the track once settled')
  await s.shot(page, 'top-settled')

  // The keys step it. (The picker hears of the kept level a moment after it is
  // saved, and glides to it; so wait for each step to land rather than read it at once.)
  const lands = (now, message) =>
    page.waitFor((now) => Number(document.querySelector('.reasoning-effort__track').getAttribute('aria-valuenow')) === now, { args: [now], message })
  await page.waitFor(async (top) => (await window.api.settings.get()).effort === top, { args: [top], message: 'the picker holds the top level' })
  await page.eval(() => document.querySelector('.reasoning-effort__track').focus())
  await page.press('ArrowLeft')
  await lands(rest.max - 1, '← one level down')
  await page.waitFor(async (top) => (await window.api.settings.get()).effort !== top, { args: [top], message: 'one level down kept' })
  const below = await pixels()
  assert.equal(below.top, false)
  assert.equal(below.inTrack + below.above, 0, 'off the top, no pixels')
  await page.press('Home')
  await lands(0, 'Home to the lowest')
  // End goes back to the top: it supercharges again, sparks jumping out above the track.
  await page.press('End')
  await lands(rest.max, 'End to the top')
  await page.waitFor(
    () => {
      const root = document.querySelector('.reasoning-effort')
      const canvas = root.querySelector('.reasoning-effort__pixels')
      const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, Math.round((20 / 52) * canvas.height)).data
      for (let i = 3; i < data.length; i += 4) if (data[i] > 0) return root.hasAttribute('data-charging')
      return false
    },
    { message: 'sparks above the track while it charges' }
  )
  await s.shot(page, 'top-charging')
  await settledTexture('settled again')
  assert.equal((await pixels()).above, 0)
  // Back down, for the old track below (which keeps stirring at its top level).
  await page.press('Home')
  await lands(0, 'Home again')
  await page.waitFor(async (top) => (await window.api.settings.get()).effort !== top, { args: [top], message: 'the lowest level kept' })

  // The old looks are still there to pick (Settings → Appearance → Reasoning slider).
  await page.eval(async () => {
    const { appearance } = await window.api.settings.get()
    await window.api.settings.patch({ appearance: { ...appearance, effortStyle: 'characters' } })
  })
  await page.reload()
  await page.waitFor(() => Boolean(document.querySelector('.chip--model')) && !document.querySelector('.chip--connect'), { message: 'the model button back' })
  await openPicker(page)
  await page.find('.mp__foot .effort-track')
  assert.equal(await page.eval(() => document.querySelector('.reasoning-effort')), null)
})
