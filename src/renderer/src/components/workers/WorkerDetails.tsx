import { useEffect, useRef, useState } from 'react'
import { useSideSlide } from '../../lib/sideSlide'
import { useShallow } from 'zustand/react/shallow'
import { AlarmClock, CandlestickChart, HeartPulse, LayoutGrid, Pause, Play, SlidersHorizontal, X } from '../icons'
import { resolveSelection } from '@shared/modelSelection'
import { ENGINE_LABEL } from '@shared/engines'
import { CHANNEL_LABEL } from '@shared/channels'
import { workerAppsEnabled } from '@shared/workerApps'
import { TRADING_DESK, WORKER_ACCESS, relativeTime, runningThreads, workerMood, type Worker, type WorkerRoutine } from '@shared/workers'
import type { McpServer } from '@shared/types'
import { useApp } from '../../state/store'
import { useTradingOn } from '../trading/useTradingOn'
import { Segmented, Switch } from '../ui'
import { ModelSelect } from '../composer/ModelSelect'
import { ChannelLogo } from '../channels/ChannelLogo'
import { useChannels } from '../channels/channelsStore'
import { useComputerLease, workerComputerStatus } from '../computer/useComputerLease'
import { WorkerFace } from './WorkerFace'
import { WorkerBrowserFact, WorkerMemory, WorkerTeachFact } from './WorkerAutonomy'
import { ConnectionFacts } from './WorkerConnect'
import { AppFacts } from './WorkerApps'
import { useWorkers } from './workersStore'
import { WorkerSettingsTab } from './WorkerSettings'
import { WorkerVoiceRow } from './call/SideVoice'
import { WorkerSuggestions } from './WorkerSuggestions'
import { WorkerLibrary } from './WorkerLibrary'

/**
 * The Details panel beside a worker's page: who it is, what it is doing, the
 * routines that wake it, the model it thinks with, what it is connected to,
 * every setting it has (Settings: change any of it right here), what it has
 * made (Library), and its memory. This was the profile at the top of the
 * thread; moving it out lets the conversation start at the top, as in a chat.
 * Settings opens from the sliders button in the bar, which leaves three tabs
 * that fit the panel's width.
 */
export function WorkerDetailsPanel({ worker, enter = false, closing = false }: { worker: Worker; enter?: boolean; closing?: boolean }): JSX.Element {
  const panel = useRef<HTMLElement>(null)
  useSideSlide(panel, enter, closing)
  const { now, setDetailsOpen } = useWorkers(useShallow((s) => ({ now: s.now, setDetailsOpen: s.setDetailsOpen })))
  const [tab, setTab] = useState<'details' | 'library' | 'settings' | 'memory'>('details')
  const mood = workerMood(worker, now)
  return (
    <aside ref={panel} className="browser worker-details" aria-label={`${worker.name}’s details`} style={{ ['--worker' as string]: worker.color }}>
      <div className="worker-details__bar">
        <button
          className="wk-round"
          data-active={tab === 'settings' || undefined}
          onClick={() => setTab(tab === 'settings' ? 'details' : 'settings')}
          aria-label={`${worker.name}’s settings`}
          title={`Change anything about ${worker.name}: name, look, instructions, model, engine, freedom, plugins, limits`}
        >
          <SlidersHorizontal size={15} strokeWidth={1.9} />
        </button>
        <button className="wk-round" onClick={() => setDetailsOpen(false)} aria-label="Close details" title="Close details">
          <X size={16} strokeWidth={1.9} />
        </button>
      </div>
      <div className="worker-details__body scroll">
        <div className="worker-details__hero">
          <WorkerFace
            color={worker.color}
            shape={worker.shape}
            mood={mood}
            size={84}
            follow
            reactOnClick
            busy={worker.status === 'working'}
            attention={worker.asks.length > 0}
            nudge={worker.inbox.length}
          />
          <h2 className="worker-details__name">{worker.name}</h2>
          {worker.purpose && <p className="worker-details__purpose">{worker.purpose}</p>}
        </div>
        <div className="worker-details__tabs">
          <Segmented
            value={tab}
            onChange={setTab}
            options={[
              { value: 'details', label: 'Details' },
              { value: 'library', label: 'Library' },
              { value: 'memory', label: 'Memory' }
            ]}
          />
        </div>
        {tab === 'details' ? (
          <DetailsTab worker={worker} now={now} />
        ) : tab === 'library' ? (
          <WorkerLibrary worker={worker} now={now} />
        ) : tab === 'settings' ? (
          <WorkerSettingsTab worker={worker} />
        ) : (
          <MemoryTab worker={worker} now={now} />
        )}
      </div>
    </aside>
  )
}

