import { useEffect, useState, type ReactNode } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { Clock3, HardDrive, Inbox, KeyRound, Loader2, MessagesSquare, Monitor, Plus, Settings as SettingsIcon, Users, UsersRound } from '../icons'
import { workerAppsEnabled } from '@shared/workerApps'
import { useApp } from '../../state/store'
import { useWorkers } from './workersStore'
import { WorkerFace } from './WorkerFace'
import { PluginLogo } from '../plugins/PluginLogo'
import { openConnectApps, useConnectApps } from '../plugins/ConnectAppsDialog'
import { COMPUTERS_IN_SIDEBAR } from '../computers/ComputersPage'
import { MAX_WORKERS, describeWorker, workerMood, type Worker } from '@shared/workers'
import type { WorkerHostState } from '@shared/workerHost'
import { waitingCount } from '../agentUi/inboxItems'

const ICON = { size: 17, strokeWidth: 1.8 } as const

/**
 * The Workers tab's sidebar, in three parts: `menu`, a row of round buttons
 * for the team's places (the team, its inbox, automations) and a new worker,
 * which stays put; `list`, the workers and group chats, which scrolls under
 * it, each row a face, a name and the last thing it said, as in a messenger;
 * and `foot`, Settings and the apps the workers can use.
 */
export function WorkersNav({ part }: { part: 'menu' | 'list' | 'foot' }): JSX.Element {
  if (part === 'menu') return <WorkersPlaces />
  if (part === 'foot') return <WorkersFoot />
  return <WorkersList />
}

function WorkersPlaces(): JSX.Element {
  const { view, setView } = useApp(useShallow((s) => ({ view: s.view, setView: s.setView })))
  const { workers, selectedId, select, openEditor, selectedRoomId, selectRoom, vaultOpen, setVaultOpen, creating, inboxOpen, setInboxOpen } = useWorkers(
    useShallow((s) => ({
      workers: s.workers,
      selectedId: s.selectedId,
      select: s.select,
      openEditor: s.openEditor,
      selectedRoomId: s.selectedRoomId,
      selectRoom: s.selectRoom,
      vaultOpen: s.vaultOpen,
      setVaultOpen: s.setVaultOpen,
      creating: s.creating,
      inboxOpen: s.inboxOpen,
      setInboxOpen: s.setInboxOpen
    }))
  )
  const waiting = waitingCount(workers)
  const onPage = view === 'chat' && selectedId === null && selectedRoomId === null
  const toChat = (): void => {
    if (view !== 'chat') setView('chat')
  }
  return (
    <>
      <div className="wk-places" role="toolbar" aria-label="Workers">
        <Place
          label="Team"
          hint="Everyone at a glance: what each did, and what needs you"
          active={onPage && !vaultOpen && !creating && !inboxOpen}
          onClick={() => {
            select(null)
            selectRoom(null)
            setVaultOpen(false)
            toChat()
          }}
        >
          <Users {...ICON} />
        </Place>
        {/* What waits on the user, what runs and what finished, across the team; the badge counts the questions. */}
        <Place
          label="Inbox"
          hint={waiting > 0 ? `${waiting} waiting on you` : 'What waits on you, what runs and what finished'}
          active={onPage && inboxOpen}
          badge={waiting}
          onClick={() => {
            toChat()
            setInboxOpen(true)
          }}
        >
          <Inbox {...ICON} />
        </Place>
        <Place label="Automations" hint="Every routine and schedule, in one list" active={view === 'scheduled'} onClick={() => setView('scheduled')}>
          <Clock3 {...ICON} />
        </Place>
        {COMPUTERS_IN_SIDEBAR && (
          <Place label="Computers" hint="The computers your workers use" active={view === 'computers'} onClick={() => setView('computers')}>
            <Monitor {...ICON} />
          </Place>
        )}
        {workerAppsEnabled() && (
          <Place
            label="Passwords"
            hint="Logins and secrets your workers ask for; they never see what's inside"
            active={view === 'chat' && vaultOpen}
            onClick={() => {
              toChat()
              setVaultOpen(true)
            }}
          >
            <KeyRound {...ICON} />
          </Place>
        )}
        <Place
          label="New worker"
          hint="A new worker: a name, a look, a personality and a job"
          active={view === 'chat' && creating}
          primary
          onClick={() => {
            toChat()
            openEditor(null)
          }}
        >
          <Plus size={18} strokeWidth={2} />
        </Place>
      </div>
      <WorkerHostRow />
    </>
  )
}

