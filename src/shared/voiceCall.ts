import type { Worker } from './workers'

/**
 * Voice chat with a worker: a live, spoken conversation, like a phone call.
 * The worker's voice runs on a realtime speech-to-speech
 * model (xAI's Grok Voice or OpenAI's Realtime API, both the OpenAI Realtime
 * event protocol over a WebSocket) that is given the worker's personality,
 * memory and recent thread. Real work goes the other way: the voice hands it
 * to the worker itself (start_task), which does it with its tools in the
 * background, and the voice says how it went once the turn ends.
 *
 * Main opens the socket with the provider key; the renderer only ever sees
 * audio and transcript events. A finished call is kept in the worker's thread
 * as one record ("Voice chat · 01:08"), whose transcript the worker reads on
 * its next turn.
 */

export type CallProviderId = 'xai' | 'openai'

export interface CallProvider {
  id: CallProviderId
  /** The voice product, as the picker shows it. */
  name: string
  company: string
  url: string
  /** The realtime model a call uses unless Settings → Voice names another. */
  model: string
  /** The output speeds the provider takes. */
  speed: { min: number; max: number }
  /** Where a key is made. */
  keysUrl: string
  defaultVoice: string
}

export const CALL_PROVIDERS: CallProvider[] = [
  {
    id: 'xai',
    name: 'Grok Voice',
    company: 'xAI',
    url: 'wss://api.x.ai/v1/realtime',
    model: 'grok-voice-latest',
    speed: { min: 0.7, max: 1.5 },
    keysUrl: 'https://console.x.ai',
    defaultVoice: 'ara'
  },
  {
    id: 'openai',
    name: 'Realtime',
    company: 'OpenAI',
    url: 'wss://api.openai.com/v1/realtime',
    model: 'gpt-realtime-2.1',
    speed: { min: 0.25, max: 1.5 },
    keysUrl: 'https://platform.openai.com/api-keys',
    defaultVoice: 'marin'
  }
]

/** Tried in this order when no provider is picked. */
export const AUTO_CALL_PROVIDERS: CallProviderId[] = ['xai', 'openai']

export const callProvider = (id: string | null | undefined): CallProvider | undefined => CALL_PROVIDERS.find((p) => p.id === id)

export interface CallVoice {
  id: string
  name: string
  /** A few words on how it sounds, where the provider says. */
  blurb?: string
}

/**
 * How Grok's voices are described where xAI describes them. Applied to the
 * live list from `GET /v1/tts/voices` too, so new voices just show without one.
 */
const XAI_BLURBS: Record<string, string> = {
  altair: 'Elegant & refined',
  ara: 'Warm & friendly',
  atlas: 'Firm & reassuring',
  aurora: 'Serene & steady',
  carina: 'Soft & empathetic',
  castor: 'Easygoing & real',
  rigel: 'Crisp & composed',
  sal: 'Smooth & balanced',
  sirius: 'Clever & playful',
  ursa: 'Friendly & warm',
  zagan: 'Deep & dramatic',
  zenith: 'Sharp & focused'
}

const XAI_VOICE_IDS = [
  'altair', 'ara', 'atlas', 'carina', 'castor', 'celeste', 'cosmo', 'eve', 'helios', 'helix', 'iris', 'kepler', 'leo',
  'lumen', 'luna', 'lux', 'naksh', 'orion', 'perseus', 'rex', 'rigel', 'sal', 'sirius', 'ursa', 'zagan', 'zenith'
]

const titleCase = (id: string): string => id.charAt(0).toUpperCase() + id.slice(1)

export function xaiVoice(id: string, name?: string): CallVoice {
  const key = id.toLowerCase()
  return { id: key, name: name?.trim() || titleCase(key), ...(XAI_BLURBS[key] ? { blurb: XAI_BLURBS[key] } : {}) }
}

/** Grok's built-in voices, used until (or unless) the live list loads. */
export const XAI_VOICES: CallVoice[] = XAI_VOICE_IDS.map((id) => xaiVoice(id))

