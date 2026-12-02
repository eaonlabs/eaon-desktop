import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import {
  CandlestickChart,
  AlarmClock,
  ArrowLeft,
  Clock,
  Copy,
  Eraser,
  FileDown,
  FileText,
  FileUp,
  FolderOpen,
  HeartPulse,
  History,
  LayoutGrid,
  MessagesSquare,
  MonitorPlay,
  MoreHorizontal,
  Pause,
  PencilLine,
  Play,
  Plus,
  Trash2,
  Users,
  X,
  Zap
} from 'lucide-react'
import { resolveSelection } from '@shared/modelSelection'
import { ENGINE_LABEL } from '@shared/engines'
import { useApp } from '../../state/store'
import { setVeil } from '../../lib/veil'
import { useTradingOn } from '../trading/useTradingOn'
import { TopBar } from '../TopBar'
import { MessageRow } from '../ChatView'
import { RowBoundary } from '../ErrorBoundary'
import { ContextMenu } from '../Sidebar'
import { Modal } from '../ui'
import { WorkerFace } from './WorkerFace'
import { WorkerEditor } from './WorkerEditor'
import { WorkerAsks, WorkerBrowserFact, WorkerGoalBanner, WorkerMemory, WorkerTeachFact } from './WorkerAutonomy'
import { WorkerComposer } from './WorkerComposer'
import { RoomEditor, RoomPage, TeamDialog } from './WorkerRooms'
import { ThreadTabs } from './WorkerThreads'
import { useWorkers } from './workersStore'
import { useComputerLease, workerComputerStatus } from '../computer/useComputerLease'
import { fileName, fileUrl, isImagePath } from '../../lib/files'
import { MAIN_THREAD, MAX_WORKERS, TRADING_DESK, describeWorker, relativeTime, runningThreads, threadKey, workerMood, type Worker, type WorkerThreadInfo } from '@shared/workers'
import type { McpServer } from '@shared/types'
import { CHANNEL_LABEL } from '@shared/channels'
import { ChannelLogo } from '../channels/ChannelLogo'
import { useChannels } from '../channels/channelsStore'
import { ConnectionFacts, openConnect, WorkerConnectSheet } from './WorkerConnect'
import { WorkerCreate } from './WorkerCreate'
import { TeamDecisions } from './TeamDecisions'
import { VaultPage } from './WorkerVault'
import { SignInSheet, WorkerThreadContext } from './WorkerCards'
import { CardDeckContext, useCardDeck } from './WorkerUi'
import { WorkerHoldBanner } from './WorkerLimits'
import { duplicateWorker, exportWorker, WorkerImport } from './WorkerTransfer'
import { WorkerVersions } from './WorkerVersions'
import { AppFacts, WorkerAppsSheet } from './WorkerApps'
import { MentionContext, mentionValue } from '../agent/Markdown'
import { workerAppsEnabled } from '@shared/workerApps'
import { AgentInbox } from '../agentUi/AgentInbox'

/**
 * The Workers tab: the team at a glance, or one worker's page — its face, its
 * conversation and threads, and a box to write to them. Workers run in the main process;
 * everything here is a view onto them.
 */
export function WorkersView(): JSX.Element {
  const { selectedId, selectedRoomId, editing, roomEditor, teamDialog, workers, rooms, creating, vaultOpen, inboxOpen } = useWorkers(
    useShallow((s) => ({
      creating: s.creating,
      vaultOpen: s.vaultOpen,
      inboxOpen: s.inboxOpen,
      selectedId: s.selectedId,
      selectedRoomId: s.selectedRoomId,
      editing: s.editing,
      roomEditor: s.roomEditor,
      teamDialog: s.teamDialog,
      workers: s.workers,
      rooms: s.rooms
    }))
  )
  const worker = workers.find((w) => w.id === selectedId) ?? null
  const room = rooms.find((r) => r.id === selectedRoomId) ?? null
  return (
    <>
      {room ? <RoomPage key={room.id} room={room} /> : worker ? <WorkerPage key={worker.id} worker={worker} /> : creating ? <WorkerCreate /> : vaultOpen && workerAppsEnabled() ? <VaultPage /> : inboxOpen ? <AgentInbox /> : <Team />}
      {editing && <WorkerEditor workerId={editing.workerId} />}
      <SignInSheet />
      <WorkerAppsSheet />
      <WorkerConnectSheet />
      {roomEditor && <RoomEditor roomId={roomEditor.roomId} />}
      {teamDialog && <TeamDialog />}
      <WorkerImport />
    </>
  )
}

/* ------------------------------------------------------------------ Team */

