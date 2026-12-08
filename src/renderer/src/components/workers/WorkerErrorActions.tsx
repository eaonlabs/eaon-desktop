import { useState, type JSX } from 'react'
import { Loader2, RotateCcw, Settings2 } from '../icons'
import { useApp } from '../../state/store'
import { errorText } from '../../lib/errors'

/**
 * An error that says when to try again ("Try again in 11 h") said it when it
 * happened; read days later it still said 11 h. The wait becomes the time it
 * ends ("after 9:39 PM, Dec 5"), which stays true.
 */
export function datedError(error: string, at: number): string {
  return error.replace(/\bin (\d+(?:\.\d+)?) ?(h|hr|hrs|hours?|min|mins|minutes?)\b/gi, (match, amount: string, unit: string) => {
    const ms = Number(amount) * (/^h/i.test(unit) ? 3_600_000 : 60_000)
    if (!Number.isFinite(ms) || ms <= 0) return match
    const when = new Date(at + ms)
    const sameDay = when.toDateString() === new Date().toDateString()
    return `after ${when.toLocaleString(undefined, sameDay ? { hour: 'numeric', minute: '2-digit' } : { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`
  })
}

/**
 * Under a worker's failed turn, the newest in its thread: Try again runs that
 * same run once more (as Activity's Retry does, without opening it), and an
 * error about a model provider opens Model providers. A failure used to sit
 * there with nothing to do about it but find Activity.
 */
export function WorkerErrorActions({ workerId, messageId, error }: { workerId: string; messageId: string; error: string }): JSX.Element {
  const setSettingsPage = useApp((s) => s.setSettingsPage)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const providers = /Model providers|sign in|signed in|no key|turned off|is unavailable/i.test(error)
  const retry = async (): Promise<void> => {
    setBusy(true)
    setProblem(null)
    try {
      const runs = await window.api.workers.executions(workerId)
      const run = runs.find((r) => r.messageId === messageId)
      if (!run) throw new Error('That run is no longer in the history. Write to the worker instead.')
      await window.api.workers.retry(workerId, run.id)
    } catch (failure) {
      setProblem(errorText(failure).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
    } finally {
      setBusy(false)
    }
  }
  return (
    <span className="msg__error-actions">
      {providers && (
        <button type="button" className="btn btn--sm btn--ghost" onClick={() => setSettingsPage('providers')}>
          <Settings2 size={13} strokeWidth={2} />
          Model providers
        </button>
      )}
      <button type="button" className="btn btn--sm" disabled={busy} onClick={() => void retry()}>
        {busy ? <Loader2 size={13} strokeWidth={2.2} className="spinner" /> : <RotateCcw size={13} strokeWidth={2} />}
        Try again
      </button>
      {problem && <span className="msg__error-problem">{problem}</span>}
    </span>
  )
}
