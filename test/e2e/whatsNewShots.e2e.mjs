/**
 * The pictures for What's New (docs/whats-new, named in CHANGELOG.md): each
 * new feature as it looks, cropped close at 2×, from a tidy setup (a plain
 * prompt, a project with a few files), saved as PNG to EAON_SHOTS_OUT. Not a
 * test: skipped unless EAON_SHOTS_OUT is set. Turn them into what the app
 * bundles with `cwebp -q 86 <name>.png -o docs/whats-new/<name>.webp`.
 */
import { chmodSync, copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { openAde, scenario } from './fixtures.mjs'

const OUT = process.env.EAON_SHOTS_OUT
const skip = !OUT

/** A close crop of what `selectors` cover (together), `pad` around it, at 2×. */
async function crop(page, name, selectors, pad = 0) {
  const box = await page.eval(
    (selectors, pad) => {
      const rects = selectors.map((s) => document.querySelector(s)?.getBoundingClientRect()).filter(Boolean)
      if (!rects.length) return null
      const left = Math.max(0, Math.min(...rects.map((r) => r.left)) - pad)
      const top = Math.max(0, Math.min(...rects.map((r) => r.top)) - pad)
      const right = Math.min(innerWidth, Math.max(...rects.map((r) => r.right)) + pad)
      const bottom = Math.min(innerHeight, Math.max(...rects.map((r) => r.bottom)) + pad)
      return { x: left, y: top, width: right - left, height: bottom - top }
    },
    selectors,
    pad
  )
  if (!box) throw new Error(`nothing to crop for ${name}: ${selectors.join(', ')}`)
  const shot = await page.cdp.send('Page.captureScreenshot', { format: 'png', clip: { ...box, scale: 2 }, captureBeyondViewport: true })
  mkdirSync(OUT, { recursive: true })
  writeFileSync(join(OUT, `${name}.png`), Buffer.from(shot.data, 'base64'))
}

/** A plain prompt for the shells, so a picture shows the folder and no one's name or computer. */
function plainShell(home) {
  writeFileSync(join(home, '.zshrc'), "PROMPT='%1~ %# '\nunsetopt PROMPT_SP\n")
  writeFileSync(join(home, '.bashrc'), "PS1='\\W $ '\n")
}

/** A small web project to look at. */
function project(home) {
  const root = join(home, 'acme-web')
  const files = {
    'package.json': '{ "name": "acme-web", "private": true }\n',
    'README.md': '# Acme web\n',
    'tsconfig.json': '{}\n',
    'src/app.tsx': 'export function App() {}\n',
    'src/main.tsx': 'import { App } from "./app"\n',
    'src/components/Button.tsx': 'export function Button() {}\n',
    'src/components/Header.tsx': 'export function Header() {}\n',
    'src/components/Sidebar.tsx': 'export function Sidebar() {}\n',
    'src/lib/api.ts': 'export const api = {}\n',
    'src/styles/app.css': 'body {}\n',
    'public/logo.svg': '<svg/>\n'
  }
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return root
}

scenario('pictures: a terminal minimized under the grid, and the file tree', { skip, timeout: 150_000 }, async (s) => {
  const root = join(s.homeDir, 'acme-web')
  const app = await s.launch({
    seed: {
      'ade-terminals.json': {
        [root]: [
          { id: 'pane-server', name: 'Server', agent: 'shell' },
          { id: 'pane-tests', name: 'Tests', agent: 'shell' },
          { id: 'pane-shell', name: 'Shell', agent: 'shell' }
        ]
      }
    }
  })
  plainShell(s.homeDir)
  project(s.homeDir)
  const page = app.page
  await openAde(page, { eaonCode: { lastCwd: root } })
  await page.waitFor(() => document.querySelectorAll('.term-pane .xterm').length === 3, { message: 'three terminals' })
  const type = async (pane, line) => {
    await page.waitFor(
      async (pane, line) => {
        window.api.terminals.write(pane, `${line}\r`)
        return true
      },
      { args: [pane, line] }
    )
  }
  await new Promise((r) => setTimeout(r, 1500))
  await type('pane-server', 'clear; ls src src/components')
  await type('pane-tests', 'clear; ls -1')
  await new Promise((r) => setTimeout(r, 1200))
  await page.click('.term-pane:has(.term-pane__title[title$="· Shell"]) .term-pane__btn--minimize')
  await page.find('.term-dock__chip', { text: /Shell/ })
  await new Promise((r) => setTimeout(r, 600))
  // The bottom of the grid and the row under it, where the chip is: the picture is about that.
  await page.eval(() => {
    const dock = document.querySelector('.term-dock').getBoundingClientRect()
    const mark = document.createElement('div')
    mark.id = 'shot-minimize'
    Object.assign(mark.style, { position: 'fixed', left: `${dock.left}px`, top: `${dock.top - 260}px`, width: `${Math.min(dock.width, 1100)}px`, height: `${dock.height + 268}px`, pointerEvents: 'none' })
    document.body.append(mark)
  })
  await crop(page, 'minimize', ['#shot-minimize'])
  await page.eval(() => document.getElementById('shot-minimize')?.remove())

  await page.click('button[aria-label="Dock"]')
  await page.click('.dock-choice__main', { text: /^Files/ })
  await page.waitFor(() => document.querySelectorAll('.files-view__rows [role="treeitem"]').length > 3, { message: 'the tree' })
  await page.click('.files-view__row', { text: /^src$/ })
  await page.waitFor(() => [...document.querySelectorAll('.files-view__name')].some((n) => n.textContent === 'components'), { message: 'src open' })
  await page.click('.files-view__row', { text: /^components$/ })
  await page.waitFor(() => [...document.querySelectorAll('.files-view__name')].some((n) => n.textContent === 'Button.tsx'), { message: 'components open' })
  // Picked with the keys, so it isn't opened over the tree.
  await page.eval(() => document.querySelector('.files-view__rows [aria-selected="true"]').focus())
  await page.press('ArrowDown')
  await page.press('ArrowDown')
  await new Promise((r) => setTimeout(r, 800))
  await page.eval(() => document.activeElement?.blur())
  await crop(page, 'file-tree', ['.files-view__tree'], 0)
})

const FAKE_CODEX = fileURLToPath(new URL('../fixtures/fake-codex.mjs', import.meta.url))

scenario('pictures: the reasoning slider supercharged at the top', { skip, timeout: 150_000 }, async (s) => {
  const base = join(dirname(s.homeDir), 'codex')
  const bin = join(base, 'bin', 'codex')
  mkdirSync(dirname(bin), { recursive: true })
  copyFileSync(FAKE_CODEX, bin)
  chmodSync(bin, 0o755)
  mkdirSync(join(base, 'state'), { recursive: true })
  const app = await s.launch({ env: { EAON_CODEX_BIN: bin, FAKE_CODEX_STATE: join(base, 'state'), FAKE_CODEX_ACCOUNT: 'chatgpt:plus' } })
  const page = app.page
  await page.waitFor(async () => (await window.api.engines.refresh()).find((e) => e.id === 'codex')?.auth.state === 'signed-in', { timeout: 30_000, message: 'Codex' })
  await page.click('.chip--model.chip--connect', { text: /Use Codex/ })
  await page.waitFor(() => !document.querySelector('.chip--connect'), { message: 'the model button' })
  for (let attempt = 0; attempt < 3; attempt++) {
    await page.click('.chip--model')
    if (await page.waitFor(() => Boolean(document.querySelector('.mp .reasoning-effort')), { timeout: 3000 }).then(() => true, () => false)) break
  }
  await page.waitFor(() => document.querySelector('.mp').getAnimations({ subtree: true }).every((a) => a.playState !== 'running'), { message: 'the menu open' })
  await page.eval(() => document.querySelector('.reasoning-effort__track').focus())
  await page.press('End')
  // At the top, charged and settled: the pixel texture in the fill.
  await page.waitFor(
    () => {
      const root = document.querySelector('.reasoning-effort')
      if (!root?.hasAttribute('data-top') || root.hasAttribute('data-charging')) return false
      const canvas = root.querySelector('.reasoning-effort__pixels')
      const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
      for (let i = 3; i < data.length; i += 4) if (data[i] > 0) return true
      return false
    },
    { message: 'the top level, charged' }
  )
  await page.eval(() => document.activeElement?.blur())
  await crop(page, 'reasoning', ['.mp__foot'], 0)
})

const RATE = 16_000

/** Voice-like bursts with pauses, for the fake microphone. */
function talkAndPause() {
  const seconds = 0.5 + 3 * 2.7
  const samples = new Int16Array(Math.round(RATE * seconds))
  for (let i = 0; i < samples.length; i++) {
    const t = i / RATE
    const at = (t - 0.5) % 2.7
    if (t < 0.5 || at > 1.2) continue
    const syllables = 0.55 + 0.45 * Math.sin(2 * Math.PI * 4.5 * at)
    const pitch = 170 + 30 * Math.sin(2 * Math.PI * 0.8 * at)
    let v = 0
    for (const [harmonic, gain] of [
      [1, 0.5],
      [2, 0.3],
      [3, 0.2]
    ])
      v += gain * Math.sin(2 * Math.PI * pitch * harmonic * t)
    samples[i] = Math.round(v * syllables * 0.45 * 32767)
  }
  const data = Buffer.from(samples.buffer)
  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + data.length, 4)
  header.write('WAVE', 8)
  header.write('fmt ', 12)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(RATE, 24)
  header.writeUInt32LE(RATE * 2, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36)
  header.writeUInt32LE(data.length, 40)
  return Buffer.concat([header, data])
}

