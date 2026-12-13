/**
 * Predictive text: as you type a message (to a chat, a worker, or a coding
 * agent in an ADE terminal), the words you are likely to write next show in
 * grey after the caret, and Tab writes them in. Two sources:
 *
 * - your own messages: when what you've typed so far starts one you sent
 *   before, the rest of it; or the words that most often came after your
 *   last few, there and then, with no model and nothing sent anywhere;
 * - a small, fast model (main/features/predict.ts), asked once you pause,
 *   which finishes the sentence you're in.
 *
 * Everything here is pure, so main, the renderer and the tests share it.
 */

export type PredictSurface = 'chat' | 'worker' | 'ade'

export interface PredictRequest {
  surface: PredictSurface
  /** Which box is asking (a chat's composer, a worker's, a terminal pane): a newer request from it ends the one before. */
  key: string
  /** What is typed so far; the prediction continues it from its end. */
  text: string
  /** The conversation so far, oldest first, as short "user: …" / "assistant: …" lines. */
  context: string[]
  /** Who the message is for, when that helps: a worker's name, the coding agent in the terminal. */
  to?: string
}

export interface Prediction {
  /** What comes next, written exactly as it goes after the text (with its leading space, if it starts a word). */
  text: string
  source: 'history' | 'model'
}

/** How much has to be typed before anything is predicted. */
export const PREDICT_MIN_CHARS = 3
/** The longest message a prediction is made for. */
export const PREDICT_MAX_TEXT = 4000
/** How many sent messages are kept to predict from. */
export const PREDICT_HISTORY_MAX = 400
/** A sent message is kept up to this long. */
const HISTORY_ENTRY_MAX = 600
/** A prediction is cut to this many words, so it stays a guess at the next few. */
export const PREDICT_MAX_WORDS = 10
/** And to this many characters. */
const PREDICT_MAX_CHARS = 90

/**
 * Whether a prediction is worth asking for: enough typed, the caret at the
 * end of a line of words, and not a `/command` or an `@mention` being
 * picked from its menu.
 */