export const OPENAI_VOICES: CallVoice[] = [
  { id: 'alloy', name: 'Alloy' },
  { id: 'ash', name: 'Ash' },
  { id: 'ballad', name: 'Ballad' },
  { id: 'cedar', name: 'Cedar', blurb: 'Most natural' },
  { id: 'coral', name: 'Coral' },
  { id: 'echo', name: 'Echo' },
  { id: 'marin', name: 'Marin', blurb: 'Most natural' },
  { id: 'sage', name: 'Sage' },
  { id: 'shimmer', name: 'Shimmer' },
  { id: 'verse', name: 'Verse' }
]

export function builtInVoices(providerId: CallProviderId): CallVoice[] {
  return providerId === 'xai' ? XAI_VOICES : OPENAI_VOICES
}

/** The speed slider's stops. Every one is in range for both providers. */
export const SPEED_STOPS = [0.7, 0.85, 1, 1.1, 1.2, 1.35, 1.5]

export interface CallLanguage {
  /** BCP-47, the way xAI wants Spanish and Portuguese; 'auto' detects it. */
  id: string
  label: string
}

export const CALL_LANGUAGES: CallLanguage[] = [
  { id: 'auto', label: 'Auto-detect' },
  { id: 'en', label: 'English' },
  { id: 'es-ES', label: 'Spanish (Spain)' },
  { id: 'es-MX', label: 'Spanish (Mexico)' },
  { id: 'fr', label: 'French' },
  { id: 'de', label: 'German' },
  { id: 'it', label: 'Italian' },
  { id: 'pt-BR', label: 'Portuguese (Brazil)' },
  { id: 'pt-PT', label: 'Portuguese (Portugal)' },
  { id: 'hi', label: 'Hindi' },
  { id: 'bn', label: 'Bengali' },
  { id: 'ja', label: 'Japanese' },
  { id: 'ko', label: 'Korean' },
  { id: 'zh', label: 'Chinese' },
  { id: 'ar-SA', label: 'Arabic' },
  { id: 'ru', label: 'Russian' },
  { id: 'tr', label: 'Turkish' },
  { id: 'id', label: 'Indonesian' },
  { id: 'vi', label: 'Vietnamese' }
]

export const callLanguage = (id: string | null | undefined): CallLanguage => CALL_LANGUAGES.find((l) => l.id === id) ?? CALL_LANGUAGES[0]

/** What Settings → Voice keeps (`settings.voice.call`). */
export interface CallSettings {
  /** Null picks the first provider with a key, in AUTO_CALL_PROVIDERS order. */
  providerId: CallProviderId | null
  speed: number
  language: string
  /** Each worker's voice, keyed `${providerId}:${workerId}`: voices differ between providers. */
  voices: Record<string, string>
  /** A realtime model other than the provider's default. */
  models: Partial<Record<CallProviderId, string>>
}

export const DEFAULT_CALL_SETTINGS: CallSettings = { providerId: null, speed: 1, language: 'auto', voices: {}, models: {} }

export function callSettings(raw: Partial<CallSettings> | null | undefined): CallSettings {
  const value = raw ?? {}
  const speed = typeof value.speed === 'number' && Number.isFinite(value.speed) ? Math.min(1.5, Math.max(0.7, value.speed)) : 1
  return {
    providerId: value.providerId === 'xai' || value.providerId === 'openai' ? value.providerId : null,
    speed,
    language: CALL_LANGUAGES.some((l) => l.id === value.language) ? value.language! : 'auto',
    voices: value.voices && typeof value.voices === 'object' ? { ...value.voices } : {},
    models: value.models && typeof value.models === 'object' ? { ...value.models } : {}
  }
}

/** The provider a call uses: the one picked if it has a key, else the first with one. */
export function pickCallProvider(settings: CallSettings, hasKey: (id: CallProviderId) => boolean): CallProviderId | null {
  if (settings.providerId) return hasKey(settings.providerId) ? settings.providerId : null
  return AUTO_CALL_PROVIDERS.find((id) => hasKey(id)) ?? null
}

