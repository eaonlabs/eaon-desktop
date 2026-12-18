import { speechProvider, speechUrl } from '@shared/speech'

/**
 * Speech to text for dictation in the composers. The audio is recorded in the
 * renderer (MediaRecorder, webm/opus) and sent here; this sends it to the
 * speech-to-text model the user picked in Settings → Model providers, or,
 * with none picked, the first provider the user has a key for: OpenAI first,
 * then Groq, which runs Whisper fast and cheaply, then xAI (Grok Voice
 * Transcribe). Nothing is sent to a hosted provider without a saved key.
 */

export interface Transcriber {
  provider: string
  label: string
  url: string
  /** Tried in order: a model the account can't use falls through to the next. */
  models: string[]
}

export const TRANSCRIBERS: Transcriber[] = [
  { provider: 'openai', label: 'OpenAI', url: 'https://api.openai.com/v1/audio/transcriptions', models: ['gpt-4o-mini-transcribe', 'whisper-1'] },
  { provider: 'groq', label: 'Groq', url: 'https://api.groq.com/openai/v1/audio/transcriptions', models: ['whisper-large-v3-turbo'] },
  { provider: 'xai', label: 'xAI', url: 'https://api.x.ai/v1/stt', models: ['grok-voice-transcribe-2.0'] }
]

/** The speech-to-text model picked in settings, and what is needed to reach it. */
export interface SpeechChoice {
  providerId: string
  modelId: string
  /** The provider's name, for messages. */
  label: string
  /** Its base URL, for a custom or local provider without a known endpoint. */
  baseUrl?: string
  /** A local runtime needs no key. */
  keyless?: boolean
}

/** Both providers refuse files over 25 MB; ten minutes of opus is a few MB. */
export const MAX_AUDIO_BYTES = 24 * 1024 * 1024

export const NO_KEY_MESSAGE =
  'Dictation needs an OpenAI, Groq or xAI API key. Add one in Settings → Model providers, then try again.'

export function pickTranscriber(
  getKey: (providerId: string) => string | undefined,
  choice?: SpeechChoice | null
): { transcriber: Transcriber; key: string } | null {
  if (choice) return chosenTranscriber(getKey, choice)
  return usableTranscribers(getKey)[0] ?? null
}

/** The model picked in settings, or null when it has no address or needs a key that isn't saved. */
function chosenTranscriber(getKey: (providerId: string) => string | undefined, choice: SpeechChoice): { transcriber: Transcriber; key: string } | null {
  const url = speechUrl(choice.providerId, choice.baseUrl)
  const key = getKey(choice.providerId)?.trim() ?? ''
  if (!url || (!key && !choice.keyless)) return null
  return { transcriber: { provider: choice.providerId, label: choice.label, url, models: [choice.modelId] }, key }
}

/** Every transcriber with a saved key, in order of preference. */
export function usableTranscribers(getKey: (providerId: string) => string | undefined): { transcriber: Transcriber; key: string }[] {
  return TRANSCRIBERS.flatMap((transcriber) => {
    const key = getKey(transcriber.provider)?.trim()
    return key ? [{ transcriber, key }] : []
  })
}

export interface TranscribeDeps {
  getKey: (providerId: string) => string | undefined
  /** The model picked in settings; null or absent picks automatically. */
  choice?: SpeechChoice | null
  fetch?: typeof fetch
  timeoutMs?: number
}

/** The file name the provider sees; its extension is how it tells the format. */
function fileNameFor(mimeType: string): string {
  if (/mp4|m4a|aac/.test(mimeType)) return 'speech.m4a'
  if (/ogg/.test(mimeType)) return 'speech.ogg'
  if (/wav/.test(mimeType)) return 'speech.wav'
  return 'speech.webm'
}

/**
 * One request, as multipart form data, the way every provider here takes it.
 * The file goes last: xAI reads the form as it streams in and may ignore a
 * field that comes after the file. `bare` leaves out OpenAI's
 * `response_format`, which xAI's form doesn't have (shared/speech.ts).
 */
export function transcriptionRequest(audio: Uint8Array, mimeType: string, model: string, key: string, bare = false): RequestInit {
  const form = new FormData()
  form.append('model', model)
  if (!bare) form.append('response_format', 'json')
  form.append('file', new Blob([audio], { type: mimeType || 'audio/webm' }), fileNameFor(mimeType))
  // A local server needs no key, and some refuse an empty bearer.
  return { method: 'POST', headers: key ? { Authorization: `Bearer ${key}` } : {}, body: form }
}

