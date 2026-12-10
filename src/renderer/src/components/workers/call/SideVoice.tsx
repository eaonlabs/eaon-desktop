import type { JSX } from 'react'
import { ChevronDown, ChevronRight } from '../../icons'
import { callSettings, workerVoiceId } from '@shared/voiceCall'
import type { Worker } from '@shared/workers'
import { useApp } from '../../../state/store'
import { saveWorkerVoice } from './callStore'
import { useCallStatus, useCallVoices } from './useCallVoices'
import '../../../styles/voice-call.css'

/**
 * The voice this worker talks in, as a row of the Details panel, as Grok
 * shows a bot's voice. With no voice API linked, the row is the way to link
 * one. Calls start from the composer's sound-bars button.
 */
export function WorkerVoiceRow({ worker }: { worker: Worker }): JSX.Element {
  const status = useCallStatus()
  const raw = useApp((s) => s.settings?.voice?.call)
  const setSettingsPage = useApp((s) => s.setSettingsPage)
  const providerId = status?.providerId ?? null
  const voices = useCallVoices(providerId)

  if (status && !providerId) {
    return (
      <div className="wd-row wd-row--split">
        <span className="wd-row__title">Voice</span>
        <button type="button" className="wd-voice__link" onClick={() => setSettingsPage('voice')} title="Link a voice API to talk to your workers">
          Link an API
          <ChevronRight size={14} strokeWidth={2} />
        </button>
      </div>
    )
  }

  const current = providerId ? workerVoiceId(callSettings(raw), providerId, worker.id) : ''
  const options = voices.some((v) => v.id === current) || !current ? voices : [...voices, { id: current, name: current }]
  return (
    <label className="wd-row wd-row--split">
      <span className="wd-row__title">Voice</span>
      <span className="wd-voice">
        <select
          value={current}
          disabled={!providerId}
          onChange={(event) => providerId && saveWorkerVoice(providerId, worker.id, event.target.value)}
          aria-label={`${worker.name}’s voice`}
        >
          {options.map((voice) => (
            <option key={voice.id} value={voice.id}>
              {voice.name}
            </option>
          ))}
        </select>
        <ChevronDown size={14} strokeWidth={2} aria-hidden="true" />
      </span>
    </label>
  )
}
