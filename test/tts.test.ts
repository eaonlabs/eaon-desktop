import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spokenText, SYSTEM_TTS_ID, TTS_PROVIDERS, ttsProvider, ttsSettings, ttsUrl } from '../src/shared/tts'
import { NO_VOICE_MESSAGE, SystemVoice, clipSpeech, synthesizeSpeech } from '../src/main/features/voice/speak'

/** Text to speech's settings, catalog and what of a reply is read out (shared/tts.ts). */

test('text-to-speech settings are made whole, and endpoints are known or the provider’s own', () => {
  assert.deepEqual(ttsSettings(undefined), { providerId: null, modelId: null, voice: null })
  assert.deepEqual(ttsSettings({ providerId: ' openai ', modelId: '', voice: 'nova' }), { providerId: 'openai', modelId: null, voice: 'nova' })
  assert.equal(ttsUrl('xai', undefined), 'https://api.x.ai/v1/tts')
  assert.equal(ttsUrl('openai', 'https://elsewhere/v1'), 'https://api.openai.com/v1/audio/speech')
  assert.equal(ttsUrl('kokoro', 'http://localhost:8880/v1//'), 'http://localhost:8880/v1/audio/speech')
  assert.equal(ttsUrl('kokoro', undefined), null)
  for (const provider of TTS_PROVIDERS) assert.ok(provider.voices.some((v) => v.id === provider.defaultVoice), provider.providerId)
  assert.equal(ttsProvider('xai')?.models.length, 0, 'Grok takes a voice, not a model')
})

test('what is read out: the words, not the code or the markup', () => {
  assert.equal(spokenText('**Done.** See `notes.md` and [the page](https://x.y).\n\n```js\nconsole.log(1)\n```\n- one\n- two'), 'Done. See notes.md and the page. one two')
  assert.equal(spokenText(spokenText('# Title\n> quoted')), 'Title quoted')
})

const keys = (map: Record<string, string>) => (id: string) => map[id]

function fakeSpeech() {
  const calls: { url: string; auth: string | null; body: Record<string, unknown> }[] = []
  const fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, auth: new Headers(init.headers).get('authorization'), body: JSON.parse(String(init.body)) as Record<string, unknown> })
    return new Response(new Uint8Array(64).fill(1), { status: 200, headers: { 'content-type': 'audio/mpeg' } })
  }) as unknown as typeof globalThis.fetch
  return { calls, fetch }
}

test('automatically, Grok reads when an xAI key is saved, then OpenAI; nothing hosted is an error a voice note can say', async () => {
  const { calls, fetch } = fakeSpeech()
  const grok = await synthesizeSpeech('**Hello** there', { getKey: keys({ xai: 'xai', openai: 'sk' }), fetch })
  assert.equal(grok.provider, 'Grok')
  assert.equal(calls[0].url, 'https://api.x.ai/v1/tts')
  assert.deepEqual(calls[0].body, { text: 'Hello there', voice_id: 'eve', language: 'auto', text_normalization: true })
  const openai = await synthesizeSpeech('Hello', { getKey: keys({ openai: 'sk' }), fetch })
  assert.equal(openai.provider, 'OpenAI')
  assert.equal(calls[1].url, 'https://api.openai.com/v1/audio/speech')
  assert.equal(calls[1].body.voice, 'nova')
  await assert.rejects(synthesizeSpeech('Hello', { getKey: keys({}) }), { message: NO_VOICE_MESSAGE })
  const clipped = clipSpeech(`${'word '.repeat(300)}end. ${'tail '.repeat(400)}`)
  assert.equal(clipped.truncated, true)
  assert.ok(clipped.clip.endsWith('end.'))
})

test('text to speech follows the provider, model and voice picked in settings', async () => {
  const { calls, fetch } = fakeSpeech()
  const openai = await synthesizeSpeech('Hello', { getKey: keys({ xai: 'xai', openai: 'sk' }), fetch, choice: { providerId: 'openai', modelId: 'tts-1-hd', voice: 'coral' } })
  assert.equal(openai.provider, 'OpenAI')
  assert.deepEqual(calls[0].body, { model: 'tts-1-hd', voice: 'coral', input: 'Hello', response_format: 'mp3' })
  await synthesizeSpeech('Hello', { getKey: keys({ xai: 'xai' }), fetch, choice: { providerId: 'xai', modelId: null, voice: 'ara' } })
  assert.equal(calls[1].body.voice_id, 'ara')
  // A local Kokoro server: its own base URL, no key, the model and voice typed in.
  const kokoro = await synthesizeSpeech('Hello', { getKey: keys({}), fetch, choice: { providerId: 'kokoro', modelId: 'kokoro', voice: 'af_heart', label: 'Kokoro', baseUrl: 'http://127.0.0.1:8880/v1/', keyless: true } })
  assert.equal(kokoro.provider, 'Kokoro')
  assert.equal(calls[2].url, 'http://127.0.0.1:8880/v1/audio/speech')
  assert.equal(calls[2].auth, null, 'no key, no Authorization header')
  await assert.rejects(synthesizeSpeech('Hello', { getKey: keys({}), fetch, choice: { providerId: 'openai', modelId: null, voice: null } }), /OpenAI has no API key saved/)
  await assert.rejects(synthesizeSpeech('Hello', { getKey: keys({}), fetch, choice: { providerId: 'kokoro', modelId: null, voice: 'x', baseUrl: 'http://h/v1', keyless: true } }), /Type the speech model/)
  assert.equal(calls.length, 3, 'nothing is sent without a key or a model')
})

test('this computer’s voice: picked in settings, or what reads when nothing hosted is linked', async () => {
  const picked = await synthesizeSpeech('Hello', { getKey: keys({ xai: 'xai' }), choice: { providerId: SYSTEM_TTS_ID, modelId: null, voice: 'Samantha' } }).catch((e: unknown) => e)
  assert.ok(picked instanceof SystemVoice)
  assert.equal((picked as SystemVoice).voice, 'Samantha')
  const fallback = await synthesizeSpeech('Hello', { getKey: keys({}), systemFallback: true }).catch((e: unknown) => e)
  assert.ok(fallback instanceof SystemVoice)
})