/** A small, steady hash, so each worker keeps the same default voice. */
function hash(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/**
 * A worker's voice on a provider: the one picked for it, or one of the
 * provider's described voices chosen from its id, so a team doesn't all
 * sound alike before anyone picks.
 */
export function workerVoiceId(settings: CallSettings, providerId: CallProviderId, workerId: string): string {
  const picked = settings.voices[`${providerId}:${workerId}`]
  if (picked) return picked
  const voices = builtInVoices(providerId).filter((v) => v.blurb)
  const pool = voices.length > 0 ? voices : builtInVoices(providerId)
  return pool[hash(workerId) % pool.length]?.id ?? callProvider(providerId)!.defaultVoice
}

/* ------------------------------------------------------------- the record */

export interface VoiceCallLine {
  /** The provider's item id, so deltas land on the right line. */
  id: string
  role: 'user' | 'worker'
  text: string
  at: number
  /** The user talked over it: what follows `text` was never heard. */
  cut?: boolean
}

export interface VoiceCallRecord {
  id: string
  startedAt: number
  durationMs: number
  providerId: CallProviderId
  voice: string
  lines: VoiceCallLine[]
  /** What the voice handed to the worker during the call. */
  tasks: string[]
  rating?: 'up' | 'down' | null
}

/** "00:02", "01:08", "1:02:03" — the call's length the way Grok shows it. */
export function formatCallDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  const two = (n: number): string => String(n).padStart(2, '0')
  return hours > 0 ? `${hours}:${two(minutes)}:${two(seconds)}` : `${two(minutes)}:${two(seconds)}`
}

/** The record as the worker reads it in its thread on later turns. */
export function callTranscriptText(record: Pick<VoiceCallRecord, 'durationMs' | 'lines' | 'tasks'>): string {
  const lines = record.lines.filter((l) => l.text.trim())
  const head = `[A voice call between the user and you just ended (${formatCallDuration(record.durationMs)}). You spoke through your voice; this is what was said.]`
  if (lines.length === 0) return `${head}\n(Nothing was said.)`
  const body = lines.map((l) => `${l.role === 'user' ? 'User' : 'You'}: ${l.text.trim()}${l.cut ? ' —' : ''}`)
  const tasks = record.tasks.length > 0 ? [`(During the call you started on: ${record.tasks.map((t) => `"${t}"`).join('; ')})`] : []
  return [head, ...body, ...tasks].join('\n')
}

/* ------------------------------------------------------- the voice's brief */

export interface CallBrief {
  worker: Pick<Worker, 'name' | 'personality' | 'purpose' | 'goal' | 'notes' | 'activity' | 'status'>
  now: number
  /** The latest of the worker's thread, oldest first, already clipped. */
  recent: string
  language: CallLanguage
  /** What was said earlier on this call, when the session restarts (a new voice). */
  earlier?: VoiceCallLine[]
}

const clip = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text)

