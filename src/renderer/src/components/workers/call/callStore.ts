import { create } from 'zustand'
import { callSettings, type CallCrewTerminal, type CallEvent, type CallProviderId, type VoiceCallLine } from '@shared/voiceCall'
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

/** Who a call is with: a worker, or (from the ADE) every terminal in a project. */
export type CallTarget = { workerId: string; cwd?: undefined; paneId?: undefined } | { cwd: string; paneId: string | null; workerId?: undefined }

interface CallStore {
  phase: CallPhase
  callId: string | null
  workerId: string | null
  /** On a call from the ADE: the project whose terminals are on it. */
  cwd: string | null
  /** On a call from the ADE: the terminal the user was in when they rang, if any. */
  paneId: string | null
  /** On a call from the ADE: every terminal in the project and what it's doing. */
  crew: CallCrewTerminal[]
  /** On a call from the ADE: the terminal the user is talking to, by id. */
  focus: string | null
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
  /** A failed start (or a call that dropped), for where it was started from to show; the pill isn't up then. */
  startError: { workerId: string | null; cwd: string | null; message: string; needsKey: boolean } | null
  start: (workerId: string) => Promise<void>
  /** From the ADE: a call with every terminal in the project `cwd`, starting with the one the user is in. */
  startAde: (cwd: string, paneId: string | null) => Promise<void>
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
      case 'crew':
        set({ crew: event.terminals, focus: event.focus })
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
          set({
            phase: 'idle',
            callId: null,
            error: null,
            startError:
              state.workerId || state.cwd
                ? { workerId: state.workerId, cwd: state.cwd, message: event.message, needsKey: /key/i.test(event.message) }
                : null
          })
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

  /** Rings a worker or the ADE's terminals: the microphone first, then the voice. */
  const begin = async (target: CallTarget): Promise<void> => {
    const workerId = target.workerId ?? null
    const cwd = target.cwd ?? null
    const paneId = target.paneId ?? null
    const same = (): boolean => get().workerId === workerId && get().cwd === cwd
    if (get().phase !== 'idle') {
      if (same()) return
      await get().end()
    }
    const failed = (message: string, needsKey: boolean): void => {
      release()
      set({ phase: 'idle', startError: { workerId, cwd, message, needsKey } })
    }
    set({
      phase: 'starting',
      workerId,
      cwd,
      paneId,
      crew: [],
      focus: paneId,
      callId: null,
      lines: [],
      tasks: [],
      error: null,
      startError: null,
      connectedAt: 0,
      muted: false,
      thinking: false,
      panel: null
    })
    const pending: Uint8Array[] = []
    let callId: string | null = null
    try {
      // The microphone first: no point ringing a voice the user can't talk to.
      audio = await openCallAudio((pcm) => {
        if (callId) window.api.call.audio(callId, pcm)
        else if (pending.length < 40) pending.push(pcm)
      })
    } catch (error) {
      failed((error as Error).message, false)
      return
    }
    unsubscribe = window.api.call.onEvent(handle)
    const result = cwd ? await window.api.call.startAde(cwd, paneId) : await window.api.call.start(workerId!)
    if (!result.ok) {
      failed(result.error, result.reason === 'no-key')
      return
    }
    if (get().phase !== 'starting' || !same()) {
      // Hung up while it was connecting.
      void window.api.call.end(result.callId)
      return
    }
    callId = result.callId
    set({ phase: 'live', callId, providerId: result.providerId, voice: result.voice, ...(result.crew ? { crew: result.crew.terminals, focus: result.crew.focus } : {}) })
    for (const pcm of pending.splice(0)) window.api.call.audio(callId, pcm)
  }

  return {
    phase: 'idle',
    callId: null,
    workerId: null,
    cwd: null,
    paneId: null,
    crew: [],
    focus: null,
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

    start: (workerId) => begin({ workerId }),
    startAde: (cwd, paneId) => begin({ cwd, paneId }),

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
