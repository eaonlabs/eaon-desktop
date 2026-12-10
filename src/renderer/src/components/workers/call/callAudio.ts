import { CALL_SAMPLE_RATE } from '@shared/voiceCall'
import { levelFromSamples } from '../../composer/voiceLevel'
import workletUrl from './micWorklet.js?worker&url'

/**
 * The sound side of a voice call: the microphone in, as 24 kHz PCM16 frames,
 * and the voice out, played gaplessly as its chunks arrive. One audio
 * context at the call's rate does both, so nothing is resampled by hand, and
 * Chromium's echo cancellation keeps the voice from hearing itself.
 */

export interface CallAudio {
  /** Queues a chunk of the voice's PCM16 for `itemId`. */
  play(itemId: string, pcm: Uint8Array): void
  /** Stops the voice at once (the user cut in). Returns what was playing and how much of it was heard. */
  interrupt(): { itemId: string; playedMs: number } | null
  /** True while the voice is audible. */
  speaking(): boolean
  /** Resolves once everything queued has played. */
  drained(): Promise<void>
  /** 0..1, the microphone and the voice, for the meter and the face. */
  levels(): { mic: number; voice: number }
  setMuted(muted: boolean): void
  close(): void
}

const MIC_DENIED = 'Eaon isn’t allowed to use the microphone. Turn it on in your system’s privacy settings, then call again.'

/** Opens the microphone and the speaker side. `onFrame` gets each 50 ms of microphone audio. */
export async function openCallAudio(onFrame: (pcm: Uint8Array) => void): Promise<CallAudio> {
  if ((await window.api.voice.microphone()) === 'denied') throw new Error(MIC_DENIED)
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 }
    })
  } catch (error) {
    const name = (error as DOMException).name
    throw new Error(name === 'NotAllowedError' ? MIC_DENIED : name === 'NotFoundError' ? 'No microphone found.' : `Couldn’t open the microphone: ${(error as Error).message}`)
  }

  const context = new AudioContext({ sampleRate: CALL_SAMPLE_RATE, latencyHint: 'interactive' })
  if (context.state === 'suspended') await context.resume().catch(() => {})
  const source = context.createMediaStreamSource(stream)
  const micMeter = context.createAnalyser()
  micMeter.fftSize = 512
  source.connect(micMeter)

  let muted = false
  let capture: AudioNode
  try {
    await context.audioWorklet.addModule(workletUrl)
    const node = new AudioWorkletNode(context, 'eaon-mic-capture', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 1 })
    node.port.onmessage = (event: MessageEvent<ArrayBuffer>) => {
      if (!muted) onFrame(new Uint8Array(event.data))
    }
    source.connect(node)
    capture = node
  } catch {
    // Without the worklet (a stricter page policy), the older processor does the same job on the main thread.
    const node = context.createScriptProcessor(2048, 1, 1)
    node.onaudioprocess = (event) => {
      if (muted) return
      const input = event.inputBuffer.getChannelData(0)
      const frame = new Int16Array(input.length)
      for (let i = 0; i < input.length; i++) {
        const s = Math.max(-1, Math.min(1, input[i]))
        frame[i] = s < 0 ? s * 0x8000 : s * 0x7fff
      }
      onFrame(new Uint8Array(frame.buffer))
    }
    const silent = context.createGain()
    silent.gain.value = 0
    source.connect(node)
    node.connect(silent).connect(context.destination)
    capture = node
  }

  // The voice: every chunk is scheduled right after the one before it.
  const out = context.createGain()
  const voiceMeter = context.createAnalyser()
  voiceMeter.fftSize = 512
  out.connect(voiceMeter)
  out.connect(context.destination)
  let cursor = 0
  const live = new Set<AudioBufferSourceNode>()
  /** When each item started playing, in context time, and how much of it is queued. */
  const items = new Map<string, { start: number; end: number }>()
  let lastItem: string | null = null
  let drainWaiters: (() => void)[] = []

  const settle = (): void => {
    if (live.size > 0) return
    const waiting = drainWaiters
    drainWaiters = []
    for (const resolve of waiting) resolve()
  }

  const micSamples = new Float32Array(micMeter.fftSize)
  const voiceSamples = new Float32Array(voiceMeter.fftSize)

  return {
    play(itemId, pcm) {
      const count = Math.floor(pcm.byteLength / 2)
      if (count === 0) return
      const view = new DataView(pcm.buffer, pcm.byteOffset, count * 2)
      const buffer = context.createBuffer(1, count, CALL_SAMPLE_RATE)
      const channel = buffer.getChannelData(0)
      for (let i = 0; i < count; i++) channel[i] = view.getInt16(i * 2, true) / 0x8000
      const node = context.createBufferSource()
      node.buffer = buffer
      node.connect(out)
      // A small lead on the first chunk, so the next one arrives before this ends.
      const now = context.currentTime
      if (cursor < now + 0.02) cursor = now + 0.06
      node.start(cursor)
      const item = items.get(itemId)
      if (!item) items.set(itemId, { start: cursor, end: cursor + buffer.duration })
      else item.end = cursor + buffer.duration
      lastItem = itemId
      cursor += buffer.duration
      live.add(node)
      node.onended = () => {
        live.delete(node)
        settle()
      }
    },
    interrupt() {
      const now = context.currentTime
      const item = lastItem ? items.get(lastItem) : undefined
      const heard = item && lastItem ? { itemId: lastItem, playedMs: Math.max(0, Math.min(item.end, now) - item.start) * 1000 } : null
      const wasPlaying = live.size > 0
      for (const node of live) {
        node.onended = null
        try {
          node.stop()
        } catch {
          /* not started yet */
        }
      }
      live.clear()
      cursor = now
      settle()
      return wasPlaying ? heard : null
    },
    speaking() {
      return live.size > 0 && cursor > context.currentTime
    },
    drained() {
      return live.size === 0 ? Promise.resolve() : new Promise((resolve) => drainWaiters.push(resolve))
    },
    levels() {
      micMeter.getFloatTimeDomainData(micSamples)
      voiceMeter.getFloatTimeDomainData(voiceSamples)
      return { mic: muted ? 0 : levelFromSamples(micSamples), voice: levelFromSamples(voiceSamples) }
    },
    setMuted(next) {
      muted = next
      for (const track of stream.getAudioTracks()) track.enabled = !next
    },
    close() {
      for (const node of live) {
        try {
          node.stop()
        } catch {
          /* already stopped */
        }
      }
      live.clear()
      settle()
      try {
        capture.disconnect()
        source.disconnect()
      } catch {
        /* already disconnected */
      }
      for (const track of stream.getTracks()) track.stop()
      void context.close().catch(() => {})
    }
  }
}