function DetailsTab({ worker, now }: { worker: Worker; now: number }): JSX.Element {
  const { wake, setPaused, openEditor, setAppsFor } = useWorkers(
    useShallow((s) => ({ wake: s.wake, setPaused: s.setPaused, openEditor: s.openEditor, setAppsFor: s.setAppsFor }))
  )
  const status = worker.paused ? 'paused' : worker.status
  const beat = worker.heartbeat.nextAt !== null && !worker.paused ? worker.heartbeat : null
  return (
    <>
      <WorkerSuggestions worker={worker} />
      <section className="wd-section">
        <h3 className="wd-section__title">Status</h3>
        <div className="wd-card">
          <div className="wd-row">
            <span className="wd-row__lead" data-status={status}>
              <span className="status-dot motion" />
            </span>
            <span className="wd-row__text">
              <span className="wd-row__title">{statusLine(worker)}</span>
              {beat && (
                <span className="wd-row__sub" title={beat.note || undefined}>
                  <HeartPulse size={12} strokeWidth={2} />
                  {beat.everyMs ? `Every ${Math.round(beat.everyMs / 60_000)} min, next ${relativeTime(beat.nextAt!, now)}` : `Wakes ${relativeTime(beat.nextAt!, now)}`}
                  {beat.note ? ` · ${beat.note}` : ''}
                </span>
              )}
            </span>
          </div>
          <ComputerRow workerId={worker.id} />
          <div className="wd-actions">
            {!worker.paused && !worker.runningMessageId && (
              <button className="wd-btn" onClick={() => void wake(worker.id)} title={`Wake ${worker.name} now and have it check in`}>
                <AlarmClock size={14} strokeWidth={1.9} />
                Check in
              </button>
            )}
            <button
              className="wd-btn"
              onClick={() => (worker.budgetHold ? openEditor(worker.id) : void setPaused(worker.id, !worker.paused))}
              title={worker.budgetHold ? `${worker.name} reached its spend cap: raise it to let it work again` : worker.paused ? `Let ${worker.name} work again` : `Pause ${worker.name}: no heartbeats, mail waits`}
            >
              {worker.paused ? <Play size={14} strokeWidth={1.9} /> : <Pause size={14} strokeWidth={1.9} />}
              {worker.paused ? 'Resume' : 'Pause'}
            </button>
          </div>
        </div>
      </section>

      <Routines worker={worker} now={now} />

      <section className="wd-section">
        <h3 className="wd-section__title">Model</h3>
        <div className="wd-card">
          <ModelRow worker={worker} />
          {/* What it sounds like when you talk to it (a voice chat). */}
          <WorkerVoiceRow worker={worker} />
          <div className="wd-row wd-row--split">
            <span className="wd-row__title">Freedom</span>
            <span className="wd-row__value" title={WORKER_ACCESS.find((a) => a.id === worker.access)?.description}>
              {WORKER_ACCESS.find((a) => a.id === worker.access)?.label ?? worker.access}
            </span>
          </div>
          <TradingRow worker={worker} />
          <CreatorRow worker={worker} />
        </div>
      </section>

      <section className="wd-section">
        <h3 className="wd-section__title">Connected</h3>
        <div className="wd-card">
          <div className="wd-facts">
            <ConnectedApps worker={worker} />
            <ConnectionFacts worker={worker} />
            <AppFacts worker={worker} />
            <WorkerBrowserFact worker={worker} />
            <WorkerTeachFact worker={worker} />
          </div>
          {/* Its plugins and triggers are the Connect fact above; the apps it handles have their own sheet. */}
          {workerAppsEnabled() && (
            <div className="wd-actions">
              <button className="wd-btn" onClick={() => setAppsFor(worker.id)} title={`The apps ${worker.name} handles for you: link, sign in, unlink`}>
                <LayoutGrid size={14} strokeWidth={1.9} />
                Apps
              </button>
            </div>
          )}
        </div>
      </section>
    </>
  )
}

function MemoryTab({ worker, now }: { worker: Worker; now: number }): JSX.Element {
  return (
    <>
      {worker.personality && (
        <section className="wd-section">
          <h3 className="wd-section__title">Personality</h3>
          <div className="wd-card">
            <p className="wd-quote">“{worker.personality}”</p>
          </div>
        </section>
      )}
      <section className="wd-section">
        <h3 className="wd-section__title">What it keeps in mind</h3>
        <div className="wd-card wd-card--memory">
          <WorkerMemory worker={worker} now={now} />
        </div>
      </section>
    </>
  )
}