/** A round place button: an icon, its name for tooltips and screen readers, and a count when something waits there. */
function Place({
  label,
  hint,
  active,
  badge = 0,
  primary,
  onClick,
  children
}: {
  label: string
  hint: string
  active?: boolean
  badge?: number
  primary?: boolean
  onClick: () => void
  children: ReactNode
}): JSX.Element {
  return (
    <button
      className="wk-round wk-place"
      data-active={active || undefined}
      data-primary={primary || undefined}
      aria-label={badge > 0 ? `${label}, ${badge} waiting` : label}
      aria-current={active ? 'page' : undefined}
      title={`${label} — ${hint}`}
      onClick={onClick}
    >
      {children}
      {/* Its name in the text too, unseen: the tour finds its stops by what they say. */}
      <span className="wk-sr">{label}</span>
      {badge > 0 && <span className="wk-place__badge">{badge > 9 ? '9+' : badge}</span>}
    </button>
  )
}

function WorkersList(): JSX.Element {
  const { view, setView } = useApp(useShallow((s) => ({ view: s.view, setView: s.setView })))
  const { workers, selectedId, select, openEditor, now, rooms, selectedRoomId, selectRoom, openRoomEditor, openTeamDialog, setVaultOpen } = useWorkers(
    useShallow((s) => ({
      workers: s.workers,
      selectedId: s.selectedId,
      select: s.select,
      openEditor: s.openEditor,
      now: s.now,
      rooms: s.rooms,
      selectedRoomId: s.selectedRoomId,
      selectRoom: s.selectRoom,
      openRoomEditor: s.openRoomEditor,
      openTeamDialog: s.openTeamDialog,
      setVaultOpen: s.setVaultOpen
    }))
  )
  const full = workers.length >= MAX_WORKERS
  const show = (id: string): void => {
    select(id)
    setVaultOpen(false)
    if (view !== 'chat') setView('chat')
  }
  const showRoom = (id: string): void => {
    selectRoom(id)
    if (view !== 'chat') setView('chat')
  }

  return (
    <>
      <div className="sidebar__section sidebar__section--action">
        <span>Workers</span>
        <span className="sidebar__section-btns">
          <button
            className="sidebar__section-btn"
            aria-label="New team"
            title="New team: several specialists and a group chat, in one go"
            onClick={() => {
              if (view !== 'chat') setView('chat')
              openTeamDialog(true)
            }}
          >
            <UsersRound size={14} strokeWidth={2} />
          </button>
          {!full && (
            <button className="sidebar__section-btn" aria-label="New worker" title="New worker" onClick={() => openEditor(null)}>
              <Plus size={14} strokeWidth={2} />
            </button>
          )}
        </span>
      </div>
      {workers.length === 0 ? (
        <div className="sidebar__empty">No workers yet</div>
      ) : (
        workers.map((worker, index) => {
          const at = lastSeen(worker)
          const ask = worker.asks[0]
          const working = worker.status === 'working'
          return (
            <button
              key={worker.id}
              className="nav-item nav-item--staggered nav-item--worker worker-row"
              style={{ ['--i' as string]: Math.min(index, 12) }}
              data-active={(view === 'chat' && selectedId === worker.id) || undefined}
              data-unread={worker.unread > 0 || undefined}
              data-waiting={(ask && !working) || undefined}
              title={
                ask && !working
                  ? `${worker.name} is waiting for you: ${plainLine(ask.question)}`
                  : at !== null
                    ? `${worker.name} · last active ${shortTime(at, now)}`
                    : worker.name
              }
              onClick={() => show(worker.id)}
            >
              <span className="worker-row__face">
                <WorkerFace color={worker.color} shape={worker.shape} mood={workerMood(worker, now)} size={40} attention={worker.asks.length > 0} busy={working} />
              </span>
              <span className="worker-row__text">
                <span className="worker-row__name">{worker.name}</span>
                {/* What it asks, in amber beside its amber dot: "Waiting for you:" in front left the question one word. */}
                <span className="worker-row__preview">{ask && !working ? plainLine(ask.question) : rowPreview(worker, now)}</span>
              </span>
              {working ? (
                <Loader2 size={13} strokeWidth={2} className="spinner worker-row__trail" />
              ) : ask ? (
                <span className="worker-row__dot" data-tone="waiting" role="img" aria-label={`${worker.asks.length} waiting on you`} />
              ) : worker.unread > 0 ? (
                <span className="worker-row__dot" role="img" aria-label={`${worker.unread} unread`} />
              ) : null}
            </button>
          )
        })
      )}

      {(rooms.length > 0 || workers.length > 1) && (
        <>
          <div className="sidebar__section sidebar__section--action">
            <span>Group chats</span>
            <button className="sidebar__section-btn" aria-label="New group chat" title="New group chat" onClick={() => openRoomEditor(null)}>
              <Plus size={14} strokeWidth={2} />
            </button>
          </div>
          {rooms.length === 0 ? (
            <div className="sidebar__empty">No group chats yet</div>
          ) : (
            rooms.map((room) => {
              const answering = workers.some((w) => w.runningRooms?.includes(room.id))
              const members = room.members.map((id) => workers.find((w) => w.id === id)).filter((w): w is Worker => Boolean(w))
              return (
                <button
                  key={room.id}
                  className="nav-item nav-item--worker worker-row worker-row--room"
                  data-active={(view === 'chat' && selectedRoomId === room.id) || undefined}
                  data-unread={room.unread > 0 || undefined}
                  title={room.lastAt > 0 ? `${room.name} · ${shortTime(room.lastAt, now)}` : room.name}
                  onClick={() => showRoom(room.id)}
                >
                  <span className="worker-row__face worker-row__cluster" data-count={Math.min(3, members.length)}>
                    {members.length === 0 ? (
                      <MessagesSquare size={18} strokeWidth={1.9} />
                    ) : (
                      members.slice(0, 3).map((m) => <WorkerFace key={m.id} color={m.color} shape={m.shape} mood={workerMood(m, now)} size={members.length === 1 ? 40 : 24} />)
                    )}
                  </span>
                  <span className="worker-row__text">
                    <span className="worker-row__name">{room.name}</span>
                    <span className="worker-row__preview">{answering ? 'Answering…' : memberLine(members)}</span>
                  </span>
                  {answering ? (
                    <Loader2 size={13} strokeWidth={2} className="spinner worker-row__trail" />
                  ) : room.unread > 0 ? (
                    <span className="worker-row__dot" role="img" aria-label={`${room.unread} unread`} />
                  ) : null}
                </button>
              )
            })
          )}
        </>
      )}
    </>
  )
}

