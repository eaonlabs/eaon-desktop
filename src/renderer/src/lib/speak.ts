import { spokenText, type TtsSettings } from '@shared/tts'

/**
 * Plays a reply out loud, with what Settings → Model providers → Text to
 * speech picks (Grok, OpenAI, a custom provider, or this computer's own
 * voice). One voice at a time: a new "read aloud" stops whatever is playing,
 * and replies asked for one after another queue so each is heard.
 *
 * When the picked provider can't speak (no key, a refusal, audio that won't
 * play), this computer's voice reads it instead, so a reply is always heard;
 * `lastSpeechError` keeps why, for Settings to show.
 */

let audio: HTMLAudioElement | null = null
let url: string | null = null
let generation = 0
let pumping = false
let lastError: string | null = null

interface Item {
  text: string
  gen: number
  choice?: TtsSettings
  resolve: (result: SpeechResult) => void
}

/** How a reply was said: by which voice, or why the picked one couldn't (and this computer's voice said it). */
export interface SpeechResult {
  /** "Grok", "OpenAI", "This computer"; null when stopped before it spoke. */
  via: string | null
  /** Why the picked provider didn't speak it, when it didn't. */
  error?: string
}

const queue: Item[] = []

function release(): void {
  audio?.pause()
  audio = null
  if (url) URL.revokeObjectURL(url)
  url = null
  window.speechSynthesis?.cancel()
}

/** Stops whatever is being said, including anything still queued. */
export function stopSpeech(): void {
  generation += 1
  const waiting = queue.splice(0)
  for (const item of waiting) item.resolve({ via: null })
  release()
}

/** Why the last reply wasn't read by the picked provider, or null when it was. */
export function lastSpeechError(): string | null {
  return lastError
}

/** The computer's voices, once the system has listed them (the first call can come back empty). */
export function systemVoices(): Promise<SpeechSynthesisVoice[]> {
  const synth = window.speechSynthesis
  if (!synth) return Promise.resolve([])
  const now = synth.getVoices()
  if (now.length > 0) return Promise.resolve(now)
  return new Promise((resolve) => {
    const done = (): void => {
      synth.removeEventListener('voiceschanged', done)
      resolve(synth.getVoices())
    }
    synth.addEventListener('voiceschanged', done)
    setTimeout(done, 1500)
  })
}

/** Says `text` in this computer's voice (`voice` by name, else the system's default). Resolves when it has finished. */
async function sayLocally(text: string, voice: string | null, gen: number): Promise<boolean> {
  const synth = window.speechSynthesis
  if (!synth || gen !== generation) return false
  const voices = await systemVoices()
  if (gen !== generation) return false
  return new Promise((resolve) => {
    const utterance = new SpeechSynthesisUtterance(text)
    const picked = voice ? voices.find((v) => v.name === voice || v.voiceURI === voice) : undefined
    if (picked) {
      utterance.voice = picked
      utterance.lang = picked.lang
    }
    utterance.onend = () => resolve(true)
    utterance.onerror = (event) => resolve(event.error === 'interrupted' || event.error === 'canceled')
    if (synth.speaking || synth.pending) synth.cancel()
    synth.speak(utterance)
  })
}

/** Plays audio bytes; false when they couldn't be played at all (so the computer's voice can say it instead). */
function playBlob(bytes: Uint8Array, mime: string, gen: number): Promise<boolean> {
  return new Promise((resolve) => {
    if (gen !== generation) return resolve(true)
    if (url) URL.revokeObjectURL(url)
    const copy = new Uint8Array(bytes.byteLength)
    copy.set(bytes)
    url = URL.createObjectURL(new Blob([copy], { type: mime || 'audio/mpeg' }))
    const el = new Audio(url)
    audio = el
    let settled = false
    let started = false
    const done = (played: boolean): void => {
      if (settled) return
      settled = true
      if (audio === el) audio = null
      resolve(played)
    }
    el.onplaying = () => {
      started = true
    }
    el.onended = () => done(true)
    el.onerror = () => done(started)
    el.onpause = () => {
      if (el.currentTime < (el.duration || Infinity) - 0.05) done(true)
    }
    void el.play().catch(() => done(false))
  })
}

async function say(item: Item): Promise<SpeechResult> {
  let result: Awaited<ReturnType<typeof window.api.voice.speak>>
  try {
    result = await window.api.voice.speak(item.text, item.choice)
  } catch (error) {
    result = { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
  if (item.gen !== generation) return { via: null }
  if (result.ok && result.system) {
    lastError = null
    const spoke = await sayLocally(item.text, result.voice, item.gen)
    return spoke ? { via: 'This computer' } : { via: null, error: 'This computer has no voice to read with.' }
  }
  if (result.ok) {
    if (await playBlob(result.audio, result.mimeType, item.gen)) {
      lastError = null
      return { via: result.provider }
    }
    lastError = `${result.provider}’s audio couldn’t be played here.`
  } else {
    lastError = result.error
  }
  // The picked voice couldn't say it: this computer's does, so the reply is still heard.
  const spoke = await sayLocally(item.text, null, item.gen)
  return { via: spoke ? 'This computer' : null, error: lastError ?? undefined }
}

async function pump(): Promise<void> {
  if (pumping) return
  pumping = true
  try {
    while (queue.length) {
      const item = queue.shift()!
      if (item.gen !== generation) {
        item.resolve({ via: null })
        continue
      }
      item.resolve(await say(item))
    }
  } finally {
    pumping = false
    if (queue.length) void pump()
  }
}

/**
 * Says `text`. Resolves when this one has been said, or when it was stopped.
 * `choice` tries a provider, model and voice before they are saved (Settings' sample).
 */
export function playSpeech(text: string, opts?: { interrupt?: boolean; choice?: TtsSettings }): Promise<SpeechResult> {
  const spoken = spokenText(text).slice(0, 4000)
  if (!spoken) return Promise.resolve({ via: null })
  if (opts?.interrupt) {
    generation += 1
    const waiting = queue.splice(0)
    for (const item of waiting) item.resolve({ via: null })
    release()
  }
  return new Promise((resolve) => {
    queue.push({ text: spoken, gen: generation, choice: opts?.choice, resolve })
    void pump()
  })
}
