/**
 * Settings → ADE → Terminal engine → Ghostty: a pane runs on Ghostty's
 * terminal core (code/terminal/ghostty.ts) instead of xterm.js. It takes
 * typing, shows what the shell prints, finds text through its scrollback,
 * follows a theme change, and draws only when something changed: a pane
 * sitting idle asks the window for no frames at all.
 */
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { openAde, scenario } from './fixtures.mjs'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

scenario('ADE terminal on the Ghostty engine: typing, output, find, theme, and no drawing while idle', { timeout: 120_000 }, async (s) => {
  const app = await s.launch({})
  const page = app.page
  const folder = join(s.homeDir, 'project')
  mkdirSync(folder, { recursive: true })
  const settings = await page.eval(() => window.api.settings.get())
  assert.equal(settings.ade.engine, 'xterm', 'xterm.js until Ghostty is picked')
  await openAde(page, { eaonCode: { ...settings.eaonCode, lastCwd: folder }, ade: { engine: 'ghostty' } })
  await page.click('.code-header .header-btn', { text: /New terminal/ })
  await page.click('.menu [role="menuitem"], .menu button', { text: /^Shell/ })

  // Ghostty's canvas, and no xterm, in the pane.
  await page.find('.term-pane .term-wrapper--ghostty .term-ghostty-screen', { timeout: 20_000 })
  assert.equal(await page.eval(() => document.querySelectorAll('.term-pane .xterm').length), 0, 'no xterm in the pane')

  const pane = await page.waitFor(async () => Object.values(await window.api.terminals.layout()).flat()[0]?.id, { message: 'the shell pane' })
  await page.eval((id) => {
    window.__out = ''
    window.api.terminals.onData((e) => {
      if (e.paneId === id) window.__out += e.data
    })
  }, pane)

  // The shell is up once it answers (keys sent before it is are dropped, ptyManager write).
  await page.waitFor(
    (id) => {
      if (window.__out.includes('ready-1')) return true
      if (!(Date.now() - (window.__poked ?? 0) < 3000)) {
        window.__poked = Date.now()
        window.api.terminals.write(id, 'echo ready-$((0+1))\r')
      }
      return false
    },
    { args: [pane], timeout: 30_000, message: 'the shell up' }
  )

  // Typed from the keyboard into the pane, a key at a time.
  await page.click('.term-pane .term-ghostty-screen')
  await page.waitFor(() => Boolean(document.activeElement?.closest('.term-wrapper--ghostty')), { message: 'the pane to have the keyboard' })
  for (const key of 'echo ghostok') await page.press(key)
  await page.press('Enter')
  await page.waitFor(() => /ghostok\r?\n/.test(window.__out.split('echo ghostok').slice(1).join('')), { timeout: 15_000, message: 'the shell to echo what was typed' })

  // Enough output to scroll, then Find looks through all of it: the command line and its output.
  await page.eval((id) => window.api.terminals.write(id, 'for i in $(seq 1 200); do echo line-$i; done; echo ghostok\r'), pane)
  await page.waitFor(() => window.__out.includes('line-200'), { timeout: 15_000, message: 'the lines printed' })
  await sleep(500)
  await page.click('.term-pane .term-ghostty-screen')
  await page.press(process.platform === 'darwin' ? 'Meta+f' : 'Control+Shift+f')
  await page.find('.find-bar--term .find-bar__input')
  await page.waitFor(() => document.activeElement?.matches('.find-bar--term .find-bar__input') ?? false, { message: 'the find bar to have the keyboard' })
  await page.type('ghostok')
  const count = await page.waitFor(
    () => {
      const text = document.querySelector('.find-bar--term .find-bar__count')?.textContent ?? ''
      return /^\d+ of [3-9]/.test(text) ? text : null
    },
    { message: 'find to count the matches, scrollback included' }
  )
  await s.shot(page, 'ghostty-find')
  // The match on show is selected; Escape closes the bar and the selection goes with it.
  await page.press('Escape')
  await page.waitFor(() => !document.querySelector('.find-bar--term'), { message: 'the find bar closed' })
  assert.match(count, /of [3-9]/)

  // Idle: no frames asked for, where the library alone would ask for one every
  // frame. (Before the theme below: its scene, a starfield, animates by itself.)
  await sleep(1500)
  const frames = await page.eval(async () => {
    let asked = 0
    const raf = window.requestAnimationFrame
    window.requestAnimationFrame = (callback) => {
      asked++
      return raf.call(window, callback)
    }
    await new Promise((r) => setTimeout(r, 2000))
    window.requestAnimationFrame = raf
    return asked
  })
  assert.ok(frames < 10, `an idle pane draws nothing: ${frames} frames asked for in 2 s`)

  // A theme change reaches what the open pane already shows: a block in the
  // palette's blue turns Dracula's blue, and Dracula's scene shows through
  // the background (ghostty.ts swaps the theme's colours in as it draws).
  await page.eval((id) => window.api.terminals.write(id, "printf '\\033[44m%40s\\033[0m\\n' ''\r"), pane)
  await page.waitFor(() => /\x1b\[44m {40}/.test(window.__out), { message: 'the blue block printed' })
  await sleep(400)
  const DRACULA_BLUE = [0xbd, 0x93, 0xf9]
  const paint = (rgb) =>
    page.eval((rgb) => {
      const canvas = document.querySelector('.term-pane .term-ghostty-screen')
      const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height)
      let hits = 0
      let clear = 0
      for (let i = 0; i < data.length; i += 4) {
        if (Math.abs(data[i] - rgb[0]) < 4 && Math.abs(data[i + 1] - rgb[1]) < 4 && Math.abs(data[i + 2] - rgb[2]) < 4 && data[i + 3] > 250) hits++
        if (data[i + 3] < 16) clear++
      }
      return { hits, clear: clear / (data.length / 4) }
    }, rgb)
  assert.equal((await paint(DRACULA_BLUE)).hits, 0, 'no Dracula blue before Dracula')
  await page.click('.term-pane .term-ghostty-screen')
  for (const key of '/theme') await page.press(key)
  await page.press('Enter')
  await page.click('.theme-picker .theme-row', { text: /Dracula/ })
  await page.waitFor(() => !document.querySelector('.theme-picker'), { message: 'the picker closed' })
  const after = await page.waitFor(
    async () => {
      const canvas = document.querySelector('.term-pane .term-ghostty-screen')
      return canvas ? true : null
    },
    { message: 'the pane still drawn' }
  ).then(() => sleep(600)).then(() => paint(DRACULA_BLUE))
  assert.ok(after.hits > 100, `the block is in Dracula's blue now: ${after.hits} pixels`)
  assert.ok(after.clear > 0.5, `the background is see-through over the scene: ${Math.round(after.clear * 100)}% clear`)
  await s.shot(page, 'ghostty-theme')

  // A paste arrives as one, bracketed, when the program asked for that: cat -v
  // shows the markers (a paste sent as typed text ran line by line).
  await page.eval((id) => window.api.terminals.write(id, "printf '\\033[?2004h'; cat -v\r"), pane)
  await sleep(800)
  await page.eval(() => {
    const data = new DataTransfer()
    data.setData('text/plain', 'pasted-1\n')
    document.querySelector('.term-wrapper--ghostty').dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await page.waitFor(() => window.__out.includes('^[[200~pasted-1'), { message: 'the paste bracketed' })
  await page.eval((id) => window.api.terminals.write(id, '\x03'), pane)

  // Closing the pane ends it cleanly.
  await page.click('.term-pane .term-pane__btn--close')
  const ask = await page.eval(() => Boolean(document.querySelector('[role="dialog"]')))
  if (ask) await page.click('[role="dialog"] button', { text: 'Close terminal' })
  await page.waitFor(async () => Object.values(await window.api.terminals.layout()).flat().length === 0, { message: 'the pane closed' })
  const errors = app.pageErrors().filter((e) => /ghostty|terminal|wasm|WebAssembly/i.test(e))
  assert.deepEqual(errors, [], 'no errors from the terminal')
})
