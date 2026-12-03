import { useEffect, useState, type JSX } from 'react'
import { TriangleAlert } from 'lucide-react'
import { COMPOSIO_APPS, type ComposioApp, type ComposioConnection, type ComposioState } from '@shared/composio'
import { GmailIcon } from '../../icons/brand'
import { PluginLogo } from './PluginLogo'

/**
 * The apps behind the Composio plugin: Gmail, Google Calendar and the rest,
 * each connected with Composio's sign-in in the user's browser. Shown inside
 * the Composio row once its key is connected (shared/composio.ts).
 */

const cleanError = (err: unknown): string =>
  (err instanceof Error ? err.message : String(err)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

/** "googlecalendar" → its entry, or a plain one for an app connected from Chat. */
const appFor = (toolkit: string): ComposioApp =>
  COMPOSIO_APPS.find((app) => app.slug === toolkit) ?? { slug: toolkit, name: toolkit.charAt(0).toUpperCase() + toolkit.slice(1), summary: 'Connected from Chat.' }

export function ComposioApps(): JSX.Element {
  const [state, setState] = useState<ComposioState | null>(null)
  const [waiting, setWaiting] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    void window.api.pluginAuth.composio
      .state()
      .then((next) => live && setState(next))
      .catch((err) => live && setError(cleanError(err)))
    return () => {
      live = false
    }
  }, [])

  const connect = async (toolkit: string): Promise<void> => {
    setError(null)
    setWaiting(toolkit)
    try {
      const result = await window.api.pluginAuth.composio.link(toolkit)
      setState(result.state)
      if (!result.ok && result.status !== 'CANCELLED') {
        setError(result.status === 'TIMED_OUT' ? 'The sign-in took too long. Try again when you’re ready.' : (result.error ?? 'The sign-in didn’t finish.'))
      }
    } catch (err) {
      setError(cleanError(err))
    } finally {
      setWaiting(null)
    }
  }

  const disconnect = async (connection: ComposioConnection): Promise<void> => {
    setError(null)
    setBusy(connection.id)
    try {
      setState(await window.api.pluginAuth.composio.unlink(connection.id))
    } catch (err) {
      setError(cleanError(err))
    } finally {
      setBusy(null)
    }
  }

  const connections = state?.connections ?? []
  const byToolkit = new Map(connections.map((c) => [c.toolkit, c]))
  // The listed apps first, then anything connected from Chat.
  const extra = connections.filter((c) => !COMPOSIO_APPS.some((app) => app.slug === c.toolkit)).map((c) => appFor(c.toolkit))

  return (
    <div className="composio-apps">
      <p className="plugin-row__hint">Connect the apps the agent may use. Each opens Composio’s sign-in in your browser; come back here when it’s done.</p>
      <div className="composio-apps__list">
        {[...COMPOSIO_APPS, ...extra].map((app) => {
          const connection = byToolkit.get(app.slug)
          const active = connection?.status === 'ACTIVE'
          return (
            <div className="composio-app" key={app.slug}>
              <PluginLogo name={app.name} logo={app.logo} size={28} icon={app.slug === 'gmail' ? <GmailIcon size={20} /> : undefined} />
              <span className="plugin-row__body">
                <span className="plugin-row__name">{app.name}</span>
                <span className="plugin-row__desc">
                  {waiting === app.slug ? 'Finish signing in in your browser…' : connection && !active ? `Needs signing in again (${connection.status.toLowerCase()})` : app.summary}
                </span>
              </span>
              {active ? (
                <>
                  <span className="plugin-row__status" data-tone="ok">
                    <span className="plugin-row__dot" />
                    Connected
                  </span>
                  <button className="btn btn--ghost btn--sm" disabled={busy === connection.id} onClick={() => void disconnect(connection)}>
                    Disconnect
                  </button>
                </>
              ) : waiting === app.slug ? (
                <button className="btn btn--ghost btn--sm" onClick={() => void window.api.pluginAuth.composio.cancelLink(app.slug)}>
                  Cancel
                </button>
              ) : (
                <button className="btn btn--sm" disabled={waiting !== null || state === null} onClick={() => void connect(app.slug)}>
                  {connection ? 'Reconnect' : 'Connect'}
                </button>
              )}
            </div>
          )
        })}
      </div>
      {(error ?? state?.error) && (
        <p className="plugin-row__note plugin-row__note--error">
          <TriangleAlert size={14} strokeWidth={1.9} />
          {error ?? state?.error}
        </p>
      )}
      <p className="plugin-row__note">Any other app Composio supports (Dropbox, HubSpot, Zoom…) can be connected from Chat: ask, and the agent sends you its sign-in link.</p>
    </div>
  )
}
