/**
 * The first run: the setup (welcome, a model, light or dark and a colour,
 * See-through and liquid glass, tabs, Tokn, done),
 * then the tour; and both skipped. The harness turns them off for every
 * other scenario (EAON_ONBOARDING=off); these turn them on.
 *
 * Signing in links the tokn command that ships with Eaon to the same Tokn
 * account, with a link code from the fake Tokn, and puts a `tokn` launcher in
 * the scenario's own bin folder (EAON_TOKN_BIN_DIR). Builds without the
 * bundled tokn (resources/tokn-cli, fetched by scripts/fetch-tokn-cli.mjs)
 * check the rest and say so.
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { approveToknSignIn, startFakeTokn } from './fakeTokn.mjs'
import { repo } from './harness.mjs'
import { openSettings, scenario } from './fixtures.mjs'

const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
const bundled = existsSync(join(repo, 'resources', 'tokn-cli', 'dist', 'index.js'))

/** @param {import('./harness.mjs').Page} page */
const onboarding = (page) => page.eval(async () => (await window.api.settings.get()).onboarding)

scenario('first run: the setup signs in with Tokn, links tokn, picks dark, and the tour shows the app', { timeout: 150_000 }, async (s) => {
  const tokn = await startFakeTokn()
  const bin = join(s.homeDir, 'bin')
  try {
    const app = await s.launch({
      env: { EAON_ONBOARDING: 'on', EAON_TOKN_CLI: 'on', EAON_TOKN_HOST: tokn.url, EAON_TOKN_BIN_DIR: bin }
    })
    const page = app.page

    // Welcome.
    await page.find('.onboarding .onboarding__title', { text: 'Welcome to Eaon' })
    await page.waitFor(() => !document.querySelector('.onboarding__step [style*="--i"]')?.getAnimations().some((a) => a.playState === 'running'), {
      message: 'the welcome to settle'
    })
    await s.shot(page, 'setup-welcome')
    await page.click('.onboarding .onboarding__btn--primary', { text: 'Get started' })

    // A model: skipped here (the fake profile has none).
    await page.find('.onboarding__title', { text: 'Connect a model' })
    await sleep(700)
    await s.shot(page, 'setup-models')
    await page.click('.onboarding .onboarding__btn--secondary', { text: 'Not now' })

    // Dark, at once.
    await page.find('.onboarding__title', { text: 'Light or dark?' })
    await page.click('.onboarding__theme', { text: 'Dark' })
    await page.waitFor(() => document.documentElement.dataset.theme === 'dark', { message: 'the dark theme' })
    // A colour theme, from every one there is.
    assert.ok((await page.eval(() => document.querySelectorAll('.onboarding__colour').length)) > 10, 'every colour theme offered')
    await page.click('.onboarding__colour[aria-label="Nord"]')
    await page.waitFor(async () => (await window.api.settings.get()).appearance.dark.preset === 'Nord', { message: 'Nord saved' })
    await page.find('.onboarding__colours-name', { text: 'Nord' })
    await sleep(700)
    await s.shot(page, 'setup-look')
    await page.click('.onboarding .onboarding__btn--primary', { text: 'Continue' })

    // See-through and liquid glass: on as Eaon comes; off makes the setup solid again, and back
    // on, one of Eaon's wallpapers and Crystal. With it on, the setup is see-through over the
    // wallpaper alone and its card is liquid glass.
    await page.find('.onboarding__title', { text: 'See-through and liquid glass' })
    const seeSwitch = '.onboarding__glass-card .switch[aria-label="See-through"]'
    assert.equal(await page.eval((sel) => document.querySelector(sel)?.getAttribute('aria-checked'), seeSwitch), 'true', 'See-through on as Eaon comes')
    await page.click(seeSwitch)
    await page.waitFor(() => document.body.dataset.seeThrough === undefined, { message: 'See-through off' })
    await sleep(600)
    assert.notEqual(await page.eval(() => getComputedStyle(document.querySelector('.onboarding')).backgroundColor), 'rgba(0, 0, 0, 0)', 'off, the setup is solid')
    assert.equal(await page.eval(() => document.querySelector('.onboarding__glass-card .segment')), null, 'off, nothing more to choose')
    await page.click(seeSwitch)
    await page.click('.onboarding__glass-card .segment__item', { text: 'Eaon' })
    await page.click('.onboarding__glass-card .segment__item', { text: 'Crystal' })
    await page.waitFor(
      async () => {
        const a = (await window.api.settings.get()).appearance
        return a.seeThrough.enabled && a.seeThrough.source === 'eaon' && a.glass.liquidLook === 'crystal' && (a.glass.liquid ?? 50) > 0
      },
      { message: 'See-through and Crystal saved' }
    )
    await page.waitFor(() => document.body.dataset.seeThrough === 'on' && document.body.dataset.setupGlass === 'on', { message: 'the wallpaper behind the setup', timeout: 20_000 })
    await sleep(600)
    assert.equal(await page.eval(() => getComputedStyle(document.querySelector('.onboarding')).backgroundColor), 'rgba(0, 0, 0, 0)', 'the setup is see-through over the wallpaper')
    assert.equal(await page.eval(() => getComputedStyle(document.querySelector('.app')).visibility), 'hidden', 'the app steps aside')
    await page.waitFor(() => document.querySelector('.onboarding__glass-card')?.hasAttribute('data-liquid'), { message: 'the card turned to liquid glass' })
    await sleep(900)
    await s.shot(page, 'setup-glass')
    await page.click('.onboarding__glass-card .segment__item', { text: 'Off' })
    await page.waitFor(async () => (await window.api.settings.get()).appearance.glass.liquid === 0, { message: 'liquid glass off' })
    await page.click('.onboarding__glass-card .segment__item', { text: 'Frosted' })
    await page.waitFor(async () => ((await window.api.settings.get()).appearance.glass.liquid ?? 0) > 0, { message: 'back on at its own strength' })
    await page.click('.onboarding .onboarding__btn--primary', { text: 'Continue' })
    await page.waitFor(() => document.body.dataset.setupGlass === undefined, { message: 'the setup solid again after the step' })

    // Tabs: Chat and Workers, in the top bar's order, each with its key; the ADE offered after them, off. One moved first, then back.
    await page.find('.onboarding__title', { text: 'Pick your tabs' })
    assert.deepEqual(await page.eval(() => [...document.querySelectorAll('.onboarding .tabs-pick__name')].map((n) => n.firstChild?.textContent)), ['Chat', 'Workers', 'ADE'])
    assert.equal(await page.eval(() => document.querySelector('.onboarding .tabs-pick__row[data-off] .tabs-pick__name')?.firstChild?.textContent), 'ADE', 'the ADE there to turn on')
    await page.click('.onboarding [aria-label="Move Workers up"]')
    await page.waitFor(async () => JSON.stringify((await window.api.settings.get()).general.tabs) === JSON.stringify(['workers', 'chat']), { message: 'Workers moved up' })
    await s.shot(page, 'setup-tabs')
    await page.click('.onboarding [aria-label="Move Workers down"]')
    await page.waitFor(async () => JSON.stringify((await window.api.settings.get()).general.tabs) === JSON.stringify(['chat', 'workers']), { message: 'and back' })
    await page.click('.onboarding .onboarding__btn--primary', { text: 'Continue' })

    // Where the tabs go: two small windows with those tabs in them, the sidebar's row chosen to begin with.
    await page.find('.onboarding__title', { text: 'Where should your tabs go?' })
    assert.equal(await page.eval(() => document.querySelector('.onboarding__place[aria-checked="true"] .onboarding__place-text')?.textContent), 'In the sidebarA pill, top of the sidebar')
    assert.deepEqual(await page.eval(() => [...document.querySelectorAll('.onboarding__window-name')].map((n) => n.textContent)), ['Chat', 'Workers'])
    assert.equal(await page.eval(() => document.querySelectorAll('.onboarding__window-icon').length), 2)
    await sleep(700)
    await s.shot(page, 'setup-tabs-place')
    // The top bar: applied at once, to the app behind the setup too.
    await page.click('.onboarding__place', { text: 'In the top bar' })
    await page.waitFor(async () => (await window.api.settings.get()).general.tabsPlace === 'top', { message: 'the tabs in the top bar' })
    await page.find('.onboarding__place[aria-checked="true"]', { text: 'In the top bar' })
    await page.find('.mode-switch[data-place="top"]')
    await sleep(400)
    await s.shot(page, 'setup-tabs-place-top')
    await page.click('.onboarding__place', { text: 'In the sidebar' })
    await page.waitFor(async () => (await window.api.settings.get()).general.tabsPlace === 'sidebar', { message: 'and back to the sidebar' })
    await page.click('.onboarding .onboarding__btn--primary', { text: 'Continue' })

    // Tokn: sign in, with the coding CLIs tracked too (the switch starts on).
    await page.find('.onboarding__title', { text: 'Track your usage with Tokn' })
    await sleep(900)
    await s.shot(page, 'setup-tokn')
    // Nothing in the setup scrolls sideways, whatever has focus.
    assert.deepEqual(await page.eval(() => [...document.querySelectorAll('.onboarding, .onboarding *')].filter((el) => el.scrollLeft > 0).map((el) => el.className)), [])
    assert.equal(await page.eval(() => document.querySelector('.onboarding__option .switch')?.getAttribute('aria-checked')), 'true')
    await page.click('.onboarding .onboarding__btn--primary', { text: 'Sign in with Tokn' })
    await page.find('.onboarding .onboarding__btn', { text: 'Waiting for your browser' })
    await approveToknSignIn(page)
    await page.find('.onboarding__account', { text: '@alex', timeout: 15_000 })
    await page.waitFor(() => !document.querySelector('.onboarding__account')?.getAnimations().some((a) => a.playState === 'running'), {
      message: 'the account to open in'
    })
    await s.shot(page, 'setup-tokn-signed-in')
    await page.click('.onboarding .onboarding__btn--primary', { text: 'Continue' })

    if (bundled) {
      // tokn is on "PATH" (the scenario's bin) and linked to @alex with a token of its own.
      await page.waitFor(async () => (await window.api.toknCli.status()).linked?.handle === 'alex', { message: 'tokn to be linked', timeout: 60_000 })
      const config = JSON.parse(readFileSync(join(s.homeDir, '.tokn', 'config.json'), 'utf8'))
      assert.equal(config.token, 'tok_cli_e2e', 'tokn has its own token, not Eaon’s')
      assert.equal(config.user.handle, 'alex')
      assert.ok(tokn.requests.includes('POST /api/cli/link-code') && tokn.requests.includes('POST /api/cli/link'), tokn.requests.join(', '))
      const launcher = join(bin, process.platform === 'win32' ? 'tokn.cmd' : 'tokn')
      assert.match(readFileSync(launcher, 'utf8'), /Installed by Eaon Desktop/)
      if (process.platform !== 'win32') assert.equal(execFileSync(launcher, ['--version'], { encoding: 'utf8', env: { ...process.env, HOME: s.homeDir } }).trim(), '0.1.3')
    } else {
      s.t.diagnostic('resources/tokn-cli is missing (run scripts/fetch-tokn-cli.mjs): the tokn command wasn’t checked')
    }

    await page.find('.onboarding__title', { text: 'You’re all set' })
    await sleep(700)
    await s.shot(page, 'setup-ready')
    await page.click('.onboarding .onboarding__btn--primary', { text: 'Show me around' })

    // The tour: seven or eight stops across the three tabs, then back to Chat. The plan's limits are a
    // stop only where Claude Code or Codex is on the computer (a developer's Mac, not CI).
    await page.waitFor(() => !document.querySelector('.onboarding'), { message: 'the setup to close' })
    const count = await page.waitFor(() => /^1 of (\d+)$/.exec(document.querySelector('.tour__count')?.textContent ?? '')?.[1], { message: 'the first stop' })
    const total = Number(count)
    assert.ok(total === 7 || total === 8, `${total} stops`)
    const titles = []
    for (let stop = 1; stop <= total; stop++) {
      // textContent: the count is drawn in capitals ("1 OF 7").
      await page.waitFor((stop, total) => document.querySelector('.tour__count')?.textContent === `${stop} of ${total}`, { args: [stop, total], message: `stop ${stop}` })
      // Placed for this stop and done gliding there (the tab it's in may take a moment to draw what it points at).
      await page.waitFor(() => {
        const card = document.querySelector('.tour__card[data-settled]')
        return card ? card.getAnimations().every((a) => a.playState !== 'running') : false
      }, { message: 'the card to settle' })
      titles.push(await page.eval(() => document.querySelector('.tour__title')?.textContent ?? ''))
      // The plan meter can be turned off in Settings; then its card sits in the middle.
      const spot = await page.eval(() => Boolean(document.querySelector('.tour__spot')))
      if (titles.at(-1) !== 'Your plan’s limits') assert.ok(spot, `stop ${stop} (${titles.at(-1)}) points at something`)
      if (stop === 1 || stop >= 5) await s.shot(page, `tour-${stop}`)
      await page.click('.tour__card .btn--primary')
    }
    assert.deepEqual(titles, ['Your tabs', 'Ask, or hand over a task', 'Pick a model', 'Your chats', 'Workers', 'Code in a project', ...(total === 8 ? ['Your plan’s limits'] : []), 'Settings'])
    await page.waitFor(() => !document.querySelector('.tour'), { message: 'the tour to close' })
    // A fresh install starts on this release, so its what's new never shows on top of the tour, nor does the popup of what changed.
    const version = await page.eval(() => window.api.app.version())
    assert.deepEqual(
      { ...(await onboarding(page)), finishedAt: null },
      { setup: 'done', tour: 'done', finishedAt: null, whatsNew: '2026.7', fresh: true, tabsAsked: true, placeAsked: true, notesSeen: version }
    )
    assert.equal(await page.eval(() => document.querySelector('.mode-switch__option[aria-selected="true"]')?.textContent?.trim()), 'Chat')

    // Not again on the next launch.
    await app.quit()
    const again = await s.relaunch(app)
    await again.page.find('.composer')
    await sleep(800)
    assert.equal(await again.page.eval(() => Boolean(document.querySelector('.onboarding'))), false)
  } finally {
    await tokn.close()
  }
})