export function shouldPredict(text: string): boolean {
  if (text.trim().length < PREDICT_MIN_CHARS || text.length > PREDICT_MAX_TEXT) return false
  if (/^\s*\//.test(text)) return false
  // A fresh line: nothing to go on yet.
  if (text.endsWith('\n')) return false
  // The word at the caret is an @mention or a path being typed.
  const last = text.split(/\s/).pop() ?? ''
  if (last.startsWith('@') || last.includes('/') || last.includes('\\')) return false
  return true
}

/**
 * The prediction still standing after more is typed: `typed` is what came
 * after the text it was made for. What was typed matches its start, and the
 * rest is left; anything else, and it no longer applies.
 */
export function consumePrediction(prediction: string, typed: string): string | null {
  if (!typed) return prediction || null
  if (!prediction.startsWith(typed)) return null
  const rest = prediction.slice(typed.length)
  return rest.trim() ? rest : null
}

/** A sent message, as the history keeps it, or null when it isn't one worth predicting from. */
function entryOf(text: string): string | null {
  const t = text.replace(/\r/g, '').trim()
  if (t.length < 6 || t.startsWith('/')) return null
  return t.length > HISTORY_ENTRY_MAX ? t.slice(0, HISTORY_ENTRY_MAX) : t
}

/** The history after `text` is sent: newest first, without repeats, at most PREDICT_HISTORY_MAX. */
export function learnMessage(history: readonly string[], text: string): string[] {
  const entry = entryOf(text)
  if (!entry) return [...history]
  return [entry, ...history.filter((h) => h !== entry)].slice(0, PREDICT_HISTORY_MAX)
}

/** A saved history, as far as it is one: strings, newest first, cut to size. */
export function historyOf(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((v): v is string => typeof v === 'string' && v.length > 0).slice(0, PREDICT_HISTORY_MAX)
}

/** Cuts a prediction to its first line, PREDICT_MAX_WORDS words and PREDICT_MAX_CHARS characters, ending on a whole word. */
export function trimPrediction(text: string): string | null {
  let out = text.split('\n')[0].replace(/\s+$/, '')
  // Count words without the leading space.
  const lead = out.match(/^\s*/)?.[0] ?? ''
  const words = out.slice(lead.length).split(/(\s+)/)
  let kept = ''
  let count = 0
  for (const part of words) {
    if (!part) continue
    if (/^\s+$/.test(part)) {
      kept += ' '
      continue
    }
    if (count >= PREDICT_MAX_WORDS || (lead + kept + part).length > PREDICT_MAX_CHARS) break
    kept += part
    count++
  }
  out = (lead ? ' ' : '') + kept.replace(/\s+$/, '')
  return out.trim() ? out : null
}

const fold = (s: string): string => s.toLowerCase()

/**
 * From the history alone, with no model: when the text starts a message sent
 * before (the newest one it starts), the rest of that message; else, when the
 * last word is half typed, the word it most often is, finished.
 */
export function fromHistory(history: readonly string[], text: string): string | null {
  if (!shouldPredict(text)) return null
  const typed = fold(text)
  // A whole message sent before, at least a few characters in.
  if (text.trim().length >= 4) {
    for (const entry of history) {
      if (entry.length > text.length && fold(entry).startsWith(typed)) {
        const rest = trimPrediction(entry.slice(text.length))
        if (rest) return rest
      }
    }
  }
  // The last word, half typed: the most common word in what was sent that starts with it.
  const partial = text.match(/([\p{L}\p{N}'’-]{3,})$/u)?.[1]
  if (!partial) return null
  const want = fold(partial)
  const counts = new Map<string, { n: number; form: string }>()
  for (const entry of history) {
    for (const word of entry.match(/[\p{L}\p{N}'’-]+/gu) ?? []) {
      if (word.length < want.length + 2 || !fold(word).startsWith(want)) continue
      const seen = counts.get(fold(word))
      if (seen) seen.n++
      else counts.set(fold(word), { n: 1, form: word })
    }
  }
  let best: string | null = null
  let most = 1 // seen at least twice
  for (const { n, form } of counts.values()) {
    if (n > most) {
      best = form
      most = n
    }
  }
  return best ? best.slice(want.length) : null
}

/**
 * The sentence the caret is in: what comes after the last full stop,
 * question mark, exclamation mark or line break. Empty when the text ends
 * with one (a new sentence is about to start).
 */
export function currentSentence(text: string): string {
  // Ends on a full stop (or ? or !), the space not typed yet: that sentence is done.
  if (/[.!?]["'”’)\]]?$/.test(text)) return ''
  const cut = Math.max(text.lastIndexOf('\n'), ...['. ', '? ', '! '].map((end) => {
    const at = text.lastIndexOf(end)
    return at < 0 ? -1 : at + 1
  }))
  return text.slice(cut + 1).replace(/^\s+/, '')
}

const PREDICT_SYSTEM = [
  'You are the predictive text in a message box, like a phone keyboard’s.',
  'The user is writing a message and has stopped partway through a sentence.',
  'Write that sentence out in full, starting with exactly the words already written and finishing it the way the user most likely will.',
  'Stay short: add at most ten words, and stop where the thought naturally ends.',
  'Write as the user, in their language and tone. Never answer the message or talk to the user.',
  'Reply with the sentence alone: no quotes, no labels, no explanation. If you cannot tell how it goes on, reply with the words already written and nothing more.'
].join(' ')

const WHERE: Record<PredictSurface, string> = {
  chat: 'a message to an AI assistant in a chat',
  worker: 'a message to an AI worker that does tasks for the user',
  ade: 'a prompt to a coding agent working in the user’s project'
}

/** The system prompt and the request for the model, from what is typed and the conversation around it. */
export function predictPrompt(request: Pick<PredictRequest, 'surface' | 'text' | 'context' | 'to'>): { system: string; prompt: string; sentence: string } {
  const sentence = currentSentence(request.text)
  const before = request.text.slice(0, request.text.length - sentence.length).trim()
  const context = request.context
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .slice(-6)
    .map((line) => (line.length > 400 ? `${line.slice(0, 400)}…` : line))
  const parts = [
    `The user is writing ${WHERE[request.surface]}${request.to ? ` (${request.to})` : ''}.`,
    context.length ? `The conversation so far, oldest first:\n${context.join('\n')}` : '',
    before ? `Their message so far, before the sentence they are in:\n${before.length > 1200 ? `…${before.slice(-1200)}` : before}` : '',
    sentence ? `The sentence they are in, unfinished:\n${sentence}` : 'They are about to start a new sentence. Write the sentence they most likely start next.',
    'The whole sentence:'
  ]
  return { system: PREDICT_SYSTEM, prompt: parts.filter(Boolean).join('\n\n'), sentence }
}

const normalize = (s: string): string => s.replace(/\s+/g, ' ').toLowerCase()

/**
 * What to show after the text, from the model's answer: the sentence it
 * wrote, minus the part already typed. Null when its answer doesn't start
 * with what was typed (it answered the message, or changed the words), or
 * adds nothing.
 */
export function cleanPrediction(raw: string, text: string, sentence: string): string | null {
  let answer = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/^\s*```\w*\n?|```\s*$/g, '')
    .split('\n')
    .map((l) => l.trim())
    .find(Boolean)
  if (!answer) return null
  answer = answer.replace(/^(?:sentence|the whole sentence|completion)\s*[:：-]\s*/i, '').replace(/^["“”'‘’`]+|["“”'‘’`]+$/g, '')
  let rest: string
  if (sentence) {
    // Walk the typed sentence and the answer together, letting whitespace differ.
    const typed = normalize(sentence).trimEnd()
    let i = 0
    let j = 0
    const a = answer
    while (i < typed.length && j < a.length) {
      if (/\s/.test(typed[i]) && /\s/.test(a[j])) {
        while (i < typed.length && /\s/.test(typed[i])) i++
        while (j < a.length && /\s/.test(a[j])) j++
        continue
      }
      if (typed[i] !== a[j].toLowerCase()) return null
      i++
      j++
    }
    if (i < typed.length) return null
    rest = a.slice(j)
    // The text ends in a space the answer has too: it is already written.
    if (/\s$/.test(text)) rest = rest.replace(/^\s+/, '')
  } else {
    rest = /\s$/.test(text) || !text ? answer : ` ${answer}`
  }
  if (!rest.trim()) return null
  return trimPrediction(rest)
}
