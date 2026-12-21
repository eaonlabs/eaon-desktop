/**
 * A voice call from a chat (call/ChatCall.tsx, main/features/voiceCall.ts).
 * The voice is a local stand-in for the realtime API (a development build
 * may point calls at one, EAON_VOICE_REALTIME_URL), the microphone is
 * Chromium's fake one, and the chat's agent is the suite's fake model.
 *
 * The chat header's call button rings the chat; the card drops from it with
 * the chat's title, a timer and the dots, and says it's speaking while the
 * voice's greeting plays. The voice sends a message into the chat: it shows
 * in the chat, the agent replies there, and the voice is told the reply.
 * Off Chat, a pill keeps the call in reach, and hangs it up. The ADE has no
 * call of its own.
 */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { WebSocketServer } from 'ws'
import { reply } from './fakeProvider.mjs'
import { within } from './harness.mjs'
import { openAde, scenario, sendMessage, useFakeModel, waitForReply } from './fixtures.mjs'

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
      if (event.type === 'response.create' && n === 0) reply('Hey, I’m here. What should the chat do?', 4)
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

/** Waits for something the voice was sent, by a test on each event. */
function heard(voice, test, message, timeout = 30_000) {
  return within(
    (async () => {
      for (;;) {
        const event = voice.received.find(test)
        if (event) return event
        await new Promise((r) => setTimeout(r, 150))
      }
    })(),
    timeout,
    message
  )
}

