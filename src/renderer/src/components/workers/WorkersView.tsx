import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import {
  AlarmClock,
  ArrowLeft,
  Clock,
  Copy,
  Eraser,
  FileDown,
  FileText,
  FileUp,
  FolderOpen,
  GraduationCap,
  History,
  LayoutGrid,
  MessagesSquare,
  MonitorPlay,
  MoreHorizontal,
  PanelRight,
  Pause,
  PencilLine,
  Play,
  Plus,
  Smartphone,
  Trash2,
  Users,
  X,
  Zap
} from '../icons'
import { useApp } from '../../state/store'
import { setVeil } from '../../lib/veil'
import { TopBar } from '../TopBar'
import { MessageRow } from '../ChatView'
import { RowBoundary } from '../ErrorBoundary'
import { ContextMenu } from '../Sidebar'
import { Modal } from '../ui'
import { WorkerFace } from './WorkerFace'
import { WorkerEditor } from './WorkerEditor'
import { WorkerAsks, WorkerGoalBanner } from './WorkerAutonomy'
import { WorkerComposer } from './WorkerComposer'
import { RoomEditor, RoomPage, TeamDialog } from './WorkerRooms'
import { ThreadTabs } from './WorkerThreads'
import { useWorkers } from './workersStore'
import { fileName, fileUrl, isImagePath } from '../../lib/files'
import { MAIN_THREAD, MAX_WORKERS, answerOf, describeWorker, readsMidTurn, threadKey, workerMood, type Worker, type WorkerThreadInfo } from '@shared/workers'
import { AnswerMail } from './AnswerMail'
import { connectApp } from './WorkerDetails'
import { placeMenuItems, plainLine } from './WorkersSidebar'
import { openConnect, WorkerConnectSheet } from './WorkerConnect'
import { WorkerCreate } from './WorkerCreate'
import { greeting } from './greeting'
import { useConnectedPlugins } from '../plugins/usePlugins'
import { useFirstName } from './firstName'
import { TeamDecisions } from './TeamDecisions'
import { VaultPage } from './WorkerVault'
import { SignInSheet, WorkerThreadContext } from './WorkerCards'
import { CardDeckContext, useCardDeck } from './WorkerUi'
import { WorkerHoldBanner } from './WorkerLimits'
import { duplicateWorker, exportWorker, WorkerImport } from './WorkerTransfer'
import { WorkerVersions } from './WorkerVersions'
import { WorkerAppsSheet } from './WorkerApps'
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
      {room ? <RoomPage key={room.id} room={room} /> : worker ? <WorkerPage key={worker.id} worker={worker} /> : vaultOpen && workerAppsEnabled() ? <VaultPage /> : inboxOpen ? <AgentInbox /> : <Team />}
      {editing && <WorkerEditor workerId={editing.workerId} />}
      {creating && <WorkerCreate />}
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

let firstOpenAsked: Promise<void> | null = null

/**
 * The first time the Workers tab opens, main makes a worker called Worker if
 * there are none (once ever: see workers/service.ts firstOpen). True once
 * that's settled, whatever it found.
 */