/** Its routines, each with a switch: paused routines skip their runs and pick up at the next slot (the same switch as Automations). */
function Routines({ worker, now }: { worker: Worker; now: number }): JSX.Element {
  const routines = worker.routines ?? []
  const [error, setError] = useState<string | null>(null)
  const toggle = (routine: WorkerRoutine, on: boolean): void => {
    setError(null)
    window.api.workers.setRoutinePaused(worker.id, routine.id, !on).catch((e: Error) => setError(e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')))
  }
  return (
    <section className="wd-section">
      <h3 className="wd-section__title">Routines</h3>
      <div className="wd-card">
        {routines.length === 0 ? (
          <p className="wd-empty">
            None yet. Ask {worker.name} to do something on a schedule, like “every weekday at 8 AM”, and it sets one up.
          </p>
        ) : (
          routines.map((routine) => {
            const last = routine.runs[routine.runs.length - 1]
            return (
              <div key={routine.id} className="wd-row wd-row--split" title={routine.task}>
                <span className="wd-row__text">
                  <span className="wd-row__title">{routine.name}</span>
                  <span className="wd-row__sub">
                    {routine.paused ? 'Paused' : `${routineWhen(routine)}, next ${relativeTime(routine.nextAt, now)}`}
                    {last && !last.ok ? ' · last run failed' : ''}
                  </span>
                </span>
                <Switch checked={!routine.paused} onChange={(on) => toggle(routine, on)} label={`${routine.name} on`} />
              </div>
            )
          })
        )}
        {error && (
          <p className="wd-empty" role="alert">
            Couldn’t change it: {error}
          </p>
        )}
      </div>
    </section>
  )
}

/** "Every weekday at 8:00"-style wording, kept to what a routine stores: a daily time or an interval. */
function routineWhen(routine: WorkerRoutine): string {
  if (routine.daily) return `Daily at ${routine.daily}`
  const minutes = Math.round((routine.everyMs ?? 0) / 60_000)
  if (minutes >= 1440 && minutes % 1440 === 0) return minutes === 1440 ? 'Every day' : `Every ${minutes / 1440} days`
  if (minutes >= 60 && minutes % 60 === 0) return minutes === 60 ? 'Every hour' : `Every ${minutes / 60} hours`
  return `Every ${minutes} min`
}

/** The model it thinks with, picked here as in its composer. */
function ModelRow({ worker }: { worker: Worker }): JSX.Element {
  const save = useWorkers((s) => s.save)
  const providers = useApp((s) => s.providers)
  const chatModel = useApp((s) => s.currentModel()?.label)
  // A pinned model that's gone says so rather than pretending to run.
  const pinned = worker.model ? resolveSelection(worker.model, providers) : null
  const native = !worker.engine || worker.engine === 'native'
  return (
    <div className="wd-row wd-row--split" title={pinned?.reason ?? undefined}>
      <span className="wd-row__title">Model</span>
      <ModelSelect
        variant="chip"
        engine={worker.engine ?? 'native'}
        label={`${worker.name}’s model`}
        value={worker.model}
        defaultLabel={native ? 'Auto' : `${ENGINE_LABEL[worker.engine!]}’s default`}
        defaultNote={native ? chatModel : undefined}
        onChange={(ref) =>
          void save({
            id: worker.id,
            name: worker.name,
            color: worker.color,
            personality: worker.personality,
            purpose: worker.purpose,
            model: ref && ref.modelId ? { providerId: ref.providerId ?? worker.engine ?? 'native', modelId: ref.modelId } : null
          })
        }
      />
    </div>
  )
}

/** "the trading desk", "Robinhood", or the name of a server the user added. */
function tradingAccountName(via: string, servers: McpServer[]): string {
  if (via === TRADING_DESK) return 'the trading desk'
  return servers.find((s) => s.id === via)?.name ?? 'a removed account'
}

function TradingRow({ worker }: { worker: Worker }): JSX.Element | null {
  const servers = useApp((s) => s.mcpServers)
  const { on } = useTradingOn()
  if (!worker.trading || !on) return null
  return (
    <div className="wd-row" title={worker.trading.strategy || undefined}>
      <span className="wd-row__lead">
        <CandlestickChart size={14} strokeWidth={2} />
      </span>
      <span className="wd-row__text">
        <span className="wd-row__title">Trades on {tradingAccountName(worker.trading.via, servers)}</span>
        <span className="wd-row__sub">
          Every {worker.trading.everyMinutes} min while the market is open · {worker.trading.autoPlace ? 'places orders itself' : 'asks before each order'}
        </span>
      </span>
    </div>
  )
}

function CreatorRow({ worker }: { worker: Worker }): JSX.Element | null {
  const creator = useWorkers((s) => (worker.createdBy ? s.workers.find((w) => w.id === worker.createdBy) : null))
  if (!creator) return null
  return (
    <div className="wd-row wd-row--split">
      <span className="wd-row__title">Created by</span>
      <span className="wd-row__value">
        <WorkerFace color={creator.color} shape={creator.shape} size={16} />
        {creator.name}
      </span>
    </div>
  )
}

/** "Using the computer" or "Waiting for the computer — Nova is using it": the computer has one pointer, and one run holds it at a time. */
function ComputerRow({ workerId }: { workerId: string }): JSX.Element | null {
  const lease = useComputerLease()
  const status = workerComputerStatus(lease, workerId)
  if (!status) return null
  return (
    <div className="wd-row">
      <span className="wd-row__lead" data-status={status.kind === 'using' ? 'working' : 'paused'}>
        <span className="status-dot motion" />
      </span>
      <span className="wd-row__text">
        <span className="wd-row__title">{status.text}</span>
      </span>
    </div>
  )
}

/** Settings → Chat apps, with this worker chosen for the next connection. */
export function connectApp(workerId: string): void {
  useChannels.getState().focusWorker(workerId)
  useApp.getState().setSettingsPage('chat-apps')
}

/** The chat apps this worker answers in, as facts. */
function ConnectedApps({ worker }: { worker: Worker }): JSX.Element | null {
  const { links, statuses, init } = useChannels(useShallow((s) => ({ links: s.links, statuses: s.statuses, init: s.init })))
  useEffect(() => {
    void init()
  }, [init])
  const mine = links.filter((l) => l.workerId === worker.id && l.enabled)
  if (mine.length === 0) return null
  return (
    <>
      {mine.map((link) => (
        <button
          key={link.id}
          className="worker-fact worker-fact--app"
          title={statuses[link.id]?.state === 'connected' ? `Answers in ${CHANNEL_LABEL[link.kind]}` : `${CHANNEL_LABEL[link.kind]} isn’t connected right now`}
          onClick={() => connectApp(worker.id)}
        >
          <ChannelLogo kind={link.kind} size={14} />
          {link.account ?? CHANNEL_LABEL[link.kind]}
          {statuses[link.id]?.state === 'scan' ? ' · scan to link' : statuses[link.id]?.state !== 'connected' ? ' · offline' : ''}
        </button>
      ))}
    </>
  )
}

/**
 * What the worker is doing — the heartbeat has its own line under it, so
 * unlike `describeWorker` this never falls back to the schedule.
 */
export function statusLine(worker: Worker): string {
  if (worker.paused) return worker.budgetHold ? 'Paused: spend cap reached' : 'Paused'
  if (worker.status === 'working') return runningThreads(worker) > 1 ? `${worker.activity || 'Working…'} · ${runningThreads(worker)} tasks running` : worker.activity || 'Working…'
  if (worker.queued) return `Queued — ${worker.queued}`
  if (worker.status === 'failed') return worker.lastError ? `Stopped: ${worker.lastError}` : 'Last task failed'
  if (worker.inbox.length > 0) return `${worker.inbox.length} message${worker.inbox.length === 1 ? '' : 's'} waiting`
  if (worker.lastRunAt === null) return 'Ready for its first job'
  // What it said it is doing comes first; the first line of its last reply
  // only when nothing is live, or the Status repeats the thread beside it.
  if (worker.activity && !worker.activityFromReply) return worker.activity
  if (worker.asks?.length) return worker.asks.length === 1 ? 'Has a question for you' : `Has ${worker.asks.length} questions for you`
  // A job or a watch wakes it, so it isn't asleep until the user writes.
  const jobs = (worker.jobs ?? []).filter((j) => j.endedAt === null)
  if (jobs.length > 0) return jobs.length === 1 ? `Waiting on ${jobs[0].name}` : `Waiting on ${jobs.length} jobs`
  const watches = worker.watches ?? []
  if (watches.length > 0) return watches.length === 1 ? `Watching ${watches[0].name}` : `Watching ${watches.length} things`
  if (worker.activity) return worker.activity === 'Stopped' ? 'You stopped its last task' : worker.activity
  return worker.heartbeat.nextAt === null ? 'Asleep until you write' : 'Waiting for its next heartbeat'
}
