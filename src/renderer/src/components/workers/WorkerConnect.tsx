import { useEffect, useState, type JSX } from 'react'
import { Plus, Trash2, Zap } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { mcpCatalogEntry } from '@shared/mcpCatalog'
import { CHANNEL_LABEL } from '@shared/channels'
import { GITHUB_EVENTS, LINEAR_EVENTS, triggerText, type TriggerEvent, type TriggerSource, type WorkerTrigger } from '@shared/workerTriggers'
import type { LinearStatus } from '@shared/linear'
import type { Worker } from '@shared/workers'
import { useApp } from '../../state/store'
import { Modal, Switch } from '../ui'
import { notify } from '../Notice'
import { PluginLogo } from '../plugins/PluginLogo'
import { PluginCatalog } from '../plugins/PluginCatalog'
import { ChannelLogo } from '../channels/ChannelLogo'
import { useChannels } from '../channels/channelsStore'
import { useWorkers } from './workersStore'
import { WorkerFace } from './WorkerFace'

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

type ConnectTab = 'apps' | 'triggers' | 'chat' | 'mac'

export function WorkerConnectSheet(): JSX.Element | null {
  const id = useWorkers((s) => s.connectFor)
  const worker = useWorkers((s) => (id ? s.workers.find((w) => w.id === id) : undefined))
  const close = (): void => useWorkers.getState().openConnect(null)
  if (!worker) return null
  return (
    <Modal open onClose={close} title={`Connect ${worker.name}`} hideTitle className="modal--apps modal--wconnect">
      <ConnectBody worker={worker} onLeave={close} />
    </Modal>
  )
}

/**
 * One thing at a time, in tabs: the apps it may use (the Connect apps grid,
 * with a switch on each connected app for this worker), what wakes it, the
 * chat apps it answers in, and what it can do on this Mac. A trigger being
 * set up (a suggestion that runs on one) opens on Triggers.
 */
function ConnectBody({ worker, onLeave }: { worker: Worker; onLeave: () => void }): JSX.Element {
  const draft = useWorkers((s) => s.connectDraft) ?? null
  const mac = document.body.dataset.platform === 'darwin'
  const [tab, setTab] = useState<ConnectTab>(draft ? 'triggers' : 'apps')
  const triggers = (worker.triggers ?? []).length
  const tabs: { id: ConnectTab; label: string; count?: number }[] = [
    { id: 'apps', label: 'Apps' },
    { id: 'triggers', label: 'Triggers', count: triggers || undefined },
    { id: 'chat', label: 'Chat apps' },
    ...(mac ? [{ id: 'mac' as const, label: 'This Mac' }] : [])
  ]
  return (
    <div className="wconnect2">
      <header className="wconnect2__head">
        <WorkerFace color={worker.color} shape={worker.shape} size={30} />
        <span className="wconnect2__title" aria-hidden="true">
          Connect {worker.name}
        </span>
      </header>
      <div className="wconnect2__tabs" role="tablist" aria-label={`What ${worker.name} is connected to`}>
        {tabs.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className="wconnect2__tab" onClick={() => setTab(t.id)}>
            {t.label}
            {t.count ? <span className="wconnect2__count">{t.count}</span> : null}
          </button>
        ))}
      </div>
      <div className="wconnect2__body" role="tabpanel" key={tab}>
        {tab === 'apps' && <PluginCatalog variant="dialog" worker={worker} onLeave={onLeave} />}
        {tab === 'triggers' && (
          <div className="wconnect">
            <TriggersSection worker={worker} />
          </div>
        )}
        {tab === 'chat' && (
          <div className="wconnect">
            <ChatAppsSection worker={worker} onLeave={onLeave} />
          </div>
        )}
        {tab === 'mac' && (
          <div className="wconnect">
            <MacSection worker={worker} />
          </div>
        )}
      </div>
    </div>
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
