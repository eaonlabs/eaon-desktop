import { useEffect, useMemo, useState, type JSX } from 'react'
import { ChevronDown, Plus, Trash2, Zap } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { MCP_CATALOG, mcpCatalogEntry, type McpCatalogEntry } from '@shared/mcpCatalog'
import { CHANNEL_LABEL } from '@shared/channels'
import { GITHUB_EVENTS, LINEAR_EVENTS, triggerText, type TriggerEvent, type TriggerSource, type WorkerTrigger } from '@shared/workerTriggers'
import type { LinearStatus } from '@shared/linear'
import type { Worker } from '@shared/workers'
import { useApp } from '../../state/store'
import { Modal, SearchField, Switch } from '../ui'
import { notify } from '../Notice'
import { PluginLogo } from '../plugins/PluginLogo'
import { PluginConnect } from '../plugins/PluginCatalog'
import { pluginServerId, useConnectedPlugins, useMcpStatuses } from '../plugins/usePlugins'
import { ChannelLogo } from '../channels/ChannelLogo'
import { useChannels } from '../channels/channelsStore'
import { useWorkers } from './workersStore'

/**
 * Everything a worker is connected to, set up from the worker itself: what
 * wakes it in the user's tools (triggers), the plugins it may use, the chat
 * apps it answers in, and what it can do on this Mac. Plugins used to be
 * connected on another page and then chosen in Edit; here a plugin connects
 * in place and is the worker's at once.
 */

const errorText = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')