scenario('first run: skipping the setup, and the tour from Settings', { timeout: 90_000 }, async (s) => {
  const app = await s.launch({ env: { EAON_ONBOARDING: 'on' } })
  const page = app.page
  await page.find('.onboarding__title', { text: 'Welcome to Eaon' })
  await page.click('.onboarding__skip', { text: 'Skip setup' })
  await page.waitFor(() => !document.querySelector('.onboarding'), { message: 'the setup to close' })
  assert.equal((await onboarding(page)).setup, 'skipped')
  assert.equal(await page.eval(() => Boolean(document.querySelector('.tour'))), false, 'skipping the setup skips the tour')

  await openSettings(page, 'General')
  await page.click('.settings button', { text: /^Take the tour$/ })
  await page.find('.tour__title', { text: 'Your tabs' })
  await page.press('ArrowRight')
  await page.find('.tour__title', { text: 'Ask, or hand over a task' })
  await page.press('Escape')
  await page.waitFor(() => !document.querySelector('.tour'), { message: 'Escape to end the tour' })
  assert.equal((await onboarding(page)).tour, 'skipped')
})

/** The what's-new tour's titles, stop by stop, pressing Next on each. */
async function walkWhatsNew(s, page, shots) {
  const titles = []
  const count = WHATS_NEW_TITLES.length
  for (let stop = 1; stop <= count; stop++) {
    await page.waitFor((stop, count) => document.querySelector('.tour__count')?.textContent === `${stop} of ${count}`, { args: [stop, count], message: `stop ${stop}` })
    await page.waitFor(() => {
      const card = document.querySelector('.tour__card[data-settled]')
      return card ? card.getAnimations().every((a) => a.playState !== 'running') : false
    }, { message: 'the card to settle' })
    titles.push(await page.eval(() => document.querySelector('.tour__title')?.textContent ?? ''))
    if (shots) await s.shot(page, `whats-new-${stop}`)
    // A stop that moves to another screen glides there, and the glide takes the page's clicks while it runs.
    await page.waitFor(() => !document.activeViewTransition, { message: 'the glide to the stop over' })
    await page.click('.tour__card .btn--primary')
  }
  await page.waitFor(() => !document.querySelector('.tour'), { message: 'the tour to close' })
  return titles
}

