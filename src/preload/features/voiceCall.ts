import { ipcRenderer } from 'electron'
import type { CallEvent, CallProviderId, CallStartResult, CallStatus, CallVoice, ChatCallStart, ChatCallState } from '@shared/voiceCall'

/**
 * Renderer bridge for voice calls with a worker or from a chat. Exposed as `window.api.call`.
 * The provider key stays in main: the window sends microphone audio and gets
 * the voice's audio and transcript back as events.
 */
export const voiceCallApi = {
  /** Which providers have a key linked, and which one a call would use. */
  status: (): Promise<CallStatus> => ipcRenderer.invoke('call:status'),
  start: (workerId: string): Promise<CallStartResult> => ipcRenderer.invoke('call:start', workerId),
  /** From a chat: a call with the chat's agent, through messages in the chat. */
  startChat: (start: ChatCallStart): Promise<CallStartResult> => ipcRenderer.invoke('call:start-chat', start),
  /** On a call from a chat: what the chat is doing now, for the voice's check_work. Fire and forget. */
  chatState: (callId: string, state: ChatCallState): void => ipcRenderer.send('call:chat-state', callId, state),
  /** On a call from a chat: the agent's reply to what the voice sent (a `chat-send` event), or why there is none. */
  chatReplied: (callId: string, taskId: string, outcome: { ok: boolean; text: string }): Promise<void> =>
    ipcRenderer.invoke('call:chat-replied', callId, taskId, outcome),
  /** PCM16 mono at 24 kHz. Fire and forget: it runs many times a second. */
  audio: (callId: string, pcm: Uint8Array): void => ipcRenderer.send('call:audio', callId, pcm),
  mute: (callId: string, muted: boolean): Promise<void> => ipcRenderer.invoke('call:mute', callId, muted),
  update: (callId: string, patch: { speed?: number; language?: string; voice?: string }): Promise<void> => ipcRenderer.invoke('call:update', callId, patch),
  /** The user talked over the voice after hearing `playedMs` of this item. */
  truncate: (callId: string, itemId: string, playedMs: number): Promise<void> => ipcRenderer.invoke('call:truncate', callId, itemId, playedMs),
  /** Hangs up; resolves with the id of the record kept in the thread. */
  end: (callId: string): Promise<string | null> => ipcRenderer.invoke('call:end', callId),
  voices: (providerId: CallProviderId): Promise<CallVoice[]> => ipcRenderer.invoke('call:voices', providerId),
  preview: (
    providerId: CallProviderId,
    voiceId: string,
    name: string,
    speed: number
  ): Promise<{ ok: true; audio: Uint8Array; mimeType: string } | { ok: false; error: string }> => ipcRenderer.invoke('call:preview', providerId, voiceId, name, speed),
  /** Thumbs on a call's record in the thread. */
  rate: (workerId: string, messageId: string, rating: 'up' | 'down' | null): Promise<void> => ipcRenderer.invoke('call:rate', workerId, messageId, rating),
  onEvent: (handler: (event: CallEvent) => void): (() => void) => {
    const listener = (_e: unknown, event: CallEvent): void => handler(event)
    ipcRenderer.on('call:event', listener)
    return () => ipcRenderer.removeListener('call:event', listener)
  }
}