function useFirstOpen(ready: boolean): boolean {
  const [settled, setSettled] = useState(false)
  useEffect(() => {
    if (!ready) return
    let live = true
    firstOpenAsked ??= window.api.workers
      .firstOpen()
      .then((worker) => {
        // Usually here already from main's push; added in case the reply comes first.
        if (worker) useWorkers.setState((s) => (s.workers.some((w) => w.id === worker.id) ? s : { workers: [...s.workers, worker] }))
      })
      .catch(() => undefined)
    void firstOpenAsked.then(() => live && setSettled(true))
    return () => {
      live = false
    }
  }, [ready])
  return settled
}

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
  const firstChecked = useFirstOpen(ready)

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
            // Waits for the first open's worker, so the empty team doesn't flash before it arrives.
            firstChecked && <TeamEmpty onCreate={() => openEditor(null)} onTeam={() => openTeamDialog(true)} onImport={() => setImportOpen(true)} />
          ) : (
            <>
              <h1 className="page__title">Your team</h1>
              <p className="page__subtitle" title="Each keeps its own conversation with you plus a thread per routine and task, wakes itself up when something needs checking, and hands work to the others. Up to 4 tasks run at the same time; the rest wait their turn and say so.">
                {teamLine(workers)}
              </p>
              <TeamDecisions workers={workers} />
              {/* The team at a glance, as one table: who, what it's doing, and whether it needs you. */}
              {/* Each row is a button that reads out whole, so the column names are for the eye only. */}
              <section className="team-table" aria-label="Your team">
                <div className="team-table__head" aria-hidden="true">
                  <span>Worker</span>
                  <span>Doing</span>
                  <span>Needs you</span>
                </div>
                {workers.map((worker, index) => (
                  <WorkerCard key={worker.id} worker={worker} now={now} index={index} onOpen={() => select(worker.id)} />
                ))}
              </section>
              {workers.length < MAX_WORKERS && (
                <button className="team-table__new" onClick={() => openEditor(null)}>
                  <span className="team-table__new-ring">
                    <Plus size={16} strokeWidth={2} />
                  </span>
                  <span>
                    <span className="team-table__new-title">New worker</span>
                    <span className="team-table__new-sub">Give it a name, a look, a personality and a job.</span>
                  </span>
                </button>
              )}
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
/** Whether the workers live on a worker computer now (Settings → Worker computer). */
function useWorkersElsewhere(): boolean {
  const [elsewhere, setElsewhere] = useState(false)
  useEffect(() => {
    const update = (host: { host: unknown; enabled: boolean }): void => setElsewhere(Boolean(host.host) && host.enabled)
    void window.api.workerHost.state().then(update)
    return window.api.workerHost.onState(update)
  }, [])
  return elsewhere
}

/** "4 workers · 1 working · 2 need you" over the table. */
function teamLine(workers: Worker[]): string {
  const working = workers.filter((w) => w.status === 'working').length
  const waiting = workers.filter((w) => w.asks.length > 0).length
  return [
    `${workers.length} worker${workers.length === 1 ? '' : 's'}`,
    working > 0 ? `${working} working` : 'all standing by',
    ...(waiting > 0 ? [`${waiting} need${waiting === 1 ? 's' : ''} you`] : [])
  ].join(' · ')
}

/** One worker in the team table: its face, name and job; what it's doing; and what it needs from the user. */
function WorkerCard({ worker, now, index, onOpen }: { worker: Worker; now: number; index: number; onOpen: () => void }): JSX.Element {
  const mood = workerMood(worker, now)
  const asks = worker.asks.length
  const needs = asks > 1 ? `${asks} questions for you` : asks === 1 ? plainLine(worker.asks[0].question) : worker.unread > 0 ? `${worker.unread} new message${worker.unread === 1 ? '' : 's'}` : 'No'
  return (
    <button className="team-row" data-status={worker.paused ? 'paused' : worker.status} onClick={onOpen} style={{ ['--i' as string]: index }}>
      <span className="team-row__who">
        <span className="team-row__face">
          <WorkerFace
            color={worker.color}
            shape={worker.shape}
            mood={mood}
            size={40}
            enter
            busy={worker.status === 'working'}
            attention={asks > 0}
            nudge={worker.inbox.length}
            title={`${worker.name} looks ${mood}`}
          />
        </span>
        <span className="team-row__text">
          <span className="team-row__name">{worker.name}</span>
          {/* No job given: it takes whatever it's asked ("No purpose yet" on every row read as broken). */}
          <span className="team-row__purpose">{worker.purpose || worker.goal || 'Does whatever you ask'}</span>
        </span>
      </span>
      <span className="team-row__doing" data-status={worker.paused ? 'paused' : worker.status}>
        <span className="status-dot motion" />
        <span className="team-row__clip">{describeWorker(worker, now)}</span>
      </span>
      <span className="team-row__needs" data-waiting={asks > 0 || undefined} data-unread={(asks === 0 && worker.unread > 0) || undefined}>
        <span className="team-row__clip">{needs}</span>
      </span>
    </button>
  )
}

/* ------------------------------------------------------------------ Worker page */

function WorkerPage({ worker }: { worker: Worker }): JSX.Element {
  const { threads, select, now, markRead, openThread } = useWorkers(
    useShallow((s) => ({ threads: s.threads, select: s.select, now: s.now, markRead: s.markRead, openThread: s.openThread[worker.id] }))
  )
  const sidebarOpen = useApp((s) => s.sidebarOpen)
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
          // The sidebar lists the team; with it hidden, this is the way back.
          sidebarOpen ? undefined : (
            <button className="header-btn worker-back" onClick={() => select(null)} title="Back to the team" aria-label="Back to the team">
              <ArrowLeft size={14} strokeWidth={2} />
              <span>Team</span>
            </button>
          )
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
          {/* The main conversation starts at the top, as a chat does; who the worker is and what it's
              doing are in the Details panel beside it. A side thread says what it is for. */}
          {isMain ? <WorkerHoldBanner worker={worker} /> : <ThreadHeader worker={worker} info={info} />}
          {thread?.summary && (
            <div className="worker-compacted">
              <span>Earlier messages were summarised to keep {worker.name}’s thread light.</span>
            </div>
          )}
          {isMain && thread && thread.messages.length === 0 && worker.inbox.length === 0 && worker.asks.length === 0 && (
            <WorkerStarter worker={worker} now={now} />
          )}
          {thread?.messages.map((message, index) => {
            const stamp = timeStamp(message.createdAt, index > 0 ? thread.messages[index - 1].createdAt : null, now)
            return (
              <RowBoundary key={message.id} item={message}>
                {stamp && <div className="thread-time">{stamp}</div>}
                <MessageRow message={message} streaming={message.id === runningId} quietWhenEmpty bubbles newest={index === thread.messages.length - 1} fresh={!opened.current.ids?.has(message.id)} />
              </RowBoundary>
            )
          })}
          {queued.map((mail) =>
            answerOf(mail) ? (
              // An answer isn't queued behind the work: a running turn reads it at its next step.
              <div key={mail.id} className="msg-row msg-user-block msg-row--queued">
                <AnswerMail answer={answerOf(mail)!} />
                <span className="msg__queued">
                  <Clock size={11} strokeWidth={2.2} />
                  {runningId
                    ? worker.engine === 'native'
                      ? `Going to ${worker.name} now — it reads this at its next step`
                      : `Queued — ${worker.name} reads this when it finishes what it’s doing here`
                    : worker.paused
                      ? `Waiting — ${worker.name} is paused`
                      : 'Delivering…'}
                </span>
              </div>
            ) : (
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
              {answerOf(mail) ? <AnswerMail answer={answerOf(mail)!} /> : mail.text && <div className="msg--user">{mail.text}</div>}
              <span className="msg__queued">
                <Clock size={11} strokeWidth={2.2} />
                {runningId
                  ? readsMidTurn(mail, worker.engine)
                    ? `Sent — ${worker.name} reads this at its next step`
                    : `Queued — ${worker.name} reads this when it finishes what it’s doing here`
                  : worker.queued
                    ? `Queued — ${worker.queued}`
                    : worker.paused
                      ? `Waiting — ${worker.name} is paused`
                      : 'Delivering…'}
              </span>
            </div>
            )
          )}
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

/** Ways to start an empty conversation. Each fills the box below, to edit and send; none is sent by itself. */
const STARTS: { label: string; text: string }[] = [
  { label: 'Start on your job now', text: 'Start on your job now, and tell me what you find.' },
  { label: 'Check in with me every morning', text: 'Every weekday at 8 AM, check in and tell me what needs my attention.' },
  { label: 'Ask me a few questions first', text: 'Before you start, ask me a few questions about how I like this done.' }
]
const LETTERS = 'ABCD'

/**
 * An empty conversation, begun the way a new colleague would begin it: a
 * hello, a few ways to start, and the connections that make it useful.
 */
function WorkerStarter({ worker, now }: { worker: Worker; now: number }): JSX.Element {
  const { prefillComposer, startTeaching, teaching } = useWorkers(
    useShallow((s) => ({ prefillComposer: s.prefillComposer, startTeaching: s.startTeaching, teaching: s.teaching }))
  )
  const stamp = timeStamp(worker.createdAt, null, now)
  const user = useFirstName()
  const connected = useConnectedPlugins()
  // The apps it can use: every connected one, or the ones switched on for it.
  const apps = connected.filter((c) => c.server.enabled && (worker.plugins === null || worker.plugins.includes(c.server.id))).map((c) => c.entry.displayName)
  const { hello, offer } = greeting({ name: worker.name, purpose: worker.purpose, access: worker.access, user, at: worker.createdAt, apps, platform: document.body.dataset.platform ?? '' })
  return (
    <div className="wk-starter">
      {stamp && <div className="thread-time">{stamp}</div>}
      <div className="msg--assistant wk-starter__hello">
        <div className="msg-bubble">{hello}</div>
        <div className="msg-bubble">{offer}</div>
      </div>
      <section className="ask-card wk-starter__card" aria-labelledby={`start-${worker.id}`}>
        <header className="ask-card__head">
          <h2 id={`start-${worker.id}`} className="ask-card__title">
            What should we start with?
          </h2>
        </header>
        <div className="ask-card__options" role="group" aria-labelledby={`start-${worker.id}`}>
          {STARTS.map((start, index) => (
            <button key={start.label} type="button" className="ask-option" onClick={() => prefillComposer(worker.id, start.text)}>
              <span className="ask-option__key" aria-hidden="true">
                {LETTERS[index]}
              </span>
              <span className="ask-option__label">{start.label}</span>
            </button>
          ))}
          <button type="button" className="ask-option wk-starter__else" onClick={() => prefillComposer(worker.id, '')}>
            <span className="ask-option__key" aria-hidden="true">
              {LETTERS[STARTS.length]}
            </span>
            <span className="ask-option__label">Something else</span>
          </button>
        </div>
      </section>
      <div className="wk-starter__chips">
        <button className="wk-chip" onClick={() => openConnect(worker.id)} title={`What ${worker.name} can use, and what wakes it`}>
          <Zap size={15} strokeWidth={1.9} />
          Connect plugins
        </button>
        <button className="wk-chip" onClick={() => connectApp(worker.id)} title={`Talk to ${worker.name} from WhatsApp, Telegram and other chat apps`}>
          <Smartphone size={15} strokeWidth={1.9} />
          Message it from your phone
        </button>
        <button
          className="wk-chip"
          disabled={teaching === worker.id}
          onClick={() => void startTeaching(worker.id)}
          title={`Show ${worker.name} how to do something in its browser; it learns the steps`}
        >
          <GraduationCap size={15} strokeWidth={1.9} />
          {teaching === worker.id ? 'Teaching…' : 'Teach it a task'}
        </button>
      </div>
    </div>
  )
}

function WorkerActions({ worker }: { worker: Worker }): JSX.Element {
  const { setPaused, setPlace, wake, clear, remove, openEditor, browserOpen, setBrowser, activityOpen, setActivityOpen, openThread, setAppsFor, detailsShown, setDetailsOpen } = useWorkers(
    useShallow((s) => ({
      setAppsFor: s.setAppsFor,
      setPaused: s.setPaused,
      setPlace: s.setPlace,
      wake: s.wake,
      clear: s.clear,
      remove: s.remove,
      openEditor: s.openEditor,
      browserOpen: s.browserFor === worker.id,
      setBrowser: s.setBrowser,
      activityOpen: s.activityOpen,
      setActivityOpen: s.setActivityOpen,
      openThread: s.openThread[worker.id],
      // Shown, not only wanted: Activity and the browser take the side over from it.
      detailsShown: s.detailsOpen && !s.activityOpen && s.browserFor !== worker.id,
      setDetailsOpen: s.setDetailsOpen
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
      {/*
        What shows beside the conversation: its runs, its browser or its
        details, one at a time. One capsule rather than three buttons, since
        they're three views of the same side; the lit one is open, and
        pressing it again closes the side.
      */}
      <div className="wk-side-switch" role="group" aria-label="Beside the conversation">
        <button
          className="wk-side-switch__btn"
          aria-label="Activity"
          data-active={activityOpen || undefined}
          aria-pressed={activityOpen}
          onClick={() => setActivityOpen(!activityOpen)}
          title={`Every run ${worker.name} made: what woke it, how it went, and Retry`}
        >
          <History size={15} strokeWidth={1.9} />
        </button>
        <button
          className="wk-side-switch__btn"
          data-active={browserOpen || undefined}
          aria-label="Browser"
          aria-pressed={browserOpen}
          onClick={() => (browserOpen ? setBrowser(null, worker.id) : setBrowser(worker.id))}
          title={browserOpen ? `Close ${worker.name}’s browser` : `Watch ${worker.name}’s own browser live, or take control to help it`}
        >
          <MonitorPlay size={15} strokeWidth={1.9} />
        </button>
        {/* Who it is, what it's doing, its routines, model and memory: pause, check in and edit live there too. */}
        <button
          className="wk-side-switch__btn"
          aria-label="Details"
          data-active={detailsShown || undefined}
          aria-pressed={detailsShown}
          onClick={() => setDetailsOpen(!detailsShown)}
          title={detailsShown ? 'Hide details' : `${worker.name}’s details: status, routines, model and memory`}
        >
          <PanelRight size={15} strokeWidth={1.9} />
        </button>
      </div>
      <button
        className="icon-btn wk-more"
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
            ...(!worker.paused && !worker.runningMessageId
              ? [{ icon: <AlarmClock size={15} strokeWidth={1.9} />, label: 'Check in now', action: () => void wake(worker.id) }]
              : []),
            {
              icon: worker.paused ? <Play size={15} strokeWidth={1.9} /> : <Pause size={15} strokeWidth={1.9} />,
              label: worker.budgetHold ? 'Raise its spend cap' : worker.paused ? 'Resume' : 'Pause',
              action: () => (worker.budgetHold ? openEditor(worker.id) : void setPaused(worker.id, !worker.paused))
            },
            ...(workerAppsEnabled() ? [{ icon: <LayoutGrid size={15} strokeWidth={1.9} />, label: 'Apps', action: () => setAppsFor(worker.id) }] : []),
            // Where it sits in the sidebar, as dragging it there does.
            ...placeMenuItems(worker, (place) => void setPlace(worker.id, place).catch(() => {})),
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
