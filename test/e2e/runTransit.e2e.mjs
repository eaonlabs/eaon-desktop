/**
 * Run transit, against stand-in CLIs that print what the real ones print. In
 * the ADE: a download in a shell pane gets a card over the pane (from the
 * URL's host to the file, its percentage and the time left, read off curl's
 * own meter), placed where it hides no output, lands with the time it took
 * and gets out of the way; an install that fails says why. In Chat: a command
 * the agent runs gets the same trip under its step.
 *
 * The cards are checked in the app's dark and light looks, a light terminal
 * theme, See-through glass, narrow, and over a screen full of text.
 */
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { reply } from './fakeProvider.mjs'
import { openAde, scenario, sendMessage, useFakeModel, waitForReply } from './fixtures.mjs'
import { timeoutScale } from './timing.mjs'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const skip = process.platform === 'win32' ? 'the stand-in CLIs are shell scripts' : false

/**
 * curl's progress meter, as curl draws it on stderr when it writes to a file:
 * a header, then one row redrawn with a carriage return four times a second.
 * 120 MB over STEPS quarter-seconds; the file is written when it ends.
 */
const CURL = `const fs = require('fs')
const args = process.argv.slice(2)
const url = args.find((a) => /^https?:\\/\\//.test(a)) || ''
const at = args.indexOf('-o')
const out = at >= 0 ? args[at + 1] : args.some((a) => /^-[a-zA-Z]*O/.test(a)) ? url.split('/').pop() : null
const steps = Number(process.env.TRANSIT_STEPS || 28)
const total = 120 * 1048576
const size = (n) => n >= 1048576 ? (n / 1048576 >= 100 ? Math.round(n / 1048576) + 'M' : (n / 1048576).toFixed(1).replace(/\\.0$/, '') + 'M') : n >= 1024 ? Math.round(n / 1024) + 'k' : String(Math.round(n))
const clock = (s) => '0:00:' + String(s).padStart(2, '0')
const err = process.stderr
err.write('  % Total    % Received % Xferd  Average Speed   Time    Time     Time  Current\\n                                 Dload  Upload   Total   Spent    Left  Speed\\n')
err.write('\\r  0     0    0     0    0     0      0      0 --:--:-- --:--:-- --:--:--     0')
let i = 0
const timer = setInterval(() => {
  i++
  const f = i / steps
  const pct = String(Math.round(f * 100)).padStart(3)
  const speed = size(total / (steps / 4)).padStart(5)
  // Every row as wide as the header, as curl draws them, so each covers the last.
  err.write('\\r' + (pct + '  120M ' + pct + ' ' + size(total * f).padStart(5) + '    0     0  ' + speed + '      0  ' + clock(Math.ceil(steps / 4)) + '  ' + clock(Math.round(i / 4)) + '  ' + clock(Math.max(0, Math.round((steps - i) / 4))) + ' ' + speed).padEnd(79))
  if (i >= steps) {
    clearInterval(timer)
    err.write('\\n')
    if (out) fs.writeFileSync(out, 'stand-in download\\n')
    process.exit(0)
  }
}, 250)
`

/** pip looking for a package that isn't there: it collects for a while, then fails, exit 1. */
const PIP = `const pkg = process.argv.slice(3).find((a) => !a.startsWith('-')) || 'nothing'
const say = (ms, text, err) => setTimeout(() => (err ? process.stderr : process.stdout).write(text + '\\n'), ms)
say(0, 'Collecting ' + pkg)
say(1300, '  Looking in indexes: https://pypi.org/simple')
say(3800, 'ERROR: Could not find a version that satisfies the requirement ' + pkg + ' (from versions: none)', true)
say(3810, 'ERROR: No matching distribution found for ' + pkg, true)
setTimeout(() => process.exit(1), 3900)
`

