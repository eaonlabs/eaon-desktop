/**
 * See-through with the desktop's own picture, on a Mac too busy to say which
 * picture that is. Every window asks again as it comes forward (osascript,
 * given a few seconds), and an ask that failed was taken to mean the desktop's
 * picture couldn't be read: Eaon's own stood in behind the app until the next
 * ask got through, and the wallpaper seemed to change and change back. Here
 * osascript is a stand-in that answers with one of Eaon's pictures as the
 * desktop's, and fails on cue.
 */
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { isMac, scenario } from './fixtures.mjs'
import { artifactsDir, repo, scaled } from './harness.mjs'

scenario(
  'See-through keeps the desktop’s picture while macOS is too busy to say which it is',
  { timeout: 180_000, skip: isMac ? false : 'the desktop is asked through osascript on macOS' },
  async (s) => {
    const dir = join(artifactsDir, 'profiles', s.slug, 'osascript')
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(dir, { recursive: true })
    const busy = join(dir, 'busy')
    const showing = join(dir, 'showing')
    const asked = join(dir, 'asked')
    const picture = (id) => join(repo, 'resources', 'wallpapers', `${id}-dark.jpg`)
    writeFileSync(showing, picture('moss'))
    writeFileSync(
      join(dir, 'osascript'),
      [
        '#!/bin/sh',
        'case "$*" in',
        '  *desktopImageURLForScreen*)',
        `    if [ -e '${busy}' ]; then echo busy >> '${asked}'; echo 'osascript: timed out' >&2; exit 1; fi`,
        `    echo ok >> '${asked}'`,
        `    printf '[{"x":0,"y":0,"w":1,"h":1,"path":"%s"}]' "$(cat '${showing}')"`,
        '    ;;',
        '  *) exec /usr/bin/osascript "$@" ;;',
        'esac',
        ''
      ].join('\n')
    )
    chmodSync(join(dir, 'osascript'), 0o755)
    // The app takes its PATH from a login shell: this one keeps the stand-in first.
    writeFileSync(join(dir, '.zshrc'), `export PATH='${dir}':"$PATH"\n`)

    const app = await s.launch({ env: { PATH: `${dir}:${process.env.PATH}`, SHELL: '/bin/zsh', ZDOTDIR: dir } })
    const page = app.page
    await page.eval(async () => {
      const { appearance } = await window.api.settings.get()
      await window.api.settings.patch({
        appearance: { ...appearance, seeThrough: { ...appearance.seeThrough, enabled: true, source: 'desktop', style: 'photo', fade: false } }
      })
    })
    await page.reload()
    await page.waitFor(() => Boolean(document.querySelector('.see-through[data-ready] .see-through__layer canvas')), {
      timeout: scaled(30_000),
      message: 'the desktop’s picture behind the app'
    })
    assert.ok(existsSync(asked), 'the picture came from the stand-in')

    /** What main hands this window for its display now, as a short fingerprint. */
    const ask = () =>
      page.eval(async () => {
        const frame = await window.api.wallpaper.watch(true)
        const url = frame ? await window.api.wallpaper.picture(frame.display.id, false) : null
        return url ? `${url.length}:${url.slice(-48)}` : null
      })
    const failed = () => readFileSync(asked, 'utf8').split('\n').filter((line) => line === 'busy').length

    const desktop = await ask()
    assert.ok(desktop, 'a picture for the display')
    await page.eval(() => {
      window.__swaps = 0
      new MutationObserver(() => (window.__swaps += 1)).observe(document.querySelector('.see-through__layer'), { childList: true })
    })

    // macOS too busy to answer: the picture main hands out is still the desktop's.
    writeFileSync(busy, '')
    assert.equal(await ask(), desktop, 'the desktop’s picture still, not Eaon’s standing in for it')
    assert.equal(failed(), 1, 'macOS was asked, and failed')

    // The window comes forward while it is busy: what is behind the app stays.
    await page.eval(() => window.dispatchEvent(new Event('focus')))
    for (let i = 0; i < 200 && failed() < 2; i++) await sleep(50)
    assert.equal(failed(), 2, 'coming forward asked again')
    await sleep(scaled(3000))
    assert.equal(await page.eval(() => window.__swaps), 0, 'nothing new put behind the app')
    await s.shot(page, 'busy')

    // A wallpaper changed on purpose still comes through once macOS answers.
    rmSync(busy)
    writeFileSync(showing, picture('tide'))
    await page.eval(() => window.dispatchEvent(new Event('focus')))
    await page.waitFor(() => window.__swaps > 0, { timeout: scaled(30_000), message: 'the new desktop picture behind the app' })
    assert.notEqual(await ask(), desktop, 'the new picture')
    assert.equal(await page.eval(() => window.__swaps), 1, 'straight to it')
  }
)