function Team(): JSX.Element {
  const { workers, ready, error, init, openEditor, select, now, openTeamDialog, setImportOpen } = useWorkers(
    useShallow((s) => ({
      workers: s.workers,
      ready: s.ready,
      error: s.error,
      init: s.init,
      openEditor: s.openEditor,
      select: s.select,
      now: s.now,
      openTeamDialog: s.openTeamDialog,
      setImportOpen: s.setImportOpen
    }))
  )
  const working = workers.filter((w) => w.status === 'working').length

  return (
    <div className="page">
      <TopBar
        variant="page__bar"
        right={
          workers.length > 0 && workers.length < MAX_WORKERS ? (
            <div className="chat-header__actions">
              <button className="header-btn" onClick={() => setImportOpen(true)} title="Make a worker from a setup file you exported from Eaon">
                <FileUp size={14} strokeWidth={2} />
                <span>Import</span>
              </button>
              <button className="header-btn" onClick={() => openTeamDialog(true)} title="Several specialists and a group chat, in one go">
                <Users size={14} strokeWidth={2} />
                <span>New team</span>
              </button>
              {/* Named for when a narrow window leaves only the icon. */}
              <button className="header-btn" onClick={() => openEditor(null)} aria-label="New worker" title="A new worker: a name, a colour, a personality and a job">
                <Plus size={14} strokeWidth={2} />
                <span>New worker</span>
              </button>
            </div>
          ) : null
        }
      />
      <div className="page__scroll scroll">
        <div className="page__inner page__inner--wide team">
          {!ready ? (
            error && (
              <div className="empty-state" role="alert">
                <div className="empty-state__title">Your team couldn’t be loaded</div>
                <div className="empty-state__body">{error}</div>
                <button className="btn" onClick={() => void init()}>
                  Try again
                </button>
              </div>
            )
          ) : workers.length === 0 ? (
            <TeamEmpty onCreate={() => openEditor(null)} onTeam={() => openTeamDialog(true)} onImport={() => setImportOpen(true)} />
          ) : (
            <>
              <h1 className="page__title">Your team</h1>
              <p className="page__subtitle">
                {working > 0
                  ? `${working} of ${workers.length} working right now.`
                  : `${workers.length} worker${workers.length === 1 ? '' : 's'}, standing by.`}{' '}
                Each keeps its own conversation with you plus a thread per routine and task, wakes itself up when something needs checking, and hands work to the others. Up to 4 tasks run at the same time; the rest wait their turn and say so.
              </p>
              <BackgroundHint />
              <TeamDecisions workers={workers} />
              <div className="team__grid">
                {workers.map((worker, index) => (
                  <WorkerCard key={worker.id} worker={worker} now={now} index={index} onOpen={() => select(worker.id)} />
                ))}
                {workers.length < MAX_WORKERS && (
                  <button className="worker-card worker-card--new" onClick={() => openEditor(null)} style={{ ['--i' as string]: workers.length }}>
                    <span className="worker-card__new-ring">
                      <Plus size={22} strokeWidth={1.8} />
                    </span>
                    <span className="worker-card__name">New worker</span>
                    <span className="worker-card__purpose">Give it a name, a colour, a personality and a job.</span>
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function TeamEmpty({ onCreate, onTeam, onImport }: { onCreate: () => void; onTeam: () => void; onImport: () => void }): JSX.Element {
  return (
    <div className="team-empty">
      <div className="team-empty__faces" aria-hidden="true">
        <WorkerFace color="#8E5CE6" shape="ghost" mood="happy" size={56} />
        <WorkerFace color="#3E86C6" shape="blob" mood="neutral" size={84} follow reactOnClick />
        <WorkerFace color="#EE8A36" shape="gem" mood="thinking" size={56} />
      </div>
      <h1 className="team-empty__title">Meet Eaon Workers</h1>
      <p className="team-empty__text">
        Workers are agents that live on your computer and keep going around the clock. Give one a job — watching a training
        run, tidying your inbox, researching every morning — and it schedules its own check-ins, keeps its notes, works on
        several things at once, each in a thread of its own, and asks its teammates for help when a job is bigger than one worker.
      </p>
      <div className="team-empty__actions">
        <button className="btn btn--primary btn--lg" onClick={onCreate}>
          <Plus size={16} strokeWidth={2} />
          Create your first worker
        </button>
        <button className="btn btn--lg" onClick={onTeam}>
          <Users size={16} strokeWidth={2} />
          Start a team
        </button>
        <button className="btn btn--lg" onClick={onImport}>
          <FileUp size={16} strokeWidth={2} />
          Import a worker
        </button>
      </div>
    </div>
  )
}

/**
 * Workers only run while Eaon does. With the window closed that is still the
 * case on macOS, but after a quit or a restart they wait for the next launch —
 * unless background mode starts Eaon at login.
 */
/** True while the workers run on a linked worker computer (Settings → Worker computer), not here. */
function useWorkersElsewhere(): boolean {
  const [elsewhere, setElsewhere] = useState(false)
  useEffect(() => {
    const update = (host: { host: unknown; enabled: boolean }): void => setElsewhere(Boolean(host.host) && host.enabled)
    void window.api.workerHost.state().then(update)
    return window.api.workerHost.onState(update)
  }, [])
  return elsewhere
}

function BackgroundHint(): JSX.Element | null {
  const [state, setState] = useState<{ supported: boolean; enabled: boolean } | null>(null)
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem('eaon.workers.bgHint') === 'dismissed'
    } catch {
      return false
    }
  })
  // Workers on a worker computer don't depend on this one running at all.
  const elsewhere = useWorkersElsewhere()
  useEffect(() => {
    void window.api.app.background().then(setState)
  }, [])
  if (!state?.supported || state.enabled || dismissed || elsewhere) return null
  return (
    <div className="team-hint">
      <Clock size={15} strokeWidth={1.9} />
      <span>Workers keep going while Eaon is open, even with its window closed. To have them start again after a restart, let Eaon run in the background.</span>
      <button className="btn btn--sm" onClick={() => void window.api.app.setBackground(true).then(setState)}>
        Run in background
      </button>
      <button
        className="icon-btn"
        aria-label="Dismiss"
        onClick={() => {
          setDismissed(true)
          try {
            localStorage.setItem('eaon.workers.bgHint', 'dismissed')
          } catch {
            /* private storage — the hint just comes back next time */
          }
        }}
      >
        <X size={14} strokeWidth={2} />
      </button>
    </div>
  )
}

function WorkerCard({ worker, now, index, onOpen }: { worker: Worker; now: number; index: number; onOpen: () => void }): JSX.Element {
  const mood = workerMood(worker, now)
  return (
    <button className="worker-card" data-status={worker.status} onClick={onOpen} style={{ ['--i' as string]: index }}>
      <span className="worker-card__face">
        <WorkerFace
          color={worker.color} shape={worker.shape}
          mood={mood}
          size={72}
          follow
          enter
          busy={worker.status === 'working'}
          attention={worker.asks.length > 0}
          nudge={worker.inbox.length}
          title={`${worker.name} looks ${mood}`}
        />
        {worker.unread > 0 && <span className="unread-badge worker-card__badge">{worker.unread > 9 ? '9+' : worker.unread}</span>}
      </span>
      <span className="worker-card__name">{worker.name}</span>
      <span className="worker-card__purpose">{worker.purpose || 'No purpose yet'}</span>
      <span className="worker-card__status" data-status={worker.paused ? 'paused' : worker.status}>
        <span className="status-dot" />
        <span className="worker-card__status-text">{describeWorker(worker, now)}</span>
      </span>
    </button>
  )
}

/* ------------------------------------------------------------------ Worker page */

function WorkerPage({ worker }: { worker: Worker }): JSX.Element {
  const { threads, select, now, markRead, openThread } = useWorkers(
    useShallow((s) => ({ threads: s.threads, select: s.select, now: s.now, markRead: s.markRead, openThread: s.openThread[worker.id] }))
  )
  // The thread on screen: the main one, a side thread, or a new task being written.
  const info = openThread && openThread !== MAIN_THREAD && openThread !== 'new' ? worker.threads.find((t) => t.id === openThread) : undefined
  const active = openThread === 'new' ? 'new' : info ? info.id : MAIN_THREAD
  const isMain = active === MAIN_THREAD
  const thread = active === 'new' ? { workerId: worker.id, messages: [], summary: null } : threads[threadKey(worker.id, active)]
  // What the thread already held when it was opened draws in place; only what arrives while it
  // is open rises in (and its cards and reactions with it), as in a chat (ChatView's Conversation).
  const opened = useRef<{ key: string; ids: Set<string> | null }>({ key: '', ids: null })
  const openedKey = `${worker.id}#${active}`
  if (opened.current.key !== openedKey) opened.current = { key: openedKey, ids: null }
  if (opened.current.ids === null && thread) opened.current.ids = new Set(thread.messages.map((m) => m.id))
  const runningId = isMain ? worker.runningMessageId : (info?.runningMessageId ?? null)
  const inbox = isMain ? worker.inbox : (info?.inbox ?? [])
  const unread = isMain ? worker.unread - worker.threads.reduce((n, t) => n + t.unread, 0) : (info?.unread ?? 0)
  const mood = workerMood(worker, now)
  const scroller = useRef<HTMLDivElement>(null)
  const following = useRef(true)

  useEffect(() => {
    if (!thread && active !== 'new') void useWorkers.getState().loadThread(worker.id, active)
  }, [thread, worker.id, active])

  // Main holds back this worker's banners only while its page is on screen:
  // leaving it (another worker, the team, another tab) says so.
  useEffect(() => {
    void window.api.workers.viewing(worker.id)
    return () => void window.api.workers.viewing(null)
  }, [worker.id])

  // Reading the page is reading the thread on it.
  useEffect(() => {
    if (unread > 0 && active !== 'new') markRead(worker.id, active)
  }, [unread, worker.id, active, markRead])

  // A turn running in the thread on screen; the worker's other threads may be working too.
  const working = runningId !== null
  const asks = worker.asks ?? []

  useLayoutEffect(() => {
    const node = scroller.current
    if (node && following.current) node.scrollTop = node.scrollHeight
  }, [thread?.messages, inbox.length, asks.length, working])

  const queued = inbox.filter((mail) => mail.from === 'user')
  // Colleagues' names in its replies show in their colours, with their faces.
  // Keyed on what the names look like, not the workers: those change with every status update
  // while a colleague runs, and a new context would redraw every block of the thread.
  const looks = useWorkers((s) =>
    JSON.stringify(s.workers.filter((w) => w.id !== worker.id).map((w) => ({ name: w.name, color: w.color, shape: w.shape })))
  )
  const mentions = useMemo(() => mentionValue(JSON.parse(looks)), [looks])
  const threadContext = useMemo(() => ({ workerId: worker.id, threadId: active === 'new' ? MAIN_THREAD : active }), [worker.id, active])
  // The cards the worker keeps in this thread (show_ui with an id), each drawn where it first appeared, as it is now.
  const cardDeck = useCardDeck(thread?.messages)

  // Scrolled off the top: Chat's veil of graded blur builds over what passes
  // under the top bar and the name pill (see ChatView).
  const veil = useRef<HTMLDivElement>(null)
  const showVeil = (top: number): void => {
    const over = (distance: number): string => {
      const t = Math.min(1, Math.max(0, top / distance))
      return (t * t * (3 - 2 * t)).toFixed(3)
    }
    setVeil(veil.current, over(140))
    scroller.current?.style.setProperty('--veil', over(48))
  }
  useLayoutEffect(() => {
    showVeil(scroller.current?.scrollTop ?? 0)
  })

  return (
    <>
      <TopBar
        className="chat-header--float"
        left={
          <>
            <button className="header-btn worker-back" onClick={() => select(null)} title="Back to the team" aria-label="Back to the team">
              <ArrowLeft size={14} strokeWidth={2} />
              <span>Team</span>
            </button>
          </>
        }
        right={<WorkerActions worker={worker} />}
      />
      <ThreadTabs worker={worker} active={active} />

      <div ref={veil} className="scroll-veil scroll-veil--worker" aria-hidden="true">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <span key={i} style={{ ['--i' as string]: i }} />
        ))}
      </div>
      <WorkerPill worker={worker} mood={mood} onClick={() => scroller.current?.scrollTo({ top: 0, behavior: 'smooth' })} />

      <div
        ref={scroller}
        className="thread thread--worker scroll"
        onScroll={(e) => {
          const node = e.currentTarget
          following.current = node.scrollHeight - node.scrollTop - node.clientHeight < 8
          showVeil(node.scrollTop)
        }}
        onWheel={(e) => {
          if (e.deltaY < 0) following.current = false
        }}
      >
        <WorkerThreadContext.Provider value={threadContext}>
        <CardDeckContext.Provider value={cardDeck}>
        <MentionContext.Provider value={mentions}>
        <div className="thread__inner thread__inner--worker" style={{ ['--worker' as string]: worker.color }}>
          {isMain ? <WorkerProfile worker={worker} now={now} mood={mood} /> : <ThreadHeader worker={worker} info={info} />}
          {thread?.summary && (
            <div className="worker-compacted">
              <span>Earlier messages were summarised to keep {worker.name}’s thread light.</span>
            </div>
          )}
          {isMain && thread && thread.messages.length === 0 && worker.inbox.length === 0 && (
            <p className="worker-first-job">
              Send {worker.name} its first job below. It takes it from there — scheduling its own check-ins and asking the team
              for help when it needs to.
            </p>
          )}
          {thread?.messages.map((message, index) => {
            const stamp = timeStamp(message.createdAt, index > 0 ? thread.messages[index - 1].createdAt : null, now)
            return (
              <RowBoundary key={message.id} item={message}>
                {stamp && <div className="thread-time">{stamp}</div>}
                <MessageRow message={message} streaming={message.id === runningId} quietWhenEmpty bubbles fresh={!opened.current.ids?.has(message.id)} />
              </RowBoundary>
            )
          })}
          {queued.map((mail) => (
            <div key={mail.id} className="msg-row msg-user-block msg-row--queued">
              {/* Mail saved by an older build can be missing its file list. */}
              {(mail.files ?? []).length > 0 && (
                <div className="msg-attachments" data-align="end">
                  {mail.files.map((path) =>
                    isImagePath(path) ? (
                      <span key={path} className="msg-attachment msg-attachment--media">
                        <img src={fileUrl(path)} alt={fileName(path)} />
                      </span>
                    ) : (
                      <span key={path} className="msg-attachment msg-attachment--file">
                        <FileText size={15} strokeWidth={1.8} />
                        <span>{fileName(path)}</span>
                      </span>
                    )
                  )}
                </div>
              )}
              {mail.text && <div className="msg--user">{mail.text}</div>}
              <span className="msg__queued">
                <Clock size={11} strokeWidth={2.2} />
                {runningId
                  ? `Queued — ${worker.name} reads this when it finishes what it’s doing here`
                  : worker.queued
                    ? `Queued — ${worker.queued}`
                    : worker.paused
                      ? `Waiting — ${worker.name} is paused`
                      : 'Delivering…'}
              </span>
            </div>
          ))}
          {working && <WorkerWorking worker={worker} mood={mood} activity={isMain ? worker.activity : (info?.activity ?? '')} />}
          {/* Its questions sit in the thread, where it asked them, as cards to answer. */}
          <WorkerAsks worker={worker} />
        </div>
        </MentionContext.Provider>
        </CardDeckContext.Provider>
        </WorkerThreadContext.Provider>
      </div>

      <div className="composer-dock">
        {/* Pinned like Chat's goal: the composer's width, with a gap above it. */}
        {isMain && (
          <div className="composer-dock__pinned">
            <WorkerGoalBanner worker={worker} now={now} />
          </div>
        )}
        <WorkerComposer key={active} worker={worker} threadId={active} />
      </div>
    </>
  )
}