/** The foot of the sidebar: Settings, and the apps and plugins the workers can use. */
function WorkersFoot(): JSX.Element {
  const { view, setSettingsPage } = useApp(useShallow((s) => ({ view: s.view, setSettingsPage: s.setSettingsPage })))
  const connecting = useConnectApps((s) => s.open)
  return (
    <div className="wk-foot">
      <button className="wk-round wk-foot__settings" onClick={() => setSettingsPage('general')} aria-label="Settings" title="Settings">
        <SettingsIcon size={17} strokeWidth={1.8} />
        <span className="wk-sr">Settings</span>
      </button>
      <button
        className="wk-connect"
        data-active={connecting || view === 'plugins' || view === 'integrations' || undefined}
        onClick={openConnectApps}
        title="Connect apps: the services your workers can use, like Slack, Linear and GitHub"
      >
        <span className="wk-connect__label">Connect apps</span>
        <span className="wk-connect__logos" aria-hidden="true">
          <PluginLogo logo="slack.svg" name="Slack" size={15} />
          <PluginLogo logo="notion.svg" name="Notion" size={15} />
          <PluginLogo logo="github.svg" name="GitHub" size={15} />
        </span>
      </button>
    </div>
  )
}

/** Where the workers run, while that's a linked worker computer: its name, and whether it's reachable. */
function WorkerHostRow(): JSX.Element | null {
  const setSettingsPage = useApp((s) => s.setSettingsPage)
  const [state, setState] = useState<WorkerHostState | null>(null)
  useEffect(() => {
    void window.api.workerHost.state().then(setState)
    return window.api.workerHost.onState(setState)
  }, [])
  if (!state?.host || !state.enabled) return null
  const tone = state.connection === 'connected' ? 'ok' : state.connection === 'offline' ? 'off' : 'wait'
  const title =
    state.connection === 'connected'
      ? `Your workers run on ${state.host.name}`
      : state.connection === 'offline'
        ? `${state.host.name} can’t be reached; showing your workers as last seen`
        : `Connecting to ${state.host.name}`
  return (
    <button className="nav-item wh-where" onClick={() => setSettingsPage('worker-computer')} title={title}>
      <span className="nav-item__icon">
        <HardDrive size={16} strokeWidth={1.9} />
      </span>
      <span className="nav-item__label">On {state.host.name}</span>
      <span className="wh-status" data-tone={tone}>
        <span className="wh-dot" aria-label={tone === 'ok' ? 'Online' : tone === 'off' ? 'Offline' : 'Connecting'} />
      </span>
    </button>
  )
}

