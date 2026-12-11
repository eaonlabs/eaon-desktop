import { create } from 'zustand'
import type { ChatMessage, ChatToolPart, StreamEvent } from '@shared/types'
import {
  MAIN_THREAD,
  threadKey,
  type RoomPost,
  type TeamDraftInput,
  type Worker,
  type WorkerDelegation,
  type WorkerDraft,
  type WorkerExecution,
  type WorkerPlace,
  type WorkerRoom,
  type WorkerSendOptions,
  type WorkerSuggestion,
  type WorkerThread
} from '@shared/workers'
import { reportError } from '../ErrorBoundary'
import { workerAppsEnabled } from '@shared/workerApps'
import type { HouseholdList } from '@shared/workerLists'

/** An IPC failure as the sentence main threw, without Electron's "Error invoking remote method …" prefix. */
export const errorText = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

/**
 * The Workers tab's state. Workers live in the main process, which runs them
 * whether or not a window is open; this store mirrors the list, keeps the
 * threads the user has opened up to date from the stream, and forwards
 * commands. Its own store rather than more fields on `useApp`, so a worker's
 * tokens re-render only the Workers views.
 */
interface WorkersState {
  ready: boolean
  /** Why the team couldn't be loaded; the Workers tab offers to try again. */
  error: string | null
  workers: Worker[]
  /** The worker open in the Workers tab; null shows the team. */
  selectedId: string | null
  /** Threads loaded so far, by threadKey (the worker id for its main thread). */
  threads: Record<string, WorkerThread>
  /** The thread each worker's page shows; absent means its main thread, `'new'` a task being started. */
  openThread: Record<string, string>
  /** Run receipts of the workers whose history has been opened, oldest first. */
  executions: Record<string, WorkerExecution[]>
  /** Open and recent delegations between workers. */
  delegations: WorkerDelegation[]
  /** The run history panel beside a worker's page. */
  activityOpen: boolean
  /**
   * The Details panel beside a worker's page (its look, status, routines,
   * model and memory). A preference kept across launches: it steps aside
   * while Activity or the worker's browser has the side, then comes back.
   */
  detailsOpen: boolean
  setDetailsOpen: (open: boolean) => void
  /** Text a starter on the worker's page put in its composer, for the composer to take. */
  prefill: { workerId: string; text: string; at: number } | null
  prefillComposer: (workerId: string, text: string) => void
  /** The create/edit dialog: closed, creating (`null`), or editing a worker. */
  editing: { workerId: string | null } | null
  /** The worker whose Connect sheet is open (WorkerConnect.tsx): what it can use, and what wakes it. */
  connectFor: string | null
  /** A trigger to start the sheet's form with: a suggestion's, for a worker just made from it. */
  connectDraft: WorkerSuggestion['trigger'] | null
  /** The Connect sheet's tab to open on (This Mac from a Mac app's chip); null for its usual one. */
  connectTab: 'apps' | 'triggers' | 'chat' | 'mac' | null
  openConnect: (id: string | null, draft?: WorkerSuggestion['trigger'], tab?: 'apps' | 'triggers' | 'chat' | 'mac') => void
  /** Ticks every 20 s so relative times and moods that expire stay current. */
  now: number
  /** Group chats, and the posts of the ones opened so far. */
  rooms: WorkerRoom[]
  roomPosts: Record<string, RoomPost[]>
  /** The group chat open in the Workers tab; a worker page and a room are never open at once. */
  selectedRoomId: string | null
  /** The group chat dialog: closed, creating (`null`), or editing a room. */
  roomEditor: { roomId: string | null } | null
  teamDialog: boolean
  /** The worker whose browser is open beside its page; null when none. */
  browserFor: string | null
  /** Workers whose browser panel the user closed: it won't pop open for them again this session. */
  browserDismissed: Set<string>
  /** The worker the user is showing a task in its browser (Teach); null when none. */
  teaching: string | null
  /** The shared household lists (linked apps, labs builds), once a card or the Apps page asked for them. */
  lists: HouseholdList[]
  /** The New worker page (rather than the team) is open. */
  creating: boolean
  /** The worker whose Apps sheet is open; null when none. */
  appsFor: string | null
  /** The password vault's page is open instead of the team. */
  vaultOpen: boolean
  /** The Inbox (agentUi/AgentInbox) is open instead of the team: what waits on the user, what runs, what finished. */
  inboxOpen: boolean
  /** The dialog that imports a worker from a setup file. */
  importOpen: boolean

