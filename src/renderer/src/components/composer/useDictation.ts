import { useCallback, useEffect, useRef, useState } from 'react'
import { isMac, isWindows } from '../../lib/platform'
import { useApp } from '../../state/store'
import { LOCAL_SPEECH_ID, type SpeechPick } from '@shared/speech'
import { toSpeechWav } from '../../lib/wav'
import { cleanTranscript, PauseCutter, SegmentQueue } from './liveTranscript'
import { levelFromSamples } from './voiceLevel'

export type DictationState = 'idle' | 'starting' | 'recording' | 'transcribing'

/** What was said, added to what is already typed, with one space between. */
export function joinTranscript(existing: string, spoken: string): string {
  const said = spoken.trim()
  if (!said) return existing
  if (!existing.trim()) return said
  return /\s$/.test(existing) ? existing + said : `${existing} ${said}`
}

/** Where to give Eaon the microphone back, in the words of each platform's settings. */
const MIC_DENIED = `Eaon isn’t allowed to use the microphone. Turn it on in ${
  isMac
    ? 'System Settings → Privacy & Security → Microphone'
    : isWindows
      ? 'Settings → Privacy & security → Microphone'
      : 'your desktop’s privacy or sound settings'
}.`

const NOTHING_HEARD = 'Didn’t catch anything. Try again a little closer to the mic.'

/** Longer recordings stop by themselves: providers cap uploads, and a forgotten mic shouldn't run on. */
export const MAX_RECORDING_MS = 10 * 60 * 1000

/** How often live dictation reads the level to find the pauses. */
const LISTEN_MS = 50
/** Live dictation ends by itself after this long without a word, once something has been said. */
export const AUTO_END_MS = 3000
/** And after this long if nothing has been said at all: a mic opened by mistake doesn't stay on. */
export const AUTO_END_UNHEARD_MS = 10_000

export interface Dictation {
  state: DictationState
  error: string | null
  /** Nothing can turn speech into text yet: show SpeechSetup (a model to download here, or a key) rather than `error`. */
  needsSetup: boolean
  /** When recording started, for the timer. */
  startedAt: number
  /** Live input for the waveform while recording; null otherwise. */
  analyser: AnalyserNode | null
  /** Opens the mic. `hold`: held down (hold-to-talk), so letting go ends it, not a silence. */
  start: (how?: { hold?: boolean }) => Promise<void>
  /** Stops and transcribes what's left. */
  finish: () => void
  /** Stops and throws the recording away (and, live, the words it already wrote: `onDiscard`). */
  cancel: () => void
  dismissError: () => void
}

interface Session {
  stream: MediaStream
  context: AudioContext
  analyser: AnalyserNode
  recorder: MediaRecorder
  mimeType: string
  limit: ReturnType<typeof setTimeout>
  listen: ReturnType<typeof setInterval> | null
  cutter: PauseCutter
  queue: SegmentQueue
  /** Ends by itself after a silence (not while a key is held down for it). */
  autoEnd: boolean
  /** The whole recording is over: the last stretch is on its way. */
  ended: boolean
  discard: boolean
}

function pickMimeType(): string {
  for (const type of ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']) {
    if (MediaRecorder.isTypeSupported(type)) return type
  }
  return ''
}

export interface DictationOptions {
  /** A model picked for this place (the ADE's hold-to-talk), read when recording starts; null uses the one in Settings. */
  pick?: () => SpeechPick | null
  /** What to say when no model can transcribe, in place of the composer's own words. */
  missing?: (local: boolean) => string
  /**
   * Words a sentence at a time: each time the speaker pauses, what they
   * said since the last pause is transcribed and handed to `onText` while
   * the microphone stays on. Off, the recording is transcribed once at the end.
   */
  live?: boolean
  /** Cancel threw the recording away: undo what it already wrote. */
  onDiscard?: () => void
}

/**
 * Dictation for a composer: records the microphone, shows its level, and
 * hands the transcript to `onText`. Text is never sent on its own; it lands
 * in the message box for the user to read first.
 */
