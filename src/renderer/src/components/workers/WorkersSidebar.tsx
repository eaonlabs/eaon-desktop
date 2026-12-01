import { useEffect, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { AtSign, Clock3, HardDrive, Inbox, KeyRound, Loader2, MessagesSquare, Monitor, Plus, Settings as SettingsIcon, Users, UsersRound } from 'lucide-react'
import { workerAppsEnabled } from '@shared/workerApps'
import { useApp } from '../../state/store'
import { NavItem } from '../Sidebar'
import { useWorkers } from './workersStore'
import { WorkerFace } from './WorkerFace'
import { COMPUTERS_IN_SIDEBAR } from '../computers/ComputersPage'
import { MAX_WORKERS, describeWorker, workerMood, type Worker } from '@shared/workers'
import type { WorkerHostState } from '@shared/workerHost'
import { waitingCount } from '../agentUi/inboxItems'

const ICON = { size: 16, strokeWidth: 1.9 } as const

/**
 * The Workers tab's sidebar, in two parts: `menu` (New worker … Settings and
 * the worker computer), which stays put, and `list` (group chats and the
 * workers), which scrolls under it.
 */
export function WorkersNav({ part }: { part: 'menu' | 'list' }): JSX.Element {
  const { view, setView, setSettingsPage } = useApp(
    useShallow((s) => ({ view: s.view, setView: s.setView, setSettingsPage: s.setSettingsPage }))
  )
  const { workers, selectedId, select, openEditor, now, rooms, selectedRoomId, selectRoom, openRoomEditor, openTeamDialog, vaultOpen, setVaultOpen, creating, inboxOpen, setInboxOpen } = useWorkers(
    useShallow((s) => ({
      vaultOpen: s.vaultOpen,
      creating: s.creating,
      setVaultOpen: s.setVaultOpen,
      inboxOpen: s.inboxOpen,
      setInboxOpen: s.setInboxOpen,
      workers: s.workers,
      selectedId: s.selectedId,
      select: s.select,
      openEditor: s.openEditor,
      now: s.now,
      rooms: s.rooms,
      selectedRoomId: s.selectedRoomId,
      selectRoom: s.selectRoom,
      openRoomEditor: s.openRoomEditor,
      openTeamDialog: s.openTeamDialog
    }))
  )
  const full = workers.length >= MAX_WORKERS
  const waiting = waitingCount(workers)
  const show = (id: string | null): void => {
    select(id)
    if (id === null) {
      selectRoom(null)
      setVaultOpen(false)
    }
    if (view !== 'chat') setView('chat')
  }
  const showRoom = (id: string): void => {
    selectRoom(id)
    if (view !== 'chat') setView('chat')
  }

  if (part === 'menu') return (
    <>
      <NavItem
        icon={<Plus {...ICON} />}
        label="New worker"
        active={view === 'chat' && creating}
        onClick={() => {
          if (view !== 'chat') setView('chat')
          openEditor(null)
        }}
      />
      <NavItem icon={<Users {...ICON} />} label="Team" active={view === 'chat' && selectedId === null && selectedRoomId === null && !vaultOpen && !creating && !inboxOpen} onClick={() => show(null)} />
      {/* What waits on the user, what runs and what finished, across the team; the badge counts the questions. */}
      <NavItem
        icon={<Inbox {...ICON} />}
        label="Inbox"
        active={view === 'chat' && inboxOpen && selectedId === null && selectedRoomId === null}
        onClick={() => {
          if (view !== 'chat') setView('chat')
          setInboxOpen(true)
        }}
        trail={
          waiting > 0 ? (
            <span className="nav-item__trail" data-always="true">
              <span className="unread-badge" role="img" aria-label={`${waiting} waiting on you`}>
                {waiting > 9 ? '9+' : waiting}
              </span>
            </span>
          ) : undefined
        }
      />
      <NavItem icon={<Clock3 {...ICON} />} label="Automations" active={view === 'scheduled'} onClick={() => setView('scheduled')} />
      {COMPUTERS_IN_SIDEBAR && <NavItem icon={<Monitor {...ICON} />} label="Computers" active={view === 'computers'} onClick={() => setView('computers')} />}
      <NavItem
        icon={<AtSign {...ICON} />}
        label="Plugins"
        active={view === 'plugins' || view === 'integrations'}
        onClick={() => setView('plugins')}
      />
      {workerAppsEnabled() && (
        <NavItem
          icon={<KeyRound {...ICON} />}
          label="Passwords"
          active={view === 'chat' && vaultOpen}
          onClick={() => {
            if (view !== 'chat') setView('chat')
            setVaultOpen(true)
          }}
        />
      )}
      <NavItem icon={<SettingsIcon {...ICON} />} label="Settings" onClick={() => setSettingsPage('general')} />
      <WorkerHostRow onOpen={() => setSettingsPage('worker-computer')} />
    </>
  )

  return (
    <>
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
                    <span className="worker-row__top">
                      <span className="worker-row__name">{room.name}</span>
                      {room.lastAt > 0 && <span className="worker-row__time">{shortTime(room.lastAt, now)}</span>}
                    </span>
                    <span className="worker-row__bottom">
                      <span className="worker-row__preview">{answering ? 'Answering…' : memberLine(members)}</span>
                      {answering ? <Loader2 size={13} strokeWidth={2} className="spinner worker-row__trail" /> : room.unread > 0 ? <span className="worker-row__dot" role="img" aria-label={`${room.unread} unread`} /> : null}
                    </span>
                  </span>
                </button>
              )
            })
          )}
        </>
      )}

      <div className="sidebar__section sidebar__section--action">
        <span>Workers</span>
        <span className="sidebar__section-btns">
          <button
            className="sidebar__section-btn"
            aria-label="New team"
            title="New team"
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
          return (
            <button
              key={worker.id}
              className="nav-item nav-item--staggered nav-item--worker worker-row"
              style={{ ['--i' as string]: Math.min(index, 12) }}
              data-active={(view === 'chat' && selectedId === worker.id) || undefined}
              data-unread={worker.unread > 0 || undefined}
              onClick={() => show(worker.id)}
            >
              <span className="worker-row__face">
                <WorkerFace color={worker.color} shape={worker.shape} mood={workerMood(worker, now)} size={40} attention={worker.asks.length > 0} busy={worker.status === 'working'} />
              </span>
              <span className="worker-row__text">
                <span className="worker-row__top">
                  <span className="worker-row__name">{worker.name}</span>
                  {at !== null && <span className="worker-row__time">{shortTime(at, now)}</span>}
                </span>
                <span className="worker-row__bottom">
                  <span className="worker-row__preview">{rowPreview(worker, now)}</span>
                  {worker.status === 'working' ? (
                    <Loader2 size={13} strokeWidth={2} className="spinner worker-row__trail" />
                  ) : worker.unread > 0 ? (
                    <span className="worker-row__dot" role="img" aria-label={`${worker.unread} unread`} />
                  ) : null}
                </span>
              </span>
            </button>
          )
        })
      )}
    </>
  )
}

/** Where the workers run, while that's a linked worker computer: its name, and whether it's reachable. */
function WorkerHostRow({ onOpen }: { onOpen: () => void }): JSX.Element | null {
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
    <button className="nav-item wh-where" onClick={onOpen} title={title}>
      <span className="nav-item__icon">
        <HardDrive {...ICON} />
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
  return worker.preview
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