  init: () => Promise<void>
  select: (id: string | null) => void
  openEditor: (workerId?: string | null) => void
  closeEditor: () => void
  save: (draft: WorkerDraft) => Promise<Worker>
  remove: (id: string) => Promise<void>
  send: (id: string, text: string, files?: string[], options?: WorkerSendOptions) => Promise<void>
  clear: (id: string, threadId?: string) => Promise<void>
  setPaused: (id: string, paused: boolean) => Promise<void>
  /** Pinned as a tile at the sidebar's top, a row in the list, or tucked into Hidden. */
  setPlace: (id: string, place: WorkerPlace) => Promise<void>
  wake: (id: string) => Promise<void>
  stop: (id: string, threadId?: string) => Promise<void>
  loadThread: (id: string, threadId?: string) => Promise<void>
  markRead: (id: string, threadId?: string) => void
  selectThread: (id: string, threadId: string) => void
  loadExecutions: (id: string) => Promise<void>
  retry: (id: string, executionId: string) => Promise<void>
  closeThread: (id: string, threadId: string, closed?: boolean) => Promise<void>
  removeThread: (id: string, threadId: string) => Promise<void>
  setActivityOpen: (open: boolean) => void
  selectRoom: (id: string | null) => void
  openRoomEditor: (roomId?: string | null) => void
  closeRoomEditor: () => void
  saveRoom: (draft: { id?: string; name: string; members: string[] }) => Promise<WorkerRoom>
  removeRoom: (id: string) => Promise<void>
  postToRoom: (id: string, text: string, files?: string[]) => Promise<void>
  openTeamDialog: (open: boolean) => void
  /** Opens a worker's browser beside its page, or closes it (`null`; `dismiss` keeps it from popping open again). */
  setBrowser: (workerId: string | null, dismiss?: string) => void
  /** Teach: hands the user the worker's browser, opened beside its page, and records what they do. */
  startTeaching: (workerId: string) => Promise<void>
  /** Ends Teach: with a task the steps go to the worker; null cancels. Resolves to how many steps were sent. */
  finishTeaching: (task: string | null) => Promise<number>
  createTeam: (draft: TeamDraftInput) => Promise<WorkerRoom>
  loadLists: () => Promise<void>
  /** Opens the New worker page (true) or leaves it. */
  setCreating: (open: boolean) => void
  setAppsFor: (workerId: string | null) => void
  setVaultOpen: (open: boolean) => void
  setInboxOpen: (open: boolean) => void
  setImportOpen: (open: boolean) => void
  /** Makes a copy of a worker and opens it. */
  duplicate: (id: string) => Promise<Worker>
}

let bound = false
let loading: Promise<void> | null = null
// A change pushed while the first list is still on its way is newer than that list.
let pushedWorkers = false
let pushedRooms = false

const DETAILS_KEY = 'eaon.workers.details'

/** The Details panel's saved state, or, the first time, open where the window has room for it. */
function detailsPreference(): boolean {
  try {
    const saved = localStorage.getItem(DETAILS_KEY)
    if (saved) return saved === 'open'
  } catch {
    /* private storage */
  }
  return typeof window !== 'undefined' && window.innerWidth >= 1280
}

