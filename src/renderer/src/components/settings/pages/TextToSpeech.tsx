import { useEffect, useState } from 'react'
import { Loader2, Play, Speaker, Square } from '../../icons'
import { useShallow } from 'zustand/react/shallow'
import { useApp } from '../../../state/store'
import { BrandIcon } from '../../../icons/brand'
import { Card, Row, Section, Select } from '../../ui'
import { SpeechNow, type SpeechNowProps } from './SpeechToText'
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

  const sampleButton = (
    <button type="button" className="btn btn--sm tts-sample" onClick={() => void playSample()}>
      {sample?.state === 'playing' ? <Square size={11} strokeWidth={2.4} /> : <Play size={13} strokeWidth={2.2} />}
      {sample?.state === 'playing' ? 'Stop' : 'Play a sample'}
      {sample?.state === 'playing' && <Loader2 size={13} strokeWidth={2.2} className="spinner" />}
    </button>
  )
  // "This computer's voice" mid-sentence.
  const said = (name: string): string => name.replace(/^This /, 'this ')
  // What reads replies now, or what's in its way, with the sample to hear it by.
  const now: SpeechNowProps =
    needsKey && chosen
      ? {
          tone: 'warn',
          title: `${chosen.name} needs an API key`,
          detail: 'Until it has one, this computer’s voice reads instead.',
          action: (
            <>
              {sampleButton}
              <button type="button" className="btn btn--sm btn--primary" onClick={() => onOpenProvider(chosen.id)}>
                Add key
              </button>
            </>
          )
        }
      : sample?.state === 'done' && sample.error
        ? { tone: 'warn', title: 'The sample didn’t play as chosen', detail: `${sample.error}${sample.via ? ' This computer’s voice read it instead.' : ''}`, action: sampleButton }
        : sample?.state === 'done' && sample.via
          ? { tone: 'ok', title: `Played with ${said(sample.via)}`, action: sampleButton }
          : speaker
            ? { tone: 'ok', title: `Replies are read with ${said(speaker)}`, action: sampleButton }
            : { tone: 'idle', title: 'Pick a voice below', action: sampleButton }
  const autoOrder = AUTO_TTS_PROVIDERS.map((id) => providers.find((p) => p.id === id)?.name ?? id).join(', then ')
  const providerNote = isSystem
    ? 'Free, and works offline.'
    : chosen
      ? `Reads with your ${chosen.name} key.`
      : `Tries ${autoOrder}, then this computer.`

  return (
    <>
      <div className="provider-detail__header">
        <TtsMark size={32} />
        <div className="provider-detail__heading">
          <span className="provider-detail__name">Text to speech</span>
          <span className="provider-detail__tagline">The voice that reads replies aloud in Chat and Workers</span>
        </div>
      </div>

      <SpeechNow {...now} />

      <Section label="Reading aloud">
        <Card className="speech-card">
          <Row title="Provider" description={providerNote}>
            <Select
              value={tts.providerId ?? AUTO}
              width={240}
              label="Text to speech provider"
              onChange={pickProvider}
              options={[
                { value: AUTO, label: 'Automatic' },
                { value: SYSTEM_TTS_ID, label: 'This computer’s voice', icon: <TtsMark size={16} /> },
                ...[...known, ...own].map((p) => ({ value: p.id, label: p.name, icon: <BrandIcon id={p.id} name={p.name} size={16} /> }))
              ]}
            />
          </Row>
          {tts.providerId && !isSystem && (spec ? spec.models.length > 0 : true) && (
            <ModelRows key={tts.providerId} models={spec?.models ?? []} value={tts.modelId} onChange={(modelId) => save({ ...tts, modelId })} />
          )}
          {tts.providerId && (
            <Row title="Voice">
              {isSystem ? (
                <Select
                  value={tts.voice ?? DEFAULT_VOICE}
                  width={240}
                  label="Voice"
                  onChange={(value) => save({ ...tts, voice: value === DEFAULT_VOICE ? null : value })}
                  options={[{ value: DEFAULT_VOICE, label: 'The system’s default' }, ...systemOptions]}
                />
              ) : spec ? (
                <Select
                  value={tts.voice ?? spec.defaultVoice}
                  width={240}
                  label="Voice"
                  onChange={(voice) => save({ ...tts, voice })}
                  options={spec.voices.map((v) => ({ value: v.id, label: v.id === spec.defaultVoice ? `${v.label} (default)` : v.label }))}
                />
              ) : (
                <TypedField key={`${tts.providerId}-voice`} value={tts.voice} placeholder="e.g. af_heart" label="Voice id" onSave={(voice) => save({ ...tts, voice })} />
              )}
            </Row>
          )}
        </Card>
        <p className="speech-foot">
          This computer’s voice is free and works offline. A hosted one sounds more natural and uses its API key: Grok has its own speech API, and any provider that serves
          OpenAI’s <code>/audio/speech</code> works too.
        </p>
      </Section>
    </>
  )
}

/** A known provider's models to pick from, or one typed in (a custom provider, or "Another model…"): a row or two of the card. */
function ModelRows({ models, value, onChange }: { models: { id: string; label: string }[]; value: string | null; onChange: (modelId: string | null) => void }): JSX.Element {
  const custom = Boolean(value) && !models.some((m) => m.id === value)
  const [other, setOther] = useState(custom || models.length === 0)
  return (
    <>
      {models.length > 0 && (
        <Row title="Model">
          <Select
            value={other ? OTHER : (value ?? models[0].id)}
            width={240}
            label="Model"
            onChange={(next) => {
              if (next === OTHER) return setOther(true)
              setOther(false)
              onChange(next)
            }}
            options={[...models.map((m) => ({ value: m.id, label: m.label })), { value: OTHER, label: 'Another model…' }]}
          />
        </Row>
      )}
      {other && (
        <Row title={models.length > 0 ? 'Model id' : 'Model'}>
          <TypedField value={custom ? value : null} placeholder={models.length > 0 ? 'e.g. tts-1' : 'e.g. kokoro'} label="Model id" onSave={onChange} />
        </Row>
      )}
    </>
  )
}

function TypedField({ value, placeholder, label, onSave }: { value: string | null; placeholder: string; label: string; onSave: (value: string | null) => void }): JSX.Element {
  const [typing, setTyping] = useState(value ?? '')
  const commit = (): void => {
    const next = typing.trim() || null
    if (next !== value) onSave(next)
  }
  return (
    <input
      aria-label={label}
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