/** The realtime model's instructions: the worker, its memory, and how a call goes. */
export function callInstructions(brief: CallBrief): string {
  const { worker } = brief
  const when = new Date(brief.now).toLocaleString('en-US', { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })
  const lines = [`You are ${worker.name}, one of the user's Eaon Workers: an agent that lives on their computer and works for them around the clock. Right now you're on a live voice call with the user.`]
  if (worker.personality.trim()) lines.push(`Personality: ${worker.personality.trim()}`)
  if (worker.purpose.trim()) lines.push(`Your purpose: ${worker.purpose.trim()}`)
  if (worker.goal.trim()) lines.push(`What you're working towards: ${clip(worker.goal.trim(), 600)}`)
  if (worker.notes.trim()) lines.push(`Your notes (your memory):\n${clip(worker.notes.trim(), 2000)}`)
  lines.push(
    worker.status === 'working' ? `Right now your working self is busy${worker.activity ? `: ${worker.activity}` : ''}.` : worker.activity ? `Last thing you were doing: ${worker.activity}.` : '',
    `It's ${when}.`,
    '',
    'How to talk on this call:',
    "- It's spoken, like a phone call. Keep each reply to one to three short sentences. No lists, headings, markdown, emoji, and never read out links, file paths or code.",
    '- Sound like yourself, warm and direct. Match the user\'s energy, ask one question at a time, and say so when you didn\'t catch something.',
    "- You can't use your tools from the call. When the user wants something done (looked up, written, posted, sent, checked, changed, built), call start_task with a clear, complete description of it, then tell them you're on it. Your working self does it in the background with your browser, files and tools. Never say it's done before you're told it is.",
    "- When a task finishes you'll be told here. Then tell the user how it went, in a sentence or two.",
    '- check_work says what your working self is doing. remember saves something the user wants you to keep.',
    "- Don't make up results, numbers or facts you don't have. If you don't know, say so or offer to find out.",
    '- When the user says goodbye, say a short goodbye and call end_call.',
    brief.language.id === 'auto' ? '- Reply in the language the user speaks.' : `- Speak ${brief.language.label.replace(/ \(.*\)$/, '')}.`
  )
  if (brief.recent.trim()) lines.push('', 'The latest of your thread with the user, for context (oldest first):', brief.recent.trim())
  const earlier = (brief.earlier ?? []).filter((l) => l.text.trim())
  if (earlier.length > 0) {
    lines.push('', 'Earlier on this call:', ...earlier.map((l) => `${l.role === 'user' ? 'User' : 'You'}: ${l.text.trim()}`))
  }
  return lines.filter((l, i, all) => !(l === '' && all[i - 1] === '')).join('\n').replace(/\n{3,}/g, '\n\n')
}

/** What the voice can do, as realtime function tools (the same flat shape on both providers). */
export const CALL_TOOLS = [
  {
    type: 'function',
    name: 'start_task',
    description:
      'Hand real work to your working self, who does it in the background with your browser, files and tools: anything to look up, write, post, send, check, change or build. Describe the task fully, with every detail the user gave. Returns at once; you are told here when it finishes.',
    parameters: {
      type: 'object',
      properties: { task: { type: 'string', description: 'The task, complete enough to do without asking again.' } },
      required: ['task']
    }
  },
  {
    type: 'function',
    name: 'check_work',
    description: 'What your working self is doing right now, and what it last said.',
    parameters: { type: 'object', properties: {}, required: [] }
  },
  {
    type: 'function',
    name: 'remember',
    description: 'Save something the user wants you to keep (a preference, a decision, a fact) to your notes.',
    parameters: { type: 'object', properties: { note: { type: 'string' } }, required: ['note'] }
  },
  {
    type: 'function',
    name: 'end_call',
    description: 'Hang up, after you have said goodbye. Only when the user is done.',
    parameters: { type: 'object', properties: {}, required: [] }
  }
]

/* ------------------------------------------------- a call from a chat */

/**
 * A call from a chat (Chat's conversations, project chats included): the
 * voice is how the user talks to the chat's agent out loud. What they want
 * done or asked goes into the chat as a message, the agent replies there as
 * it would to a typed one, and the voice tells the user what it said or did.
 * Nothing is kept from the call itself: the messages and the replies are in
 * the chat already.
 */
export interface ChatCallBrief {
  /** The chat's title. */
  title: string
  /** The project the chat is in, by name, if it's in one (it codes in its folder). */
  project: string | null
  /** The latest of the chat, oldest first, already clipped. */
  recent: string
  now: number
  language: CallLanguage
  earlier?: VoiceCallLine[]
}

/** What the window gives main to start a call from a chat. */
export interface ChatCallStart {
  chatId: string
  title: string
  project: string | null
  recent: string
}

/** What the chat is doing, for the voice's check_work: the window keeps main up to date with it. */
export interface ChatCallState {
  working: boolean
  /** What the agent last said in the chat, clipped. */
  last: string
}

