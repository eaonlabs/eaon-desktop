import { useEffect, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { builtInVoices, type CallProviderId, type CallStatus, type CallVoice } from '@shared/voiceCall'
import { useApp } from '../../../state/store'

/**
 * The voices a provider offers (xAI's live list once a key is linked) and
 * which provider calls would use, for the pickers. Cached for the session:
 * the list hardly changes, and every picker on screen shares it.
 */

const voiceCache = new Map<CallProviderId, CallVoice[]>()
const loading = new Map<CallProviderId, Promise<CallVoice[]>>()

export function useCallVoices(providerId: CallProviderId | null): CallVoice[] {
  const [voices, setVoices] = useState<CallVoice[]>(() => (providerId ? (voiceCache.get(providerId) ?? builtInVoices(providerId)) : []))
  useEffect(() => {
    if (!providerId) {
      setVoices([])
      return
    }
    setVoices(voiceCache.get(providerId) ?? builtInVoices(providerId))
    let live = true
    const request =
      loading.get(providerId) ??
      window.api.call.voices(providerId).then((list) => {
        if (list.length > 0) voiceCache.set(providerId, list)
        return list
      })
    loading.set(providerId, request)
    void request
      .then((list) => {
        if (live && list.length > 0) setVoices(list)
      })
      .catch(() => {})
      .finally(() => loading.delete(providerId))
    return () => {
      live = false
    }
  }, [providerId])
  return voices
}

/** Which providers have a key, refreshed whenever a key is added or removed. */
export function useCallStatus(): CallStatus | null {
  const { providers, settings } = useApp(useShallow((s) => ({ providers: s.providers, settings: s.settings })))
  const [status, setStatus] = useState<CallStatus | null>(null)
  const keyed = providers
    .filter((p) => (p.id === 'xai' || p.id === 'openai') && p.hasKey)
    .map((p) => p.id)
    .join(',')
  const chosen = settings?.voice?.call?.providerId ?? null
  useEffect(() => {
    let live = true
    void window.api.call
      .status()
      .then((next) => {
        if (live) setStatus(next)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [keyed, chosen])
  return status
}

/** One preview at a time; playing another stops the first. */
let previewAudio: HTMLAudioElement | null = null
let previewUrl: string | null = null

export function stopVoicePreview(): void {
  previewAudio?.pause()
  previewAudio = null
  if (previewUrl) URL.revokeObjectURL(previewUrl)
  previewUrl = null
}

export async function playVoicePreview(providerId: CallProviderId, voice: CallVoice, speed: number, onEnd: () => void): Promise<string | null> {
  stopVoicePreview()
  const result = await window.api.call.preview(providerId, voice.id, voice.name, speed)
  if (!result.ok) {
    onEnd()
    return result.error
  }
  const copy = new Uint8Array(result.audio.byteLength)
  copy.set(result.audio)
  previewUrl = URL.createObjectURL(new Blob([copy], { type: result.mimeType }))
  const element = new Audio(previewUrl)
  previewAudio = element
  element.onended = () => {
    if (previewAudio === element) stopVoicePreview()
    onEnd()
  }
  element.onerror = () => onEnd()
  await element.play().catch(() => onEnd())
  return null
}