/**
 * Its face and name in a pill under the top bar, over the thread: the thread
 * scrolls under both, behind the veil's blur.
 */
function WorkerPill({ worker, mood, onClick }: { worker: Worker; mood: ReturnType<typeof workerMood>; onClick: () => void }): JSX.Element {
  return (
    <div className="worker-pill-bar">
      <button className="worker-pill" onClick={onClick} title={`${worker.name} — back to the top`}>
        <WorkerFace color={worker.color} shape={worker.shape} mood={mood} size={22} busy={worker.status === 'working'} />
        <span className="worker-pill__name">{worker.name}</span>
      </button>
    </div>
  )
}

/** At the foot of the thread while a turn runs: its face at work, and what it is doing. */
function WorkerWorking({ worker, mood, activity }: { worker: Worker; mood: ReturnType<typeof workerMood>; activity: string }): JSX.Element {
  return (
    <div className="worker-working" role="status">
      <WorkerFace color={worker.color} shape={worker.shape} mood={mood} size={22} busy />
      <span className="worker-working__text">
        <span className="worker-working__name step-shimmer">{worker.name} is working</span>
        {activity && <span className="worker-working__activity"> · {activity}</span>}
      </span>
    </div>
  )
}

const THREAD_KIND: Record<WorkerThreadInfo['kind'], string> = {
  task: 'A task beside the main conversation',
  routine: 'Each run of this routine lands here',
  delegation: 'A job a colleague delegated'
}