scenario('a voice call from a chat: ring it from the header, send a message into the chat by voice, hear the reply, keep it in reach in another chat and on Workers, hang up; the ADE has none', { timeout: 150_000 }, async (s) => {
  const voice = fakeRealtime()
  await new Promise((resolve) => setTimeout(resolve, 50))
  const fake = await s.fake()
  // A project open in the ADE, with a shell in it: where its header had the call button.
  const scratch = mkdtempSync(join(tmpdir(), 'eaon-chat-call-'))
  const project = join(scratch, 'shop')
  mkdirSync(project, { recursive: true })
  const app = await s.launch({
    seed: { 'ade-terminals.json': { [project]: [{ id: 'pane-s', name: 'Max', agent: 'shell' }] } },
    env: { EAON_VOICE_REALTIME_URL: voice.url() },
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
    await useFakeModel(page, fake)

    // A chat with something in it, so the voice has the latest of it.
    fake.route(() => reply.text('Refunds live on the payments page.'))
    await sendMessage(page, 'Where do refunds go?')
    await waitForReply(page, { text: 'payments page', streaming: false })
    await page.find('.chat-header__actions .chat-call-btn')
    await s.shot(page, 'call-button')

    // Ring: the card drops from the button, connects, and the greeting plays.
    await page.click('.chat-header__actions .chat-call-btn')
    const title = await page.eval(() => document.querySelector('.chat-header__title')?.textContent?.trim() ?? '')
    assert.ok(title, 'the chat has a title')
    await page.find('.chat-call .chat-call__head strong', { text: title })
    await page.find('.chat-call .chat-call__empty')
    await heard(voice, (e) => e.type === 'session.update', 'the voice to be set up', 30_000)
    try {
      await page.find('.chat-call .chat-call__state[data-tone="speaking"]', { timeout: 15_000 })
    } catch (error) {
      const card = await page.eval(() => document.querySelector('.chat-call')?.textContent ?? '(no card)')
      s.t.diagnostic(`card: ${card} · the voice got: ${voice.received.map((e) => e.type).join(', ')}`)
      throw error
    }
    await new Promise((resolve) => setTimeout(resolve, 700))
    await s.shot(page, 'call-speaking')
    const card = await page.eval(() => {
      const el = document.querySelector('.chat-call')
      const button = document.querySelector('.chat-header__actions .chat-call-btn')
      const r = el.getBoundingClientRect()
      const b = button.getBoundingClientRect()
      return { width: Math.round(r.width), below: Math.round(r.top - b.bottom), rightGap: Math.round(b.right - r.right), live: button.hasAttribute('data-live') }
    })
    assert.equal(card.width, 340)
    assert.ok(card.below >= 4 && card.below <= 12, JSON.stringify(card))
    assert.ok(card.live, 'the button shows the call is on')

    // The voice was set up as the chat's, knowing the latest of it, with the chat's tools.
    const setup = voice.received.find((e) => e.type === 'session.update')
    assert.match(setup.session.instructions, /You are the voice of the user's Eaon chat, in the chat "/)
    assert.match(setup.session.instructions, /User: [^\n]*Where do refunds go\?\nAgent: Refunds live on the payments page\./)
    assert.deepEqual(
      setup.session.tools.map((t) => t.name),
      ['start_task', 'check_work', 'stop_reply', 'end_call']
    )
    await heard(voice, (e) => e.type === 'audio-in', 'the microphone’s audio to reach the voice', 15_000)

    // Once the greeting has played, it listens, the timer running.
    await page.find('.chat-call .chat-call__state[data-tone="listening"]', { timeout: 15_000 })
    await page.waitFor(() => document.querySelector('.chat-call__time')?.textContent !== '00:00', { message: 'the timer to run' })
    await s.shot(page, 'call-listening')

    // The voice sends a message: it shows in the chat, the agent replies there, and the voice is told the reply.
    fake.route(() => reply.text('Added a refund button to the payments page.', { delayMs: 120 }))
    voice.tool('start_task', { task: 'Add a refund button' })
    await page.find('.chat-call .chat-call__task', { text: 'Add a refund button', timeout: 10_000 })
    await waitForReply(page, { text: 'Added a refund button', streaming: false, timeout: 30_000 })
    assert.equal(fake.chats.at(-1)?.lastUser, 'Add a refund button', 'the message went into the chat as the user’s')
    const told = await heard(
      voice,
      (e) => e.type === 'conversation.item.create' && e.item?.type === 'message' && /the agent replied to/.test(e.item.content?.[0]?.text ?? ''),
      'the voice to be told the reply'
    )
    assert.match(told.item.content[0].text, /the agent replied to "Add a refund button"\. Its reply: Added a refund button to the payments page\./)
    await page.find('.chat-call .chat-call__task[data-state="done"]', { timeout: 10_000 })
    await s.shot(page, 'call-replied')

    // check_work: not working now, and what it last said.
    voice.tool('check_work', {})
    const status = await heard(
      voice,
      (e) => e.type === 'conversation.item.create' && e.item?.type === 'function_call_output' && /status/.test(e.item.output) && /Last thing it said/.test(e.item.output),
      'the voice to hear how the chat is doing',
      10_000
    )
    assert.match(JSON.parse(status.item.output).status, /^Not working right now\. Last thing it said: Added a refund button to the payments page\.$/)

    // Put away, the call goes on: the button still shows it.
    await page.eval(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    await page.waitFor(() => !document.querySelector('.chat-call'), { message: 'the card to close' })
    assert.ok(await page.eval(() => document.querySelector('.chat-header__actions .chat-call-btn')?.hasAttribute('data-live')))

    // In another chat (here, a new one), the call's pill sits in the header with its icons, and opens the card.
    await page.click('.sidebar .nav-item', { text: /^New chat$/ })
    await page.find('.chat-header__actions .chat-call-pill[data-inline] .chat-call-pill__time')
    assert.equal(await page.eval(() => document.querySelectorAll('.chat-call-pill:not([data-inline])').length), 0, 'not floating as well')
    await page.click('.chat-header__actions .chat-call-pill__who')
    await page.find('.chat-call .chat-call__head strong', { text: title })
    await new Promise((resolve) => setTimeout(resolve, 600))
    await s.shot(page, 'call-pill-in-another-chat')
    await page.eval(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    await page.waitFor(() => !document.querySelector('.chat-call'), { message: 'the card to close again' })

    // Off Chat, the pill keeps it in reach; it hangs up from there.
    await page.click('.mode-switch__option', { text: 'Workers' })
    await page.find('.chat-call-pill:not([data-inline]) .chat-call-pill__time')
    await new Promise((resolve) => setTimeout(resolve, 600))
    await s.shot(page, 'call-pill')
    await page.click('.chat-call-pill .chat-call-pill__btn--end')
    await page.waitFor(() => !document.querySelector('.chat-call-pill'), { message: 'the call to end' })
    await within(
      (async () => {
        while (!voice.closed()) await new Promise((r) => setTimeout(r, 100))
      })(),
      10_000,
      'the voice’s socket to close'
    )

    // The ADE has no call button: a project open in it has Review, New terminal and the dock in its capsule, and no call.
    await openAde(page, { eaonCode: { lastCwd: project } })
    await page.find('.term-workspace .term-pane')
    await page.find('.code-header .ade-tools')
    await new Promise((resolve) => setTimeout(resolve, 500))
    assert.equal(await page.eval(() => document.querySelectorAll('.code-header .chat-call-btn, .code-header [aria-label="Voice call"], .chat-call-pill').length), 0)
    await s.shot(page, 'ade-no-call')
  } finally {
    await voice.close()
    rmSync(scratch, { recursive: true, force: true })
  }
})

scenario('a voice call from the start page: it rings a new chat that is named by what is said, and one hung up before anything was said goes again, a project’s too', { timeout: 150_000 }, async (s) => {
  const voice = fakeRealtime()
  await new Promise((resolve) => setTimeout(resolve, 50))
  const fake = await s.fake()
  const app = await s.launch({
    env: { EAON_VOICE_REALTIME_URL: voice.url() },
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--no-sandbox']
  })
  /** The chats saved, by title. */
  const saved = () => page.eval(async () => (await window.api.chats.get()).map((c) => c.title))
  const page = app.page
  try {
    await app.main(() => {
      const { ipcMain } = require('electron')
      ipcMain.removeHandler('voice:microphone')
      ipcMain.handle('voice:microphone', () => 'granted')
    })
    await page.eval(() => window.api.keys.set('xai', 'xai-test-key'))
    await useFakeModel(page, fake)

    // The start page has the call button, beside its other icons.
    await page.find('.home')
    await page.find('.chat-header__actions .chat-call-btn')
    await s.shot(page, 'start-page-call-button')

    // Ring: a chat opens for the call, with the card dropped from its header.
    await page.click('.chat-header__actions .chat-call-btn')
    await page.find('.chat-header__title', { text: 'Voice call' })
    await page.find('.chat-call .chat-call__head strong', { text: 'Voice call' })
    await page.find('.chat-call .chat-call__empty')
    const setup = await heard(voice, (e) => e.type === 'session.update', 'the voice to be set up', 30_000)
    assert.match(setup.session.instructions, /in the chat "Voice call"/)
    await page.find('.chat-call .chat-call__state[data-tone="listening"]', { timeout: 20_000 })
    await s.shot(page, 'start-page-call-open')

    // What the voice sends is the chat's first message, and names it.
    fake.route(() => reply.text('Started a to-do list app.', { delayMs: 120 }))
    voice.tool('start_task', { task: 'Make a to-do list app' })
    await waitForReply(page, { text: 'Started a to-do list app', streaming: false, timeout: 30_000 })
    assert.equal(fake.chats.at(-1)?.lastUser, 'Make a to-do list app')
    await page.find('.chat-header__title', { text: 'Make a to-do list app' })
    await page.find('.chat-call .chat-call__head strong', { text: 'Make a to-do list app' })

    // Hung up, the chat stays: something was said in it.
    await page.click('.chat-call .chat-call__btn--end')
    await page.waitFor(() => !document.querySelector('.chat-call'), { message: 'the card to fold away' })
    await page.waitFor(() => !document.querySelector('.chat-header__actions .chat-call-btn')?.hasAttribute('data-live'), { message: 'the call to end' })
    await page.find('.chat-header__title', { text: 'Make a to-do list app' })
    await s.shot(page, 'start-page-call-kept')

    // A project's start page has it too; hung up before anything was said, the chat goes and the project's start page is back.
    const folder = join(realpathSync(s.homeDir), 'projects', 'shop')
    mkdirSync(folder, { recursive: true })
    await page.eval(async (folder) => {
      const workspaceId = (await window.api.workspaces.get()).find((w) => w.kind === 'chat')?.id
      await window.api.projects.save([...(await window.api.projects.get()), { id: 'proj-shop', workspaceId, name: 'shop', instructions: '', createdAt: 1, folder }])
    }, folder)
    await page.reload()
    await page.waitFor(() => Boolean(document.querySelector('.sidebar [aria-label="New chat in shop"]')), { timeout: 20_000, message: 'the project in the sidebar' })
    await page.eval(() => document.querySelector('.sidebar [aria-label="New chat in shop"]').click())
    await page.find('.home__title', { text: 'shop' })
    await page.click('.chat-header__actions .chat-call-btn')
    await page.find('.chat-header__project', { text: 'shop' })
    await page.find('.chat-header__title', { text: 'Voice call' })
    await page.find('.chat-call .chat-call__btn--end', { timeout: 20_000 })
    await s.shot(page, 'project-start-page-call')
    await page.click('.chat-call .chat-call__btn--end')
    await page.find('.home__title', { text: 'shop', timeout: 10_000 })
    await page.find('.chat-header__actions .chat-call-btn')
    assert.equal(await page.eval(() => [...document.querySelectorAll('.sidebar *')].some((el) => el.children.length === 0 && el.textContent?.trim() === 'Voice call')), false, 'not in the sidebar')
    await within(
      (async () => {
        while ((await saved()).includes('Voice call')) await new Promise((r) => setTimeout(r, 150))
      })(),
      10_000,
      'the unused chat to be gone from the saved chats'
    )
    assert.deepEqual(await saved(), ['Make a to-do list app'])
    await s.shot(page, 'project-start-page-after')
  } finally {
    await voice.close()
  }
})
