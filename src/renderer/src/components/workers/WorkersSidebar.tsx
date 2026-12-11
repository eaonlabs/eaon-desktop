import { useEffect, useState, type DragEvent, type MouseEvent, type ReactNode } from 'react'
import { useShallow } from 'zustand/react/shallow'
import {
  ChevronRight,
  Clock3,
  Eye,
  EyeOff,
  HardDrive,
  Inbox,
  KeyRound,
  Loader2,
  MessagesSquare,
  Monitor,
  Pin,
  PinOff,
  Plus,
  Settings as SettingsIcon,
  Users,
  UsersRound
} from '../icons'
import { ContextMenu } from '../Sidebar'
import { workerAppsEnabled } from '@shared/workerApps'
import { useApp } from '../../state/store'
import { useWorkers } from './workersStore'
import { WorkerFace } from './WorkerFace'
import { PluginLogo } from '../plugins/PluginLogo'
import { openConnectApps, useConnectApps } from '../plugins/ConnectAppsDialog'
import { COMPUTERS_IN_SIDEBAR } from '../computers/ComputersPage'
import { MAX_WORKERS, describeWorker, workerMood, workerPlace, type Worker, type WorkerPlace } from '@shared/workers'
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

/** About the + menu's width ("New group chat" and its icon), to open it under the button. */
const NEW_MENU_WIDTH = 180

