/**
 * See-through with the desktop's own picture, on a Mac too busy to say which
 * picture that is. Every window asks again as it comes forward (osascript,
 * given a few seconds), and an ask that failed was taken to mean the desktop's
 * picture couldn't be read: Eaon's own (Dusk) stood in behind the app until
 * the next ask got through, and the wallpaper seemed to change and change
 * back. So did an ask that came back naming no picture, and an ask that
 * failed before macOS had ever answered. Here osascript is a stand-in that
 * answers with one of Eaon's pictures as the desktop's, and fails, or names
 * no picture, on cue.
 */
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { isMac, scenario } from './fixtures.mjs'
import { artifactsDir, repo, scaled } from './harness.mjs'

const picture = (id) => join(repo, 'resources', 'wallpapers', `${id}-dark.jpg`)

/**
 * The stand-in osascript, in the scenario's own folder: it answers with the
 * picture named in `showing`, fails while `busy` is there, and names no
 * picture while `blank` is there. Each ask is written to `asked`.
 */
function standIn(s) {
  const dir = join(artifactsDir, 'profiles', s.slug, 'osascript')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const files = { busy: join(dir, 'busy'), blank: join(dir, 'blank'), showing: join(dir, 'showing'), asked: join(dir, 'asked') }
  writeFileSync(files.showing, picture('moss'))
  writeFileSync(
    join(dir, 'osascript'),
    [
      '#!/bin/sh',
      'case "$*" in',
      '  *desktopImageURLForScreen*)',
      `    if [ -e '${files.busy}' ]; then echo busy >> '${files.asked}'; echo 'osascript: timed out' >&2; exit 1; fi`,
      `    if [ -e '${files.blank}' ]; then echo blank >> '${files.asked}'; printf '[{"x":0,"y":0,"w":1,"h":1,"path":null}]'; exit 0; fi`,
      `    echo ok >> '${files.asked}'`,
      `    printf '[{"x":0,"y":0,"w":1,"h":1,"path":"%s"}]' "$(cat '${files.showing}')"`,
      '    ;;',
      '  *) exec /usr/bin/osascript "$@" ;;',
      'esac',
      ''
    ].join('\n')
  )
  chmodSync(join(dir, 'osascript'), 0o755)
  // The app takes its PATH from a login shell: this one keeps the stand-in first.
  writeFileSync(join(dir, '.zshrc'), `export PATH='${dir}':"$PATH"\n`)
  /** How many asks came back each way so far. */
  const count = (kind) => (existsSync(files.asked) ? readFileSync(files.asked, 'utf8').split('\n').filter((line) => line === kind).length : 0)
  return { files, count, env: { PATH: `${dir}:${process.env.PATH}`, SHELL: '/bin/zsh', ZDOTDIR: dir } }
}

/** See-through on, behind the app, with the desktop's own picture as it is. */
async function desktopSeeThrough(page) {
  await page.eval(async () => {
    const { appearance } = await window.api.settings.get()
    await window.api.settings.patch({
      appearance: { ...appearance, seeThrough: { ...appearance.seeThrough, enabled: true, source: 'desktop', style: 'photo', fade: false } }
    })
  })
  await page.reload()
}

/** What main hands this window for its display now, as a short fingerprint, or null for no picture. */
const askMain = (page) =>
  page.eval(async () => {
    const frame = await window.api.wallpaper.watch(true)
    const url = frame ? await window.api.wallpaper.picture(frame.display.id, false) : null
    return url ? `${url.length}:${url.slice(-48)}` : null
  })

/** Counts each new picture put behind the app from now on, in `window.__swaps`. */
const countSwaps = (page) =>
  page.eval(() => {
    window.__swaps = 0
    new MutationObserver(() => (window.__swaps += 1)).observe(document.querySelector('.see-through__layer'), { childList: true })
  })

