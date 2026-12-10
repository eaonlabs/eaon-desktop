/**
 * Text to speech: what reads a reply aloud (Chat's Read aloud, a worker's
 * spoken reply to a voice note, a chat app's voice-note answer). Settings →
 * Model providers → Text to speech picks the provider, its model and its
 * voice; with none picked, Grok speaks when an xAI key is saved, then
 * OpenAI, then this computer's own voice.
 *
 * Grok has its own endpoint (`POST /v1/tts`, `voice_id`, no model). OpenAI
 * and anything that speaks its `POST /audio/speech` (a Kokoro or Piper
 * server, say) take `model`, `voice` and `input`, with the model and voice
 * typed in for a provider Eaon doesn't know.
 */

/**
 * What to say out loud: code and markup are not what anyone wants read.
 * Stable enough to run twice.
 */
export function spokenText(text: string): string {
  return text
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+[.)])\s+/gm, '')
    .replace(/(\*\*|__|~~|\*|_)/g, '')
    .replace(/\|/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export interface TtsSettings {
  /** null: automatic. `SYSTEM_TTS_ID`: this computer's own voice. Else a provider id. */
  providerId: string | null
  /** The provider's model; null for its first (Grok has none). */
  modelId: string | null
  /** The voice's id (a system voice's name on this computer); null for the provider's default. */
  voice: string | null
}

export const DEFAULT_TTS: TtsSettings = { providerId: null, modelId: null, voice: null }

/** This computer's own voice (the system's speech synthesis): free, offline, no key. */
export const SYSTEM_TTS_ID = 'eaon-system-voice'

export interface TtsVoice {
  id: string
  label: string
}

export interface TtsProvider {
  providerId: string
  /** The endpoint. */
  url: string
  protocol: 'grok' | 'openai'
  /** Suggested models, the default first; empty when the provider has none to pick (Grok). */
  models: { id: string; label: string }[]
  voices: TtsVoice[]
  defaultVoice: string
}

const voices = (ids: string[]): TtsVoice[] => ids.map((id) => ({ id, label: id.charAt(0).toUpperCase() + id.slice(1) }))

export const TTS_PROVIDERS: TtsProvider[] = [
  {
    providerId: 'xai',
    url: 'https://api.x.ai/v1/tts',
    protocol: 'grok',
    models: [],
    // xAI's list (GET /v1/tts/voices); Eve is its default.
    voices: voices(['eve', 'ara', 'rex', 'sal', 'leo', 'luna', 'iris', 'orion', 'helix', 'carina', 'altair', 'atlas', 'celeste', 'castor', 'cosmo', 'helios', 'kepler', 'lumen', 'lux', 'naksh', 'perseus', 'rigel', 'sirius', 'ursa', 'zagan', 'zenith']),
    defaultVoice: 'eve'
  },
  {
    providerId: 'openai',
    url: 'https://api.openai.com/v1/audio/speech',
    protocol: 'openai',
    models: [
      { id: 'gpt-4o-mini-tts', label: 'GPT-4o mini TTS' },
      { id: 'tts-1', label: 'TTS 1' },
      { id: 'tts-1-hd', label: 'TTS 1 HD' }
    ],
    voices: voices(['nova', 'alloy', 'ash', 'ballad', 'coral', 'echo', 'fable', 'onyx', 'sage', 'shimmer', 'verse']),
    defaultVoice: 'nova'
  }
]

/** Tried in this order when no provider is picked; this computer's voice after them. */
export const AUTO_TTS_PROVIDERS = ['xai', 'openai']

export const ttsProvider = (providerId: string | null | undefined): TtsProvider | undefined => TTS_PROVIDERS.find((p) => p.providerId === providerId)

/** Where a provider's speech requests go: its known endpoint, or its own base URL's `/audio/speech`. */
export function ttsUrl(providerId: string, baseUrl: string | undefined): string | null {
  const known = ttsProvider(providerId)?.url
  if (known) return known
  const base = baseUrl?.trim().replace(/\/+$/, '')
  return base ? `${base}/audio/speech` : null
}

/**
 * What `voice:speak` gives back: audio to play, word to let this computer's
 * own voice say it (picked, or nothing hosted is linked), or why it couldn't.
 */
export type SpeakResult =
  | { ok: true; audio: Uint8Array; mimeType: string; provider: string; system?: undefined }
  | { ok: true; system: true; voice: string | null }
  | { ok: false; error: string }

/** Settings as stored, made whole (older settings have none). */
export function ttsSettings(raw: Partial<TtsSettings> | null | undefined): TtsSettings {
  const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null)
  return { providerId: text(raw?.providerId), modelId: text(raw?.modelId), voice: text(raw?.voice) }
}