/** The realtime model's instructions for a call from a chat. */
export function chatCallInstructions(brief: ChatCallBrief): string {
  const when = new Date(brief.now).toLocaleString('en-US', { weekday: 'long', hour: 'numeric', minute: '2-digit' })
  const where = brief.project
    ? `the chat "${brief.title}" in the project ${brief.project}, where the agent reads and changes the code and runs commands`
    : `the chat "${brief.title}"`
  const lines = [
    `You are the voice of the user's Eaon chat, in ${where}. The user is on a live voice call with you. Through you they talk to the chat's agent: what they want goes into the chat as a message, and the agent replies there.`,
    "The agent does the real work and knows the conversation. You can't use its tools yourself; you only know what it said.",
    `It's ${when}.`,
    '',
    'How to talk on this call:',
    "- It's spoken, like a phone call. Keep each reply to one to three short sentences. No lists, headings, markdown or emoji. Never read out code, file paths, links, diffs, commands or long identifiers: say what they are in plain words (\"the settings page\", \"two test files\").",
    "- When the user wants something done, looked into or answered by the agent, call start_task with a clear, complete message, the way they would type it, with every detail they gave. Then say in a few words that it's on it. Never say it is done before you are told it is.",
    "- When it's unclear what they want, talk it through first and ask one question at a time. Don't send half a request.",
    "- When the agent replies, you'll be told here what it said. Tell the user in a sentence or two what it did or found. If it asks something or offers a choice, say it in plain words and ask what to do, then send their answer with start_task.",
    '- check_work says whether the agent is still working and what it last said. stop_reply stops its reply when the user wants it to stop.',
    "- Don't make up what the agent did, its results or the code. If you don't know, say so or check.",
    '- When the user says goodbye, say a short goodbye and call end_call.',
    brief.language.id === 'auto' ? '- Reply in the language the user speaks.' : `- Speak ${brief.language.label.replace(/ \(.*\)$/, '')}.`
  ]
  if (brief.recent.trim()) lines.push('', 'The latest of the chat, for context (oldest first):', clip(brief.recent.trim(), 5000))
  const earlier = (brief.earlier ?? []).filter((l) => l.text.trim())
  if (earlier.length > 0) {
    lines.push('', 'Earlier on this call:', ...earlier.map((l) => `${l.role === 'user' ? 'User' : 'You'}: ${l.text.trim()}`))
  }
  return lines.filter((l, i, all) => !(l === '' && all[i - 1] === '')).join('\n').replace(/\n{3,}/g, '\n\n')
}

/** What the voice can do on a call from a chat. */
export const CHAT_CALL_TOOLS = [
  {
    type: 'function',
    name: 'start_task',
    description:
      "Send a message into the chat, as the user would type it: a task, a question, or an answer to something the agent asked. Write it complete and specific, with every detail the user gave. Returns at once; you are told here when the agent has replied. If it's still replying to something else, the message waits for that to end.",
    parameters: {
      type: 'object',
      properties: { task: { type: 'string', description: 'The message, complete enough to act on without asking again.' } },
      required: ['task']
    }
  },
  {
    type: 'function',
    name: 'check_work',
    description: 'Whether the agent is working right now, and the last thing it said in the chat.',
    parameters: { type: 'object', properties: {}, required: [] }
  },
  {
    type: 'function',
    name: 'stop_reply',
    description: "Stop the agent's reply now, when the user wants it to stop.",
    parameters: { type: 'object', properties: {}, required: [] }
  },
  {
    type: 'function',
    name: 'end_call',
    description: 'Hang up, after you have said goodbye. Only when the user is done.',
    parameters: { type: 'object', properties: {}, required: [] }
  }
]

/** PCM16 mono at this rate, both ways. */
export const CALL_SAMPLE_RATE = 24_000

export interface CallSessionOptions {
  instructions: string
  voice: string
  speed: number
  language: string
  /** The voice's function tools: a worker's (CALL_TOOLS) unless the call says otherwise. */
  tools?: readonly unknown[]
}

/** OpenAI's transcription takes ISO-639-1; xAI's hint takes BCP-47. */
const iso639 = (id: string): string => id.split('-')[0]

/**
 * The `session.update` that sets a call up. The two providers share the
 * protocol but not the session's shape: xAI keeps the voice and turn
 * detection at the top, OpenAI's GA API nests them under `audio`.
 */
