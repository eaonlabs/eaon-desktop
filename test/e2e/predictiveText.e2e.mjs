/**
 * Predictive text (shared/predict.ts): the next few words show in grey after
 * the caret, with a Tab key after them, and Tab writes them in. In Chat's
 * message box (from a message sent before, then from the model), in a
 * worker's, and at a coding agent's prompt in an ADE terminal (a Claude Code
 * stand-in that draws its prompt in a box and hides the real cursor, as
 * Claude Code does).
 */
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { reply } from './fakeProvider.mjs'
import { openAde, scenario, useFakeModel } from './fixtures.mjs'

/** The grey words showing, or null. */
const ghost = (page) => page.eval(() => document.querySelector('.ghost-text__guess')?.textContent ?? null)
const boxText = (page) => page.eval(() => document.activeElement?.value ?? null)
/** Selects what is in the focused box, so the next typing replaces it. */
const selectAll = (page) => page.eval(() => document.activeElement?.select?.())

scenario('predictive text in Chat: from a message sent before, then from the model; Tab, → and Esc', { timeout: 120_000 }, async (s) => {
  const fake = await s.fake()
  const app = await s.launch()
  const page = app.page
  await useFakeModel(page, fake)
  // The model finishes the sentence it is shown, as the prompt asks.
  fake.route((req) => {
    if (!/predictive text/.test(req.system)) return reply.text('Hello from chat.')
    const sentence = req.lastUser.match(/unfinished:\n([^\n]*)/)?.[1] ?? ''
    return reply.text(sentence.startsWith('Please write the release') ? 'Please write the release notes for this week' : sentence)
  })
  // LM Studio is a local runtime, which Automatic never picks: picked by hand here.
  await page.eval(() => window.api.settings.patch({ predict: { providerId: 'lm-studio', modelId: 'fake-model' } }))
  await page.eval(() => window.api.predict.learn('can you fix the login redirect on the settings page'))

  await page.click('.composer__input')
  await page.type('can you fix')
  await page.waitFor(() => document.querySelector('.ghost-text__guess')?.textContent === ' the login redirect on the settings page', { message: 'the rest of the message sent before' })
  assert.equal(await page.eval(() => document.querySelector('.ghost-text__key')?.textContent), 'Tab')
  await s.shot(page, 'chat-from-history')
  // Typing what it predicted keeps the rest.
  await page.type(' the l')
  await page.waitFor(() => document.querySelector('.ghost-text__guess')?.textContent === 'ogin redirect on the settings page', { message: 'the rest, after typing its start' })
  await page.press('Tab')
  await page.waitFor(() => document.activeElement?.value === 'can you fix the login redirect on the settings page', { message: 'Tab wrote it in' })
  assert.equal(fake.chats.filter((r) => !/predictive text/.test(r.system)).length, 0, 'nothing was sent to the chat')
  const asked = fake.chats.filter((r) => /predictive text/.test(r.system)).length

  // A new message: the model finishes the sentence.
  await selectAll(page)
  await page.type('Please write the release')
  await page
    .waitFor(() => document.querySelector('.ghost-text__guess')?.textContent === ' notes for this week', { timeout: 15_000, message: 'the model’s guess' })
    .catch(async (error) => {
      s.t.diagnostic(`box: ${JSON.stringify(await boxText(page))}; ghost: ${JSON.stringify(await ghost(page))}`)
      for (const r of fake.chats.filter((c) => /predictive text/.test(c.system))) s.t.diagnostic(`asked ${r.model}: ${JSON.stringify(r.lastUser.slice(-160))}`)
      s.t.diagnostic(`settings: ${JSON.stringify((await page.eval(() => window.api.settings.get())).predict)}`)
      s.t.diagnostic(`direct: ${JSON.stringify(await page.eval(() => window.api.predict.next({ surface: 'chat', key: 'probe', text: 'Please write the release', context: [] })))}`)
      throw error
    })
  assert.ok(fake.chats.filter((r) => /predictive text/.test(r.system)).length > asked, 'the model was asked')
  await s.shot(page, 'chat-from-model')
  // → takes one word; Esc hides the rest.
  await page.press('ArrowRight')
  await page.waitFor(() => document.activeElement?.value === 'Please write the release notes', { message: '→ took one word' })
  await page.waitFor(() => document.querySelector('.ghost-text__guess')?.textContent === ' for this week', { message: 'the rest still showing' })
  await page.press('Escape')
  await page.waitFor(() => !document.querySelector('.ghost-text'), { message: 'Esc hid it' })
  assert.equal(await boxText(page), 'Please write the release notes')

  // Off in Settings: nothing shows.
  await page.eval(() => window.api.settings.patch({ predict: { enabled: false } }))
  await selectAll(page)
  await page.type('can you fix')
  await new Promise((r) => setTimeout(r, 900))
  assert.equal(await ghost(page), null)
})