const WHATS_NEW_TITLES = [
  'What’s new in Eaon 2026.7',
  'Free models with Eaon Lite',
  'A new message box',
  'Work in a project',
  'A dock beside your agents',
  'Workers that keep going for hours',
  'Automations',
  'A worker computer, and more chat apps',
  // 'Plan limits, up top' is the ADE's header, and these installs never used the ADE: not one of their tabs.
  'And in Settings'
]

scenario('an update from 2026.6: the setup again, then the tour of what’s new', { timeout: 120_000 }, async (s) => {
  // What 2026.6 left: settings with no word of the setup.
  const app = await s.launch({ env: { EAON_ONBOARDING: 'on' }, seed: { 'settings.json': { activeWorkspaceId: 'work', appearance: { mode: 'light' } } } })
  const page = app.page

  await page.find('.onboarding .onboarding__title', { text: 'Eaon 2026.7 is here' })
  assert.equal(await page.eval(() => document.querySelector('.onboarding')?.getAttribute('aria-label')), 'Set up Eaon 2026.7')
  await s.shot(page, 'update-welcome')
  // Enter presses the white button, as its ↵ says.
  await page.press('Enter')
  await page.find('.onboarding__title', { text: 'Connect a model' })
  await page.click('.onboarding .onboarding__btn--secondary', { text: 'Not now' })
  await page.find('.onboarding__title', { text: 'Light or dark?' })
  await page.click('.onboarding .onboarding__btn--primary', { text: 'Continue' })
  await page.find('.onboarding__title', { text: 'See-through and liquid glass' })
  await page.click('.onboarding .onboarding__btn--primary', { text: 'Continue' })
  await page.find('.onboarding__title', { text: 'Pick your tabs' })
  await page.click('.onboarding .onboarding__btn--primary', { text: 'Continue' })
  await page.find('.onboarding__title', { text: 'Where should your tabs go?' })
  await page.click('.onboarding .onboarding__btn--primary', { text: 'Continue' })
  await page.find('.onboarding__title', { text: 'Track your usage with Tokn' })
  await page.click('.onboarding .onboarding__btn--secondary', { text: 'Not now' })
  await page.find('.onboarding__title', { text: 'You’re all set' })
  await s.shot(page, 'update-ready')
  await page.click('.onboarding .onboarding__btn--primary', { text: 'See what’s new' })

  await page.waitFor(() => !document.querySelector('.onboarding'), { message: 'the setup to close' })
  assert.deepEqual(await walkWhatsNew(s, page, true), WHATS_NEW_TITLES)
  const done = await onboarding(page)
  assert.equal(done.setup, 'done')
  assert.equal(done.whatsNew, '2026.7')
  assert.equal(done.tour, 'done', 'the tour of the app stays done: this install knows the app')

  // Not again on the next launch.
  await app.quit()
  const again = await s.relaunch(app)
  await again.page.find('.composer')
  await sleep(1_200)
  assert.equal(await again.page.eval(() => Boolean(document.querySelector('.onboarding, .tour'))), false)
})