/** At the top of a side thread, where the main one has the worker's profile. */
function ThreadHeader({ worker, info }: { worker: Worker; info: WorkerThreadInfo | undefined }): JSX.Element {
  if (!info) {
    return (
      <div className="worker-thread-head">
        <h1 className="worker-thread-head__title">New task</h1>
        <p className="worker-thread-head__text">
          Describe a task below. {worker.name} works on it in a thread of its own, at the same time as everything else it does,
          and you can stop it without stopping the rest.
        </p>
      </div>
    )
  }
  return (
    <div className="worker-thread-head">
      <h1 className="worker-thread-head__title">{info.title}</h1>
      <p className="worker-thread-head__text">
        {THREAD_KIND[info.kind]}
        {info.closedAt ? ' · finished' : ''}
        {info.lastError ? ` · last run failed: ${info.lastError}` : info.activity ? ` · ${info.activity}` : ''}
      </p>
    </div>
  )
}

const HALF_HOUR = 30 * 60_000

/**
 * A time over the first message, and over any that comes half an hour or more
 * after the one before it: "9:41 AM", "Yesterday 6:12 PM", "Mon, Oct 12, 9:41 AM".
 */
function timeStamp(at: number | undefined, before: number | null | undefined, now: number): string | null {
  if (typeof at !== 'number') return null
  if (typeof before === 'number' && at - before < HALF_HOUR) return null
  const date = new Date(at)
  const time = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  const today = new Date(now)
  const yesterday = new Date(now - 86_400_000)
  if (date.toDateString() === today.toDateString()) return time
  if (date.toDateString() === yesterday.toDateString()) return `Yesterday ${time}`
  const day = date.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    ...(date.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' })
  })
  return `${day}, ${time}`
}