export const useWorkers = create<WorkersState>((set, get) => ({
  ready: false,
  error: null,
  workers: [],
  selectedId: null,
  threads: {},
  openThread: {},
  executions: {},
  delegations: [],
  activityOpen: false,
  detailsOpen: detailsPreference(),
  setDetailsOpen(open) {
    try {
      localStorage.setItem(DETAILS_KEY, open ? 'open' : 'closed')
    } catch {
      /* private storage: next time it opens by the window's width */
    }
    // Asking for Details while Activity or the browser has the side moves them out of its way.
    set(open ? { detailsOpen: true, activityOpen: false, browserFor: null } : { detailsOpen: false })
  },
  prefill: null,
  prefillComposer: (workerId, text) => set({ prefill: { workerId, text, at: Date.now() } }),
  editing: null,
  connectFor: null,
  connectDraft: null,
  connectTab: null,
  openConnect: (connectFor, draft, tab) => set({ connectFor, connectDraft: connectFor ? (draft ?? null) : null, connectTab: connectFor ? (tab ?? null) : null }),
  now: Date.now(),
  rooms: [],
  roomPosts: {},
  selectedRoomId: null,
  roomEditor: null,
  teamDialog: false,
  browserFor: null,
  browserDismissed: new Set(),
  teaching: null,
  lists: [],
  creating: false,
  appsFor: null,
  vaultOpen: false,
  inboxOpen: false,
  importOpen: false,

  init() {
    if (get().ready) return Promise.resolve()
    // Calls made while one is on its way (StrictMode runs effects twice) share
    // it. A failed one is forgotten, so the next call — the Workers tab's Try
    // again — starts afresh instead of the tab waiting for good.
    loading ??= load().finally(() => {
      loading = null
    })
    return loading
  },

  select(id) {
    set({ selectedId: id, creating: false, vaultOpen: false, inboxOpen: false, ...(id ? { selectedRoomId: null } : {}) })
    if (id) void get().loadThread(id, get().openThread[id] ?? MAIN_THREAD)
  },
  selectThread(id, threadId) {
    set((s) => ({ openThread: { ...s.openThread, [id]: threadId } }))
    if (threadId !== 'new') void get().loadThread(id, threadId)
  },
  async loadExecutions(id) {
    const list = await window.api.workers.executions(id)
    set((s) => ({ executions: { ...s.executions, [id]: list } }))
  },
  async retry(id, executionId) {
    await window.api.workers.retry(id, executionId)
  },
  async closeThread(id, threadId, closed = true) {
    await window.api.workers.closeThread(id, threadId, closed)
  },
  async removeThread(id, threadId) {
    await window.api.workers.removeThread(id, threadId)
    set((s) => {
      const threads = { ...s.threads }
      delete threads[threadKey(id, threadId)]
      return { threads, openThread: s.openThread[id] === threadId ? { ...s.openThread, [id]: MAIN_THREAD } : s.openThread }
    })
  },
  // Activity and the browser take turns beside a worker: both at once left
  // its conversation a few dozen pixels wide.
  setActivityOpen(open) {
    set(open ? { activityOpen: true, browserFor: null } : { activityOpen: false })
  },
  selectRoom(id) {
    set({ selectedRoomId: id, ...(id ? { selectedId: null, creating: false, vaultOpen: false, inboxOpen: false } : {}) })
    if (!id) return
    void window.api.workers.roomPosts(id).then((posts) => set((s) => ({ roomPosts: { ...s.roomPosts, [id]: posts } })))
    void window.api.workers.markRoomRead(id)
  },
  openRoomEditor(roomId = null) {
    set({ roomEditor: { roomId } })
  },
  closeRoomEditor() {
    set({ roomEditor: null })
  },
  async saveRoom(draft) {
    const room = await window.api.workers.saveRoom(draft)
    set((s) => ({ rooms: s.rooms.some((r) => r.id === room.id) ? s.rooms.map((r) => (r.id === room.id ? room : r)) : [...s.rooms, room] }))
    return room
  },
  async removeRoom(id) {
    await window.api.workers.removeRoom(id)
    set((s) => ({ rooms: s.rooms.filter((r) => r.id !== id), selectedRoomId: s.selectedRoomId === id ? null : s.selectedRoomId }))
  },
  async postToRoom(id, text, files = []) {
    await window.api.workers.postToRoom(id, text, files)
  },
  openTeamDialog(open) {
    set({ teamDialog: open })
  },
  setBrowser(workerId, dismiss) {
    set((s) => ({
      browserFor: workerId,
      ...(workerId ? { activityOpen: false } : {}),
      ...(dismiss ? { browserDismissed: new Set([...s.browserDismissed, dismiss]) } : {}),
      // Opening it on purpose lets it pop open again later.
      ...(workerId && s.browserDismissed.has(workerId) ? { browserDismissed: new Set([...s.browserDismissed].filter((id) => id !== workerId)) } : {})
    }))
  },
  async startTeaching(workerId) {
    const current = get().teaching
    if (current && current !== workerId) await window.api.workers.teachStop(current, null)
    await window.api.workers.teachStart(workerId)
    set({ teaching: workerId })
    get().setBrowser(workerId)
  },
  async finishTeaching(task) {
    const workerId = get().teaching
    if (!workerId) return 0
    const sent = await window.api.workers.teachStop(workerId, task)
    set({ teaching: null })
    return sent
  },
  async createTeam(draft) {
    const { room, workers } = await window.api.workers.createTeam(draft)
    set((s) => ({
      workers: [...s.workers, ...workers.filter((w) => !s.workers.some((x) => x.id === w.id))],
      rooms: s.rooms.some((r) => r.id === room.id) ? s.rooms : [...s.rooms, room]
    }))
    return room
  },
  openEditor(workerId = null) {
    // A new worker is made in a small dialog over whatever is open; editing one is the editor dialog.
    if (workerId === null) set({ creating: true })
    else set({ editing: { workerId } })
  },
  setCreating(open) {
    set({ creating: open })
  },
  setAppsFor(workerId) {
    set({ appsFor: workerId })
  },
  setVaultOpen(open) {
    set({ vaultOpen: open, ...(open ? { selectedId: null, selectedRoomId: null, creating: false, inboxOpen: false } : {}) })
  },
  setInboxOpen(open) {
    set({ inboxOpen: open, ...(open ? { selectedId: null, selectedRoomId: null, creating: false, vaultOpen: false } : {}) })
  },
  setImportOpen(open) {
    set({ importOpen: open })
  },
  async duplicate(id) {
    const worker = await window.api.workers.duplicate(id)
    set((s) => ({ workers: s.workers.some((w) => w.id === worker.id) ? s.workers : [...s.workers, worker] }))
    get().select(worker.id)
    return worker
  },
  async loadLists() {
    if (!workerAppsEnabled()) return
    const lists = await window.api.workers.lists()
    set({ lists })
  },
  closeEditor() {
    set({ editing: null })
  },

  async save(draft) {
    const worker = await window.api.workers.save(draft)
    // The change event carries it too; merging here means the caller can
    // select it straight away without waiting for the round trip.
    set((s) => ({
      workers: s.workers.some((w) => w.id === worker.id) ? s.workers.map((w) => (w.id === worker.id ? worker : w)) : [...s.workers, worker]
    }))
    return worker
  },
  async remove(id) {
    await window.api.workers.remove(id)
    set((s) => {
      const threads = Object.fromEntries(Object.entries(s.threads).filter(([key]) => key !== id && !key.startsWith(`${id}#`)))
      return { workers: s.workers.filter((w) => w.id !== id), threads, selectedId: s.selectedId === id ? null : s.selectedId }
    })
  },
  async send(id, text, files = [], options = {}) {
    const { threadId } = await window.api.workers.send(id, text, files, options)
    // A new task opens its thread, so the user sees it start.
    if (options.threadId === 'new') get().selectThread(id, threadId)
  },
  async clear(id, threadId = MAIN_THREAD) {
    await window.api.workers.clear(id, threadId)
    const key = threadKey(id, threadId)
    set((s) => (s.threads[key] ? { threads: { ...s.threads, [key]: { ...s.threads[key], messages: [], summary: null } } } : {}))
  },
  async setPaused(id, paused) {
    await window.api.workers.setPaused(id, paused)
  },
  async setPlace(id, place) {
    // Moved at once, so a drop lands where it was dropped; the saved list that follows confirms it.
    const before = get().workers
    set({
      workers: before.map((w) =>
        w.id === id ? { ...w, pinnedAt: place === 'pinned' ? (w.pinnedAt ?? Date.now()) : null, hidden: place === 'hidden' } : w
      )
    })
    try {
      await window.api.workers.setPlace(id, place)
    } catch (error) {
      set({ workers: before })
      throw error
    }
  },
  async wake(id) {
    await window.api.workers.wake(id)
  },
  async stop(id, threadId = MAIN_THREAD) {
    await window.api.workers.stop(id, threadId)
  },
  async loadThread(id, threadId = MAIN_THREAD) {
    const thread = await window.api.workers.thread(id, threadId)
    set((s) => ({ threads: { ...s.threads, [threadKey(id, threadId)]: thread } }))
  },
  markRead(id, threadId = MAIN_THREAD) {
    const worker = get().workers.find((w) => w.id === id)
    if (!worker) return
    const info = worker.threads.find((t) => t.id === threadId)
    const unread = threadId === MAIN_THREAD ? worker.unread - worker.threads.reduce((n, t) => n + t.unread, 0) : (info?.unread ?? 0)
    if (unread <= 0) return
    set((s) => ({
      workers: s.workers.map((w) =>
        w.id === id
          ? { ...w, unread: Math.max(0, w.unread - unread), threads: w.threads.map((t) => (t.id === threadId ? { ...t, unread: 0 } : t)) }
          : w
      )
    }))
    void window.api.workers.markRead(id, threadId)
  }
}))