scenario(
  'See-through keeps the desktop’s picture while macOS is too busy to say which it is',
  { timeout: 180_000, skip: isMac ? false : 'the desktop is asked through osascript on macOS' },
  async (s) => {
    const { files, count, env } = standIn(s)
    const app = await s.launch({ env })
    const page = app.page
    await desktopSeeThrough(page)
    await page.waitFor(() => Boolean(document.querySelector('.see-through[data-ready] .see-through__layer canvas')), {
      timeout: scaled(30_000),
      message: 'the desktop’s picture behind the app'
    })
    assert.ok(existsSync(files.asked), 'the picture came from the stand-in')

    const desktop = await askMain(page)
    assert.ok(desktop, 'a picture for the display')
    await countSwaps(page)

    // macOS too busy to answer: the picture main hands out is still the desktop's.
    writeFileSync(files.busy, '')
    assert.equal(await askMain(page), desktop, 'the desktop’s picture still, not Eaon’s standing in for it')
    assert.equal(count('busy'), 1, 'macOS was asked, and failed')

    // The window comes forward while it is busy: what is behind the app stays.
    await page.eval(() => window.dispatchEvent(new Event('focus')))
    for (let i = 0; i < 200 && count('busy') < 2; i++) await sleep(50)
    assert.equal(count('busy'), 2, 'coming forward asked again')
    await sleep(scaled(3000))
    assert.equal(await page.eval(() => window.__swaps), 0, 'nothing new put behind the app')
    await s.shot(page, 'busy')

    // macOS answers, but names no picture for the screen (its wallpaper agent
    // too busy to say): the desktop's picture still, not Eaon's.
    rmSync(files.busy)
    writeFileSync(files.blank, '')
    assert.equal(await askMain(page), desktop, 'an answer with no picture in it keeps the desktop’s')
    assert.equal(count('blank'), 1, 'macOS answered with no picture')
    await page.eval(() => window.dispatchEvent(new Event('focus')))
    for (let i = 0; i < 200 && count('blank') < 2; i++) await sleep(50)
    await sleep(scaled(2000))
    assert.equal(await page.eval(() => window.__swaps), 0, 'nothing new put behind the app')

    // A wallpaper changed on purpose still comes through once macOS answers.
    rmSync(files.blank)
    writeFileSync(files.showing, picture('tide'))
    await page.eval(() => window.dispatchEvent(new Event('focus')))
    await page.waitFor(() => window.__swaps > 0, { timeout: scaled(30_000), message: 'the new desktop picture behind the app' })
    assert.notEqual(await askMain(page), desktop, 'the new picture')
    assert.equal(await page.eval(() => window.__swaps), 1, 'straight to it')
  }
)

scenario(
  'See-through waits for the desktop’s picture when macOS is busy from the start',
  { timeout: 180_000, skip: isMac ? false : 'the desktop is asked through osascript on macOS' },
  async (s) => {
    const { files, count, env } = standIn(s)
    // Busy before Eaon has ever asked: nothing known to fall back on.
    writeFileSync(files.busy, '')
    const app = await s.launch({ env })
    const page = app.page
    await desktopSeeThrough(page)
    for (let i = 0; i < 400 && count('busy') < 1; i++) await sleep(50)
    assert.ok(count('busy') >= 1, 'macOS was asked, and failed')

    // No picture rather than Eaon's: Dusk is for a desktop whose picture is gone, not one macOS hasn't named yet.
    assert.equal(await askMain(page), null, 'no picture from main while macOS hasn’t answered')
    await sleep(scaled(2000))
    assert.equal(await page.eval(() => Boolean(document.querySelector('.see-through[data-ready]'))), false, 'nothing put behind the app yet')
    await s.shot(page, 'busy-from-start')

    // Once macOS answers, the desktop's picture goes behind the app, with no window coming forward to ask.
    rmSync(files.busy)
    await page.waitFor(() => Boolean(document.querySelector('.see-through[data-ready] .see-through__layer canvas')), {
      timeout: scaled(45_000),
      message: 'the desktop’s picture behind the app once macOS answers'
    })
    assert.ok(count('ok') >= 1, 'it came from macOS’s answer')
    const shown = await askMain(page)
    assert.ok(shown, 'a picture for the display')
    await s.shot(page, 'answered')
  }
)
