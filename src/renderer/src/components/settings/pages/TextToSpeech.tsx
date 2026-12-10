import { useEffect, useState } from 'react'
import { Check, Loader2, Play, Speaker, Square, TriangleAlert } from '../../icons'
import { useShallow } from 'zustand/react/shallow'
import { useApp } from '../../../state/store'
import { BrandIcon } from '../../../icons/brand'
import { Select } from '../../ui'
import { AUTO_TTS_PROVIDERS, SYSTEM_TTS_ID, TTS_PROVIDERS, ttsProvider, ttsSettings, type TtsSettings } from '@shared/tts'
import { playSpeech, stopSpeech, systemVoices } from '../../../lib/speak'
import type { Provider } from '@shared/types'
import { canTranscribe } from '@shared/speech'

const AUTO = '__auto'
const OTHER = '__other'
const DEFAULT_VOICE = '__default'
const SAMPLE = 'Hi! This is how I’ll sound when I read your replies aloud.'

/** The mark for Text to speech in the providers list, beside Speech to text's mic. */
export function TtsMark({ size }: { size: number }): JSX.Element {
  return (
    <span className="icon-tile speech-mark" style={{ width: size, height: size, borderRadius: Math.round(size * 0.235) }} aria-hidden="true">
      <Speaker size={Math.round(size * 0.5)} strokeWidth={1.9} />
    </span>
  )
}

/**
 * Settings → Model providers → Text to speech: what reads replies aloud (Read
 * aloud in Chat, a worker's answer to a voice note, a chat app's voice-note
 * reply). Grok and OpenAI with their models and voices, any provider that
 * serves OpenAI's /audio/speech with a model and voice typed in, or this
 * computer's own voice, which needs no key. Play a sample hears the choice
 * before it is relied on, and says why when it can't speak.
 */