scenario('an update from a 2026.7 beta that went through the setup: only what’s new, and it’s in Settings', { timeout: 90_000 }, async (s) => {
  const app = await s.launch({
    env: { EAON_ONBOARDING: 'on' },
    seed: { 'settings.json': { onboarding: { setup: 'done', tour: 'skipped', finishedAt: Date.now() - 86_400_000 } } }
  })
  const page = app.page
  await page.find('.tour__title', { text: 'What’s new in Eaon 2026.7' })
  assert.equal(await page.eval(() => Boolean(document.querySelector('.onboarding'))), false, 'no setup again')
  // Shown once, whether or not it's finished.
  await page.waitFor(async () => (await window.api.settings.get()).onboarding.whatsNew === '2026.7', { message: 'what’s new to count as seen' })
  await page.press('Escape')
  await page.waitFor(() => !document.querySelector('.tour'), { message: 'Escape to end the tour' })
  assert.equal((await onboarding(page)).tour, 'skipped', 'the tour of the app is left as it was')

  // Set up before Code (the IDE) had a tab: asked which tabs to have, after what's new. Escape keeps what's there.
  await page.find('.modal__title', { text: 'Pick your tabs' })
  await page.press('Escape')
  // Then where they go: the top bar kept until it picks. Escape keeps it there.
  await page.find('.modal__title', { text: 'Where should your tabs go?' })
  await page.find('.modal .onboarding__place[aria-checked="true"]', { text: 'In the top bar' })
  await page.press('Escape')
  await page.waitFor(() => !document.querySelector('.modal'), { message: 'Escape to close both' })
  const settings = await page.eval(() => window.api.settings.get())
  assert.equal(settings.onboarding.tabsAsked, true)
  assert.equal(settings.general.tabs, undefined, 'closed without a change: a new install’s tabs, the ADE left out as it was never used')
  assert.equal(settings.onboarding.placeAsked, true)
  assert.equal(settings.general.tabsPlace, 'top', 'where they were')

  await openSettings(page, 'General')
  await page.click('.settings button', { text: /^Show me$/ })
  assert.deepEqual(await walkWhatsNew(s, page, false), WHATS_NEW_TITLES)
})

