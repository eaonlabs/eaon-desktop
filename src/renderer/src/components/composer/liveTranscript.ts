/**
 * Live dictation: where to cut a recording so each stretch of speech can be
 * transcribed while the next is still being said, and putting the results
 * back in the order they were spoken. Pure, so tests drive it directly; the
 * microphone and the recorder are useDictation's.
 */

export interface PauseCutterOptions {
  /** This long a pause after speech ends a stretch. */
  silenceMs?: number
  /** Less speech than this is a cough or a click, not a stretch worth sending. */
  minSpeechMs?: number
  /** Past this, a shorter pause will do, so words keep coming in a long run of talk. */
  longMs?: number
  /** The shorter pause allowed past `longMs`. */
  longSilenceMs?: number
  /** Past this, cut wherever it is: nobody waits a minute for their words. */
  maxMs?: number
}

/** The quietest a level (voiceLevel.ts, 0..1) can be and still count as speech. */
const SPEECH_LEVEL = 0.25
/** How far above the room's own noise speech has to be. */
const ABOVE_FLOOR = 0.15

/**
 * Fed the microphone's level a few dozen times a second, says when a
 * stretch of speech has ended: some speech, then a pause. Cutting in the
 * pause means the cut never lands in a word.
 */
export class PauseCutter {
  private readonly silenceMs: number
  private readonly minSpeechMs: number
  private readonly longMs: number
  private readonly longSilenceMs: number
  private readonly maxMs: number
  /** The room's noise, followed down at once and up slowly, so speech never becomes the floor. */
  private floor = 1
  private startedAt: number | null = null
  private lastAt: number | null = null
  private speechMs = 0
  private silentMs = 0
  /** Across the whole recording, not just this stretch: when it began, and the last time anyone spoke. */
  private firstAt: number | null = null
  private lastSpeechAt: number | null = null
  private spokenMs = 0

  constructor(options: PauseCutterOptions = {}) {
    this.silenceMs = options.silenceMs ?? 700
    this.minSpeechMs = options.minSpeechMs ?? 300
    this.longMs = options.longMs ?? 20_000
    this.longSilenceMs = options.longSilenceMs ?? 250
    this.maxMs = options.maxMs ?? 40_000
  }

  /** Whether the stretch since the last cut has had speech in it. */
  get heard(): boolean {
    return this.speechMs >= this.minSpeechMs
  }

  /** Whether anything has been said since the recording began. */
  get spoke(): boolean {
    return this.spokenMs >= this.minSpeechMs
  }

  /** How long it has been quiet at `at`: since the last speech, or since the start if there was none. */
  quietFor(at: number): number {
    const since = this.lastSpeechAt ?? this.firstAt
    return since === null ? 0 : Math.max(0, at - since)
  }

  /** Whether `level` is speech, given the room's noise so far. */
  isSpeech(level: number): boolean {
    return level > SPEECH_LEVEL && level > this.floor + ABOVE_FLOOR
  }

  /** One reading of the level at `at` (ms). True: cut here, and a new stretch starts. */
  push(at: number, level: number): boolean {
    if (this.startedAt === null) this.startedAt = at
    if (this.firstAt === null) this.firstAt = at
    const dt = this.lastAt === null ? 0 : Math.max(0, Math.min(250, at - this.lastAt))
    this.lastAt = at
    this.floor = level < this.floor ? level : this.floor + (level - this.floor) * 0.002
    if (this.isSpeech(level)) {
      this.speechMs += dt
      this.spokenMs += dt
      this.silentMs = 0
      this.lastSpeechAt = at
    } else {
      this.silentMs += dt
    }
    if (!this.heard) return false
    const length = at - this.startedAt
    const cut =
      this.silentMs >= this.silenceMs ||
      (length >= this.longMs && this.silentMs >= this.longSilenceMs) ||
      length >= this.maxMs
    if (cut) this.reset(at)
    return cut
  }

  /** A new stretch starts at `at`. The room's noise is still the room's. */
  reset(at: number): void {
    this.startedAt = at
    this.speechMs = 0
    this.silentMs = 0
  }
}

/**
 * Transcripts come back in whatever order the transcriber finishes them;
 * the words go into the message in the order they were said. Each stretch
 * is added before it's sent and settled when its text (or nothing) comes
 * back; `onText` gets every run of settled stretches at the front, joined.
 */
export class SegmentQueue {
  private next = 0
  private front = 0
  private readonly settled = new Map<number, string>()
  private open = 0
  /** Any words at all so far. */
  heardAny = false

  constructor(private readonly onText: (text: string) => void) {}

  /** Stretches sent and not back yet. */
  get pending(): number {
    return this.open
  }

  /** A new stretch, in the order said; its number is for `settle`. */
  add(): number {
    this.open++
    return this.next++
  }

  /** What stretch `id` said: its text, or '' for nothing (silence, an error). */
  settle(id: number, text: string): void {
    if (this.settled.has(id) || id < this.front) return
    this.open--
    this.settled.set(id, text.trim())
    const ready: string[] = []
    while (this.settled.has(this.front)) {
      const said = this.settled.get(this.front) ?? ''
      this.settled.delete(this.front)
      this.front++
      if (said) ready.push(said)
    }
    if (ready.length === 0) return
    this.heardAny = true
    this.onText(ready.join(' '))
  }
}

/**
 * A transcript without what the transcriber writes for sounds that aren't
 * speech: "[BLANK_AUDIO]", "[Music]", or a whole line like "(silence)".
 */
export function cleanTranscript(text: string): string {
  return text
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/^\s*\([^)]*\)\s*$/, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}