scenario('pictures: dictation, words coming out of the pixels', { skip, timeout: 120_000 }, async (s) => {
  const wav = join(s.homeDir, '..', `${s.slug}-mic.wav`)
  mkdirSync(dirname(wav), { recursive: true })
  writeFileSync(wav, talkAndPause())
  const app = await s.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${wav}`, '--no-sandbox'] })
  const page = app.page
  await app.main(() => {
    const { ipcMain } = require('electron')
    const phrases = ['Refactor the checkout flow', 'and add tests for the coupon codes']
    let n = 0
    for (const channel of ['voice:provider', 'voice:microphone', 'voice:transcribe']) ipcMain.removeHandler(channel)
    ipcMain.handle('voice:provider', () => 'Fake')
    ipcMain.handle('voice:microphone', () => 'granted')
    ipcMain.handle('voice:transcribe', async () => {
      await new Promise((resolve) => setTimeout(resolve, 150))
      return { ok: true, text: phrases[n++ % phrases.length], provider: 'Fake' }
    })
  })
  await page.click('.main .composer__mic')
  await page.waitFor(() => document.querySelector('.main .composer__input').value === 'Refactor the checkout flow', { timeout: 20_000, message: 'the first words' })
  // Just as the next ones come: the band of pixels lit, the words written.
  await new Promise((r) => setTimeout(r, 900))
  await crop(page, 'dictation', ['.main .composer'], 0)
})

scenario('pictures: the What’s New banner', { skip, timeout: 120_000 }, async (s) => {
  const app = await s.launch()
  const page = app.page
  await app.main(async () => {
    const { app } = require('electron')
    app.getVersion = () => '2026.7.12-beta.4'
    return true
  })
  await page.eval(() => window.api.settings.patch({ onboarding: { notesSeen: '2026.7.12-beta.2' } }))
  await page.reload()
  await page.find('.modal.notes .notes-hero', { timeout: 15_000 })
  await page.waitFor(() => document.querySelector('.notes-hero').getAnimations({ subtree: true }).every((a) => a.playState !== 'running'), { message: 'the banner drawn' })
  await new Promise((r) => setTimeout(r, 700))
  await crop(page, 'whats-new', ['.notes-hero'])
})