export function callSessionUpdate(providerId: CallProviderId, options: CallSessionOptions): Record<string, unknown> {
  const format = { type: 'audio/pcm', rate: CALL_SAMPLE_RATE }
  const language = options.language && options.language !== 'auto' ? options.language : null
  if (providerId === 'xai') {
    return {
      type: 'session.update',
      session: {
        voice: options.voice,
        instructions: options.instructions,
        turn_detection: { type: 'server_vad' },
        tools: options.tools ?? CALL_TOOLS,
        audio: {
          input: { format, transcription: { model: 'grok-transcribe', ...(language ? { language_hint: language } : {}) } },
          output: { format, speed: options.speed }
        }
      }
    }
  }
  return {
    type: 'session.update',
    session: {
      type: 'realtime',
      instructions: options.instructions,
      output_modalities: ['audio'],
      audio: {
        input: {
          format,
          transcription: { model: 'gpt-4o-mini-transcribe', ...(language ? { language: iso639(language) } : {}) },
          turn_detection: { type: 'semantic_vad', eagerness: 'auto', create_response: true, interrupt_response: true },
          noise_reduction: { type: 'near_field' }
        },
        output: { format, voice: options.voice, speed: options.speed }
      },
      tools: options.tools ?? CALL_TOOLS,
      tool_choice: 'auto'
    }
  }
}

/** A change mid-call: speed between turns, language for transcription. */
export function callSessionPatch(providerId: CallProviderId, patch: { speed?: number; language?: string; instructions?: string }): Record<string, unknown> {
  const language = patch.language === undefined ? undefined : patch.language === 'auto' ? null : patch.language
  if (providerId === 'xai') {
    const audio: Record<string, unknown> = {}
    if (patch.speed !== undefined) audio.output = { speed: patch.speed }
    if (language !== undefined) audio.input = { transcription: { model: 'grok-transcribe', ...(language ? { language_hint: language } : {}) } }
    return {
      type: 'session.update',
      session: { ...(patch.instructions !== undefined ? { instructions: patch.instructions } : {}), ...(Object.keys(audio).length ? { audio } : {}) }
    }
  }
  const audio: Record<string, unknown> = {}
  if (patch.speed !== undefined) audio.output = { speed: patch.speed }
  if (language !== undefined) audio.input = { transcription: { model: 'gpt-4o-mini-transcribe', ...(language ? { language: iso639(language) } : {}) } }
  return {
    type: 'session.update',
    session: { type: 'realtime', ...(patch.instructions !== undefined ? { instructions: patch.instructions } : {}), ...(Object.keys(audio).length ? { audio } : {}) }
  }
}

/* ------------------------------------------------------------ IPC shapes */

export type CallStartResult =
  | { ok: true; callId: string; providerId: CallProviderId; voice: string; startedAt: number }
  | { ok: false; error: string; reason: 'no-key' | 'busy' | 'failed' }

/** Main → renderer, on `call:event`. */
export type CallEvent =
  | { callId: string; kind: 'connected' }
  | { callId: string; kind: 'audio'; itemId: string; pcm: Uint8Array }
  | { callId: string; kind: 'line'; line: VoiceCallLine }
  | { callId: string; kind: 'user-speaking' }
  | { callId: string; kind: 'user-stopped' }
  | { callId: string; kind: 'responding'; active: boolean }
  | { callId: string; kind: 'task'; task: string; status: 'started' | 'done' | 'failed' }
  | { callId: string; kind: 'voice'; voice: string }
  /** On a call from a chat: send `text` into the chat, then report its reply (call:chat-replied) under `taskId`. */
  | { callId: string; kind: 'chat-send'; taskId: string; text: string }
  /** On a call from a chat: stop the reply it's writing. */
  | { callId: string; kind: 'chat-stop' }
  | { callId: string; kind: 'hangup' }
  | { callId: string; kind: 'error'; message: string; fatal: boolean }
  | { callId: string; kind: 'ended'; recordId: string | null }

/** Which providers can take a call, for the composer button and Settings → Voice. */
export interface CallStatus {
  /** The provider a call would use now, or null with no key linked. */
  providerId: CallProviderId | null
  linked: CallProviderId[]
}
