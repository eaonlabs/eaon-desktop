import { useEffect, useRef, useState, type JSX } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { Check } from '../icons'
import { COMPOSIO_PLUGIN_ID, EAON_CONNECT_URL } from '@shared/composio'
import { mcpCatalogEntry } from '@shared/mcpCatalog'
import { MAIN_THREAD } from '@shared/workers'
import { useApp } from '../../state/store'
import { useMcpStatuses, useQuickConnect } from '../plugins/usePlugins'
import { notify } from '../Notice'
import { useWorkers } from './workersStore'

/**
 * A card's ask for a plugin (CardAction.connect): the button an agent puts on
 * a card it designs when it needs an app it has no tools for, the way the
 * GitHub card under a message asks for a repository. Eaon words it from what
 * is true now, so the button always says what it grants:
 *
 *   Connect GitHub          not connected: the catalog's own one-click sign-in
 *   Sign in to GitHub again connected, but its sign-in ran out
 *   Let Nova use GitHub     connected, and this worker only uses the ones it was given
 *   GitHub connected ✓      nothing left to do
 *
 * Once it is done because of a click here, and the plugin's tools are up, the
 * agent is told (as the user's reply, as a card's buttons answer), so it picks
 * the job back up. What can't be done in one click (a token to paste, Composio
 * not set up) opens the worker's Connect sheet, or Plugins in Chat.
 */

/** How long to wait for the plugin's tools to come up before telling the agent anyway. */
const READY_WAIT_MS = 20_000

export function ConnectAction({
  pluginId,
  thread,
  chat
}: {
  pluginId: string
  /** The worker's thread the card is in, or the chat (WorkerCards' contexts, passed down so the two files don't import each other). */
  thread: { workerId: string; threadId: string } | null
  chat: { chatId: string } | null
}): JSX.Element | null {
  const entry = mcpCatalogEntry(pluginId)
  const worker = useWorkers((s) => (thread ? s.workers.find((w) => w.id === thread.workerId) : undefined))
  const saveWorker = useWorkers((s) => s.save)
  const servers = useApp(useShallow((s) => s.mcpServers))
  const statuses = useMcpStatuses()
  // The hook needs an entry; a card naming a plugin the catalog dropped draws nothing (below).
  const quick = useQuickConnect(entry ?? ({ id: pluginId } as NonNullable<typeof entry>))
  // Set by a click here: the agent is told once what it asked for is done.
  const [asked, setAsked] = useState(false)
  const told = useRef(false)

  const server = servers.find((s) => s.pluginId === pluginId)
  const status = server ? statuses.find((s) => s.serverId === server.id) : undefined
  const restricted = Boolean(worker && worker.plugins !== null)
  const allowed = !worker || worker.plugins === null || Boolean(server && worker.plugins.includes(server.id))
  const state: 'connect' | 'again' | 'allow' | 'done' = !server || !server.enabled ? 'connect' : status?.state === 'needs-auth' ? 'again' : !allowed ? 'allow' : 'done'
  const ready = state === 'done' && status?.state === 'ready'

  // A plugin connected from here becomes this worker's, when it only uses the ones it was given.
  useEffect(() => {
    if (!asked || !worker || !server || !server.enabled || !restricted || allowed) return
    void saveWorker({ id: worker.id, name: worker.name, color: worker.color, personality: worker.personality, purpose: worker.purpose, plugins: [...worker.plugins!, server.id] }).catch(
      (e: unknown) => notify(e instanceof Error ? e.message : String(e), 'error')
    )
  }, [asked, worker, server, restricted, allowed, saveWorker])

  // Tell the agent once it can use it: when the plugin's tools are up, or after a while regardless.
  useEffect(() => {
    if (!asked || state !== 'done' || told.current || !entry) return
    const tell = (): void => {
      if (told.current) return
      told.current = true
      const text = `I connected ${entry.displayName}. You can use it now.`
      if (thread) void useWorkers.getState().send(thread.workerId, text, [], thread.threadId === MAIN_THREAD ? {} : { threadId: thread.threadId })
      else if (chat) void useApp.getState().send(text, { chatId: chat.chatId })
    }
    if (ready) return tell()
    const timer = setTimeout(tell, READY_WAIT_MS)
    return () => clearTimeout(timer)
  }, [asked, state, ready, entry, thread, chat])

  if (!entry) return null
  const name = entry.displayName
  const composioOn = Boolean(EAON_CONNECT_URL) || servers.some((s) => s.pluginId === COMPOSIO_PLUGIN_ID && s.enabled)
  const elsewhere = (): void => {
    if (thread) useWorkers.getState().openConnect(thread.workerId)
    else useApp.getState().setView('plugins')
  }
  // The same route the catalog's own Connect takes (PluginCatalog's PluginItem).
  const go = (): void => {
    setAsked(true)
    if (state === 'allow') return // the effect above gives it to the worker
    if (entry.authMode === 'composio' && !composioOn) return elsewhere()
    if (entry.composio && (composioOn || entry.authMode === 'composio')) return void quick.viaComposio()
    if (entry.authMode === 'none') return void quick.enable()
    if (entry.authMode === 'oauth' && !entry.noDynamicRegistration) return void quick.signIn(elsewhere)
    elsewhere()
  }

  if (state === 'done')
    return (
      <span className="wbtn wbtn--granted" data-picked>
        <Check size={13} strokeWidth={2.4} />
        {name} connected
      </span>
    )
  if (quick.phase !== 'idle')
    return (
      <span className="wconnect-ask">
        <span className="wbtn" data-busy aria-live="polite">
          Connecting…
        </span>
        {quick.phase === 'waiting' && (
          <button type="button" className="wconnect-ask__cancel" onClick={quick.cancel}>
            Cancel
          </button>
        )}
      </span>
    )
  const label = state === 'again' ? `Sign in to ${name} again` : state === 'allow' ? `Let ${worker?.name ?? 'it'} use ${name}` : `Connect ${name}`
  return (
    <span className="wconnect-ask">
      <button type="button" className="wbtn" data-primary onClick={go}>
        {label}
      </button>
      {quick.error && (
        <span className="wconnect-ask__error" role="alert">
          {quick.error}
        </span>
      )}
    </span>
  )
}
