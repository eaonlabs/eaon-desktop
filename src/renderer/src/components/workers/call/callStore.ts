import { create } from 'zustand'
import { callSettings, type CallEvent, type CallProviderId, type VoiceCallLine } from '@shared/voiceCall'
import { useApp } from '../../../state/store'
import { openCallAudio, type CallAudio } from './callAudio'

/**
 * The voice chat in progress, if any: one at a time, kept outside any
 * component so it carries on while the user moves around the app. The pill
 * (VoiceCallDock) reads this; the composer and the side panel start calls
 * and change voices through it.
 */

export type CallPhase = 'idle' | 'starting' | 'live' | 'ending'
export type CallPanel = 'chat' | 'settings' | null

export interface CallTask {
  task: string
  status: 'started' | 'done' | 'failed'
}

interface CallStore {
  phase: CallPhase
  callId: string | null
  workerId: string | null
  providerId: CallProviderId | null
  voice: string | null
  /** When the voice connected; 0 until then. */
  connectedAt: number
  muted: boolean
  /** Waiting on the voice: the user stopped talking, or a reply is coming. */
  thinking: boolean
  lines: VoiceCallLine[]
  tasks: CallTask[]
  panel: CallPanel
  error: string | null
  /** A failed start, for the composer to show; the pill isn't up then. */
  startError: { workerId: string; message: string; needsKey: boolean } | null
  start: (workerId: string) => Promise<void>
  end: () => Promise<void>
  toggleMute: () => void
  setPanel: (panel: CallPanel) => void
  setVoice: (voice: string) => void
  setSpeed: (speed: number) => void
  setLanguage: (language: string) => void
  dismissError: () => void
  dismissStartError: () => void
}

let audio: CallAudio | null = null
let unsubscribe: (() => void) | null = null
let errorTimer: ReturnType<typeof setTimeout> | null = null

/** The audio engine of the live call, for the meter and the face. */
export function callAudio(): CallAudio | null {
  return audio
}

function release(): void {
  unsubscribe?.()
  unsubscribe = null
  audio?.close()
  audio = null
}

/** Saves a call setting, keeping the others. */
function saveCallSettings(patch: Partial<ReturnType<typeof callSettings>>): void {
  const app = useApp.getState()
  const current = callSettings(app.settings?.voice?.call)
  void app.patchSettings({ voice: { ...(app.settings?.voice ?? { speechProviderId: null, speechModelId: null }), call: { ...current, ...patch } } })
}