export function TextToSpeechDetail({ onOpenProvider }: { onOpenProvider: (id: string) => void }): JSX.Element {
  const { settings, patchSettings, providers } = useApp(useShallow((s) => ({ settings: s.settings, patchSettings: s.patchSettings, providers: s.providers })))
  const tts = ttsSettings(settings?.voice?.tts)
  const [speaker, setSpeaker] = useState<string | null>(null)
  const [sample, setSample] = useState<{ state: 'playing' } | { state: 'done'; via: string | null; error?: string } | null>(null)
  const [localVoices, setLocalVoices] = useState<SpeechSynthesisVoice[]>([])

  useEffect(() => {
    void window.api.voice.speaker().then(setSpeaker, () => setSpeaker(null))
  }, [tts.providerId, tts.modelId, tts.voice, providers])
  useEffect(() => {
    void systemVoices().then(setLocalVoices)
  }, [])
  useEffect(() => () => stopSpeech(), [])

  // Known speech providers that exist here, then every custom or local one with a base URL.
  const known = TTS_PROVIDERS.map((t) => providers.find((p) => p.id === t.providerId)).filter((p): p is Provider => Boolean(p))
  // A chat-only runtime (Ollama, LM Studio…) can't speak any more than it can transcribe.
  const own = providers.filter((p) => (!p.builtIn || p.local) && !ttsProvider(p.id) && p.baseUrl && canTranscribe(p))
  const chosen = tts.providerId && tts.providerId !== SYSTEM_TTS_ID ? (providers.find((p) => p.id === tts.providerId) ?? null) : null
  const spec = ttsProvider(tts.providerId)
  const isSystem = tts.providerId === SYSTEM_TTS_ID
  const needsKey = chosen && !chosen.local && chosen.auth !== 'none' && !chosen.hasKey

  const save = (next: TtsSettings): void => {
    if (!settings) return
    setSample(null)
    void patchSettings({ voice: { tts: next } })
  }
  const pickProvider = (id: string): void => {
    if (id === AUTO) return save({ providerId: null, modelId: null, voice: null })
    if (id === SYSTEM_TTS_ID) return save({ providerId: SYSTEM_TTS_ID, modelId: null, voice: null })
    const first = ttsProvider(id)
    save({ providerId: id, modelId: first?.models[0]?.id ?? null, voice: first?.defaultVoice ?? null })
  }

  const playSample = async (): Promise<void> => {
    if (sample?.state === 'playing') {
      stopSpeech()
      setSample(null)
      return
    }
    setSample({ state: 'playing' })
    const result = await playSpeech(SAMPLE, { interrupt: true, choice: tts })
    setSample({ state: 'done', via: result.via, error: result.error })
  }

  // This computer's voices: the ones in the app's language first, by name.
  const lang = (navigator.language || 'en').slice(0, 2)
  const systemOptions = [...localVoices]
    .sort((a, b) => Number(b.lang.startsWith(lang)) - Number(a.lang.startsWith(lang)) || a.name.localeCompare(b.name))
    .map((v) => ({ value: v.name, label: `${v.name} · ${v.lang}` }))

  return (
    <>
      <div className="provider-detail__header">
        <TtsMark size={32} />
        <div className="provider-detail__heading">
          <span className="provider-detail__name">Text to speech</span>
          <span className="provider-detail__tagline">The voice that reads replies aloud in Chat and Workers</span>
        </div>
      </div>

      <div className="provider-detail__section">
        <div className="provider-detail__section-title">Provider</div>
        <div className="provider-detail__section-desc">
          This computer’s voice is free and works offline. A hosted provider sounds more natural and uses its API key. Grok has its own speech API; any other that serves OpenAI’s{' '}
          <code>/audio/speech</code> works too.
        </div>
        <Select
          value={tts.providerId ?? AUTO}
          width={320}
          onChange={pickProvider}
          options={[
            { value: AUTO, label: `Automatic — ${AUTO_TTS_PROVIDERS.map((id) => providers.find((p) => p.id === id)?.name ?? id).join(', then ')}, then this computer` },
            { value: SYSTEM_TTS_ID, label: 'This computer’s voice', icon: <TtsMark size={16} /> },
            ...[...known, ...own].map((p) => ({ value: p.id, label: p.name, icon: <BrandIcon id={p.id} name={p.name} size={16} /> }))
          ]}
        />
      </div>

      {tts.providerId && !isSystem && (spec ? spec.models.length > 0 : true) && (
        <ModelField key={tts.providerId} models={spec?.models ?? []} value={tts.modelId} onChange={(modelId) => save({ ...tts, modelId })} />
      )}

      {tts.providerId && (
        <div className="provider-detail__section">
          <div className="provider-detail__section-title">Voice</div>
          {isSystem ? (
            <Select
              value={tts.voice ?? DEFAULT_VOICE}
              width={320}
              onChange={(value) => save({ ...tts, voice: value === DEFAULT_VOICE ? null : value })}
              options={[{ value: DEFAULT_VOICE, label: 'The system’s default voice' }, ...systemOptions]}
            />
          ) : spec ? (
            <Select
              value={tts.voice ?? spec.defaultVoice}
              width={320}
              onChange={(voice) => save({ ...tts, voice })}
              options={spec.voices.map((v) => ({ value: v.id, label: v.id === spec.defaultVoice ? `${v.label} (default)` : v.label }))}
            />
          ) : (
            <TypedField key={`${tts.providerId}-voice`} value={tts.voice} placeholder="Voice id, e.g. af_heart" onSave={(voice) => save({ ...tts, voice })} />
          )}
        </div>
      )}

      <div className="provider-detail__section">
        <button type="button" className="btn btn--sm tts-sample" onClick={() => void playSample()}>
          {sample?.state === 'playing' ? <Square size={12} strokeWidth={2.4} /> : <Play size={13} strokeWidth={2.2} />}
          {sample?.state === 'playing' ? 'Stop' : 'Play a sample'}
          {sample?.state === 'playing' && <Loader2 size={13} strokeWidth={2.2} className="spinner" />}
        </button>
      </div>

      <div className="speech-status">
        {needsKey ? (
          <div className="provider-status" data-tone="error">
            <TriangleAlert size={14} strokeWidth={2} />
            <span>
              {chosen.name} has no API key yet, so this computer’s voice reads instead.{' '}
              <button className="provider-link" onClick={() => onOpenProvider(chosen.id)}>
                Add one
              </button>
            </span>
          </div>
        ) : sample?.state === 'done' && sample.error ? (
          <div className="provider-status" data-tone="error">
            <TriangleAlert size={14} strokeWidth={2} />
            <span>
              {sample.error}
              {sample.via ? ' This computer’s voice read the sample instead.' : ''}
            </span>
          </div>
        ) : sample?.state === 'done' && sample.via ? (
          <div className="provider-status" data-tone="ok">
            <Check size={14} strokeWidth={2.2} />
            <span>Played with {sample.via}.</span>
          </div>
        ) : speaker ? (
          <div className="provider-status" data-tone="ok">
            <Check size={14} strokeWidth={2.2} />
            <span>Replies are read with {speaker}.</span>
          </div>
        ) : null}
      </div>
    </>
  )
}

/** A known provider's models to pick from, or one typed in (a custom provider, or "Another model…"). */
function ModelField({ models, value, onChange }: { models: { id: string; label: string }[]; value: string | null; onChange: (modelId: string | null) => void }): JSX.Element {
  const custom = Boolean(value) && !models.some((m) => m.id === value)
  const [other, setOther] = useState(custom || models.length === 0)
  return (
    <div className="provider-detail__section">
      <div className="provider-detail__section-title">Model</div>
      {models.length > 0 && (
        <Select
          value={other ? OTHER : (value ?? models[0].id)}
          width={320}
          onChange={(next) => {
            if (next === OTHER) return setOther(true)
            setOther(false)
            onChange(next)
          }}
          options={[...models.map((m) => ({ value: m.id, label: m.label })), { value: OTHER, label: 'Another model…' }]}
        />
      )}
      {other && <TypedField value={custom ? value : null} placeholder={models.length > 0 ? 'Model id, e.g. tts-1' : 'Model id, e.g. kokoro'} onSave={onChange} />}
    </div>
  )
}

function TypedField({ value, placeholder, onSave }: { value: string | null; placeholder: string; onSave: (value: string | null) => void }): JSX.Element {
  const [typing, setTyping] = useState(value ?? '')
  const commit = (): void => {
    const next = typing.trim() || null
    if (next !== value) onSave(next)
  }
  return (
    <input
      className="input speech-model-input"
      value={typing}
      spellCheck={false}
      placeholder={placeholder}
      onChange={(e) => setTyping(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit()
      }}
    />
  )
}
