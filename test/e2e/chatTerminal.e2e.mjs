/**
 * The terminal under a project chat stays sharp while the conversation's foot
 * blurs. That blur (chat.css .scroll-veil--foot) runs on past the message box,
 * and over the panel it blurred the panel's header away: its title, the
 * buttons that split and hide it. See-through is on, as the blur there takes
 * in the wallpaper too.
 */
import assert from 'node:assert/strict'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { scenario } from './fixtures.mjs'
import { screensDir } from './harness.mjs'

const words = 'The racks go in the garage first, then the cooling, then power from the street. '.repeat(14)

/** @param {string} id @param {'user' | 'assistant'} role @param {string} text @param {number} at */
const message = (id, role, text, at) => ({ id, role, parts: [{ type: 'text', text }], createdAt: at })

/** A picture of part of the page, as PNG data. @param {import('./harness.mjs').Page} page @param {{ x: number, y: number, width: number, height: number }} clip */
const picture = async (page, clip) =>
  /** @type {{ data: string }} */ (await page.cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true, clip: { ...clip, scale: 1 } })).data

/**
 * The most any channel of any pixel differs between two pictures of the same size, decoded in the page.
 * @param {import('./harness.mjs').Page} page @param {string} a @param {string} b
 * @returns {Promise<number>}
 */
const furthest = (page, a, b) =>
  page.eval(
    async (one, two) => {
      const pixels = async (/** @type {string} */ data) => {
        const image = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: 'image/png' }))
        const canvas = new OffscreenCanvas(image.width, image.height)
        const context = /** @type {OffscreenCanvasRenderingContext2D} */ (canvas.getContext('2d'))
        context.drawImage(image, 0, 0)
        return context.getImageData(0, 0, image.width, image.height).data
      }
      const [x, y] = await Promise.all([pixels(one), pixels(two)])
      let most = 0
      for (let i = 0; i < x.length; i++) most = Math.max(most, Math.abs(x[i] - y[i]))
      return most
    },
    a,
    b
  )

/** Scrolls the thread and waits for the foot's veil to settle where that leaves it. @param {import('./harness.mjs').Page} page @param {'top' | 'end'} to */
async function scrollThread(page, to) {
  await page.eval((end) => {
    const thread = /** @type {HTMLElement} */ (document.querySelector('.thread'))
    thread.scrollTop = end ? thread.scrollHeight : 0
  }, to === 'end')
  await page.waitFor(
    (end) => (document.querySelector('.scroll-veil--foot')?.getAttribute('style') ?? '').includes(`--veil: ${end ? '0.000' : '1.000'}`),
    { args: [to === 'end'], message: `the foot's veil ${to === 'end' ? 'gone' : 'at its fullest'}` }
  )
  // Its eased transition (320 ms), and a frame to paint it.
  await page.eval(() => new Promise((done) => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(done)), 500)))
}

scenario("the terminal under a chat is never under the conversation's blur", { timeout: 150_000 }, async (s) => {
  // Started clean here rather than by the launch, which would clear the lists written below.
  rmSync(s.profileDir, { recursive: true, force: true })
  rmSync(s.homeDir, { recursive: true, force: true })
  const folder = join(s.homeDir, 'data-center')
  mkdirSync(folder, { recursive: true })
  const now = Date.now()
  const store = join(s.profileDir, 'store')
  mkdirSync(store, { recursive: true })
  writeFileSync(join(store, 'projects.json'), JSON.stringify([{ id: 'p-dc', workspaceId: 'work', name: 'data-center', instructions: '', createdAt: now - 60_000, folder }]))
  // Long enough to scroll well past a screenful.
  const messages = Array.from({ length: 10 }, (_, i) => message(`m${i}`, i % 2 ? 'assistant' : 'user', words, now - 50_000 + i * 1000))
  writeFileSync(
    join(store, 'chats.json'),
    JSON.stringify([
      { id: 'c-dc', workspaceId: 'work', projectId: 'p-dc', title: 'Plan the build', messages, createdAt: now - 50_000, updatedAt: now, archived: false, pinned: false, unread: false, modelId: null, effort: 'medium' }
    ])
  )
  const app = await s.launch({
    fresh: false,
    seed: { 'settings.json': { activeWorkspaceId: 'work', chatSide: 'ide', general: { tabs: ['chat', 'ide', 'ade'] } } }
  })
  const page = app.page
  await page.eval(async () => {
    const { appearance } = await window.api.settings.get()
    await window.api.settings.patch({ appearance: { ...appearance, seeThrough: { ...appearance.seeThrough, enabled: true, source: 'eaon', style: 'photo', fade: false } } })
  })
  await page.reload()
  await page.waitFor(() => Boolean(document.querySelector('.see-through[data-ready]')), { timeout: 30_000, message: 'the wallpaper' })

  await page.click('.mode-switch__option[data-tab="ide"]')
  await page.click('.sidebar [role="button"]', { text: /Plan the build/ })
  await page.waitFor(() => {
    const thread = document.querySelector('.thread')
    return Boolean(thread && thread.scrollHeight > thread.clientHeight * 2)
  }, { message: 'the chat open, longer than the window' })
  await page.click('button[aria-label="Terminal panel"]')
  await page.find('.term-drawer .term-drawer__head')

  // Inside the header, clear of the panel's border and rounded corners, which
  // meet the blurred margins beside it.
  const clip = await page.eval(() => {
    const head = /** @type {HTMLElement} */ (document.querySelector('.term-drawer__head')).getBoundingClientRect()
    return { x: Math.ceil(head.left + 16), y: Math.ceil(head.top + 3), width: Math.floor(head.width - 32), height: Math.floor(head.height - 6) }
  })
  await scrollThread(page, 'end')
  // The shell names itself once it starts: wait for the header to settle.
  let clear = await picture(page, clip)
  for (let tries = 0; tries < 20; tries++) {
    await new Promise((done) => setTimeout(done, 700))
    const again = await picture(page, clip)
    if (again === clear) break
    clear = again
  }

  await scrollThread(page, 'top')
  await s.shot(page, 'scrolled-up')
  const blurred = await picture(page, clip)
  // Its text can be drawn again a shade apart as the layers around it change; under the blur it went to a smudge.
  const moved = await furthest(page, clear, blurred)
  if (moved > 24) {
    mkdirSync(screensDir, { recursive: true })
    writeFileSync(join(screensDir, `${s.slug}-header-clear.png`), Buffer.from(clear, 'base64'))
    writeFileSync(join(screensDir, `${s.slug}-header-blurred.png`), Buffer.from(blurred, 'base64'))
  }
  assert.ok(moved <= 24, `the terminal's header looks the same with the conversation's foot blurred, so it is not under the blur (a pixel moved ${moved} of 255)`)
})
