import { PageHeader } from '../PageHeader'
import { useEffect, useRef, useState, type CSSProperties, type JSX } from 'react'
import { AudioLines, Check, ExternalLink, Eye, EyeOff, Loader2 } from '../../icons'
import { CALL_PROVIDERS, callSettings, type CallProvider, type CallProviderId, type CallSettings } from '@shared/voiceCall'
import { useApp } from '../../../state/store'
import { BrandIcon } from '../../../icons/brand'
import { Card, Row, Section, Segmented } from '../../ui'
import { LanguageSelect, SpeedSlider, VoiceGrid } from '../../workers/call/VoiceCallDock'
import { useCallStatus, useCallVoices } from '../../workers/call/useCallVoices'
import '../../../styles/voice-call.css'

/**
 * Settings → Voice: talking to workers out loud. Link a voice API (xAI's
 * Grok Voice or OpenAI's Realtime; the key is the same one Model providers
 * keeps, stored encrypted on this computer), pick which one calls use, and
 * set the speed and language every call starts with. Each worker's voice is
 * picked on its own page or mid-call; the grid here is for hearing them.
 */

const AUTO = 'auto'

export function VoicePage(): JSX.Element {
  const raw = useApp((s) => s.settings?.voice?.call)
  const voice = useApp((s) => s.settings?.voice)
  const patchSettings = useApp((s) => s.patchSettings)
  const settings = callSettings(raw)
  const status = useCallStatus()
  const save = (patch: Partial<CallSettings>): void => {
    void patchSettings({ voice: { ...(voice ?? { speechProviderId: null, speechModelId: null }), call: { ...settings, ...patch } } })
  }
  const using = status?.providerId ?? null
  const usingProvider = CALL_PROVIDERS.find((p) => p.id === using)
  const [hearing, setHearing] = useState<CallProviderId | null>(null)
  const browse = hearing ?? using
  const voices = useCallVoices(browse)

  return (
    <div className="voice-settings" style={{ '--call-color': 'var(--accent)' } as CSSProperties}>
      <PageHeader title="Voice" lede={<>
        Talk to your workers and chats out loud. Press <AudioLines size={13} strokeWidth={2.2} className="voice-settings__inline" /> next to a
        worker’s message box, or at the top of a chat, to start a voice call. A worker answers in its own voice and does what you ask while you talk. A chat gets
        what you ask as a message, and you hear its reply.
      </>} />

      <Section label="Voice API">
        <Card>
          {CALL_PROVIDERS.map((provider) => (
            <ProviderRow key={provider.id} provider={provider} linked={status?.linked.includes(provider.id) ?? false} inUse={using === provider.id} />
          ))}
        </Card>
        <p className="voice-settings__note">
          {status === null
            ? ' '
            : using && usingProvider
              ? `Voice chats use ${usingProvider.company} ${usingProvider.name}. The key is stored encrypted on this computer and only ever sent to ${usingProvider.company}.`
              : 'Link a key above to start talking. Keys are stored encrypted on this computer, and are the same ones Model providers uses.'}
        </p>
      </Section>

      {(status?.linked.length ?? 0) > 1 && (
        <Section label="Use for voice chats">
          <Card>
            <Row title="Provider" description="Automatic uses Grok Voice when both are linked.">
              <Segmented
                value={settings.providerId ?? AUTO}
                options={[{ value: AUTO, label: 'Automatic' }, ...CALL_PROVIDERS.map((p) => ({ value: p.id, label: p.company }))]}
                onChange={(value) => save({ providerId: value === AUTO ? null : (value as CallProviderId) })}
              />
            </Row>
          </Card>
        </Section>
      )}

      <Section label="Every call starts with">
        <Card>
          <div className="row voice-settings__speed">
            <SpeedSlider value={settings.speed} onChange={(speed) => save({ speed })} />
          </div>
          <Row title="Language" description="Auto-detect answers in the language you speak.">
            <LanguageSelect value={settings.language} onChange={(language) => save({ language })} />
          </Row>
        </Card>
      </Section>

      {browse && (
        <Section
          label={
            <span className="voice-settings__voices-label">
              <span>Voices</span>
              {(status?.linked.length ?? 0) > 1 && (
                <Segmented value={browse} options={(status?.linked ?? []).map((id) => ({ value: id, label: CALL_PROVIDERS.find((p) => p.id === id)!.company }))} onChange={(id) => setHearing(id as CallProviderId)} />
              )}
            </span>
          }
        >
          <p className="voice-settings__note voice-settings__note--top">
            Press play to hear one. Each worker picks its own voice: on its page under Voice chat, or from the gear during a call.
          </p>
          <div className="voice-settings__grid">
            <VoiceGrid providerId={browse} voices={voices} selected={null} speed={settings.speed} />
          </div>
        </Section>
      )}

      {(status?.linked.length ?? 0) > 0 && (
        <Section label="Advanced">
          <Card>
            {CALL_PROVIDERS.filter((p) => status?.linked.includes(p.id)).map((provider) => (
              <ModelRow key={provider.id} provider={provider} value={settings.models[provider.id] ?? ''} onSave={(model) => save({ models: { ...settings.models, [provider.id]: model || undefined } })} />
            ))}
          </Card>
        </Section>
      )}
    </div>
  )
}