function WorkersPlaces(): JSX.Element {
  const { view, setView } = useApp(useShallow((s) => ({ view: s.view, setView: s.setView })))
  const {
    workers,
    selectedId,
    select,
    openEditor,
    selectedRoomId,
    selectRoom,
    vaultOpen,
    setVaultOpen,
    creating,
    inboxOpen,
    setInboxOpen,
    openTeamDialog,
    openRoomEditor
  } = useWorkers(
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
      setInboxOpen: s.setInboxOpen,
      openTeamDialog: s.openTeamDialog,
      openRoomEditor: s.openRoomEditor
    }))
  )
  const waiting = waitingCount(workers)
  const onPage = view === 'chat' && selectedId === null && selectedRoomId === null
  const toChat = (): void => {
    if (view !== 'chat') setView('chat')
  }
  // Everything new starts from the one + (as a list heading's own buttons did): a worker, a team, a group chat.
  const [newMenu, setNewMenu] = useState<{ x: number; y: number } | null>(null)
  const full = workers.length >= MAX_WORKERS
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
          label="New worker, team or group chat"
          hint="Start a worker, a team of specialists, or a group chat"
          active={(view === 'chat' && creating) || newMenu !== null}
          primary
          onClick={(e) => {
            // Opens under the +, its right edge on the button's, so it stays over the sidebar.
            const at = e.currentTarget.getBoundingClientRect()
            setNewMenu(newMenu ? null : { x: Math.max(8, at.right - NEW_MENU_WIDTH), y: at.bottom + 6 })
          }}
        >
          <Plus size={18} strokeWidth={2} />
        </Place>
      </div>
      {newMenu && (
        <ContextMenu
          x={newMenu.x}
          y={newMenu.y}
          onClose={() => setNewMenu(null)}
          items={[
            ...(full
              ? []
              : [
                  {
                    icon: <Plus size={15} strokeWidth={1.9} />,
                    label: 'New worker',
                    action: () => {
                      toChat()
                      openEditor(null)
                    }
                  }
                ]),
            {
              icon: <UsersRound size={15} strokeWidth={1.9} />,
              label: 'New team',
              action: () => {
                toChat()
                openTeamDialog(true)
              }
            },
            ...(workers.length > 1
              ? [
                  {
                    icon: <MessagesSquare size={15} strokeWidth={1.9} />,
                    label: 'New group chat',
                    action: () => {
                      toChat()
                      openRoomEditor(null)
                    }
                  }
                ]
              : [])
          ]}
        />
      )}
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
  onClick: (e: MouseEvent<HTMLButtonElement>) => void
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
  const { workers, selectedId, select, now, rooms, selectedRoomId, selectRoom, setVaultOpen } = useWorkers(
    useShallow((s) => ({
      workers: s.workers,
      selectedId: s.selectedId,
      select: s.select,
      now: s.now,
      rooms: s.rooms,
      selectedRoomId: s.selectedRoomId,
      selectRoom: s.selectRoom,
      setVaultOpen: s.setVaultOpen
    }))
  )
  const setPlace = useWorkers((s) => s.setPlace)
  const show = (id: string): void => {
    select(id)
    setVaultOpen(false)
    if (view !== 'chat') setView('chat')
  }
  const showRoom = (id: string): void => {
    selectRoom(id)
    if (view !== 'chat') setView('chat')
  }

  // Pinned tiles in the order they were pinned, then the list, then Hidden.
  const pinned = workers.filter((w) => workerPlace(w) === 'pinned').sort((a, b) => (a.pinnedAt ?? 0) - (b.pinnedAt ?? 0))
  const listed = workers.filter((w) => workerPlace(w) === 'list')
  const hidden = workers.filter((w) => workerPlace(w) === 'hidden')
  const [hiddenOpen, setHiddenOpen] = useState(readHiddenOpen)
  const [menu, setMenu] = useState<{ worker: Worker; x: number; y: number } | null>(null)

  // Dragging a worker: where it came from, and the place under the pointer.
  const [drag, setDrag] = useState<{ id: string; from: WorkerPlace } | null>(null)
  const [over, setOver] = useState<WorkerPlace | null>(null)
  const move = (id: string, place: WorkerPlace): void => {
    if (place === 'hidden' && !hiddenOpen) {
      // Show where it went, the first time something is hidden.
      if (hidden.length === 0) setHiddenOpen(true)
    }
    void setPlace(id, place).catch(() => {})
  }
  const dragFrom = (worker: Worker, from: WorkerPlace) => ({
    draggable: true,
    onDragStart: (e: DragEvent<HTMLElement>) => {
      e.dataTransfer.effectAllowed = 'move'
      e.dataTransfer.setData(DRAG_TYPE, worker.id)
      dragTile(e, worker.name)
      // After the browser has its picture of the drag: changing the page inside dragstart can cancel it.
      setTimeout(() => setDrag({ id: worker.id, from }), 0)
    },
    onDragEnd: () => {
      setDrag(null)
      setOver(null)
    },
    onContextMenu: (e: MouseEvent<HTMLElement>) => {
      e.preventDefault()
      setMenu({ worker, x: e.clientX, y: e.clientY })
    }
  })
  /** A place that takes a dropped worker from anywhere else. */
  const dropOn = (place: WorkerPlace) => ({
    'data-over': (drag && drag.from !== place && over === place) || undefined,
    onDragOver: (e: DragEvent<HTMLElement>) => {
      if (!drag || drag.from === place) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      if (over !== place) setOver(place)
    },
    onDragLeave: (e: DragEvent<HTMLElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver((current) => (current === place ? null : current))
    },
    onDrop: (e: DragEvent<HTMLElement>) => {
      e.preventDefault()
      const id = e.dataTransfer.getData(DRAG_TYPE) || drag?.id
      setDrag(null)
      setOver(null)
      if (id) move(id, place)
    }
  })
  const row = (worker: Worker, index: number, from: WorkerPlace): JSX.Element => (
    <WorkerRow
      key={worker.id}
      worker={worker}
      index={index}
      now={now}
      active={view === 'chat' && selectedId === worker.id}
      dragging={drag?.id === worker.id}
      onOpen={() => show(worker.id)}
      {...dragFrom(worker, from)}
    />
  )
  const hiddenNeeds = hidden.some((w) => w.asks.length > 0) ? 'waiting' : hidden.some((w) => w.unread > 0) ? 'unread' : null

  return (
    <>
      {pinned.length > 0 ? (
        <div className="wk-pins" role="list" aria-label="Pinned workers" {...dropOn('pinned')}>
          {pinned.map((worker) => (
            <PinnedTile
              key={worker.id}
              worker={worker}
              now={now}
              active={view === 'chat' && selectedId === worker.id}
              dragging={drag?.id === worker.id}
              onOpen={() => show(worker.id)}
              {...dragFrom(worker, 'pinned')}
            />
          ))}
        </div>
      ) : (
        drag &&
        drag.from !== 'pinned' && (
          <div className="wk-dropzone wk-dropzone--pin" {...dropOn('pinned')}>
            Drag here to pin
          </div>
        )
      )}
      {/* No heading over the list: it is the workers, and New worker, New team and New group chat are on the + above. */}
      <div className="wk-listed" aria-label="Workers" role="group" {...dropOn('list')}>
      {workers.length === 0 ? (
        <div className="sidebar__empty">No workers yet</div>
      ) : listed.length === 0 ? (
        <div className="sidebar__empty">{drag && drag.from !== 'list' ? 'Drop here to put it back in the list' : 'All pinned or hidden'}</div>
      ) : (
        listed.map((worker, index) => row(worker, index, 'list'))
      )}
      </div>

      {hidden.length > 0 ? (
        <div className="wk-hidden" {...dropOn('hidden')}>
          <button
            className="wk-hidden__head"
            aria-expanded={hiddenOpen}
            onClick={() => {
              setHiddenOpen(!hiddenOpen)
              writeHiddenOpen(!hiddenOpen)
            }}
            title={hiddenOpen ? 'Fold the hidden workers away' : 'Show the hidden workers'}
          >
            <ChevronRight size={13} strokeWidth={2} className="wk-hidden__chevron" />
            <span>Hidden</span>
            <span className="wk-hidden__count">{hidden.length}</span>
            {/* Folded away, a hidden worker that needs you still says so. */}
            {!hiddenOpen && hiddenNeeds && <span className="worker-row__dot" data-tone={hiddenNeeds === 'waiting' ? 'waiting' : undefined} aria-label="A hidden worker needs you" role="img" />}
          </button>
          {hiddenOpen && hidden.map((worker, index) => row(worker, index, 'hidden'))}
        </div>
      ) : (
        drag &&
        drag.from !== 'hidden' && (
          <div className="wk-dropzone wk-dropzone--hide" {...dropOn('hidden')}>
            <span className="wk-dropzone__title">Hidden</span>
            Drag here to hide
          </div>
        )
      )}

      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          items={placeMenuItems(menu.worker, (place) => move(menu.worker.id, place))}
        />
      )}

      {/* Only once there is one: an empty "No group chats yet" was the busiest thing in a quiet list. New group chat is on the +. */}
      {rooms.length > 0 && (
        <>
          <div className="sidebar__section">
            <span>Group chats</span>
          </div>
          {rooms.map((room) => {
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
            })}
        </>
      )}
    </>
  )
}