const ago = (at: number, now: number): string => {
  const minutes = Math.round((now - at) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  return hours < 24 ? `${hours} h ago` : `${Math.round(hours / 24)} d ago`
}

const SOURCE_LOGO: Record<TriggerSource, { name: string; logo?: string }> = {
  github: { name: 'GitHub', logo: mcpCatalogEntry('github')?.logoAssetName },
  linear: { name: 'Linear', logo: mcpCatalogEntry('linear')?.logoAssetName }
}

/** Opens the Connect sheet for a worker. */
export const openConnect = (workerId: string): void => useWorkers.getState().openConnect(workerId)

export function WorkerConnectSheet(): JSX.Element | null {
  const id = useWorkers((s) => s.connectFor)
  const worker = useWorkers((s) => (id ? s.workers.find((w) => w.id === id) : undefined))
  const close = (): void => useWorkers.getState().openConnect(null)
  if (!worker) return null
  return (
    <Modal open onClose={close} title={`Connect ${worker.name}`} width={660}>
      <div className="wconnect">
        <TriggersSection worker={worker} />
        <PluginsSection worker={worker} />
        <ChatAppsSection worker={worker} onLeave={close} />
        <MacSection worker={worker} />
      </div>
    </Modal>
  )
}

/* ---------------------------------------------------------------- triggers */

function TriggersSection({ worker }: { worker: Worker }): JSX.Element {
  const triggers = worker.triggers ?? []
  const draft = useWorkers((s) => s.connectDraft) ?? null
  const [adding, setAdding] = useState(triggers.length === 0 || Boolean(draft))
  const now = useWorkers((s) => s.now)
  return (
    <section className="wconnect__section">
      <h3 className="wconnect__title">
        Wake it when
        <span>Something happens in your tools, and {worker.name} gets on with it in a task of its own</span>
      </h3>
      {triggers.map((trigger) => (
        <TriggerRow key={trigger.id} worker={worker} trigger={trigger} now={now} />
      ))}
      {adding ? (
        <TriggerForm worker={worker} draft={draft} onDone={() => setAdding(false)} onCancel={triggers.length > 0 ? () => setAdding(false) : undefined} />
      ) : (
        <button className="btn btn--ghost btn--sm wconnect__add" onClick={() => setAdding(true)}>
          <Plus size={14} strokeWidth={2} />
          Add a trigger
        </button>
      )}
    </section>
  )
}

function TriggerRow({ worker, trigger, now }: { worker: Worker; trigger: WorkerTrigger; now: number }): JSX.Element {
  const logo = SOURCE_LOGO[trigger.source]
  const update = (patch: { enabled?: boolean }): void =>
    void window.api.workers.updateTrigger(worker.id, trigger.id, patch).catch((error: unknown) => notify(errorText(error), 'error'))
  const status = !trigger.enabled
    ? 'Off'
    : !trigger.last
      ? 'Looking for the first time…'
      : trigger.last.ok
        ? `Looked ${ago(trigger.last.at, now)}${trigger.fires ? ` · woke ${worker.name} ${trigger.fires} time${trigger.fires === 1 ? '' : 's'}` : ' · nothing new yet'}`
        : trigger.last.summary
  return (
    <div className="wconnect__row" data-off={!trigger.enabled || undefined}>
      <PluginLogo name={logo.name} logo={logo.logo} size={30} />
      <div className="wconnect__text">
        <span className="wconnect__name">{triggerText(trigger)}</span>
        {trigger.note && <span className="wconnect__desc">“{trigger.note}”</span>}
        <span className="wconnect__status" data-tone={trigger.enabled && trigger.last && !trigger.last.ok ? 'error' : undefined}>
          {status}
        </span>
      </div>
      <Switch checked={trigger.enabled} onChange={(enabled) => update({ enabled })} label={`Wake ${worker.name} for ${triggerText(trigger)}`} />
      <button
        className="icon-btn"
        aria-label="Remove this trigger"
        title="Remove this trigger"
        onClick={() => void window.api.workers.removeTrigger(worker.id, trigger.id).catch((error: unknown) => notify(errorText(error), 'error'))}
      >
        <Trash2 size={14} strokeWidth={1.9} />
      </button>
    </div>
  )
}

function TriggerForm({
  worker,
  draft,
  onDone,
  onCancel
}: {
  worker: Worker
  /** A suggestion's trigger to start from: the user only names the repository. */
  draft: { source: TriggerSource; events: TriggerEvent[]; note: string } | null
  onDone: () => void
  onCancel?: () => void
}): JSX.Element {
  const [source, setSource] = useState<TriggerSource>(draft?.source ?? 'github')
  const [target, setTarget] = useState('')
  const [events, setEvents] = useState<TriggerEvent[]>(draft?.events ?? ['pr_opened'])
  const [note, setNote] = useState(draft?.note ?? '')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [linear, setLinear] = useState<LinearStatus | null>(null)
  const [linearKey, setLinearKey] = useState('')
  const choices = source === 'github' ? GITHUB_EVENTS : LINEAR_EVENTS

  useEffect(() => {
    if (source !== 'linear' || linear) return
    void window.api.linear.status().then(setLinear, () => setLinear({ connected: false, user: null, error: null }))
  }, [source, linear])

  const pick = (next: TriggerSource): void => {
    setSource(next)
    setEvents(next === 'github' ? ['pr_opened'] : ['issue_assigned'])
    setTarget('')
    setError(null)
  }
  const toggle = (event: TriggerEvent): void => setEvents((current) => (current.includes(event) ? current.filter((e) => e !== event) : [...current, event]))

  const connectLinear = async (): Promise<void> => {
    setBusy(true)
    try {
      const status = await window.api.linear.connect(linearKey.trim())
      setLinear(status)
      if (status.error) setError(status.error)
      else setError(null)
    } finally {
      setBusy(false)
    }
  }

  const add = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      await window.api.workers.addTrigger(worker.id, { source, target, events, note })
      onDone()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  const linearMissing = source === 'linear' && linear !== null && !linear.connected
  return (
    <div className="wconnect__form">
      <div className="wconnect__seg" role="radiogroup" aria-label="Where">
        {(['github', 'linear'] as const).map((id) => (
          <button key={id} type="button" role="radio" aria-checked={source === id} data-on={source === id || undefined} onClick={() => pick(id)}>
            <PluginLogo name={SOURCE_LOGO[id].name} logo={SOURCE_LOGO[id].logo} size={16} />
            {SOURCE_LOGO[id].name}
          </button>
        ))}
      </div>
      {linearMissing ? (
        <div className="wconnect__linear">
          <p className="wconnect__hint">Linear isn’t connected yet. Paste a personal API key (Linear → Settings → Security &amp; access → API keys).</p>
          <div className="wconnect__inline">
            <input className="input" type="password" placeholder="lin_api_…" value={linearKey} onChange={(e) => setLinearKey(e.target.value)} aria-label="Linear API key" />
            <button className="btn btn--primary btn--sm" disabled={busy || !linearKey.trim()} onClick={() => void connectLinear()}>
              Connect
            </button>
          </div>
        </div>
      ) : (
        <>
          <label className="wconnect__field">
            <span>{source === 'github' ? 'Repository' : 'Team'}</span>
            <input
              className="input"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              placeholder={source === 'github' ? 'owner/name, or paste its GitHub address' : 'A team key, like ENG (leave empty for every team)'}
              spellCheck={false}
            />
          </label>
          <div className="wconnect__events" role="group" aria-label="When">
            {choices.map((choice) => (
              <label key={choice.id} className="wconnect__event">
                <input type="checkbox" checked={events.includes(choice.id)} onChange={() => toggle(choice.id)} />
                <span>
                  {choice.label} <span className="wconnect__muted">{choice.detail}</span>
                </span>
              </label>
            ))}
          </div>
          <label className="wconnect__field">
            <span>What {worker.name} should do</span>
            <textarea
              className="input"
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={source === 'github' ? 'Review the pull request and leave comments; fix a failing check if it’s simple' : 'Read the issue, find the code it’s about, and write a plan as a comment'}
            />
          </label>
          {source === 'github' && <p className="wconnect__hint">Eaon looks through your own GitHub CLI (gh) every 2 minutes, so it sees what your account sees. Only what happens from now on counts.</p>}
        </>
      )}
      {error && <p className="wconnect__error">{error}</p>}
      <div className="wconnect__actions">
        {onCancel && (
          <button className="btn btn--ghost btn--sm" onClick={onCancel}>
            Cancel
          </button>
        )}
        {!linearMissing && (
          <button className="btn btn--primary btn--sm" disabled={busy || events.length === 0 || (source === 'github' && !target.trim())} onClick={() => void add()}>
            <Zap size={13} strokeWidth={2} />
            Add trigger
          </button>
        )}
      </div>
    </div>
  )
}

/* ----------------------------------------------------------------- plugins */

function PluginsSection({ worker }: { worker: Worker }): JSX.Element {
  const servers = useApp(useShallow((s) => s.mcpServers))
  const connected = useConnectedPlugins()
  const statuses = useMcpStatuses()
  const save = useWorkers((s) => s.save)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const everything = worker.plugins === null
  const allowed = new Set(worker.plugins ?? [])
  const connectedIds = useMemo(() => new Set(connected.map((c) => c.entry.id)), [connected])

  const setPlugins = (plugins: string[] | null): void =>
    void save({ id: worker.id, name: worker.name, color: worker.color, personality: worker.personality, purpose: worker.purpose, plugins }).catch((error: unknown) =>
      notify(errorText(error), 'error')
    )

  // A plugin connected from here is this worker's straight away, when it only uses chosen ones.
  const chosen = worker.plugins
  useEffect(() => {
    if (!open || chosen === null || !connectedIds.has(open)) return
    const serverId = pluginServerId(open)
    if (!chosen.includes(serverId)) {
      void save({ id: worker.id, name: worker.name, color: worker.color, personality: worker.personality, purpose: worker.purpose, plugins: [...chosen, serverId] }).catch(() => undefined)
    }
  }, [connectedIds, open, chosen, save, worker.id, worker.name, worker.color, worker.personality, worker.purpose])

  const q = query.trim().toLowerCase()
  const matches = (entry: McpCatalogEntry): boolean => !q || entry.displayName.toLowerCase().includes(q) || entry.summary.toLowerCase().includes(q)
  const mine = connected.filter((c) => matches(c.entry))
  const custom = servers.filter((s) => !s.pluginId && (!q || s.name.toLowerCase().includes(q)))
  const rest = MCP_CATALOG.filter((entry) => !connectedIds.has(entry.id) && entry.category !== 'trading' && matches(entry))

  const canUse = (serverId: string): boolean => everything || allowed.has(serverId)
  const toggle = (serverId: string, on: boolean): void => {
    if (everything) setPlugins(on ? null : servers.filter((s) => s.enabled && s.id !== serverId).map((s) => s.id))
    else setPlugins(on ? [...allowed, serverId] : [...allowed].filter((id) => id !== serverId))
  }

  return (
    <section className="wconnect__section">
      <h3 className="wconnect__title">
        Plugins it can use
        <span>Outside services {worker.name} reads and acts in, with your sign-in</span>
      </h3>
      <div className="wconnect__mode" role="radiogroup" aria-label="Which plugins">
        <button type="button" role="radio" aria-checked={everything} data-on={everything || undefined} onClick={() => setPlugins(null)}>
          Every plugin you connect
        </button>
        <button type="button" role="radio" aria-checked={!everything} data-on={!everything || undefined} onClick={() => setPlugins(servers.filter((s) => s.enabled).map((s) => s.id))}>
          Only the ones switched on here
        </button>
      </div>
      <SearchField value={query} onChange={setQuery} placeholder={`Search ${MCP_CATALOG.length} plugins`} />
      {(mine.length > 0 || custom.length > 0) && (
        <div className="wconnect__list">
          {mine.map(({ entry, server }) => (
            <div key={server.id} className="wconnect__row">
              <PluginLogo name={entry.displayName} logo={entry.logoAssetName} size={30} />
              <div className="wconnect__text">
                <span className="wconnect__name">{entry.displayName}</span>
                <span className="wconnect__desc">{server.enabled ? entry.summary : 'Connected, but switched off everywhere'}</span>
              </div>
              <Switch checked={server.enabled && canUse(server.id)} disabled={!server.enabled} onChange={(on) => toggle(server.id, on)} label={`${worker.name} may use ${entry.displayName}`} />
            </div>
          ))}
          {custom.map((server) => (
            <div key={server.id} className="wconnect__row">
              <PluginLogo name={server.name} size={30} />
              <div className="wconnect__text">
                <span className="wconnect__name">{server.name}</span>
                <span className="wconnect__desc">{server.enabled ? 'Your own server' : 'Your own server, switched off everywhere'}</span>
              </div>
              <Switch checked={server.enabled && canUse(server.id)} disabled={!server.enabled} onChange={(on) => toggle(server.id, on)} label={`${worker.name} may use ${server.name}`} />
            </div>
          ))}
        </div>
      )}
      <div className="wconnect__list">
        {rest.map((entry) => (
          <div key={entry.id} className="wconnect__group">
            <button className="wconnect__row wconnect__row--button" onClick={() => setOpen(open === entry.id ? null : entry.id)} aria-expanded={open === entry.id}>
              <PluginLogo name={entry.displayName} logo={entry.logoAssetName} size={30} />
              <span className="wconnect__text">
                <span className="wconnect__name">{entry.displayName}</span>
                <span className="wconnect__desc">{entry.summary}</span>
              </span>
              <span className="wconnect__connect">Connect</span>
              <ChevronDown size={15} strokeWidth={1.9} className="wconnect__chevron" data-open={open === entry.id || undefined} />
            </button>
            {open === entry.id && (
              <div className="wconnect__panel">
                <PluginConnect entry={entry} connected={false} status={statuses.find((s) => s.serverId === pluginServerId(entry.id))} />
              </div>
            )}
          </div>
        ))}
        {rest.length === 0 && q && <p className="wconnect__hint">No plugins match “{query.trim()}”.</p>}
      </div>
    </section>
  )
}

/* --------------------------------------------------------------- chat apps */

function ChatAppsSection({ worker, onLeave }: { worker: Worker; onLeave: () => void }): JSX.Element {
  const { links, statuses, init, focusWorker } = useChannels(useShallow((s) => ({ links: s.links, statuses: s.statuses, init: s.init, focusWorker: s.focusWorker })))
  useEffect(() => {
    void init()
  }, [init])
  const mine = links.filter((l) => l.workerId === worker.id)
  const connect = (): void => {
    focusWorker(worker.id)
    useApp.getState().setSettingsPage('chat-apps')
    onLeave()
  }
  return (
    <section className="wconnect__section">
      <h3 className="wconnect__title">
        Chat apps
        <span>Talk to {worker.name} where you already are: Slack, Discord, Telegram, WhatsApp and more</span>
      </h3>
      {mine.map((link) => (
        <div key={link.id} className="wconnect__row">
          <ChannelLogo kind={link.kind} size={30} />
          <div className="wconnect__text">
            <span className="wconnect__name">{link.account ?? CHANNEL_LABEL[link.kind]}</span>
            <span className="wconnect__desc">
              {CHANNEL_LABEL[link.kind]} · {!link.enabled ? 'off' : statuses[link.id]?.state === 'connected' ? 'answering' : 'not connected right now'}
            </span>
          </div>
        </div>
      ))}
      <button className="btn btn--ghost btn--sm wconnect__add" onClick={connect}>
        <Plus size={14} strokeWidth={2} />
        Connect a chat app
      </button>
    </section>
  )
}

/* ----------------------------------------------------------------- the Mac */

function MacSection({ worker }: { worker: Worker }): JSX.Element | null {
  const mac = document.body.dataset.platform === 'darwin'
  if (!mac) return null
  const can = worker.access === 'autonomous' ? 'can use' : worker.access === 'safe' ? 'can use, asking you before it changes anything,' : 'can read, but not change,'
  return (
    <section className="wconnect__section">
      <h3 className="wconnect__title">
        On this Mac
        <span>No setup: macOS asks you the first time</span>
      </h3>
      <p className="wconnect__hint">
        {worker.name} {can} Mail, Calendar, Reminders, Notes and your Shortcuts through AppleScript, its own browser, and the files in its folder. Ask it in a message, or put it in a trigger’s
        instructions.
      </p>
    </section>
  )
}

/* --------------------------------------------------------- on its profile */

/** The plugins and triggers a worker has, as facts on its profile, and the way to connect more. */
export function ConnectionFacts({ worker }: { worker: Worker }): JSX.Element {
  const servers = useApp(useShallow((s) => s.mcpServers))
  const usable = servers.filter((s) => s.enabled && (worker.plugins === null || worker.plugins.includes(s.id)))
  const shown = usable.slice(0, 3)
  const triggers = worker.triggers ?? []
  return (
    <>
      {triggers.map((trigger) => (
        <button
          key={trigger.id}
          className="worker-fact worker-fact--app"
          data-status={!trigger.enabled ? 'paused' : trigger.last && !trigger.last.ok ? 'error' : undefined}
          title={trigger.enabled ? (trigger.last && !trigger.last.ok ? trigger.last.summary : `Wakes ${worker.name}: ${triggerText(trigger)}`) : 'Off'}
          onClick={() => openConnect(worker.id)}
        >
          <Zap size={13} strokeWidth={2} />
          {trigger.source === 'github' ? trigger.target : 'Linear'}
          {!trigger.enabled ? ' · off' : trigger.last && !trigger.last.ok ? ' · needs attention' : ''}
        </button>
      ))}
      {shown.map((server) => (
        <button key={server.id} className="worker-fact worker-fact--app" title={`${worker.name} can use ${server.name}`} onClick={() => openConnect(worker.id)}>
          <PluginLogo name={server.name} logo={server.pluginId ? mcpCatalogEntry(server.pluginId)?.logoAssetName : undefined} size={14} />
          {server.name}
        </button>
      ))}
      {usable.length > shown.length && (
        <button className="worker-fact worker-fact--app" onClick={() => openConnect(worker.id)} title={usable.slice(shown.length).map((s) => s.name).join(', ')}>
          +{usable.length - shown.length} more
        </button>
      )}
      <button className="worker-fact worker-fact--app worker-fact--connect" onClick={() => openConnect(worker.id)} title={`What ${worker.name} can use, and what wakes it`}>
        <Plus size={13} strokeWidth={2} />
        Connect
      </button>
    </>
  )
}