/**
 * The team and its group chats, the first time; see `init`. The listeners
 * are bound once per window whatever happens to the list — binding them twice
 * would apply every streamed token twice.
 */
async function load(): Promise<void> {
  try {
    if (!bound) {
      bound = true
      try {
        listen()
      } catch (error) {
        // A preload without one of these: the team still loads, it just
        // doesn't hear about that kind of change.
        reportError({ message: errorText(error), stack: error instanceof Error ? error.stack : undefined, source: 'workers' })
      }
    }
    const [workers, rooms, delegations] = await Promise.all([window.api.workers.list(), window.api.workers.rooms(), window.api.workers.delegations()])
    useWorkers.setState({ ...(pushedWorkers ? {} : { workers }), ...(pushedRooms ? {} : { rooms }), delegations, ready: true, error: null })
  } catch (error) {
    reportError({ message: errorText(error), stack: error instanceof Error ? error.stack : undefined, source: 'workers' })
    useWorkers.setState({ error: errorText(error) })
  }
}

/** The pushes from main that keep this store current. */
function listen(): void {
  const set = useWorkers.setState
  const get = useWorkers.getState
  const api = window.api.workers
  setInterval(() => set({ now: Date.now() }), 20_000)
  api.onChanged((workers) => {
    pushedWorkers = true
    set((s) => ({
      workers,
      // A worker removed elsewhere (or by a colleague's hand) closes its page.
      ...(s.selectedId && !workers.some((w) => w.id === s.selectedId) ? { selectedId: null } : {})
    }))
  })
  api.onMessage(({ workerId, threadId, message }) => {
    const key = threadKey(workerId, threadId)
    set((s) => {
      const thread = s.threads[key]
      if (!thread) return {}
      const index = lastIndexOf(thread.messages, message.id)
      const messages = thread.messages.slice()
      if (index === -1) messages.push(message)
      else messages[index] = message
      return { threads: { ...s.threads, [key]: { ...thread, messages } } }
    })
  })
  api.onEvent(({ workerId, threadId, event }) => {
    const key = threadKey(workerId, threadId)
    set((s) => {
      const thread = s.threads[key]
      if (!thread) return {}
      if (event.type === 'compacted') {
        return { threads: { ...s.threads, [key]: { ...thread, summary: { text: event.summary, throughMessageId: event.throughMessageId } } } }
      }
      const index = lastIndexOf(thread.messages, event.messageId)
      if (index === -1) return {}
      const next = applyEvent(thread.messages[index], event)
      if (next === thread.messages[index]) return {}
      const messages = thread.messages.slice()
      messages[index] = next
      return { threads: { ...s.threads, [key]: { ...thread, messages } } }
    })
  })
  api.onExecution(({ workerId, execution }) => {
    set((s) => {
      const list = s.executions[workerId]
      if (!list) return {}
      const index = list.findIndex((e) => e.id === execution.id)
      const next = index === -1 ? [...list, execution] : list.map((e, i) => (i === index ? execution : e))
      return { executions: { ...s.executions, [workerId]: next.slice(-200) } }
    })
  })
  api.onDelegations((delegations) => set({ delegations }))
  if (workerAppsEnabled()) api.onListsChanged((lists) => set({ lists }))
  api.onOpen((workerId) => {
    set({ selectedId: workerId })
    void import('../../state/store').then(({ useApp }) => {
      const app = useApp.getState()
      const tab = app.workspaces.find((w) => w.kind === 'workers')
      if (tab && app.settings?.activeWorkspaceId !== tab.id) app.setWorkspace(tab.id)
      if (app.view !== 'chat') app.setView('chat')
    })
  })
  api.onRoomsChanged((rooms) => {
    pushedRooms = true
    set((s) => ({ rooms, ...(s.selectedRoomId && !rooms.some((r) => r.id === s.selectedRoomId) ? { selectedRoomId: null } : {}) }))
  })
  api.onRoomPost(({ roomId, post }) => {
    set((s) => {
      const posts = s.roomPosts[roomId]
      if (!posts || posts.some((p) => p.id === post.id)) return {}
      return { roomPosts: { ...s.roomPosts, [roomId]: [...posts, post] } }
    })
  })
  api.onOpenRoom((roomId) => {
    get().selectRoom(roomId)
    void import('../../state/store').then(({ useApp }) => {
      const app = useApp.getState()
      const tab = app.workspaces.find((w) => w.kind === 'workers')
      if (tab && app.settings?.activeWorkspaceId !== tab.id) app.setWorkspace(tab.id)
      if (app.view !== 'chat') app.setView('chat')
    })
  })
  // The browser panel opens by itself when the worker on screen starts using
  // its browser, as Chat's does — unless the user closed it for that worker,
  // or has its Activity open, which the browser would push aside.
  window.api.agentBrowser.onStep((step) => {
    const match = /^worker:(.+)$/.exec(step.target)
    if (!match || step.done) return
    const state = get()
    if (state.selectedId === match[1] && state.browserFor !== match[1] && !state.browserDismissed.has(match[1]) && !state.activityOpen) set({ browserFor: match[1] })
  })
}