/** The stand-ins first on PATH, and a login shell that reads no profile, so macOS's path_helper can't put the real curl first. */
function standIns() {
  const fx = realpathSync(mkdtempSync(join(tmpdir(), 'eaon-transit-e2e-')))
  const bin = join(fx, 'bin')
  const lib = join(fx, 'lib')
  const shell = join(fx, 'shell')
  for (const dir of [bin, lib, shell]) mkdirSync(dir, { recursive: true })
  for (const [name, source] of Object.entries({ curl: CURL, pip: PIP })) {
    writeFileSync(join(lib, `${name}.cjs`), source)
    writeFileSync(join(bin, name), `#!/bin/sh\nexec node '${join(lib, `${name}.cjs`)}' "$@"\n`)
    chmodSync(join(bin, name), 0o755)
  }
  // Named bash: Eaon tells a bare prompt from a program by the foreground process's name against $SHELL's.
  writeFileSync(join(shell, 'bash'), '#!/bin/sh\nexec /bin/bash --noprofile --norc "$@"\n')
  chmodSync(join(shell, 'bash'), 0o755)
  return { fx, env: { PATH: `${bin}${delimiter}${process.env.PATH}`, SHELL: join(shell, 'bash') } }
}

/** What the card over a pane shows. */
const card = (page) =>
  page.eval(() => {
    const el = document.querySelector('.term-transit .run-transit')
    if (!el) return null
    const bar = el.querySelector('[role="progressbar"]')
    const text = (s) => el.querySelector(s)?.textContent ?? ''
    return {
      state: el.getAttribute('data-state'),
      title: text('.run-transit__title'),
      from: text('[data-side="from"] .run-transit__name'),
      fromDetail: text('[data-side="from"] .run-transit__detail'),
      to: text('[data-side="to"] .run-transit__name'),
      toDetail: text('[data-side="to"] .run-transit__detail'),
      pct: text('.run-transit__pct'),
      time: text('.run-transit__time'),
      status: text('.run-transit__status'),
      label: bar?.getAttribute('aria-label') ?? '',
      now: bar?.getAttribute('aria-valuenow') ?? null,
      action: text('.run-transit__action')
    }
  })

/** Opens a shell pane in the ADE and waits for its first prompt (read off what the pane prints: a GPU-drawn pane has no rows in the page). */
async function openShell(page) {
  await page.click('.code-header .header-btn', { text: /New terminal/ })
  await page.click('.menu [role="menuitem"], .menu button', { text: /^Shell/ })
  await page.find('.term-pane .xterm')
  const pane = await page.waitFor(async () => Object.values(await window.api.terminals.layout()).flat()[0]?.id, { message: 'the shell pane' })
  await page.eval((id) => {
    window.__out = ''
    window.api.terminals.onData((e) => {
      if (e.paneId === id) window.__out += e.data
    })
  }, pane)
  // The first prompt may have come before the listener: once the shell is up, a bare Enter asks for another.
  await sleep(1500)
  await page.eval((id) => window.api.terminals.write(id, '\r'), pane)
  await page.waitFor(() => /\$ $/.test(window.__out), { timeout: 15_000, message: 'the shell prompt' })
  await page.eval(() => {
    window.__out = ''
  })
  return pane
}

/** Types a command at the shell's prompt and presses Enter, as a person does. */
async function run(page, command) {
  await page.click('.term-pane .term-pane__screen')
  await page.type(command)
  await page.press('Enter')
}