scenario('an update from 2026.7.8: asked once which tabs to have', { timeout: 90_000 }, async (s) => {
  // Set up, and shown what's new, with tabs it never chose.
  const app = await s.launch({
    env: { EAON_ONBOARDING: 'on' },
    seed: { 'settings.json': { onboarding: { setup: 'done', tour: 'done', finishedAt: Date.now() - 86_400_000, whatsNew: '2026.7' } } }
  })
  const page = app.page
  await page.find('.modal__title', { text: 'Pick your tabs' })
  assert.equal(await page.eval(() => Boolean(document.querySelector('.onboarding, .tour'))), false, 'no setup or tour with it')
  const tabs = () => page.eval(() => [...document.querySelectorAll('.mode-switch__option')].map((tab) => tab.textContent?.trim()))
  // It never used the ADE: not in the bar, but in the popup to turn on.
  assert.deepEqual(await tabs(), ['Chat', 'Workers'])
  assert.equal(await page.eval(() => document.querySelector('.modal .tabs-bar__tab[data-tab="ade"]')?.getAttribute('aria-pressed')), 'false')
  await s.shot(page, 'tabs-prompt')

  // Each change shows in the top bar at once, and the popup stays for the next.
  await page.click('.modal .tabs-bar__tab[data-tab="ade"]')
  await page.waitFor(async () => (await window.api.settings.get()).general.tabs?.join() === 'chat,workers,ade', { message: 'the ADE on to save' })
  await page.click('.modal .tabs-bar__tab[data-tab="workers"]')
  await page.waitFor(async () => (await window.api.settings.get()).general.tabs?.join() === 'chat,ade', { message: 'Workers off to save' })
  assert.equal(await page.eval(() => document.querySelector('.modal .tabs-bar__tab[data-tab="workers"]')?.getAttribute('aria-pressed')), 'false', 'Workers kept in the row, hidden')
  // From the keyboard, ⌥← moves a tab: past the hidden Workers, then past Chat.
  await page.eval(() => document.querySelector('.modal .tabs-bar__tab[data-tab="ade"]')?.focus())
  await page.press('Alt+ArrowLeft')
  await page.press('Alt+ArrowLeft')
  await page.waitFor(async () => (await window.api.settings.get()).general.tabs?.join() === 'ade,chat', { message: 'the ADE moved first' })
  assert.deepEqual(await tabs(), ['ADE', 'Chat'])
  assert.equal(await page.eval(() => document.querySelector('.modal__title')?.textContent), 'Pick your tabs', 'still open after a change')
  await page.click('.modal .btn--primary', { text: 'Done' })
  await page.find('.modal__title', { text: 'Where should your tabs go?' })
  assert.equal((await onboarding(page)).tabsAsked, true)

  // Where they go, next: the tabs not moved on their own, still the named switch in the top bar; a small window of each place, with these tabs.
  assert.equal(await page.eval(async () => (await window.api.settings.get()).general.tabsPlace), 'top')
  await page.find('.top-bar .mode-switch[data-place="top"], .mode-switch[data-place="top"]')
  assert.equal(await page.eval(() => Boolean(document.querySelector('.sidebar .mode-switch'))), false, 'not in the sidebar yet')
  await page.find('.modal .onboarding__place[aria-checked="true"]', { text: 'In the top bar' })
  assert.deepEqual(await page.eval(() => [...document.querySelectorAll('.modal .onboarding__window-name')].map((n) => n.textContent)), ['ADE', 'Chat'])
  assert.equal(await page.eval(() => document.querySelectorAll('.modal .onboarding__window-icon').length), 2)
  await sleep(500)
  await s.shot(page, 'place-prompt')
  // The sidebar: at once, behind the popup too.
  await page.click('.modal .onboarding__place', { text: 'In the sidebar' })
  await page.waitFor(async () => (await window.api.settings.get()).general.tabsPlace === 'sidebar', { message: 'the tabs to the sidebar' })
  await page.find('.sidebar .mode-switch')
  await sleep(400)
  await s.shot(page, 'place-prompt-sidebar')
  await page.click('.modal .btn--primary', { text: 'Done' })
  await page.waitFor(() => !document.querySelector('.modal'), { message: 'Done to close it' })
  assert.equal((await onboarding(page)).placeAsked, true)

  // Not again on the next launch, and both answers kept.
  await app.quit()
  const again = await s.relaunch(app)
  await again.page.find('.composer')
  await sleep(1_200)
  assert.equal(await again.page.eval(() => Boolean(document.querySelector('.modal, .onboarding, .tour'))), false)
  assert.deepEqual(await again.page.eval(() => [...document.querySelectorAll('.mode-switch__option')].map((tab) => tab.textContent?.trim())), ['ADE', 'Chat'])
  assert.equal(await again.page.eval(() => Boolean(document.querySelector('.sidebar .mode-switch'))), true, 'the tabs in the sidebar')
})