/**
 * The line under a worker's name, as in a messenger: the last thing it said,
 * unless it is busy, waiting on the user or stopped — then that.
 */
function rowPreview(worker: Worker, now: number): string {
  if (worker.paused || worker.status === 'working' || worker.status === 'failed' || worker.queued || worker.asks.length > 0 || !worker.preview) return describeWorker(worker, now)
  // A reply's links and bold were showing as `[discussion #38](https://…` under its name.
  return plainLine(worker.preview)
}

/** A question written in Markdown, as one plain line for a row (here, and in the team table). */
export function plainLine(text: string): string {
  return (
    text
      // Headings and quotes at a line's start, not every # ("discussion #38").
      .replace(/^\s*(#{1,6}\s+|>\s*)/gm, '')
      .replace(/[*`]+|(^|\W)_+|_+(?=\W|$)/g, (_m, lead) => lead ?? '')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      // A link the preview's length cut off before it closed.
      .replace(/\[([^\]]*)\]\([^)]*$/, '$1…')
      .replace(/\s+/g, ' ')
      .trim()
  )
}

/** "Nova, Chief and Vega" for a group chat's row. */
function memberLine(members: Worker[]): string {
  const names = members.map((m) => m.name)
  if (names.length === 0) return 'No members'
  if (names.length <= 3) return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
  return `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`
}

/** When it last did something: the end of its last turn, or its start while one runs. */
function lastSeen(worker: Worker): number | null {
  if (worker.status === 'working') return null
  return worker.lastOutcome?.at ?? worker.lastRunAt
}

/** "9:41 AM" today, "Yesterday", a weekday this week, else a date. */
function shortTime(at: number, now: number): string {
  const date = new Date(at)
  const today = new Date(now)
  if (date.toDateString() === today.toDateString()) return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  if (date.toDateString() === new Date(now - 86_400_000).toDateString()) return 'Yesterday'
  if (now - at < 6 * 86_400_000) return date.toLocaleDateString(undefined, { weekday: 'short' })
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}
