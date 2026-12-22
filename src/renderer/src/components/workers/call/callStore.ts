import { create } from 'zustand'
import { callSettings, type CallEvent, type CallProviderId, type ChatCallStart, type ChatCallState, type VoiceCallLine } from '@shared/voiceCall'
import { useApp } from '../../../state/store'
import { askChat, replyText } from '../../../lib/askChat'
import { openCallAudio, type CallAudio } from './callAudio'

/**
 * The voice chat in progress, if any: one at a time, kept outside any
 * component so it carries on while the user moves around the app. The pill
 * (VoiceCallDock) reads this for a worker, and the chat's card (call/
 * ChatCall.tsx) for a chat; the composer, the side panel and a chat's header
 * start calls and change voices through it.
 *
 * On a call from a chat, what the voice hands over is sent into the chat
 * here (lib/askChat.ts), and its reply goes back to main for the voice to
 * pass on; main is also kept told whether the chat is replying, for the
 * voice's check_work.
 */

export type CallPhase = 'idle' | 'starting' | 'live' | 'ending'
export type CallPanel = 'chat' | 'settings' | null

export interface CallTask {
  task: string
  status: 'started' | 'done' | 'failed'
}

/** Who a call is with: a worker, or a chat's agent (through messages in the chat). */
export type CallTarget = { workerId: string; chatId?: undefined } | { chatId: string; workerId?: undefined }

interface CallStore {
  phase: CallPhase
  callId: string | null
  workerId: string | null
  /** On a call from a chat: which chat. */
  chatId: string | null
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
  startError: { workerId: string | null; chatId: string | null; message: string; needsKey: boolean } | null
  start: (workerId: string) => Promise<void>
  /** From a chat: a call with its agent, through messages in the chat. */
  startChat: (chatId: string) => Promise<void>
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
/** On a call from a chat: stops keeping main told what the chat is doing. */
let unwatchChat: (() => void) | null = null
/** On a call from a chat: what the voice handed over, sent into the chat one after another. */
let chatQueue: Promise<unknown> = Promise.resolve()
let errorTimer: ReturnType<typeof setTimeout> | null = null

/** The audio engine of the live call, for the meter and the face. */
export function callAudio(): CallAudio | null {
  return audio
}

function release(): void {
  unsubscribe?.()
  unsubscribe = null
  unwatchChat?.()
  unwatchChat = null
  audio?.close()
  audio = null
}

const clip = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text)

/** What main needs to start a call from a chat: its title, its project, and the latest of it for the voice. */
function chatStart(chatId: string): ChatCallStart | null {
  const app = useApp.getState()
  const chat = app.chats.find((c) => c.id === chatId)
  if (!chat) return null
  const project = chat.projectId ? (app.projects.find((p) => p.id === chat.projectId)?.name ?? null) : null
  const recent = chat.messages
    .slice(-12)
    .map((m) => {
      const text = replyText(m)
      return text ? `${m.role === 'user' ? 'User' : 'Agent'}: ${clip(text, 600)}` : ''
    })
    .filter(Boolean)
    .join('\n')
  return { chatId, title: chat.title, project, recent: recent.length > 5000 ? recent.slice(-5000) : recent }
}

/**
 * Keeps main told whether the chat is replying and what it last said, for
 * the voice's check_work, and hangs up if the chat is deleted. The reply
 * being written isn't sent token by token: only replies that are done.
 */
function watchChat(callId: string, chatId: string): () => void {
  let sent = ''
  let lastId: string | null = null
  let last = ''
  const push = (): void => {
    const s = useApp.getState()
    const chat = s.chats.find((c) => c.id === chatId)
    if (!chat) {
      void useCall.getState().end()
      return
    }
    const running = s.runs[chatId] ?? null
    const done = chat.messages.findLast((m) => m.role === 'assistant' && m.id !== running)
    if ((done?.id ?? null) !== lastId) {
      lastId = done?.id ?? null
      last = clip(replyText(done), 1500)
    }
    const state: ChatCallState = { working: Boolean(running), last }
    const key = `${state.working}:${lastId}`
    if (key === sent) return
    sent = key
    window.api.call.chatState(callId, state)
  }
  push()
  return useApp.subscribe(push)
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
      case 'chat-send': {
        // The voice handed something over: into the chat it goes (after the reply it's writing, if any), and its reply back to the voice.
        // One at a time, in the order the voice sent them: two at once would find the chat busy with the other.
        const { chatId } = state
        if (!chatId) return
        const asked = chatQueue.then(() => askChat(chatId, event.text, { wait: true }))
        chatQueue = asked.catch(() => undefined)
        void asked
          .catch((error: unknown) => ({ ok: false as const, error: error instanceof Error ? error.message : String(error) }))
          .then((answer) => window.api.call.chatReplied(event.callId, event.taskId, answer.ok ? { ok: true, text: answer.text } : { ok: false, text: answer.error }))
        return
      }
      case 'chat-stop':
        if (state.chatId) useApp.getState().stop(state.chatId)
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
              state.workerId || state.chatId
                ? { workerId: state.workerId, chatId: state.chatId, message: event.message, needsKey: /key/i.test(event.message) }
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

  /** Rings a worker or a chat: the microphone first, then the voice. */
  const begin = async (target: CallTarget): Promise<void> => {
    const workerId = target.workerId ?? null
    const chatId = target.chatId ?? null
    const same = (): boolean => get().workerId === workerId && get().chatId === chatId
    if (get().phase !== 'idle') {
      if (same()) return
      await get().end()
    }
    const failed = (message: string, needsKey: boolean): void => {
      release()
      set({ phase: 'idle', startError: { workerId, chatId, message, needsKey } })
    }
    const chat = chatId ? chatStart(chatId) : null
    if (chatId && !chat) {
      failed('That chat is gone.', false)
      return
    }
    set({
      phase: 'starting',
      workerId,
      chatId,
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
    const result = chat ? await window.api.call.startChat(chat) : await window.api.call.start(workerId!)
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
    set({ phase: 'live', callId, providerId: result.providerId, voice: result.voice })
    if (chatId) unwatchChat = watchChat(callId, chatId)
    for (const pcm of pending.splice(0)) window.api.call.audio(callId, pcm)
  }

  return {
    phase: 'idle',
    callId: null,
    workerId: null,
    chatId: null,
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
    startChat: (chatId) => begin({ chatId }),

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