export const useCall = create<CallStore>((set, get) => {
  const handle = (event: CallEvent): void => {
    const state = get()
    if (event.callId !== state.callId) return
    switch (event.kind) {
      case 'connected':
        set({ connectedAt: Date.now() })
        return
      case 'audio':
        audio?.play(event.itemId, event.pcm)
        if (state.thinking) set({ thinking: false })
        return
      case 'line': {
        const lines = state.lines.filter((l) => !(l.id === event.line.id && l.role === event.line.role))
        lines.push(event.line)
        lines.sort((a, b) => a.at - b.at)
        set({ lines })
        return
      }
      case 'user-speaking': {
        // The user cut in: stop the voice where it is, and tell the server how much was heard.
        const heard = audio?.interrupt()
        if (heard && state.callId) void window.api.call.truncate(state.callId, heard.itemId, heard.playedMs)
        set({ thinking: false })
        return
      }
      case 'user-stopped':
        set({ thinking: true })
        return
      case 'responding':
        if (!event.active) set({ thinking: false })
        return
      case 'task': {
        const tasks = state.tasks.filter((t) => t.task !== event.task)
        tasks.push({ task: event.task, status: event.status })
        set({ tasks })
        return
      }
      case 'voice':
        set({ voice: event.voice })
        return
      case 'hangup':
        // The voice said goodbye; let it finish saying so.
        void (audio?.drained() ?? Promise.resolve()).then(() => {
          if (get().callId === event.callId) void get().end()
        })
        return
      case 'error':
        if (event.fatal) {
          release()
          set({ phase: 'idle', callId: null, error: null, startError: state.workerId ? { workerId: state.workerId, message: event.message, needsKey: /key/i.test(event.message) } : null })
          return
        }
        if (errorTimer) clearTimeout(errorTimer)
        errorTimer = setTimeout(() => set({ error: null }), 6000)
        set({ error: event.message })
        return
      case 'ended':
        if (get().phase !== 'idle') {
          release()
          set({ phase: 'idle', callId: null, thinking: false })
        }
        return
    }
  }

  return {
    phase: 'idle',
    callId: null,
    workerId: null,
    providerId: null,
    voice: null,
    connectedAt: 0,
    muted: false,
    thinking: false,
    lines: [],
    tasks: [],
    panel: null,
    error: null,
    startError: null,

    start: async (workerId) => {
      if (get().phase !== 'idle') {
        if (get().workerId === workerId) return
        await get().end()
      }
      set({ phase: 'starting', workerId, callId: null, lines: [], tasks: [], error: null, startError: null, connectedAt: 0, muted: false, thinking: false, panel: null })
      const pending: Uint8Array[] = []
      let callId: string | null = null
      try {
        // The microphone first: no point ringing a voice the user can't talk to.
        audio = await openCallAudio((pcm) => {
          if (callId) window.api.call.audio(callId, pcm)
          else if (pending.length < 40) pending.push(pcm)
        })
      } catch (error) {
        release()
        set({ phase: 'idle', startError: { workerId, message: (error as Error).message, needsKey: false } })
        return
      }
      unsubscribe = window.api.call.onEvent(handle)
      const result = await window.api.call.start(workerId)
      if (!result.ok) {
        release()
        set({ phase: 'idle', startError: { workerId, message: result.error, needsKey: result.reason === 'no-key' } })
        return
      }
      if (get().phase !== 'starting' || get().workerId !== workerId) {
        // Hung up while it was connecting.
        void window.api.call.end(result.callId)
        return
      }
      callId = result.callId
      set({ phase: 'live', callId, providerId: result.providerId, voice: result.voice })
      for (const pcm of pending.splice(0)) window.api.call.audio(callId, pcm)
    },

    end: async () => {
      const { callId, phase } = get()
      if (phase === 'idle') return
      set({ phase: 'ending' })
      release()
      if (callId) await window.api.call.end(callId).catch(() => null)
      set({ phase: 'idle', callId: null, panel: null, thinking: false, error: null })
    },

    toggleMute: () => {
      const { callId, muted } = get()
      audio?.setMuted(!muted)
      if (callId) void window.api.call.mute(callId, !muted)
      set({ muted: !muted })
    },

    setPanel: (panel) => set({ panel: get().panel === panel ? null : panel }),

    setVoice: (voice) => {
      const { callId, workerId, providerId } = get()
      if (!workerId || !providerId) return
      const current = callSettings(useApp.getState().settings?.voice?.call)
      saveCallSettings({ voices: { ...current.voices, [`${providerId}:${workerId}`]: voice } })
      set({ voice })
      if (callId) void window.api.call.update(callId, { voice })
    },

    setSpeed: (speed) => {
      saveCallSettings({ speed })
      const { callId } = get()
      if (callId) void window.api.call.update(callId, { speed })
    },

    setLanguage: (language) => {
      saveCallSettings({ language })
      const { callId } = get()
      if (callId) void window.api.call.update(callId, { language })
    },

    dismissError: () => set({ error: null }),
    dismissStartError: () => set({ startError: null })
  }
})

/** Picks a worker's voice outside a call (the side panel), for the provider calls use. */
export function saveWorkerVoice(providerId: CallProviderId, workerId: string, voice: string): void {
  const current = callSettings(useApp.getState().settings?.voice?.call)
  saveCallSettings({ voices: { ...current.voices, [`${providerId}:${workerId}`]: voice } })
  const call = useCall.getState()
  if (call.workerId === workerId && call.providerId === providerId && call.phase !== 'idle') call.setVoice(voice)
}

/** Dark ink on a light colour, white on the rest: for the call button in a worker's own colour. */
export function inkOn(color: string): string {
  const match = /^#?([0-9a-f]{6})$/i.exec(color.trim())
  if (!match) return '#ffffff'
  const n = parseInt(match[1], 16)
  const channel = (v: number): number => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  const luminance = 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255)
  return luminance > 0.3 ? '#141414' : '#ffffff'
}
