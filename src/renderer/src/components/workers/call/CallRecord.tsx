import { useState, type JSX } from 'react'
import { AudioLines, ThumbsDown, ThumbsUp } from '../../icons'
import { formatCallDuration, type VoiceCallRecord } from '@shared/voiceCall'
import { useWorkers } from '../workersStore'
import '../../../styles/voice-call.css'

/**
 * A finished voice chat in the thread: "Voice chat · 01:08" with thumbs, as
 * Grok shows it. Clicking it opens what was said.
 */
export function CallRecord({ messageId, call }: { messageId: string; call: VoiceCallRecord }): JSX.Element {
  const [open, setOpen] = useState(false)
  const workerId = useWorkers((s) => s.selectedId)
  const lines = call.lines.filter((l) => l.text.trim())
  const rate = (rating: 'up' | 'down'): void => {
    if (!workerId) return
    void window.api.call.rate(workerId, messageId, call.rating === rating ? null : rating).catch(() => {})
  }
  return (
    <div className="call-record">
      <div className="call-record__bar">
        <button type="button" className="call-record__main" onClick={() => setOpen((v) => !v)} aria-expanded={open} title={open ? 'Hide what was said' : 'Show what was said'}>
          <AudioLines size={16} strokeWidth={1.9} />
          <span>
            Voice chat · <span className="call-record__time">{formatCallDuration(call.durationMs)}</span>
          </span>
        </button>
        <button
          type="button"
          className="call-record__thumb"
          data-on={call.rating === 'up' || undefined}
          aria-pressed={call.rating === 'up'}
          onClick={() => rate('up')}
          aria-label="Good call"
          title="Good call"
        >
          <ThumbsUp size={15} strokeWidth={1.8} fill={call.rating === 'up' ? 'currentColor' : 'none'} />
        </button>
        <button
          type="button"
          className="call-record__thumb"
          data-on={call.rating === 'down' || undefined}
          aria-pressed={call.rating === 'down'}
          onClick={() => rate('down')}
          aria-label="Bad call"
          title="Bad call"
        >
          <ThumbsDown size={15} strokeWidth={1.8} fill={call.rating === 'down' ? 'currentColor' : 'none'} />
        </button>
      </div>
      {open && (
        <div className="call-record__lines">
          {lines.length === 0 ? (
            <p className="call-record__empty">Nothing was said.</p>
          ) : (
            lines.map((line) => (
              <div key={`${line.role}:${line.id}`} className={`call-line call-line--${line.role}`}>
                {line.text}
                {line.cut && <span className="call-line__cut">—</span>}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  )
}
