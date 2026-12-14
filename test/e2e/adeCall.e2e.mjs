/**
 * A voice call in the ADE with the coding agent in a terminal (code/call/
 * IdeCall.tsx, main/features/voiceCall/terminalCall.ts). The voice is a local
 * stand-in for the realtime API (a development build may point calls at one,
 * EAON_VOICE_REALTIME_URL), the microphone is Chromium's fake one, and the
 * "agent" is a small script on PATH named like a real CLI that works for a
 * moment on each line it gets.
 *
 * The header's call button rings the terminal; the card drops from it with
 * the agent, a timer and the dots, and says it's speaking while the voice's
 * greeting plays. The voice sends the agent a task: it is typed into the
 * terminal, the agent works and stops, and the voice is told what its screen
 * says. Hanging up closes the card and the socket.
 */
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { WebSocketServer } from 'ws'
import { within } from './harness.mjs'
import { openAde, scenario } from './fixtures.mjs'

/** A second of a soft tone, PCM16 mono at 24 kHz, for the voice's audio. */
function tone(seconds, pitch = 210) {
  const rate = 24_000
  const samples = new Int16Array(Math.round(rate * seconds))
  for (let i = 0; i < samples.length; i++) {
    const t = i / rate
    const syllable = 0.5 + 0.5 * Math.sin(2 * Math.PI * 3.2 * t)
    samples[i] = Math.round(Math.sin(2 * Math.PI * pitch * t) * syllable * 0.35 * 32767)
  }
  return Buffer.from(samples.buffer)
}

/** The realtime API, as far as a call goes: set up, greet, and tools on demand. */
function fakeRealtime() {
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 })
  /** @type {any[]} */
  const received = []
  /** @type {import('ws').WebSocket | null} */
  let socket = null
  let closed = false
  let n = 0
  const send = (event) => socket?.send(JSON.stringify(event))
  const reply = (text, seconds) => {
    const item = `item-${++n}`
    send({ type: 'response.created' })
    const audio = tone(seconds)
    for (let at = 0; at < audio.length; at += 9600) send({ type: 'response.output_audio.delta', item_id: item, delta: audio.subarray(at, at + 9600).toString('base64') })
    send({ type: 'response.output_audio_transcript.done', item_id: item, transcript: text })
    send({ type: 'response.done', response: { status: 'completed' } })
  }
  server.on('connection', (ws, request) => {
    socket = ws
    received.push({ type: 'connected', url: request.url })
    ws.on('message', (data) => {
      const event = JSON.parse(String(data))
      if (event.type !== 'input_audio_buffer.append') received.push(event)
      else if (!received.some((e) => e.type === 'audio-in')) received.push({ type: 'audio-in' })
      if (event.type === 'session.update') send({ type: 'session.updated' })
      // The greeting, long enough to see it speaking.
      if (event.type === 'response.create' && n === 0) reply('Hey, it’s Qwen. What should I work on?', 4)
      else if (event.type === 'response.create') reply('On it.', 0.6)
    })
    ws.on('close', () => (closed = true))
  })
  return {
    url: () => `ws://127.0.0.1:${/** @type {import('ws').AddressInfo} */ (server.address()).port}`,
    received,
    closed: () => closed,
    /** The voice calls one of its tools. */
    tool: (name, args) => {
      send({ type: 'response.created' })
      send({ type: 'response.function_call_arguments.done', call_id: `call-${++n}`, name, arguments: JSON.stringify(args) })
      send({ type: 'response.done', response: { status: 'completed' } })
    },
    // The app's socket may still be open (a failed step): closing waits for it otherwise.
    close: () =>
      new Promise((resolve) => {
        for (const client of server.clients) client.terminate()
        server.close(() => resolve(undefined))
      })
  }
}