export function useDictation(onText: (text: string) => void, options: DictationOptions = {}): Dictation {
  const [state, setState] = useState<DictationState>('idle')
  const [error, setError] = useState<string | null>(null)
  const [needsSetup, setNeedsSetup] = useState(false)
  const [startedAt, setStartedAt] = useState(0)
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null)
  const session = useRef<Session | null>(null)
  const textHandler = useRef(onText)
  textHandler.current = onText
  const optionsRef = useRef(options)
  optionsRef.current = options

  const release = useCallback((current: Session): void => {
    clearTimeout(current.limit)
    if (current.listen) clearInterval(current.listen)
    for (const track of current.stream.getTracks()) track.stop()
    void current.context.close().catch(() => {})
    if (session.current === current) session.current = null
    setAnalyser(null)
  }, [])

  /** Recording is over and every stretch is back: done, and say so if nothing was heard. */
  const settleIfDone = useCallback((current: Session): void => {
    if (!current.ended || current.discard || current.queue.pending > 0) return
    if (!current.queue.heardAny) setError((now) => now ?? NOTHING_HEARD)
    setState('idle')
  }, [])

  /** Turns one stretch of recording into text, and puts it in its place in the queue. */
  const transcribe = useCallback(
    (current: Session, id: number, chunks: Blob[], local: boolean, pick: SpeechPick | null): void => {
      void (async () => {
        let text = ''
        try {
          const recording = new Blob(chunks, { type: current.mimeType })
          // A model on this computer takes WAV; a hosted one the smaller recording as made.
          const result = local
            ? await window.api.voice.transcribe(await toSpeechWav(recording), 'audio/wav', pick)
            : await window.api.voice.transcribe(new Uint8Array(await recording.arrayBuffer()), current.mimeType, pick)
          if (!result.ok) {
            if (!current.discard) setError(result.error)
          } else text = cleanTranscript(result.text)
        } catch (failure) {
          if (!current.discard) setError((failure as Error).message)
        }
        if (current.discard) return
        current.queue.settle(id, text)
        settleIfDone(current)
      })()
    },
    [settleIfDone]
  )

  /**
   * Records one stretch into `current.recorder`. When it stops, the stretch
   * goes off to be transcribed, unless it was thrown away or had nothing in
   * it. Its place among the stretches is taken now, when it starts: the one
   * before may still be stopping, and its words come first.
   */
  const record = useCallback(
    (current: Session, local: boolean, pick: SpeechPick | null): MediaRecorder => {
      const recorder = new MediaRecorder(current.stream, { ...(current.mimeType ? { mimeType: current.mimeType } : {}), audioBitsPerSecond: 32_000 })
      const id = current.queue.add()
      const chunks: Blob[] = []
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data)
      }
      recorder.onstop = () => {
        if (current.discard) return
        const last = current.ended && current.recorder === recorder
        if (last) release(current)
        // The last stretch after a pause nobody spoke into is left out, once
        // something has been heard; with nothing before it, it is sent, so a
        // quiet voice the level never noticed still gets its try.
        const silent = last && !current.cutter.heard && (current.queue.heardAny || current.queue.pending > 1)
        if (chunks.length === 0 || silent) {
          current.queue.settle(id, '')
          settleIfDone(current)
          return
        }
        transcribe(current, id, chunks, local, pick)
      }
      recorder.start(250)
      return recorder
    },
    [release, settleIfDone, transcribe]
  )

  const finish = useCallback((): void => {
    const current = session.current
    if (!current || current.ended) return
    current.ended = true
    if (current.listen) clearInterval(current.listen)
    current.listen = null
    setState('transcribing')
    if (current.recorder.state !== 'inactive') current.recorder.stop()
  }, [])

  const cancel = useCallback((): void => {
    const current = session.current
    if (!current) return
    current.discard = true
    if (current.recorder.state !== 'inactive') current.recorder.stop()
    release(current)
    setState('idle')
    // The composer puts its message back as it was, if anything was written.
    optionsRef.current.onDiscard?.()
  }, [release])

  const start = useCallback(async (how: { hold?: boolean } = {}): Promise<void> => {
    if (session.current) return
    setError(null)
    setNeedsSetup(false)
    setState('starting')
    const pick = optionsRef.current.pick?.() ?? null
    const local = (pick ? pick.providerId : useApp.getState().settings?.voice?.speechProviderId) === LOCAL_SPEECH_ID
    const live = Boolean(optionsRef.current.live)
    try {
      // Before recording, so nobody talks for a minute only to be told there's no key.
      if (!(await window.api.voice.provider(pick))) {
        setError(optionsRef.current.missing?.(local) ?? 'Dictation needs an OpenAI, Groq or xAI API key. Add one in Settings → Model providers.')
        setNeedsSetup(true)
        setState('idle')
        return
      }
      // A model on this computer starts loading now, while the first words are said.
      void window.api.voice.warm(pick).catch(() => undefined)
      if ((await window.api.voice.microphone()) === 'denied') {
        setError(MIC_DENIED)
        setState('idle')
        return
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      })
      const context = new AudioContext()
      const node = context.createAnalyser()
      node.fftSize = 1024
      node.smoothingTimeConstant = 0.2
      context.createMediaStreamSource(stream).connect(node)

      const current: Session = {
        stream,
        context,
        analyser: node,
        recorder: null as unknown as MediaRecorder,
        mimeType: pickMimeType(),
        limit: setTimeout(() => finish(), MAX_RECORDING_MS),
        listen: null,
        cutter: new PauseCutter(),
        queue: new SegmentQueue((text) => textHandler.current(text)),
        autoEnd: !how.hold,
        ended: false,
        discard: false
      }
      current.recorder = record(current, local, pick)
      current.mimeType = current.recorder.mimeType || current.mimeType || 'audio/webm'

      // Live: at each pause a new recorder takes over before the old one
      // stops, so the stretch just said is a whole file of its own and the
      // next one misses nothing (the cut is in the pause). A long enough
      // silence ends it all, as Done would: nobody has to press anything.
      if (live) {
        const samples = new Float32Array(node.fftSize)
        current.listen = setInterval(() => {
          if (current.ended || current.discard) return
          node.getFloatTimeDomainData(samples)
          const now = performance.now()
          if (current.cutter.push(now, levelFromSamples(samples))) {
            const said = current.recorder
            current.recorder = record(current, local, pick)
            said.stop()
            return
          }
          if (current.autoEnd && current.cutter.quietFor(now) >= (current.cutter.spoke ? AUTO_END_MS : AUTO_END_UNHEARD_MS)) finish()
        }, LISTEN_MS)
      }
      // A microphone unplugged mid-recording ends its track: keep what was
      // said up to then rather than recording silence until the ten-minute cap.
      for (const track of stream.getAudioTracks()) track.addEventListener('ended', () => finish(), { once: true })
      session.current = current
      setAnalyser(node)
      setStartedAt(Date.now())
      setState('recording')
    } catch (failure) {
      const name = (failure as DOMException).name
      setError(
        name === 'NotAllowedError'
          ? MIC_DENIED
          : name === 'NotFoundError'
            ? 'No microphone found.'
            : `Couldn’t start recording: ${(failure as Error).message}`
      )
      setState('idle')
    }
  }, [finish, record])

  // Leaving the view stops the microphone; a recording nobody finished is dropped, words and all.
  useEffect(
    () => () => {
      const current = session.current
      if (!current) return
      current.discard = true
      if (current.recorder.state !== 'inactive') current.recorder.stop()
      release(current)
    },
    [release]
  )

  const dismissError = useCallback((): void => {
    setError(null)
    setNeedsSetup(false)
  }, [])

  return { state, error, needsSetup, startedAt, analyser, start, finish, cancel, dismissError }
}
