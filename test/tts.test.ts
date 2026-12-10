import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spokenText, TTS_PROVIDERS, ttsProvider, ttsSettings, ttsUrl } from '../src/shared/tts'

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