/** "the trading desk", "Robinhood", or the name of a server the user added. */
function tradingAccountName(via: string, servers: McpServer[]): string {
  if (via === TRADING_DESK) return 'the trading desk'
  return servers.find((s) => s.id === via)?.name ?? 'a removed account'
}

/** The face, the job and the pulse — at the top of the thread, where a chat has nothing. */
function WorkerProfile({ worker, now, mood }: { worker: Worker; now: number; mood: ReturnType<typeof workerMood> }): JSX.Element {
  const providers = useApp((s) => s.providers)
  // A pinned model that's gone says so; it used to read "Uses your selected model", which it doesn't.
  const pinned = worker.model ? resolveSelection(worker.model, providers) : null
  // Without one of its own it's on Auto: the model picked in Chat, named here.
  const chatModel = useApp((s) => s.currentModel()?.label)
  const creator = useWorkers((s) => (worker.createdBy ? s.workers.find((w) => w.id === worker.createdBy) : null))
  const servers = useApp((s) => s.mcpServers)
  const { on: tradingOn } = useTradingOn()
  return (
    <div className="worker-profile">
      <WorkerFace
        color={worker.color} shape={worker.shape}
        mood={mood}
        size={96}
        follow
        reactOnClick
        busy={worker.status === 'working'}
        attention={worker.asks.length > 0}
        nudge={worker.inbox.length}
      />
      <h1 className="worker-profile__name">{worker.name}</h1>
      <p className="worker-profile__purpose">{worker.purpose}</p>
      <WorkerHoldBanner worker={worker} />
      <div className="worker-profile__facts">
        <span className="worker-fact" data-status={worker.paused ? 'paused' : worker.status} title={statusLine(worker)}>
          <span className="status-dot" />
          <span className="worker-fact__text">{statusLine(worker)}</span>
        </span>
        <ComputerFact workerId={worker.id} />
        {worker.heartbeat.nextAt !== null && !worker.paused && (
          <span className="worker-fact" title={worker.heartbeat.note || undefined}>
            <HeartPulse size={13} strokeWidth={2} />
            <span className="worker-fact__text">
              {worker.heartbeat.everyMs
                ? `Every ${Math.round(worker.heartbeat.everyMs / 60_000)} min, next ${relativeTime(worker.heartbeat.nextAt, now)}`
                : `Wakes ${relativeTime(worker.heartbeat.nextAt, now)}`}
              {worker.heartbeat.note ? ` · ${worker.heartbeat.note}` : ''}
            </span>
          </span>
        )}
        <span className="worker-fact" title={pinned?.reason ?? undefined}>
          <span className="worker-fact__text">
            {!pinned
              ? worker.engine && worker.engine !== 'native'
                ? `${ENGINE_LABEL[worker.engine]}’s default`
                : chatModel
                  ? `Auto · ${chatModel}`
                  : 'Auto'
              : pinned.model ? pinned.model.label : `${pinned.wanted?.label ?? worker.model!.modelId} · unavailable`}
          </span>
        </span>
        {worker.trading && tradingOn && (
          <span className="worker-fact" title={worker.trading.strategy || undefined}>
            <CandlestickChart size={13} strokeWidth={2} />
            <span className="worker-fact__text">
              Trades on {tradingAccountName(worker.trading.via, servers)} · every {worker.trading.everyMinutes} min while the market is open ·{' '}
              {worker.trading.autoPlace ? 'places orders itself' : 'asks before each order'}
            </span>
          </span>
        )}
        {worker.access !== 'autonomous' && (
          <span className="worker-fact">{worker.access === 'read-only' ? 'Look only' : 'Careful'}</span>
        )}
        {creator && (
          <span className="worker-fact">
            <WorkerFace color={creator.color} shape={creator.shape} size={14} />
            Created by {creator.name}
          </span>
        )}
        <ConnectedApps worker={worker} />
        <ConnectionFacts worker={worker} />
        <AppFacts worker={worker} />
        <WorkerBrowserFact worker={worker} />
        <WorkerTeachFact worker={worker} />
      </div>
      {worker.personality && <p className="worker-profile__personality">“{worker.personality}”</p>}
      <WorkerMemory worker={worker} now={now} />
    </div>
  )
}