class ProviderError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly modelProblem: boolean
  ) {
    super(message)
  }
}

async function errorFrom(response: Response, label: string): Promise<ProviderError> {
  let detail = ''
  try {
    // OpenAI's shape nests the message; xAI's puts it, and the code, at the top.
    const body = (await response.json()) as { error?: string | { message?: string; code?: string }; code?: string }
    detail = (typeof body.error === 'string' ? body.error : body.error?.message) ?? ''
    const code = (typeof body.error === 'string' ? body.code : body.error?.code) ?? ''
    const modelProblem = /model/i.test(code) || /model/i.test(detail)
    if (response.status === 401) return new ProviderError(`${label} didn't accept the API key saved in Eaon. Check it in Settings → Model providers.`, 401, false)
    if (response.status === 429) return new ProviderError(`${label} is rate-limiting this key, or its quota is used up. Try again in a moment.`, 429, false)
    return new ProviderError(`${label} couldn't transcribe the recording (${response.status}${detail ? `: ${detail}` : ''}).`, response.status, modelProblem)
  } catch {
    return new ProviderError(`${label} couldn't transcribe the recording (${response.status}).`, response.status, false)
  }
}

/**
 * Turns a recording into text. Throws with a message meant for the user: no
 * key, a refused key, an empty or oversized recording, or what the provider said.
 * When the first provider can't do it — its key refused, its quota used up,
 * unreachable, or down — the next one with a key is tried, so a user with
 * both an OpenAI and a Groq key isn't stopped by one of them.
 */
export async function transcribe(audio: Uint8Array, mimeType: string, deps: TranscribeDeps): Promise<{ text: string; provider: string }> {
  if (audio.byteLength === 0) throw new Error('Nothing was recorded.')
  if (audio.byteLength > MAX_AUDIO_BYTES) throw new Error('That recording is too long to transcribe. Keep it under ten minutes.')
  if (deps.choice) {
    // A model picked in settings is the only one used: falling through to
    // another provider would send the recording somewhere the user didn't pick.
    const chosen = chosenTranscriber(deps.getKey, deps.choice)
    if (!chosen)
      throw new Error(
        speechUrl(deps.choice.providerId, deps.choice.baseUrl)
          ? `Dictation is set to ${deps.choice.label}, which needs an API key. Add one in Settings → Model providers, or pick another speech-to-text model there.`
          : `Dictation is set to ${deps.choice.label}, which has no address to send recordings to. Pick another speech-to-text model in Settings → Model providers.`
      )
    return transcribeWith(chosen.transcriber, chosen.key, audio, mimeType, deps)
  }
  const usable = usableTranscribers(deps.getKey)
  if (usable.length === 0) throw new Error(NO_KEY_MESSAGE)
  let first: Error | null = null
  for (const { transcriber, key } of usable) {
    try {
      return await transcribeWith(transcriber, key, audio, mimeType, deps)
    } catch (error) {
      first ??= error as Error
      // Only failures another provider could get past move on to it.
      const status = error instanceof ProviderError ? error.status : 0
      if (error instanceof ProviderError && status < 500 && ![401, 403, 429].includes(status)) throw error
    }
  }
  throw first!
}

async function transcribeWith(transcriber: Transcriber, key: string, audio: Uint8Array, mimeType: string, deps: TranscribeDeps): Promise<{ text: string; provider: string }> {
  const send = deps.fetch ?? fetch

  let last: Error | null = null
  for (const model of transcriber.models) {
    let response: Response
    try {
      const bare = speechProvider(transcriber.provider)?.bare === true
      response = await send(transcriber.url, { ...transcriptionRequest(audio, mimeType, model, key, bare), signal: AbortSignal.timeout(deps.timeoutMs ?? 120_000) })
    } catch (error) {
      const reason = (error as Error).name === 'TimeoutError' ? 'it took too long' : (error as Error).message
      throw new Error(`Couldn't reach ${transcriber.label} to transcribe (${reason}).`)
    }
    if (response.ok) {
      const body = (await response.json()) as { text?: unknown }
      return { text: typeof body.text === 'string' ? body.text.trim() : '', provider: transcriber.label }
    }
    const error = await errorFrom(response, transcriber.label)
    last = error
    // A model this account can't use: try the next one. Anything else is final.
    if (!(error.modelProblem && (error.status === 400 || error.status === 403 || error.status === 404))) throw error
  }
  throw last ?? new Error(`${transcriber.label} couldn't transcribe the recording.`)
}