scenario('a voice call in the ADE: ring the terminals, hear it, hand one a task by name, open a shell with a command, hear when each stops, hang up', { timeout: 150_000 }, async (s) => {
  const voice = fakeRealtime()
  await new Promise((resolve) => setTimeout(resolve, 50))

  // Outside the scenario's HOME, which starting the app empties.
  const scratch = mkdtempSync(join(tmpdir(), 'eaon-ade-call-'))

  // The "agent": answers each line after working on it for a couple of seconds.
  // Run by node, as the real Qwen Code is, so the terminal is known for Qwen
  // Code for as long as it runs. A shell script is seen as a shell running a
  // script once the pane is done starting, which on a slow machine is before
  // the work is over.
  const bin = join(scratch, 'bin')
  mkdirSync(bin, { recursive: true })
  const agent = join(bin, 'qwen')
  writeFileSync(
    agent,
    [
      '#!/usr/bin/env node',
      "const { writeFileSync } = require('node:fs')",
      "console.log('Qwen (stand-in) ready')",
      `writeFileSync(${JSON.stringify(join(scratch, 'ready'))}, '')`,
      'const lines = []',
      'let busy = false',
      'const next = () => {',
      '  if (busy || lines.length === 0) return',
      '  busy = true',
      '  const line = lines.shift()',
      '  let i = 0',
      '  const step = () => {',
      '    i += 1',
      '    if (i <= 6) {',
      '      console.log(`  working on: ${line} (${i})`)',
      '      setTimeout(step, 300)',
      '      return',
      '    }',
      '    console.log(`Done: ${line}. 2 files changed.`)',
      '    busy = false',
      '    next()',
      '  }',
      '  step()',
      '}',
      "require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => { lines.push(line); next() })"
    ].join('\n')
  )
  chmodSync(agent, 0o755)

  const project = join(scratch, 'shop')
  mkdirSync(project, { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'voice-call', project])

  const app = await s.launch({
    seed: { 'ade-terminals.json': { [project]: [{ id: 'pane-q', name: 'Ana', agent: 'qwen' }] } },
    env: { EAON_VOICE_REALTIME_URL: voice.url(), PATH: `${bin}:${process.env.PATH}` },
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--no-sandbox']
  })
  try {
    await app.main(() => {
      const { ipcMain } = require('electron')
      ipcMain.removeHandler('voice:microphone')
      ipcMain.handle('voice:microphone', () => 'granted')
    })
    const page = app.page
    await page.eval(() => window.api.keys.set('xai', 'xai-test-key'))
    await openAde(page, { eaonCode: { lastCwd: project } })
    await page.find('.term-workspace .term-pane .xterm')
    // The agent is up before it's called.
    await page.waitFor(() => Boolean(document.querySelector('.code-header .ide-call-btn:not(:disabled)')), { message: 'the call button to be ready' })
    await within(
      (async () => {
        while (!existsSync(join(scratch, 'ready'))) await new Promise((r) => setTimeout(r, 100))
      })(),
      20_000,
      'the agent to start'
    )
    await new Promise((resolve) => setTimeout(resolve, 300))
    await s.shot(page, 'call-button')

    // Ring: the card drops from the button, connects, and the greeting plays.
    await page.click('.code-header .ide-call-btn')
    await page.find('.ide-call .ide-call__head strong', { text: 'shop' })
    await page.find('.ide-call .ide-call__member[data-focus]', { text: 'Ana' })
    await page.find('.ide-call .ide-call__state[data-tone="speaking"]', { timeout: 15_000 })
    await new Promise((resolve) => setTimeout(resolve, 700))
    await s.shot(page, 'call-speaking')
    const card = await page.eval(() => {
      const el = document.querySelector('.ide-call')
      const button = document.querySelector('.code-header .ide-call-btn')
      const r = el.getBoundingClientRect()
      const b = button.getBoundingClientRect()
      return { width: Math.round(r.width), below: Math.round(r.top - b.bottom), rightGap: Math.round(b.right - r.right), live: button.hasAttribute('data-live') }
    })
    assert.equal(card.width, 340)
    assert.ok(card.below >= 4 && card.below <= 12, JSON.stringify(card))
    assert.ok(card.live, 'the button shows the call is on')

    // The voice was set up as the ADE's, knowing every terminal, with the ADE's tools.
    const setup = voice.received.find((e) => e.type === 'session.update')
    assert.match(setup.session.instructions, /You are the voice of the user's Eaon ADE, in the project shop, on the branch voice-call/)
    assert.match(setup.session.instructions, /The terminals open now: Ana \(Qwen Code\)\. The user was last with Ana\./)
    assert.match(setup.session.instructions, /What Ana shows right now[^\n]*\n[\s\S]*Qwen \(stand-in\) ready/)
    assert.deepEqual(
      setup.session.tools.map((t) => t.name),
      ['send_to_agent', 'open_terminal', 'team_status', 'read_screen', 'press_keys', 'close_terminal', 'end_call']
    )
    await within(
      (async () => {
        while (!voice.received.some((e) => e.type === 'audio-in')) await new Promise((r) => setTimeout(r, 100))
      })(),
      15_000,
      'the microphone’s audio to reach the voice'
    )

    // Once the greeting has played, it listens, the timer running.
    await page.find('.ide-call .ide-call__state[data-tone="listening"]', { timeout: 15_000 })
    await page.waitFor(() => document.querySelector('.ide-call__time')?.textContent !== '00:00', { message: 'the timer to run' })
    await s.shot(page, 'call-listening')

    // The voice hands the agent a task: typed into the terminal, worked on, and reported back when it stops.
    voice.tool('send_to_agent', { terminal: 'Ana', message: 'add a test for the checkout' })
    await page.find('.ide-call .ide-call__member[data-state="working"]', { text: 'Ana', timeout: 10_000 })
    await page.find('.ide-call .ide-call__state em', { text: '· with Ana' })
    await s.shot(page, 'call-agent-working')
    const told = await within(
      (async () => {
        for (;;) {
          const note = voice.received.find((e) => e.type === 'conversation.item.create' && e.item?.type === 'message' && /stopped working on/.test(e.item.content?.[0]?.text ?? ''))
          if (note) return note.item.content[0].text
          await new Promise((r) => setTimeout(r, 200))
        }
      })(),
      30_000,
      'the voice to be told the agent stopped'
    )
    assert.match(told, /Ana \(Qwen Code\) stopped working on "add a test for the checkout"/)
    assert.match(told, /Done: add a test for the checkout\. 2 files changed\./)
    const output = voice.received.find((e) => e.type === 'conversation.item.create' && e.item?.type === 'function_call_output')
    assert.equal(JSON.parse(output.item.output).ok, true)
    assert.equal(JSON.parse(output.item.output).terminal, 'Ana')

    // The voice opens a shell of its own with a command: it shows up in the grid and on the card, runs it, and the voice hears what it printed.
    voice.tool('open_terminal', { runs: 'shell', name: 'Builder', task: 'echo built-ok-$((40+2))' })
    await page.find('.ide-call .ide-call__member', { text: 'Builder', timeout: 15_000 })
    await page.waitFor(() => document.querySelectorAll('.term-workspace .term-pane').length === 2, { timeout: 15_000, message: 'the shell to open beside Ana' })
    await s.shot(page, 'call-opened-shell')
    const opened = voice.received.filter((e) => e.type === 'conversation.item.create' && e.item?.type === 'function_call_output').map((e) => JSON.parse(e.item.output)).find((o) => o.runs === 'Shell')
    assert.equal(opened?.terminal, 'Builder')
    const shellTold = await within(
      (async () => {
        for (;;) {
          const note = voice.received.find((e) => e.type === 'conversation.item.create' && e.item?.type === 'message' && /Builder \(Shell\) stopped/.test(e.item.content?.[0]?.text ?? ''))
          if (note) return note.item.content[0].text
          await new Promise((r) => setTimeout(r, 200))
        }
      })(),
      30_000,
      'the voice to hear the shell finish'
    )
    assert.match(shellTold, /built-ok-42/)

    // Put away, the call goes on: the button still glows. Back, and hang up.
    await page.eval(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    await page.waitFor(() => !document.querySelector('.ide-call'), { message: 'the card to close' })
    assert.ok(await page.eval(() => document.querySelector('.code-header .ide-call-btn')?.hasAttribute('data-live')))
    await page.click('.code-header .ide-call-btn')
    await page.find('.ide-call .ide-call__btn--end')
    await page.click('.ide-call .ide-call__btn--end')
    await page.waitFor(() => !document.querySelector('.ide-call') && !document.querySelector('.code-header .ide-call-btn[data-live]'), { message: 'the call to end' })
    await within(
      (async () => {
        while (!voice.closed()) await new Promise((r) => setTimeout(r, 100))
      })(),
      10_000,
      'the voice’s socket to close'
    )
  } finally {
    await voice.close()
    rmSync(scratch, { recursive: true, force: true })
  }
})

scenario('a voice call in the ADE needs no coding agent: from a project with only a shell, the voice opens another CLI with work for it', { timeout: 120_000 }, async (s) => {
  const voice = fakeRealtime()
  await new Promise((resolve) => setTimeout(resolve, 50))
  const scratch = mkdtempSync(join(tmpdir(), 'eaon-ade-call-'))
  const bin = join(scratch, 'bin')
  mkdirSync(bin, { recursive: true })
  const agent = join(bin, 'qwen')
  writeFileSync(agent, ['#!/bin/bash', 'echo "Qwen (stand-in) ready: $*"', 'while IFS= read -r line; do echo "Done: $line"; done'].join('\n'))
  chmodSync(agent, 0o755)
  const project = join(scratch, 'site')
  mkdirSync(project, { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main', project])

  const app = await s.launch({
    seed: { 'ade-terminals.json': { [project]: [{ id: 'pane-s', name: 'Max', agent: 'shell' }] } },
    env: { EAON_VOICE_REALTIME_URL: voice.url(), PATH: `${bin}:${process.env.PATH}` },
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--no-sandbox']
  })
  try {
    await app.main(() => {
      const { ipcMain } = require('electron')
      ipcMain.removeHandler('voice:microphone')
      ipcMain.handle('voice:microphone', () => 'granted')
    })
    const page = app.page
    await page.eval(() => window.api.keys.set('xai', 'xai-test-key'))
    await openAde(page, { eaonCode: { lastCwd: project } })
    await page.find('.term-workspace .term-pane .xterm')
    // Only a shell here, and the call button is ready all the same.
    await page.waitFor(() => Boolean(document.querySelector('.code-header .ide-call-btn:not(:disabled)')), { message: 'the call button to be ready with no agent open' })
    await page.click('.code-header .ide-call-btn')
    await page.find('.ide-call .ide-call__member', { text: 'Max' })
    const setup = await within(
      (async () => {
        for (;;) {
          const found = voice.received.find((e) => e.type === 'session.update')
          if (found) return found
          await new Promise((r) => setTimeout(r, 100))
        }
      })(),
      15_000,
      'the voice to be set up'
    )
    assert.match(setup.session.instructions, /The terminals open now: Max \(a shell\)/)
    assert.match(setup.session.instructions, /open a new terminal running any of: [^.]*Qwen Code/)

    // Asked for another CLI, the voice opens it with the work on its command line.
    voice.tool('open_terminal', { runs: 'Qwen Code', task: 'write the readme' })
    await page.waitFor(() => document.querySelectorAll('.term-workspace .term-pane').length === 2, { timeout: 15_000, message: 'Qwen to open beside the shell' })
    await within(
      (async () => {
        while (!voice.received.some((e) => e.type === 'conversation.item.create' && e.item?.type === 'function_call_output' && /"runs":"Qwen Code"/.test(e.item.output))) await new Promise((r) => setTimeout(r, 100))
      })(),
      15_000,
      'the voice to hear Qwen opened'
    )
    const chips = await page.eval(() => [...document.querySelectorAll('.ide-call .ide-call__member')].map((li) => ({ name: li.textContent.trim(), focus: li.hasAttribute('data-focus') })))
    assert.equal(chips.length, 2, JSON.stringify(chips))
    assert.ok(chips.some((c) => c.focus && c.name !== 'Max'), 'the new terminal is the one the user is with')
    await s.shot(page, 'call-opened-cli')

    await page.click('.ide-call .ide-call__btn--end')
    await page.waitFor(() => !document.querySelector('.code-header .ide-call-btn[data-live]'), { message: 'the call to end' })
  } finally {
    await voice.close()
    rmSync(scratch, { recursive: true, force: true })
  }
})