function lastIndexOf(messages: ChatMessage[], id: string): number {
  for (let i = messages.length - 1; i >= 0; i--) if (messages[i].id === id) return i
  return -1
}

/**
 * One stream event applied to its message, immutably — the same reduction the
 * chat store and the main process's transcript do, returning the message
 * unchanged when the event does not touch it.
 */
function applyEvent(message: ChatMessage, event: StreamEvent): ChatMessage {
  switch (event.type) {
    case 'delta':
    case 'reasoning': {
      const type = event.type === 'delta' ? 'text' : 'reasoning'
      const parts = message.parts.slice()
      const last = parts[parts.length - 1]
      if (last && last.type !== 'tool' && last.type === type) parts[parts.length - 1] = { ...last, text: last.text + event.text }
      else parts.push({ type, text: event.text })
      return { ...message, parts }
    }
    case 'error':
      return { ...message, error: event.error }
    case 'usage':
      return { ...message, usage: event.usage }
    case 'todos':
      return { ...message, todos: event.todos }
    case 'tool-call':
      return {
        ...message,
        parts: [...message.parts, { type: 'tool', id: event.toolId, name: event.name, input: event.input, output: null, status: 'running' }]
      }
    case 'tool-progress':
    case 'subagent':
    case 'tool-result': {
      const index = message.parts.findIndex((p) => p.type === 'tool' && p.id === event.toolId)
      if (index === -1) return message
      const part = message.parts[index] as ChatToolPart
      const parts = message.parts.slice()
      if (event.type === 'tool-progress') parts[index] = { ...part, progress: event.output }
      else if (event.type === 'subagent') {
        const agents = (part.agents ?? []).slice()
        agents[event.run.index] = event.run
        parts[index] = { ...part, agents }
      } else {
        parts[index] = { ...part, output: event.output, status: event.status, progress: undefined, ...(event.images ? { images: event.images } : {}) }
      }
      return { ...message, parts }
    }
    default:
      return message
  }
}