scenario('predictive text in a worker’s message box', { timeout: 90_000 }, async (s) => {
  const app = await s.launch()
  const page = app.page
  await page.eval(() => window.api.settings.patch({ predict: { useModel: false } }))
  await page.eval(() => window.api.workers.save({ name: 'Nova', color: '#3E86C6', personality: '', purpose: 'Watches the issue tracker', model: null, access: 'autonomous', trading: null }))
  await page.eval(() => window.api.predict.learn('please summarize the new issues every morning'))
  await page.click('.mode-switch__option', { text: 'Workers' })
  await page.click('.nav-item--worker', { text: 'Nova' })
  await page.waitFor(() => document.querySelector('.worker-pill__name')?.textContent?.trim() === 'Nova', { message: 'Nova’s page' })

  await page.click('.composer--worker .composer__input')
  await page.type('please summ')
  await page.waitFor(() => document.querySelector('.composer--worker .ghost-text__guess')?.textContent === 'arize the new issues every morning', { message: 'the rest of the word and the message' })
  await s.shot(page, 'worker')
  await page.press('Tab')
  await page.waitFor(() => document.activeElement?.value === 'please summarize the new issues every morning', { message: 'Tab wrote it in' })
})

scenario('predictive text at a coding agent’s prompt in the ADE', { timeout: 120_000, skip: process.platform === 'win32' ? 'the stand-in CLI is a shell script' : false }, async (s) => {
  const fx = realpathSync(mkdtempSync(join(tmpdir(), 'eaon-predict-e2e-')))
  try {
    const bin = join(fx, 'bin')
    mkdirSync(bin, { recursive: true })
    const sent = join(fx, 'sent.log')
    // Like Claude Code: the prompt in a box, the real cursor hidden and left under it.
    writeFileSync(
      join(fx, 'claude.js'),
      `const fs = require('fs')
if (process.argv[2] === 'auth') { process.stdout.write('{"loggedIn":false}'); process.exit(0) }
if (process.argv[2] === '--version') { console.log('2.1.300 (Claude Code)'); process.exit(0) }
const W = 60
let line = ''
const draw = () => process.stdout.write('\\x1b[?25l\\x1b[H\\x1b[2JClaude Code (stand-in)\\r\\n\\u256d' + '\\u2500'.repeat(W - 2) + '\\u256e\\r\\n\\u2502 ' + ('> ' + line).padEnd(W - 4) + ' \\u2502\\r\\n\\u2570' + '\\u2500'.repeat(W - 2) + '\\u256f\\r\\n  ? for shortcuts\\r\\n')
process.stdin.setRawMode(true)
process.stdin.setEncoding('utf8')
draw()
process.stdin.on('data', (d) => {
  for (const ch of d) {
    if (ch === '\\r') { fs.appendFileSync(${JSON.stringify(sent)}, line + '\\n'); line = '' }
    else if (ch === '\\x7f') line = line.slice(0, -1)
    else if (ch === '\\x03') process.exit(0)
    else if (ch >= ' ') line += ch
  }
  draw()
})
`
    )
    writeFileSync(join(bin, 'claude'), `#!/bin/sh\nexec node '${join(fx, 'claude.js')}' "$@"\n`)
    chmodSync(join(bin, 'claude'), 0o755)
    writeFileSync(join(bin, 'plainsh'), '#!/bin/sh\nexec /bin/bash --noprofile --norc "$@"\n')
    chmodSync(join(bin, 'plainsh'), 0o755)

    const app = await s.launch({ env: { PATH: `${bin}${delimiter}${process.env.PATH}`, SHELL: join(bin, 'plainsh'), CLAUDE_CONFIG_DIR: join(s.homeDir, '.claude') } })
    const page = app.page
    await page.eval(() => window.api.settings.patch({ predict: { useModel: false } }))
    await page.eval(() => window.api.predict.learn('run the tests and fix whatever fails'))
    const project = join(realpathSync(s.homeDir), 'shop')
    mkdirSync(project, { recursive: true })
    const settings = await page.eval(() => window.api.settings.get())
    await openAde(page, { eaonCode: { ...settings.eaonCode, lastCwd: project } })

    await page.click('.code-header .header-btn', { text: /New terminal/ })
    await page.click('.menu [role="menuitem"], .menu button', { text: /^Claude Code/ })
    await page.find('.term-pane .xterm')
    await new Promise((r) => setTimeout(r, 1500))
    await page.click('.term-pane .xterm')
    await page.type('run the')
    await page.waitFor(() => {
      const el = document.querySelector('.term-ghost')
      return Boolean(el && !el.hidden && el.querySelector('.term-ghost__guess')?.textContent === ' tests and fix whatever fails')
    }, { timeout: 15_000, message: 'the words at the prompt' })
    // On the prompt's row, right after what was typed, inside the box.
    const placed = await page.eval(() => {
      const ghost = document.querySelector('.term-ghost').getBoundingClientRect()
      const screen = document.querySelector('.term-pane .xterm-screen').getBoundingClientRect()
      return { left: ghost.left - screen.left, top: ghost.top - screen.top, width: ghost.width, screenWidth: screen.width }
    })
    assert.ok(placed.top > 0 && placed.left > 0 && placed.left + placed.width < placed.screenWidth, JSON.stringify(placed))
    await s.shot(page, 'ade-terminal')
    await page.press('Tab')
    await page.waitFor(() => document.querySelector('.term-ghost')?.hidden !== false, { message: 'the words went in' })
    await page.press('Enter')
    const deadline = Date.now() + 10_000
    while (Date.now() < deadline && !(existsSync(sent) && readFileSync(sent, 'utf8').includes('\n'))) await new Promise((r) => setTimeout(r, 100))
    assert.equal(readFileSync(sent, 'utf8'), 'run the tests and fix whatever fails\n', 'Tab typed the words into the agent’s prompt')
  } finally {
    rmSync(fx, { recursive: true, force: true })
  }
})