/** One voice API: linked or not, and where to link it. */
function ProviderRow({ provider, linked, inUse }: { provider: CallProvider; linked: boolean; inUse: boolean }): JSX.Element {
  const refreshProviders = useApp((s) => s.refreshProviders)
  const [open, setOpen] = useState(false)
  const [key, setKey] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [hint, setHint] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!linked) {
      setHint(null)
      return
    }
    void window.api.keys.hint(provider.id).then(setHint, () => setHint(null))
  }, [linked, provider.id])
  useEffect(() => {
    if (open) input.current?.focus()
  }, [open])

  const link = async (): Promise<void> => {
    const value = key.trim()
    if (!value) return
    setBusy(true)
    setError(null)
    try {
      await window.api.keys.set(provider.id, value)
      await refreshProviders()
      setKey('')
      setOpen(false)
    } catch (failure) {
      setError((failure as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
    } finally {
      setBusy(false)
    }
  }
  const unlink = async (): Promise<void> => {
    setBusy(true)
    try {
      await window.api.keys.clear(provider.id)
      await refreshProviders()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="voice-provider" data-open={open || undefined}>
      <div className="row voice-provider__row">
        <BrandIcon id={provider.id} size={34} />
        <div className="row__body">
          <div className="row__title voice-provider__title">
            {provider.company} {provider.name}
            {linked && (
              <span className="badge badge--ok">
                <Check size={11} strokeWidth={2.6} />
                {inUse ? 'In use' : 'Linked'}
              </span>
            )}
          </div>
          <div className="row__desc">
            {linked
              ? `Key ${hint ?? 'saved'} · also used for ${provider.company} models in Chat`
              : provider.id === 'xai'
                ? 'Grok’s own voices, quick and natural. The same key runs Grok models.'
                : 'OpenAI’s realtime voices. The same key runs GPT models.'}
          </div>
        </div>
        <div className="row__trail">
          {linked ? (
            <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => void unlink()}>
              Remove
            </button>
          ) : (
            !open && (
              <button type="button" className="btn btn--primary voice-provider__link" onClick={() => setOpen(true)}>
                Link API key
              </button>
            )
          )}
        </div>
      </div>
      {open && !linked && (
        <div className="voice-provider__form">
          <form
            className="key-input"
            onSubmit={(event) => {
              event.preventDefault()
              void link()
            }}
          >
            <span className="voice-provider__field">
              <input
                ref={input}
                className="input"
                type={show ? 'text' : 'password'}
                value={key}
                onChange={(event) => setKey(event.target.value)}
                placeholder={provider.id === 'xai' ? 'xai-…' : 'sk-…'}
                spellCheck={false}
                autoComplete="off"
                aria-label={`${provider.company} API key`}
              />
              <button type="button" className="voice-provider__peek" onClick={() => setShow((v) => !v)} aria-label={show ? 'Hide key' : 'Show key'}>
                {show ? <EyeOff size={15} strokeWidth={1.9} /> : <Eye size={15} strokeWidth={1.9} />}
              </button>
            </span>
            <button type="button" className="btn btn--ghost" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn--primary" disabled={!key.trim() || busy}>
              {busy ? <Loader2 size={14} strokeWidth={2} className="call-task__spin" /> : 'Link'}
            </button>
          </form>
          <div className="voice-provider__help">
            <button type="button" className="voice-provider__get" onClick={() => void window.api.app.openExternal(provider.keysUrl)}>
              Get a key from {provider.company}
              <ExternalLink size={12} strokeWidth={2} />
            </button>
            {error && <span className="voice-provider__error">{error}</span>}
          </div>
        </div>
      )}
    </div>
  )
}

/** A realtime model other than the default, for a new or preview model. */
function ModelRow({ provider, value, onSave }: { provider: CallProvider; value: string; onSave: (model: string) => void }): JSX.Element {
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  const commit = (): void => {
    if (text.trim() !== value) onSave(text.trim())
  }
  return (
    <Row title={`${provider.company} voice model`} description={`Leave empty for ${provider.model}.`}>
      <input
        className="input voice-settings__model"
        value={text}
        placeholder={provider.model}
        spellCheck={false}
        onChange={(event) => setText(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') (event.target as HTMLInputElement).blur()
        }}
        aria-label={`${provider.company} voice model`}
      />
    </Row>
  )
}