/** "Using the computer" or "Waiting for the computer — Nova is using it", while that is so: the computer has one pointer, and one run holds it at a time. */
function ComputerFact({ workerId }: { workerId: string }): JSX.Element | null {
  const lease = useComputerLease()
  const status = workerComputerStatus(lease, workerId)
  if (!status) return null
  return (
    <span className="worker-fact" data-status={status.kind === 'using' ? 'working' : 'paused'} title={status.text}>
      <span className="status-dot" />
      <span className="worker-fact__text">{status.text}</span>
    </span>
  )
}

/** Settings → Chat apps, with this worker chosen for the next connection. */
function connectApp(workerId: string): void {
  useChannels.getState().focusWorker(workerId)
  useApp.getState().setSettingsPage('chat-apps')
}

/** The chat apps this worker answers in, as facts on its profile. */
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
 * What the worker is doing, for the profile — the heartbeat has its own fact
 * beside it, so unlike `describeWorker` this never falls back to the schedule.
 */
function statusLine(worker: Worker): string {
  if (worker.paused) return worker.budgetHold ? 'Paused: spend cap reached' : 'Paused'
  if (worker.status === 'working') return runningThreads(worker) > 1 ? `${worker.activity || 'Working…'} · ${runningThreads(worker)} tasks running` : worker.activity || 'Working…'
  if (worker.queued) return `Queued — ${worker.queued}`
  if (worker.status === 'failed') return worker.lastError ? `Stopped: ${worker.lastError}` : 'Last task failed'
  if (worker.inbox.length > 0) return `${worker.inbox.length} message${worker.inbox.length === 1 ? '' : 's'} waiting`
  if (worker.lastRunAt === null) return 'Ready for its first job'
  if (worker.activity) return worker.activity
  // A job or a watch wakes it, so it isn't asleep until the user writes.
  const jobs = (worker.jobs ?? []).filter((j) => j.endedAt === null)
  if (jobs.length > 0) return jobs.length === 1 ? `Waiting on ${jobs[0].name}` : `Waiting on ${jobs.length} jobs`
  const watches = worker.watches ?? []
  if (watches.length > 0) return watches.length === 1 ? `Watching ${watches[0].name}` : `Watching ${watches.length} things`
  return worker.heartbeat.nextAt === null ? 'Asleep until you write' : 'Waiting for its next heartbeat'
}

