/**
 * Dictation in the message box, with a microphone that plays a recording
 * (Chromium's fake capture device) and a transcriber that answers from a
 * script: the words come in a pause at a time while it still listens,
 * rising out of the pixels along the bottom of the box; Enter finishes and
 * Esc takes everything it wrote back out.
 */
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { scenario } from './fixtures.mjs'

const RATE = 48_000

/**
 * A recording of "speech" and pauses, looped by the fake microphone: half a
 * second of quiet, then bursts of voice-like sound (a few harmonics, rising
 * and falling at the pace of syllables) 1.2 s long with `pause` seconds
 * between, `bursts` of them.
 */
function talkAndPause({ pause = 1.5, bursts = 3 } = {}) {
  const seconds = 0.5 + bursts * (1.2 + pause)
  const samples = new Int16Array(Math.round(RATE * seconds))
  for (let i = 0; i < samples.length; i++) {
    const t = i / RATE
    const at = (t - 0.5) % (1.2 + pause)
    if (t < 0.5 || at > 1.2) continue
    const syllables = 0.55 + 0.45 * Math.sin(2 * Math.PI * 4.5 * at)
    const pitch = 170 + 30 * Math.sin(2 * Math.PI * 0.8 * at)
    let v = 0
    for (const [harmonic, gain] of [
      [1, 0.5],
      [2, 0.3],
      [3, 0.2],
      [5, 0.12]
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

/** Every request to transcribe answers with the next phrase, and is noted. */
async function fakeTranscriber(app) {
  await app.main(() => {
    const { ipcMain } = require('electron')
    const phrases = ['Book a table', 'for two tonight', 'somewhere quiet', 'near the river', 'around eight']
    globalThis.fakeVoice = { calls: [] }
    for (const channel of ['voice:provider', 'voice:microphone', 'voice:transcribe']) ipcMain.removeHandler(channel)
    ipcMain.handle('voice:provider', () => 'Fake')
    ipcMain.handle('voice:microphone', () => 'granted')
    ipcMain.handle('voice:transcribe', async (_e, audio, mimeType) => {
      const n = globalThis.fakeVoice.calls.length
      globalThis.fakeVoice.calls.push({ mimeType, bytes: audio?.byteLength ?? 0 })
      await new Promise((resolve) => setTimeout(resolve, 150))
      return { ok: true, text: phrases[n % phrases.length], provider: 'Fake' }
    })
  })
}

scenario('Dictation: the words come in a pause at a time while it listens, out of the pixels; Enter finishes, Esc takes them back', { timeout: 120_000 }, async (s) => {
  const wav = join(s.homeDir, '..', `${s.slug}-mic.wav`)
  mkdirSync(dirname(wav), { recursive: true })
  writeFileSync(wav, talkAndPause())
  // The fake microphone reads its recording from disk, which the audio service's sandbox doesn't allow.
  const app = await s.launch({
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${wav}`, '--no-sandbox']
  })
  const page = app.page
  await fakeTranscriber(app)

  // The mic: the box stays, listening, with the pixels along its bottom and ✕ where send was.
  await page.click('.main .composer__mic')
  await page.find('.main .composer .voice-field canvas')
  await page.find('.main .composer__voice-discard')
  assert.deepEqual(await page.eval(() => [document.querySelector('.main .composer__input').readOnly, document.querySelector('.main .composer__input').placeholder, Boolean(document.querySelector('.main .composer .send'))]), [true, 'Listening…', false])

  // The first pause writes the first words, and it goes on listening.
  await page.waitFor(() => document.querySelector('.main .composer__input').value === 'Book a table', { timeout: 20_000, message: 'the first words, at the first pause' })
  assert.equal(await page.eval(() => document.querySelector('.main .composer__mic')?.getAttribute('data-active')), 'true', 'still listening')
  await page.waitFor(() => document.querySelector('.main .composer__input').value === 'Book a table for two tonight', { timeout: 20_000, message: 'the next words, at the next pause' })
  await s.shot(page, 'listening-with-words')
  const calls = await app.main(() => globalThis.fakeVoice.calls)
  assert.ok(calls.length >= 2)
  for (const call of calls.slice(0, 2)) {
    assert.match(call.mimeType, /^audio\/(webm|mp4)/, 'each stretch a whole recording of its own')
    assert.ok(call.bytes > 2000, `a stretch with sound in it: ${call.bytes} bytes`)
  }

  // Enter: whatever is left is written out, and the box is a text box again.
  await page.press('Enter')
  await page.waitFor(() => !document.querySelector('.main .composer .voice-field') && !document.querySelector('.main .composer__input').readOnly, { timeout: 15_000, message: 'dictation to finish' })
  const written = await page.eval(() => document.querySelector('.main .composer__input').value)
  assert.match(written, /^Book a table for two tonight( \w[\w ]*)?$/, written)
  assert.equal(await page.eval(() => document.querySelector('.main .composer__input').classList.contains('voice-inked')), false, 'its own text showing')
  await page.find('.main .composer .send')

  // Esc while it listens: everything this dictation wrote comes back out.
  await page.eval(() => {
    const node = document.querySelector('.main .composer__input')
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
    set?.call(node, 'Hello')
    node.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await page.waitFor(() => document.querySelector('.main .composer__input').value === 'Hello', { message: 'the box to say Hello' })
  await page.click('.main .composer__mic')
  await page.waitFor(() => document.querySelector('.main .composer__input').value.startsWith('Hello ') && document.querySelector('.main .composer__input').value.length > 'Hello '.length, { timeout: 20_000, message: 'words after Hello' })
  await page.press('Escape')
  await page.waitFor(() => !document.querySelector('.main .composer .voice-field') && !document.querySelector('.main .composer__input').readOnly, { timeout: 15_000, message: 'dictation to be discarded' })
  assert.equal(await page.eval(() => document.querySelector('.main .composer__input').value), 'Hello', 'back as it was')
})

scenario('Dictation in a worker’s message box: the same pixels and live words, and ✕ throws them away', { timeout: 120_000 }, async (s) => {
  const wav = join(s.homeDir, '..', `${s.slug}-mic.wav`)
  mkdirSync(dirname(wav), { recursive: true })
  writeFileSync(wav, talkAndPause())
  const app = await s.launch({
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${wav}`, '--no-sandbox']
  })
  const page = app.page
  await fakeTranscriber(app)
  await page.eval(() => window.api.workers.save({ name: 'Nova', color: '#3E86C6', personality: '', purpose: 'Takes notes', model: null, access: 'autonomous', trading: null }))
  await page.click('.mode-switch__option', { text: 'Workers' })
  await page.click('.nav-item--worker', { text: 'Nova' })

  // The mic sits beside the call button; it's found by what it does, as its look changes with a call.
  await page.click('.composer--worker button[aria-label="Dictate"]')
  await page.find('.composer--worker .voice-field canvas')
  assert.equal(await page.eval(() => document.querySelector('.composer--worker .composer__input')?.getAttribute('placeholder')), 'Listening…')
  await page.waitFor(() => document.querySelector('.composer--worker .composer__input')?.value === 'Book a table', { timeout: 20_000, message: 'the first words in Nova’s box' })
  await s.shot(page, 'worker-listening')
  await page.click('.composer--worker .composer__voice-discard')
  await page.waitFor(() => !document.querySelector('.composer--worker .voice-field'), { timeout: 15_000, message: 'the field to go' })
  assert.equal(await page.eval(() => document.querySelector('.composer--worker .composer__input')?.value), '', 'nothing left of it')
  await page.find('.composer--worker button[aria-label="Dictate"]')
})

scenario('Dictation with a model on this computer: nothing while a sentence is said, then the whole sentence at its pause', { timeout: 120_000 }, async (s) => {
  const wav = join(s.homeDir, '..', `${s.slug}-mic.wav`)
  mkdirSync(dirname(wav), { recursive: true })
  writeFileSync(wav, talkAndPause())
  // Speech to text by a model on this computer, as Settings would have it.
  const app = await s.launch({
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${wav}`, '--no-sandbox'],
    seed: { 'settings.json': { voice: { speechProviderId: 'eaon-whisper', speechModelId: 'tiny' } } }
  })
  const page = app.page
  // A model on this computer, standing in: it hears a word for every 0.3 s of recording, so part of a sentence would show as part.
  await app.main(() => {
    const { ipcMain } = require('electron')
    const words = 'Book a table for two tonight'.split(' ')
    globalThis.fakeVoice = { calls: [] }
    for (const channel of ['voice:provider', 'voice:microphone', 'voice:transcribe', 'voice:warm']) ipcMain.removeHandler(channel)
    ipcMain.handle('voice:provider', () => 'Whisper on this computer')
    ipcMain.handle('voice:microphone', () => 'granted')
    ipcMain.handle('voice:warm', () => undefined)
    ipcMain.handle('voice:transcribe', async (_e, audio, mimeType) => {
      const seconds = Math.max(0, ((audio?.byteLength ?? 44) - 44) / 32_000)
      globalThis.fakeVoice.calls.push({ mimeType, seconds })
      await new Promise((resolve) => setTimeout(resolve, 60))
      return { ok: true, text: words.slice(0, Math.min(words.length, Math.max(1, Math.floor(seconds / 0.3)))).join(' '), provider: 'Fake' }
    })
  })

  await page.click('.main .composer__mic')
  await page.find('.main .composer .voice-field canvas')
  // Nothing while the sentence is said; at its pause, all of it at once.
  const first = await page.waitFor(() => document.querySelector('.main .composer__input')?.value || null, { timeout: 20_000, message: 'the first words' })
  assert.equal(first, 'Book a table for two tonight', 'the whole sentence, never part of it')
  assert.equal(await page.eval(() => document.querySelector('.main .composer__mic')?.getAttribute('data-active')), 'true', 'still listening')
  await s.shot(page, 'sentence-at-its-pause')
  const calls = await app.main(() => globalThis.fakeVoice.calls)
  assert.equal(calls.length, 1, 'one transcription for the one sentence, none while it was said')
  assert.equal(calls[0].mimeType, 'audio/wav')
  assert.ok(calls[0].seconds > 1.5, `the whole sentence in it: ${calls[0].seconds} s`)

  // Esc takes the words back.
  await page.press('Escape')
  await page.waitFor(() => !document.querySelector('.main .composer .voice-field') && !document.querySelector('.main .composer__input')?.readOnly, { timeout: 15_000, message: 'dictation to be discarded' })
  assert.equal(await page.eval(() => document.querySelector('.main .composer__input')?.value), '')
})

scenario('Dictation ends by itself: one sentence, then a few seconds of quiet, and the words are written and the mic is off', { timeout: 120_000 }, async (s) => {
  const wav = join(s.homeDir, '..', `${s.slug}-mic.wav`)
  mkdirSync(dirname(wav), { recursive: true })
  // One sentence, then eight seconds of quiet.
  writeFileSync(wav, talkAndPause({ pause: 8, bursts: 1 }))
  const app = await s.launch({
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${wav}`, '--no-sandbox']
  })
  const page = app.page
  await fakeTranscriber(app)

  const opened = Date.now()
  await page.click('.main .composer__mic')
  await page.find('.main .composer .voice-field canvas')
  await page.waitFor(() => document.querySelector('.main .composer__input')?.value === 'Book a table', { timeout: 20_000, message: 'the sentence' })
  // Nothing pressed: the quiet after it ends dictation, and the words stay.
  await page.waitFor(() => !document.querySelector('.main .composer .voice-field') && !document.querySelector('.main .composer__input')?.readOnly, { timeout: 15_000, message: 'dictation to end by itself' })
  const took = (Date.now() - opened) / 1000
  assert.ok(took < 12, `ended by itself after the quiet, before the next sentence could start: ${took} s`)
  assert.equal(await page.eval(() => document.querySelector('.main .composer__input')?.value), 'Book a table')
  assert.equal(await page.eval(() => document.querySelector('.main .composer__mic')?.getAttribute('data-active')), null, 'the mic is off')
  assert.equal(await page.eval(() => document.querySelector('.main .composer .voice-error')?.textContent ?? ''), '', 'and nothing is wrong')
  await page.find('.main .composer .send')
})
