import { AUTO_TTS_PROVIDERS, SYSTEM_TTS_ID, spokenText, ttsProvider, ttsUrl, type TtsSettings } from '@shared/tts'

/**
 * Text to speech for a reply (shared/tts.ts): the provider, model and voice
 * picked in Settings → Model providers → Text to speech, or automatically
 * Grok's `POST /v1/tts` when an xAI key is saved (Eve, its default voice),
 * then OpenAI's speech endpoint. The bytes are MP3. This computer's own
 * voice is the renderer's to speak; here it is `SystemVoice`.
 */
/** Long enough for a reply, short enough that a turn isn't a podcast. */
const MAX_CHARS = 4000

export const NO_VOICE_MESSAGE =
  'Reading aloud with Grok or OpenAI needs an API key. Add one in Settings → Model providers, or pick a voice under Text to speech.'

/** The provider picked in settings, with what reaching it needs. */
export interface TtsChoice extends TtsSettings {
  /** The provider's name, for messages ("Kokoro"). */
  label?: string
  /** A custom provider's base URL (its `/audio/speech` is used). */
  baseUrl?: string
  /** A local server that takes no key. */
  keyless?: boolean
}

export interface SpeakDeps {
  getKey: (providerId: string) => string | undefined
  /** The choice in settings; absent or automatic picks Grok, then OpenAI. */
  choice?: TtsChoice | null
  fetch?: typeof fetch
  timeoutMs?: number
}

/** Thrown when this computer's own voice should speak (picked, or nothing hosted is linked): the renderer does. */
export class SystemVoice extends Error {
  constructor(
    readonly voice: string | null,
    message = 'This computer’s own voice reads it.'
  ) {
    super(message)
  }
}

/** The part of a reply worth saying, cut on a sentence when it is very long. */
export function clipSpeech(text: string, max = 2200): { clip: string; truncated: boolean } {
  const spoken = spokenText(text)
  if (!spoken) return { clip: '', truncated: false }
  if (spoken.length <= max) return { clip: spoken, truncated: false }
  const window = spoken.slice(0, max)
  const cut = Math.max(window.lastIndexOf('. '), window.lastIndexOf('? '), window.lastIndexOf('! '))
  const clip = (cut > max * 0.5 ? window.slice(0, cut + 1) : window).trim()
  return { clip, truncated: true }
}

async function readError(response: Response, label: string): Promise<Error> {
  let detail = ''
  try {
    const body = (await response.json()) as { error?: { message?: string } }
    detail = body.error?.message ?? ''
  } catch {
    /* an empty or non-JSON refusal */
  }
  if (response.status === 401) return new Error(`${label} didn't accept the API key saved in Eaon. Check it in Settings → Model providers.`)
  if (response.status === 429) return new Error(`${label} is rate-limiting this key, or its quota is used up. Try again in a moment.`)
  return new Error(`${label} couldn't speak that (${response.status}${detail ? `: ${detail}` : ''}).`)
}

async function postAudio(url: string, key: string | undefined, body: unknown, label: string, deps: SpeakDeps): Promise<{ audio: Uint8Array; mimeType: string }> {
  const send = deps.fetch ?? fetch
  let response: Response
  try {
    response = await send(url, {
      method: 'POST',
      headers: { ...(key ? { Authorization: `Bearer ${key}` } : {}), 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(deps.timeoutMs ?? 60_000)
    })
  } catch (error) {
    const reason = (error as Error).name === 'TimeoutError' ? 'it took too long' : (error as Error).message
    throw new Error(`Couldn't reach ${label} to speak (${reason}).`)
  }
  if (!response.ok) throw await readError(response, label)
  const audio = new Uint8Array(await response.arrayBuffer())
  if (audio.byteLength < 32) throw new Error(`${label} returned no audio.`)
  const mimeType = response.headers.get('content-type')?.split(';')[0]?.trim() || 'audio/mpeg'
  return { audio, mimeType }
}

const LABELS: Record<string, string> = { xai: 'Grok', openai: 'OpenAI' }

/**
 * Speaks `text`. Throws with a message meant for the user when it can't, or
 * `SystemVoice` when this computer's own voice should read it instead: picked
 * in settings, or (with `systemFallback`) nothing hosted is linked.
 */
export async function synthesizeSpeech(
  text: string,
  deps: SpeakDeps & { systemFallback?: boolean }
): Promise<{ audio: Uint8Array; mimeType: string; provider: string }> {
  const spoken = spokenText(text).slice(0, MAX_CHARS)
  if (!spoken) throw new Error('Nothing to read.')
  const choice = deps.choice?.providerId ? deps.choice : null
  if (choice?.providerId === SYSTEM_TTS_ID) throw new SystemVoice(choice.voice)
  if (choice) return speakWith(choice.providerId!, spoken, choice, deps)
  for (const id of AUTO_TTS_PROVIDERS) {
    if (deps.getKey(id)?.trim()) return speakWith(id, spoken, { providerId: id, modelId: null, voice: null }, deps)
  }
  if (deps.systemFallback) throw new SystemVoice(null, NO_VOICE_MESSAGE)
  throw new Error(NO_VOICE_MESSAGE)
}

async function speakWith(providerId: string, spoken: string, choice: TtsChoice, deps: SpeakDeps): Promise<{ audio: Uint8Array; mimeType: string; provider: string }> {
  const known = ttsProvider(providerId)
  const label = choice.label ?? LABELS[providerId] ?? providerId
  const url = ttsUrl(providerId, choice.baseUrl)
  if (!url) throw new Error(`${label} has no address for speech. Add its base URL in Settings → Model providers.`)
  const key = deps.getKey(providerId)?.trim()
  if (!key && !choice.keyless) throw new Error(`${label} has no API key saved, so it can’t read aloud. Add one in Settings → Model providers, or pick another voice under Text to speech.`)
  if (known?.protocol === 'grok') {
    const voice = choice.voice ?? known.defaultVoice
    const audio = await postAudio(url, key, { text: spoken, voice_id: voice, language: 'auto', text_normalization: true }, label, deps)
    return { ...audio, provider: label }
  }
  const model = choice.modelId ?? known?.models[0]?.id
  if (!model) throw new Error(`Type the speech model ${label} serves under Settings → Model providers → Text to speech.`)
  const voice = choice.voice ?? known?.defaultVoice
  if (!voice) throw new Error(`Type the voice ${label} should use under Settings → Model providers → Text to speech.`)
  const audio = await postAudio(url, key, { model, voice, input: spoken, response_format: 'mp3' }, label, deps)
  return { ...audio, provider: label }
}