scenario('ADE terminal: a download shows its trip over the pane and lands; a failing install says why', { timeout: 240_000, skip }, async (s) => {
  const { fx, env } = standIns()
  try {
    const app = await s.launch({ env })
    const page = app.page
    const project = join(s.homeDir, 'shop')
    mkdirSync(project, { recursive: true })
    const settings = await page.eval(() => window.api.settings.get())
    await openAde(page, { eaonCode: { ...settings.eaonCode, lastCwd: project }, appearance: { ...settings.appearance, seeThrough: { ...settings.appearance.seeThrough, enabled: false } } })
    await openShell(page)

    // A download: curl writes the file, drawing its meter.
    // Timed in the page from just before Enter, so a busy machine can't make it look early or late.
    await page.click('.term-pane .term-pane__screen')
    await page.type('curl -fLO https://downloads.example.com/releases/eaon-cli-2.4.0.tar.gz')
    // Watched for as the page changes rather than each frame: a busy machine can hold back frames past the card's arrival.
    await page.eval(() => {
      window.__enterAt = Date.now()
      window.__cardAt = 0
      const watch = new MutationObserver(() => {
        if (!document.querySelector('.term-transit')) return
        window.__cardAt = Date.now()
        watch.disconnect()
      })
      watch.observe(document.body, { childList: true, subtree: true })
    })
    await page.press('Enter')
    await page.find('.term-transit .run-transit[data-state="running"]', { timeout: 10_000 })
    // Not for a quick command: the card waits until the command has been at it a moment.
    const after = await page.eval(() => window.__cardAt - window.__enterAt)
    assert.ok(after >= 1400, `the card came ${after} ms after Enter`)
    const early = await card(page)
    assert.equal(early.title, 'Downloading eaon-cli-2.4.0.tar.gz')
    assert.equal(early.from, 'downloads.example.com')
    assert.equal(early.to, 'eaon-cli-2.4.0.tar.gz')
    assert.equal(early.toDetail, 'shop')
    await page.waitFor(() => Number(document.querySelector('.term-transit [role="progressbar"]')?.getAttribute('aria-valuenow') ?? 0) >= 40, { timeout: 15_000, message: 'the download past 40%' })
    const mid = await card(page)
    assert.match(mid.pct, /^\d{2}%$/)
    assert.match(mid.time, /^(\d+s left|Almost done)$/, `the time left: ${mid.time}`)
    assert.match(mid.status, /^Downloading · [\d.]+ MB of 126 MB · [\d.]+ MB\/s$/, `what it has carried: ${mid.status}`)
    assert.match(mid.label, /^curl: downloading eaon-cli-2\.4\.0\.tar\.gz, from downloads\.example\.com to eaon-cli-2\.4\.0\.tar\.gz, \d+%, about \d+ seconds left$/)
    // curl's table runs under the top right corner: the card sits below the output instead, clear of the prompt.
    assert.equal(await page.eval(() => document.querySelector('.term-transit')?.getAttribute('data-spot')), 'bottom')
    await s.shot(page, 'terminal-running-dark')

    await page.find('.term-transit .run-transit[data-state="done"]', { timeout: 15_000 })
    const done = await card(page)
    assert.equal(done.pct, '100%')
    assert.match(done.time, /^Took \d+s$/)
    assert.equal(done.action, 'Show')
    assert.ok(existsSync(join(project, 'eaon-cli-2.4.0.tar.gz')), 'the stand-in wrote the file')
    await s.shot(page, 'terminal-done-dark')
    // It lingers, then gets out of the way.
    await page.waitFor(() => !document.querySelector('.term-transit'), { timeout: 8000, message: 'the done card to go' })

    // An install that fails: no numbers to read, so a calm band, then why it failed.
    await run(page, 'pip install eaon-nonexistent-pkg')
    await page.find('.term-transit .run-transit[data-state="running"] .run-transit__band', { timeout: 10_000 })
    const collecting = await card(page)
    assert.equal(collecting.title, 'Installing eaon-nonexistent-pkg')
    assert.equal(collecting.pct, '')
    assert.match(collecting.status, /^Collecting eaon-nonexistent-pkg$/)
    assert.match(collecting.time, /^\ds$/, 'time so far while nothing says how long is left')
    await s.shot(page, 'terminal-indeterminate-dark')
    await page.find('.term-transit .run-transit[data-state="failed"]', { timeout: 15_000 })
    const failed = await card(page)
    assert.equal(failed.status, 'No matching distribution found for eaon-nonexistent-pkg')
    assert.match(failed.time, /^After \d+s$/)
    await s.shot(page, 'terminal-failed-dark')
    // Hidden at once with its ×.
    await page.click('.term-transit [aria-label="Hide progress"]')
    await page.waitFor(() => !document.querySelector('.term-transit'), { message: 'the card hidden' })

    // Ctrl+C stops the trip.
    await run(page, 'TRANSIT_STEPS=80 curl -fLO https://downloads.example.com/big.iso')
    await page.find('.term-transit .run-transit[data-state="running"]', { timeout: 10_000 })
    await page.press('Control+c')
    await page.find('.term-transit .run-transit[data-state="stopped"]', { timeout: 5000 })
    assert.equal((await card(page)).time, 'Stopped')
    await page.click('.term-transit [aria-label="Hide progress"]')

    // A screen full of text, top to bottom: no corner is free, so the trip folds into a line in the pane's header.
    await run(page, `yes "$(printf '=%.0s' $(seq 1 240))" | head -n 90`)
    await sleep(800)
    await run(page, 'TRANSIT_STEPS=40 curl -fLO https://downloads.example.com/releases/eaon-cli-2.4.0.tar.gz')
    await page.find('.term-transit[data-spot="header"] .run-transit[data-variant="strip"][data-state="running"]', { timeout: 10_000 })
    const inHeader = await page.eval(() => {
      const strip = document.querySelector('.term-transit').getBoundingClientRect()
      const head = document.querySelector('.term-pane__head').getBoundingClientRect()
      const title = document.querySelector('.term-pane__title').getBoundingClientRect()
      const buttons = document.querySelector('.term-pane__head .term-pane__btn').getBoundingClientRect()
      return { within: strip.top >= head.top && strip.bottom <= head.bottom, clearOfTitle: strip.left >= title.right, clearOfButtons: strip.right <= buttons.left }
    })
    assert.deepEqual(inHeader, { within: true, clearOfTitle: true, clearOfButtons: true }, 'the strip sits in the header’s free stretch')
    await page.waitFor(() => Number(document.querySelector('.term-transit [role="progressbar"]')?.getAttribute('aria-valuenow') ?? 0) >= 35, { timeout: 15_000, message: 'the strip’s download past 35%' })
    await s.shot(page, 'terminal-running-full-screen')
    await page.find('.term-transit .run-transit[data-state="done"]', { timeout: 20_000 })
    await page.waitFor(() => !document.querySelector('.term-transit'), { timeout: 8000, message: 'the strip to go' })

    // The light look, a light terminal theme, and See-through glass.
    const look = async (patch) => {
      await page.eval(async (patch) => {
        const current = await window.api.settings.get()
        await window.api.settings.patch({ appearance: { ...current.appearance, ...(patch.appearance ?? {}) }, ade: { ...current.ade, ...(patch.ade ?? {}) } })
      }, patch)
      // Settings changed from outside the page apply on the next load; the terminal and its shell carry on.
      await page.reload()
      await page.find('.term-pane .xterm', { timeout: 15_000 })
      await sleep(1500)
    }
    // Each on a cleared screen, so the card itself (not the header strip) is what each look shows.
    const midway = async (label) => {
      await run(page, 'clear')
      await sleep(500)
      await run(page, 'TRANSIT_STEPS=40 curl -fLO https://downloads.example.com/releases/eaon-cli-2.4.0.tar.gz')
      await page.waitFor(() => Number(document.querySelector('.term-transit [role="progressbar"]')?.getAttribute('aria-valuenow') ?? 0) >= 35, { timeout: 15_000, message: `${label}: the download past 35%` })
      await s.shot(page, label)
      await page.find('.term-transit .run-transit[data-state="done"]', { timeout: 20_000 })
      await page.waitFor(() => !document.querySelector('.term-transit'), { timeout: 8000, message: `${label}: the card to go` })
    }
    await look({ appearance: { mode: 'light' } })
    await midway('terminal-running-light')
    await look({ ade: { theme: 'rose-pine-dawn' } })
    await midway('terminal-running-rose-pine-dawn')
    await look({ appearance: { mode: 'dark', seeThrough: { ...settings.appearance.seeThrough, enabled: true, source: 'eaon', style: 'photo', fade: false } }, ade: { theme: 'see-through' } })
    await page.waitFor(() => document.body.dataset.seeThrough === 'on', { timeout: 30_000, message: 'see-through on' })
    await midway('terminal-running-see-through')

    // Narrow (a terminal split four ways): the tighter layout, nothing spilling.
    await look({ appearance: { seeThrough: { ...settings.appearance.seeThrough, enabled: false } }, ade: { theme: 'eaon' } })
    await run(page, 'clear')
    await sleep(500)
    // As wide as the card gets in a quarter of the window; a style rule, so it holds if the card moves.
    await page.eval(() => {
      const rule = document.createElement('style')
      rule.textContent = '.term-transit:not([data-spot="header"]) { width: 300px !important; }'
      document.head.append(rule)
    })
    await run(page, 'TRANSIT_STEPS=40 curl -fLO https://downloads.example.com/releases/eaon-cli-2.4.0.tar.gz')
    await page.find('.term-transit:not([data-spot="header"]) .run-transit[data-state="running"]', { timeout: 10_000 })
    await sleep(400)
    const spill = await page.eval(() => {
      const box = document.querySelector('.term-transit').getBoundingClientRect()
      return [...document.querySelectorAll('.term-transit *')].filter((el) => el.getBoundingClientRect().right > box.right + 1).map((el) => el.className)
    })
    assert.deepEqual(spill, [], 'nothing past the card’s edge when narrow')
    assert.equal(await page.eval(() => getComputedStyle(document.querySelector('.term-transit .run-transit__cmd')).display), 'none', 'the command line goes when narrow')
    await s.shot(page, 'terminal-running-narrow')
  } finally {
    rmSync(fx, { recursive: true, force: true })
  }
})