/* ---------------------------------------------------- pinning and hiding */

/** What a dragged worker carries: its id, under a type nothing else on the page uses. */
const DRAG_TYPE = 'application/x-eaon-worker'

interface DragHandlers {
  draggable: boolean
  onDragStart: (e: DragEvent<HTMLElement>) => void
  onDragEnd: () => void
  onContextMenu: (e: MouseEvent<HTMLElement>) => void
}

/**
 * The picture that follows the pointer while a worker is dragged: its face,
 * larger, and its name, on a small card, as a pinned tile looks. Built from
 * the face already on the page, laid out off screen for the browser to
 * picture, and removed straight after.
 */
function dragTile(e: DragEvent<HTMLElement>, name: string): void {
  const face = e.currentTarget.querySelector('svg.wf')
  if (!face) return
  const tile = document.createElement('div')
  tile.className = 'wk-drag-tile'
  const copy = face.cloneNode(true) as SVGSVGElement
  copy.setAttribute('width', '52')
  copy.setAttribute('height', '52')
  const label = document.createElement('span')
  label.textContent = name
  tile.append(copy, label)
  document.body.appendChild(tile)
  e.dataTransfer.setDragImage(tile, 46, 38)
  setTimeout(() => tile.remove(), 0)
}

/** Pin, unpin, hide and show again, for a right-click and for anyone not dragging. */
export function placeMenuItems(worker: Worker, to: (place: WorkerPlace) => void): { icon: JSX.Element; label: string; action: () => void }[] {
  const place = workerPlace(worker)
  return [
    place === 'pinned'
      ? { icon: <PinOff size={15} strokeWidth={1.9} />, label: 'Unpin', action: () => to('list') }
      : { icon: <Pin size={15} strokeWidth={1.9} />, label: 'Pin to top', action: () => to('pinned') },
    place === 'hidden'
      ? { icon: <Eye size={15} strokeWidth={1.9} />, label: 'Show in the list', action: () => to('list') }
      : { icon: <EyeOff size={15} strokeWidth={1.9} />, label: 'Hide', action: () => to('hidden') }
  ]
}

