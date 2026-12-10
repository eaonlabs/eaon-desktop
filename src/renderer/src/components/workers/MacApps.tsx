import { useState, type JSX } from 'react'
import { Check, Loader2 } from '../icons'
import { isMacApp, WORKER_APPS, type PrivacyPane, type WorkerApp } from '@shared/workerApps'
import type { Worker } from '@shared/workers'
import { AppMark } from './WorkerCards'

const errorText = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')

/** This Mac's apps a worker can be connected to, matching `query` (by name or what it does) when there is one. */
export function macAppsFor(query: string): WorkerApp[] {
  const q = query.trim().toLowerCase()
  return WORKER_APPS.filter((a) => isMacApp(a) && (!q || a.name.toLowerCase().includes(q) || (a.tagline ?? '').toLowerCase().includes(q)))
}

/**
 * The apps on this Mac, each with Connect: Messages, Mail, Notes, Reminders,
 * Calendar, Location, Contacts and Shortcuts. Connecting one asks macOS for
 * it there and then (its "Eaon wants to…" prompt comes up while the user is
 * looking), and says where to allow it if macOS said no.
 */
export function MacSection({ worker, query = '' }: { worker: Worker; query?: string }): JSX.Element | null {
  const apps = macAppsFor(query)
  if (document.body.dataset.platform !== 'darwin' || apps.length === 0) return null
  return (
    <section className="apps-section">
      <h3 className="apps-section__title">This Mac</h3>
      <div className="mac-apps">
        {apps.map((app) => (
          <MacAppRow key={app.id} worker={worker} app={app} linked={worker.apps.some((l) => l.id === app.id)} />
        ))}
      </div>
    </section>
  )
}

function MacAppRow({ worker, app, linked }: { worker: Worker; app: WorkerApp; linked: boolean }): JSX.Element {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<{ error: string; pane?: PrivacyPane } | null>(null)
  const check = async (): Promise<void> => {
    const found = await window.api.workers.macCheck(app.id)
    setProblem(found.ok ? null : { error: found.error, pane: found.pane })
  }
  const connect = async (): Promise<void> => {
    setBusy(true)
    setProblem(null)
    try {
      await window.api.workers.linkApp(worker.id, app.id)
      await check()
    } catch (error) {
      setProblem({ error: errorText(error) })
    } finally {
      setBusy(false)
    }
  }
  const disconnect = async (): Promise<void> => {
    setBusy(true)
    try {
      await window.api.workers.unlinkApp(worker.id, app.id)
      setProblem(null)
    } catch (error) {
      setProblem({ error: errorText(error) })
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="mac-app" data-linked={linked || undefined}>
      <AppMark app={app} />
      <div className="mac-app__text">
        <span className="mac-app__name">{app.name}</span>
        <span className="mac-app__line">{app.tagline ?? app.can.join(', ')}</span>
        {problem && (
          <span className="mac-app__problem" role="alert">
            {problem.error}
            {linked && (
              <span className="mac-app__fix">
                {problem.pane && (
                  <button type="button" className="link-btn" onClick={() => void window.api.workers.openPrivacy(problem.pane!)}>
                    Open System Settings
                  </button>
                )}
                <button type="button" className="link-btn" disabled={busy} onClick={() => void check()}>
                  Check again
                </button>
              </span>
            )}
          </span>
        )}
      </div>
      {linked ? (
        <button
          type="button"
          className="btn btn--sm btn--ghost mac-app__on"
          disabled={busy}
          onClick={() => void disconnect()}
          title={`Disconnect ${app.name} from ${worker.name}`}
          aria-label={`${app.name} is connected. Disconnect it`}
        >
          <Check size={13} strokeWidth={2.4} className="mac-app__tick" />
          <span className="mac-app__connected">Connected</span>
          <span className="mac-app__disconnect">Disconnect</span>
        </button>
      ) : (
        <button type="button" className="btn btn--sm" disabled={busy} onClick={() => void connect()}>
          {busy ? <Loader2 size={13} strokeWidth={2.2} className="spinner" /> : null}
          Connect
        </button>
      )}
    </div>
  )
}