scenario('Settings → ADE → Progress cards off: no card over the terminal', { timeout: 120_000, skip }, async (s) => {
  const { fx, env } = standIns()
  try {
    const app = await s.launch({ env })
    const page = app.page
    const project = join(s.homeDir, 'shop')
    mkdirSync(project, { recursive: true })
    const settings = await page.eval(() => window.api.settings.get())
    await openAde(page, { eaonCode: { ...settings.eaonCode, lastCwd: project }, ade: { ...settings.ade, progressCards: false } })
    await openShell(page)
    await run(page, 'TRANSIT_STEPS=16 curl -fLO https://downloads.example.com/a.zip')
    await sleep(3000)
    assert.equal(await card(page), null, 'no card with the setting off')
  } finally {
    rmSync(fx, { recursive: true, force: true })
  }
})

scenario('Chat: a download the agent runs shows its trip in the command card', { timeout: 150_000, skip }, async (s) => {
  const { fx, env } = standIns()
  try {
    const fake = await s.fake()
    // A download as much longer as the machine is slower, so it is still going when the card is opened.
    const app = await s.launch({ env: { ...env, TRANSIT_STEPS: String(28 * timeoutScale) } })
    const page = app.page
    await useFakeModel(page, fake)
    await page.eval(() => window.api.settings.patch({ approvalMode: 'full' }))
    fake.route((req) =>
      req.toolResultsSinceUser === 0
        ? reply.tool('run_command', { command: 'curl -fLO https://downloads.example.com/models/tiny-model.gguf' }, 'Downloading the model first. ')
        : reply.hold('Checking the file. ', 'after')
    )
    await sendMessage(page, 'Download the tiny model')
    // Folded into the run's line in Chat, the trip shows under it without opening the steps.
    await page.find('.wl .run-transit[data-state="running"]', { timeout: 20_000 })
    const shown = await page.eval(() => {
      const el = document.querySelector('.wl .run-transit')
      return { from: el.querySelector('[data-side="from"] .run-transit__name')?.textContent, to: el.querySelector('[data-side="to"] .run-transit__name')?.textContent }
    })
    assert.deepEqual(shown, { from: 'downloads.example.com', to: 'tiny-model.gguf' })
    await page.waitFor(() => Number(document.querySelector('.wl [role="progressbar"]')?.getAttribute('aria-valuenow') ?? 0) >= 30, { timeout: 15_000, message: 'the chat’s download past 30%' })
    await s.shot(page, 'chat-running')
    // Landed, it shows for 4 s: noted as the page changes, so a slow screenshot in between can't miss it.
    await page.eval(() => {
      window.__landed = null
      new MutationObserver(() => {
        const time = document.querySelector('.msg--assistant .run-transit[data-state="done"] .run-transit__time')
        if (time) window.__landed = time.textContent
      }).observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true })
    })
    // Open, the command's own card shows the same trip, its clock not started again.
    await page.click('.wl-row')
    await page.find('.command-card .run-transit')
    await s.shot(page, 'chat-running-open')
    // Landed: in the open card, or under the run's line if the reply's next words folded it again.
    await page.waitFor(() => window.__landed !== null, { timeout: 20_000, message: 'the chat’s download landed' })
    assert.match(await page.eval(() => window.__landed ?? ''), /^Took \d+s$/)
    await s.shot(page, 'chat-done')
    const held = await fake.nextHeld()
    held.finish('It is all there.')
    await waitForReply(page, { text: 'It is all there.', streaming: false, timeout: 20_000 })
  } finally {
    rmSync(fx, { recursive: true, force: true })
  }
})