function WorkerActions({ worker }: { worker: Worker }): JSX.Element {
  const { setPaused, wake, clear, remove, openEditor, browserOpen, setBrowser, activityOpen, setActivityOpen, openThread, setAppsFor } = useWorkers(
    useShallow((s) => ({
      setAppsFor: s.setAppsFor,
      setPaused: s.setPaused,
      wake: s.wake,
      clear: s.clear,
      remove: s.remove,
      openEditor: s.openEditor,
      browserOpen: s.browserFor === worker.id,
      setBrowser: s.setBrowser,
      activityOpen: s.activityOpen,
      setActivityOpen: s.setActivityOpen,
      openThread: s.openThread[worker.id]
    }))
  )
  const viewing = openThread && openThread !== 'new' && worker.threads.some((t) => t.id === openThread) ? openThread : MAIN_THREAD
  const elsewhere = useWorkersElsewhere()
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const [confirm, setConfirm] = useState<'clear' | 'delete' | null>(null)
  const [history, setHistory] = useState(false)
  const working = worker.status === 'working'

  return (
    <div className="chat-header__actions worker-actions">
      <button
        className="header-btn"
        aria-label="Activity"
        data-active={activityOpen || undefined}
        aria-pressed={activityOpen}
        onClick={() => setActivityOpen(!activityOpen)}
        title={`Every run ${worker.name} made: what woke it, how it went, and Retry`}
      >
        <History size={14} strokeWidth={1.9} />
        <span>Activity</span>
      </button>
      <button
        className="header-btn"
        data-active={browserOpen || undefined}
        aria-label="Browser"
        onClick={() => (browserOpen ? setBrowser(null, worker.id) : setBrowser(worker.id))}
        title={browserOpen ? `Close ${worker.name}’s browser` : `Watch ${worker.name}’s own browser live, or take control to help it`}
      >
        <MonitorPlay size={14} strokeWidth={1.9} />
        <span>Browser</span>
      </button>
      {workerAppsEnabled() && (
        <button className="header-btn" aria-label="Apps" onClick={() => setAppsFor(worker.id)} title={`The apps ${worker.name} handles for you: link, sign in, unlink`}>
          <LayoutGrid size={14} strokeWidth={1.9} />
          <span>Apps</span>
        </button>
      )}
      {!worker.paused && !worker.runningMessageId && (
        <button className="header-btn" aria-label="Check in" onClick={() => void wake(worker.id)} title={`Wake ${worker.name} now and have it check in`}>
          <AlarmClock size={14} strokeWidth={1.9} />
          <span>Check in</span>
        </button>
      )}
      <button
        className="header-btn"
        aria-label={worker.paused ? 'Resume' : 'Pause'}
        onClick={() => (worker.budgetHold ? openEditor(worker.id) : void setPaused(worker.id, !worker.paused))}
        title={worker.budgetHold ? `${worker.name} reached its spend cap: raise it to let it work again` : worker.paused ? `Let ${worker.name} work again` : `Pause ${worker.name}: no heartbeats, mail waits`}
      >
        {worker.paused ? <Play size={14} strokeWidth={1.9} /> : <Pause size={14} strokeWidth={1.9} />}
        <span>{worker.paused ? 'Resume' : 'Pause'}</span>
      </button>
      {/* Editing was only in the More menu, where people didn't find it: its name, look, purpose, model and freedom. */}
      <button className="header-btn" aria-label="Edit" onClick={() => openEditor(worker.id)} title={`Change ${worker.name}’s name, look, purpose, model or freedom`}>
        <PencilLine size={14} strokeWidth={1.9} />
        <span>Edit</span>
      </button>
      <button
        className="icon-btn"
        aria-label="More"
        title="More"
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect()
          setMenu({ x: rect.right - 188, y: rect.bottom })
        }}
      >
        <MoreHorizontal size={16} strokeWidth={1.9} />
      </button>
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          items={[
            { icon: <PencilLine size={15} strokeWidth={1.9} />, label: 'Edit worker', action: () => openEditor(worker.id) },
            { icon: <Copy size={15} strokeWidth={1.9} />, label: 'Duplicate worker', action: () => void duplicateWorker(worker) },
            { icon: <FileDown size={15} strokeWidth={1.9} />, label: 'Export setup…', action: () => void exportWorker(worker) },
            { icon: <History size={15} strokeWidth={1.9} />, label: 'Earlier versions', action: () => setHistory(true) },
            // Its folder is on the worker computer; its chat apps went there with it.
            ...(elsewhere ? [] : [{ icon: <FolderOpen size={15} strokeWidth={1.9} />, label: 'Open its folder', action: () => void window.api.app.showItem(worker.folder) }]),
            { icon: <Zap size={15} strokeWidth={1.9} />, label: 'Connect plugins and triggers', action: () => openConnect(worker.id) },
            { icon: <MessagesSquare size={15} strokeWidth={1.9} />, label: 'Connect a chat app', action: () => connectApp(worker.id) },
            { icon: <Eraser size={15} strokeWidth={1.9} />, label: viewing === MAIN_THREAD ? 'Clear messages' : 'Clear this thread', action: () => setConfirm('clear') },
            { icon: <Trash2 size={15} strokeWidth={1.9} />, label: 'Delete worker', danger: true, action: () => setConfirm('delete') }
          ]}
        />
      )}
      <WorkerVersions worker={worker} open={history} onClose={() => setHistory(false)} />
      <Modal
        open={confirm === 'clear'}
        onClose={() => setConfirm(null)}
        title={`Clear ${worker.name}’s messages?`}
        actions={
          <>
            <button className="btn btn--ghost" onClick={() => setConfirm(null)}>
              Cancel
            </button>
            <button
              className="btn btn--danger"
              autoFocus
              onClick={() => {
                void clear(worker.id, viewing)
                setConfirm(null)
              }}
            >
              Clear messages
            </button>
          </>
        }
      >
        {viewing === MAIN_THREAD
          ? `${worker.name} starts a fresh conversation and forgets this one. Its other threads, job, personality, notes, heartbeat and the files in its folder stay as they are.`
          : `This thread’s messages are deleted. ${worker.name}’s other threads, notes and files stay as they are.`}
      </Modal>
      <Modal
        open={confirm === 'delete'}
        onClose={() => setConfirm(null)}
        title={`Delete ${worker.name}?`}
        actions={
          <>
            <button className="btn btn--ghost" onClick={() => setConfirm(null)}>
              Cancel
            </button>
            <button
              className="btn btn--danger"
              autoFocus
              onClick={() => {
                void remove(worker.id)
                setConfirm(null)
              }}
            >
              Delete worker
            </button>
          </>
        }
      >
        {working ? `${worker.name} stops what it is doing, and its` : `${worker.name}’s`} threads and run history are deleted, and any jobs it delegated or was given are cancelled. Its folder stays on disk at{' '}
        <code>{worker.folder}</code>.
      </Modal>
    </div>
  )
}