const HIDDEN_OPEN = 'eaon.workers.hiddenOpen'

function readHiddenOpen(): boolean {
  try {
    return localStorage.getItem(HIDDEN_OPEN) === '1'
  } catch {
    return false
  }
}

function writeHiddenOpen(open: boolean): void {
  try {
    localStorage.setItem(HIDDEN_OPEN, open ? '1' : '0')
  } catch {
    // Blocked storage: it starts folded next time, which is fine.
  }
}

/** One worker in the list: its face, its name, and the last thing it said or what it waits on. */
function WorkerRow({
  worker,
  index,
  now,
  active,
  dragging,
  onOpen,
  ...drag
}: {
  worker: Worker
  index: number
  now: number
  active: boolean
  dragging: boolean
  onOpen: () => void
} & DragHandlers): JSX.Element {
  const at = lastSeen(worker)
  const ask = worker.asks[0]
  const working = worker.status === 'working'
  return (
    <button
      className="nav-item nav-item--staggered nav-item--worker worker-row"
      style={{ ['--i' as string]: Math.min(index, 12) }}
      data-active={active || undefined}
      data-unread={worker.unread > 0 || undefined}
      data-waiting={(ask && !working) || undefined}
      data-dragging={dragging || undefined}
      title={
        ask && !working
          ? `${worker.name} is waiting for you: ${plainLine(ask.question)}`
          : at !== null
            ? `${worker.name} · last active ${shortTime(at, now)}`
            : worker.name
      }
      onClick={onOpen}
      {...drag}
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
}

/** A pinned worker: a tile at the top of the sidebar, its face over its name, a dot in the corner when it needs you. */
function PinnedTile({
  worker,
  now,
  active,
  dragging,
  onOpen,
  ...drag
}: {
  worker: Worker
  now: number
  active: boolean
  dragging: boolean
  onOpen: () => void
} & DragHandlers): JSX.Element {
  const ask = worker.asks[0]
  const working = worker.status === 'working'
  return (
    <button
      className="wk-pin"
      role="listitem"
      data-active={active || undefined}
      data-dragging={dragging || undefined}
      title={ask && !working ? `${worker.name} is waiting for you: ${plainLine(ask.question)}` : `${worker.name}: ${rowPreview(worker, now)}`}
      onClick={onOpen}
      {...drag}
    >
      <span className="wk-pin__face">
        <WorkerFace color={worker.color} shape={worker.shape} mood={workerMood(worker, now)} size={40} attention={worker.asks.length > 0} busy={working} />
      </span>
      <span className="wk-pin__name">{worker.name}</span>
      {working ? (
        <Loader2 size={11} strokeWidth={2.2} className="spinner wk-pin__mark" />
      ) : ask ? (
        <span className="worker-row__dot wk-pin__mark" data-tone="waiting" role="img" aria-label={`${worker.asks.length} waiting on you`} />
      ) : worker.unread > 0 ? (
        <span className="worker-row__dot wk-pin__mark" role="img" aria-label={`${worker.unread} unread`} />
      ) : null}
    </button>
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
