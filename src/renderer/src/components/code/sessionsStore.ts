import { useEffect } from 'react'
import { create } from 'zustand'
import { groupSessions, keepOrder, splitArchived, type AdeConversation, type AdeSession, type NewSessionExtras, type NewSessionRequest, type ParallelRun, type ProjectGroup } from '@shared/adeSessions'
import { copiedSummary } from '@shared/worktreeCopy'
import type { NewRemoteSessionRequest } from '@shared/adeRemote'
import type { TerminalAgentId } from '@shared/terminals'
import { useApp } from '../../state/store'
import { useCode } from './codeStore'
import { terminals } from './terminal/registry'
import { useTerminals } from './terminal/terminalStore'
import { notify } from '../Notice'
import { shouldSleep, type PaneLife } from '@shared/adeSleep'

/**
 * The ADE's sessions in the window (see `shared/adeSessions.ts`). The session
 * shown is the one whose folder is the ADE's folder (`useCode.cwd`), which
 * main reopens at launch — so there is no separate "current session" to keep.
 */

interface SessionsState {
  loaded: boolean
  error: string | null
  sessions: AdeSession[]
  /** Past conversations per folder, loaded when a session is shown. */
  conversations: Record<string, AdeConversation[]>
  /** The conversation each pane is in, as main last saw it. */
  paneConversations: Record<string, string | null>
  /** Projects folded away in the sidebar. */
  collapsed: Record<string, boolean>
  /** The New session dialog, for this project; undefined when closed. */
  creatingIn: string | null | undefined

  load: () => Promise<void>
  open: (session: AdeSession) => Promise<void>
  /**
   * What clicking a session does: opens it (when it isn't already) and shows
   * it, from wherever the app is — Pull requests, Linear, Models or another
   * mode. `open` alone only switches the folder, for the openings nobody
   * clicked (a sync, the Eaon CLI), which mustn't pull the page away.
   */
  show: (session: AdeSession) => Promise<void>
  /** A folder's own session (made when it has none), opened. */
  openFolder: (folder: string) => Promise<void>
  /** Starts with one agent's pane (maybe with a first task). */
  create: (req: NewSessionRequest, agent: TerminalAgentId | null, extras?: NewSessionExtras) => Promise<string | null>
  /** The same task given to several agents, each in a session and worktree of its own; the first one is shown. */
  createParallel: (runs: ParallelRun[], req: NewSessionRequest, extras?: NewSessionExtras) => Promise<string | null>
  /** Removes a session after closing its terminals; an error to show, or null. */
  remove: (session: AdeSession, deleteWorktree: boolean) => Promise<string | null>
  /** The ADE shows another session because `session` is gone from the list (removed, or archived). */
  leave: (session: AdeSession) => Promise<void>
  rename: (session: AdeSession, title: string) => Promise<void>
  /**
   * Moves a session to the Archived group: its terminals end (each pane keeps
   * its place and the conversation it was in), nothing on disk is touched.
   * An error to show, or null.
   */
  archive: (session: AdeSession) => Promise<string | null>
  /** Brings an archived session back and shows it, its terminals starting again on their conversations. An error, or null. */
  restore: (session: AdeSession) => Promise<string | null>
  /**
   * Puts a session to sleep (shared/adeSleep.ts): its terminals end and give
   * their memory back, each pane keeping its place and conversation, and it
   * stays in the list. Showing it starts them again. The session open in the
   * ADE is left first, for one that's awake, as showing it would wake it.
   */
  sleep: (session: AdeSession) => Promise<void>
  /** Every session but the one open, asleep; how many were. */
  sleepOthers: () => Promise<number>
  /** Takes a project and all its sessions off the sidebar; nothing on disk is deleted. An error, or null. */
  removeProject: (project: string) => Promise<string | null>
  loadConversations: (cwd: string) => Promise<void>
  /** Reopens a past conversation in a new pane of its session. */
  resume: (session: AdeSession, conversation: AdeConversation) => Promise<void>
  /** `resume`, after checking its CLI is installed (saying how to get it when it isn't). */
  reopen: (session: AdeSession, conversation: AdeConversation) => void
  /**
   * A session Eaon set up for a task (a pull request to review, a Linear
   * issue): shown, with Claude Code (or Codex) started on `prompt`. An error
   * to show, or null.
   */
  startTask: (session: AdeSession, prompt: string) => Promise<string | null>
  toggleProject: (project: string) => void
  newSession: (project?: string | null) => void
  closeNewSession: () => void
  /** The "Session over SSH" dialog is open. */
  connecting: boolean
  setConnecting: (open: boolean) => void
  /** A session in a folder on an SSH host, opened, with `agent` started in it; an error to show, or null. */
  createRemote: (req: NewRemoteSessionRequest, agent: TerminalAgentId | null, prompt?: string) => Promise<string | null>
}

const COLLAPSED_KEY = 'eaon.ade.collapsed'

function readCollapsed(): Record<string, boolean> {
  try {
    const value = JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '{}') as unknown
    return value && typeof value === 'object' ? (value as Record<string, boolean>) : {}
  } catch {
    return {}
  }
}

const clean = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')

/** Shows the ADE (the Code tab) in the agent view, where the terminals are. */
function showAde(): void {
  const app = useApp.getState()
  const ade = app.workspaces.find((w) => w.kind === 'code')
  if (ade && ade.id !== app.settings?.activeWorkspaceId) app.setWorkspace(ade.id)
  if (app.view !== 'chat') app.setView('chat')
}

export const useAdeSessions = create<SessionsState>((set, get) => ({
  loaded: false,
  error: null,
  sessions: [],
  conversations: {},
  paneConversations: {},
  collapsed: readCollapsed(),
  creatingIn: undefined,
  connecting: false,

  async load() {
    try {
      set({ sessions: await window.api.ade.sessions(), loaded: true, error: null })
    } catch (error) {
      set({ error: clean(error), loaded: true })
    }
  },

  async open(session) {
    useCode.setState({ cwd: session.cwd })
    try {
      useCode.setState({ recents: await window.api.ade.open(session.id) })
    } catch (error) {
      set({ error: clean(error) })
    }
    void get().loadConversations(session.cwd)
  },

  async show(session) {
    if (useCode.getState().cwd !== session.cwd) await get().open(session)
    showAde()
  },

  async openFolder(folder) {
    const { session, recents } = await window.api.ade.openFolder(folder)
    // By folder as well as id: the sidebar shows one session per folder, whatever main sent.
    set((s) => ({ sessions: s.sessions.some((x) => x.id === session.id || x.cwd === session.cwd) ? s.sessions : [...s.sessions, session] }))
    useCode.setState({ cwd: session.cwd, recents })
    void get().loadConversations(session.cwd)
  },

  async create(req, agent, extras) {
    let result: Awaited<ReturnType<typeof window.api.ade.create>>
    try {
      result = await window.api.ade.create(req)
    } catch (error) {
      return clean(error)
    }
    if (!result.ok) return result.error
    const session = result.session
    // Before any agent starts in it: an agent that begins at once finds its .env there.
    const told: { text: string; error?: boolean }[] = []
    if (extras?.copyIgnored) told.push(await copyIgnoredInto(session))
    set((s) => ({ sessions: [...s.sessions, session], creatingIn: undefined, collapsed: { ...s.collapsed, [session.project]: false } }))
    await get().open(session)
    showAde()
    if (agent) {
      await useTerminals.getState().load()
      useTerminals.getState().add(session.cwd, agent, undefined, extras?.prompt)
    }
    // One notice for all of it: a second would replace the first.
    if (told.length > 0) notify(told.map((t) => t.text).join(' '), told.some((t) => t.error) ? 'error' : 'done')
    return null
  },

  async createParallel(runs, req, extras) {
    const made: string[] = []
    for (const run of runs) {
      const failed = await get().create({ ...req, title: run.title, branch: run.branch }, run.agent as TerminalAgentId, extras)
      if (failed) {
        // The first one failing is the dialog's error; a later one leaves what was made and says so.
        if (made.length === 0) return failed
        notify(`${made.length} of ${runs.length} agents started. ${run.title}: ${failed}`, 'error')
        break
      }
      made.push(run.branch)
    }
    // The dialog shows the first agent's session, whichever was made last.
    const first = get().sessions.find((s) => s.project === req.project && s.branch === made[0])
    if (first) await get().open(first)
    return null
  },

  async remove(session, deleteWorktree) {
    // Git won't delete a worktree with changes nobody committed. Asked before
    // anything closes, so a session that stays keeps its agents running.
    if (deleteWorktree && session.worktree) {
      const pending = await window.api.ade.changes(session.cwd).catch(() => null)
      if (pending && pending.files > 0) {
        return `Its worktree has changes nobody committed (${pending.files === 1 ? '1 file' : `${pending.files} files`}), so nothing was removed. Commit or discard them first, or remove the session and keep its folder.`
      }
    }
    // Its terminals end first: a worktree git is asked to remove must not have
    // a shell in it (main waits for them to exit before git runs).
    const panes = useTerminals.getState().layout[session.cwd] ?? []
    for (const pane of panes) useTerminals.getState().close(session.cwd, pane.id)
    let result: Awaited<ReturnType<typeof window.api.ade.remove>>
    try {
      result = await window.api.ade.remove(session.id, { deleteWorktree })
    } catch (error) {
      return clean(error)
    }
    if (!result.ok) return result.error
    set((s) => ({ sessions: s.sessions.filter((x) => x.id !== session.id) }))
    // The session on screen went: show its project's own folder, or another session, or nothing.
    if (useCode.getState().cwd === session.cwd) await get().leave(session)
    return null
  },

  async leave(session) {
    // Never into an archived session: it has no terminals to show.
    const rest = splitArchived(get().sessions).live.filter((x) => x.id !== session.id)
    const next = rest.find((x) => x.cwd === session.project) ?? rest.find((x) => x.project === session.project) ?? rest[0]
    if (next) await get().open(next)
    else useCode.setState({ cwd: null })
  },

  async archive(session) {
    await useTerminals.getState().load()
    const panes = useTerminals.getState().layout[session.cwd] ?? []
    // Which conversation each pane is in, as main last saw it: what restoring brings back.
    const held: Record<string, string | null> =
      panes.length > 0 ? await window.api.terminals.conversations(panes.map((p) => p.id)).catch(() => ({})) : {}
    let archived: AdeSession | null
    try {
      archived = await window.api.adeTools.archive(session.id)
    } catch (error) {
      return clean(error)
    }
    if (!archived) return 'That session isn’t in Terminals any more.'
    const done = archived
    useTerminals.getState().park(session.cwd, held)
    set((s) => ({ sessions: s.sessions.map((x) => (x.id === done.id ? done : x)) }))
    if (useCode.getState().cwd === session.cwd) await get().leave(session)
    return null
  },

  async sleep(session) {
    await useTerminals.getState().load()
    const panes = useTerminals.getState().layout[session.cwd] ?? []
    if (panes.length === 0) return
    const held: Record<string, string | null> = await window.api.terminals.conversations(panes.map((p) => p.id)).catch(() => ({}))
    if (useCode.getState().cwd === session.cwd) {
      const awake = splitArchived(get().sessions).live.find((x) => x.id !== session.id && (useTerminals.getState().layout[x.cwd] ?? []).some((p) => terminals.infoOf(p.id).known))
      if (awake) await get().open(awake)
      else useCode.setState({ cwd: null })
    }
    useTerminals.getState().park(session.cwd, held)
  },

  async sleepOthers() {
    const current = useCode.getState().cwd
    let slept = 0
    for (const session of splitArchived(get().sessions).live) {
      if (session.cwd === current) continue
      if (!(useTerminals.getState().layout[session.cwd] ?? []).some((p) => terminals.infoOf(p.id).known)) continue
      await get().sleep(session)
      slept++
    }
    return slept
  },

  async restore(session) {
    let restored: AdeSession | null
    try {
      restored = await window.api.adeTools.restore(session.id)
    } catch (error) {
      return clean(error)
    }
    if (!restored) return 'That session isn’t in Terminals any more.'
    const back = restored
    set((s) => ({ sessions: s.sessions.map((x) => (x.id === back.id ? back : x)), collapsed: { ...s.collapsed, [back.project]: false } }))
    await get().show(back)
    return null
  },

  async removeProject(project) {
    for (const session of get().sessions.filter((s) => s.project === project)) {
      const failed = await get().remove(session, false)
      if (failed) return failed
    }
    await useCode.getState().forgetFolder(project)
    return null
  },

  async rename(session, title) {
    const renamed = await window.api.ade.rename(session.id, title)
    if (renamed) set((s) => ({ sessions: s.sessions.map((x) => (x.id === renamed.id ? renamed : x)) }))
  },

  async loadConversations(cwd) {
    const paneIds = (useTerminals.getState().layout[cwd] ?? []).map((p) => p.id)
    try {
      const [conversations, held] = await Promise.all([
        window.api.ade.conversations(cwd),
        paneIds.length ? window.api.terminals.conversations(paneIds) : Promise.resolve({} as Record<string, string | null>)
      ])
      set((s) => ({ conversations: { ...s.conversations, [cwd]: conversations }, paneConversations: { ...s.paneConversations, ...held } }))
    } catch {
      /* the list is a convenience; the sidebar shows the panes either way */
    }
  },

  async resume(session, conversation) {
    if (useCode.getState().cwd !== session.cwd) await get().open(session)
    showAde()
    await useTerminals.getState().load()
    const panes = useTerminals.getState().layout[session.cwd] ?? []
    // Already open in a pane: show that one rather than a second copy.
    const holder = panes.find((p) => p.resume === conversation.id || get().paneConversations[p.id] === conversation.id)
    if (holder) {
      terminals.focus(holder.id)
      return
    }
    const pane = useTerminals.getState().add(session.cwd, conversation.agent, conversation.id)
    set((s) => ({ paneConversations: { ...s.paneConversations, [pane.id]: conversation.id } }))
  },

  reopen(session, conversation) {
    // Typed into a shell without the CLI, `claude --resume …` only says "command not found".
    const cli = useTerminals.getState().agents.find((a) => a.id === conversation.agent)
    if (cli && !cli.installed) {
      notify(`${cli.label} isn’t installed on this computer, so this conversation can’t be reopened here.${cli.installHint ? ` To install it: ${cli.installHint}` : ''}`, 'error')
      return
    }
    void get().resume(session, conversation)
  },

  async startTask(session, prompt) {
    set((s) => ({ sessions: s.sessions.some((x) => x.id === session.id) ? s.sessions.map((x) => (x.id === session.id ? session : x)) : [...s.sessions, session] }))
    await useTerminals.getState().load()
    const agents = useTerminals.getState().agents
    const agent = agents.find((a) => a.id === 'claude' && a.installed) ?? agents.find((a) => a.id === 'codex' && a.installed)
    if (!agent) return 'Install Claude Code or Codex to have an agent work on this. The session is ready in Terminals.'
    await get().open(session)
    showAde()
    useTerminals.getState().add(session.cwd, agent.id, undefined, prompt)
    return null
  },

  toggleProject(project) {
    const collapsed = { ...get().collapsed, [project]: !get().collapsed[project] }
    set({ collapsed })
    try {
      localStorage.setItem(COLLAPSED_KEY, JSON.stringify(collapsed))
    } catch {
      /* folding is remembered where it can be */
    }
  },

  newSession(project) {
    const current = get().sessions.find((s) => s.cwd === useCode.getState().cwd)
    set({ creatingIn: project ?? current?.project ?? null })
  },

  closeNewSession() {
    set({ creatingIn: undefined })
  },

  setConnecting(open) {
    set({ connecting: open })
  },

  async createRemote(req, agent, prompt) {
    let result: Awaited<ReturnType<typeof window.api.ade.createRemote>>
    try {
      result = await window.api.ade.createRemote(req)
    } catch (error) {
      return clean(error)
    }
    if (!result.ok) return result.error
    const session = result.session
    set((s) => ({ sessions: s.sessions.some((x) => x.id === session.id) ? s.sessions : [...s.sessions, session], connecting: false }))
    await get().open(session)
    showAde()
    if (agent) {
      await useTerminals.getState().load()
      useTerminals.getState().add(session.cwd, agent, undefined, prompt)
    }
    return null
  }
}))

/** The ignored files Settings → ADE names, copied into a new session's worktree; what to tell the user about it. */
async function copyIgnoredInto(session: AdeSession): Promise<{ text: string; error?: boolean }> {
  try {
    const report = await window.api.adeTools.copyIgnored(session.id)
    const left = report.skipped.length > 0 ? ` Left out: ${report.skipped.map((s) => `${s.path} (${s.reason})`).slice(0, 3).join(', ')}${report.skipped.length > 3 ? ` and ${report.skipped.length - 3} more` : ''}.` : ''
    if (report.copied.length === 0) return { text: `No ignored files were copied into the new worktree.${left}` }
    const n = report.copied.length
    return { text: `Copied ${n} ${n === 1 ? 'file' : 'files'} into the new worktree: ${copiedSummary(report.copied)}.${left}` }
  } catch (error) {
    return { text: `The new session is ready, but its ignored files weren’t copied: ${clean(error)}`, error: true }
  }
}

/** The projects the sidebar showed last, so its order holds still while it is on screen (see keepOrder). */
let shownProjects: string[] = []

/**
 * The sidebar's projects in the order it lists them. The sidebar and the
 * keyboard (ADE shortcuts: open session 3) both read it here, so "3" is the
 * third row you see.
 */
export function orderedGroups(sessions: AdeSession[], recents: string[]): ProjectGroup[] {
  // Archived sessions are not in the tree: they have a group of their own.
  const next = keepOrder(groupSessions(splitArchived(sessions).live, recents), shownProjects)
  shownProjects = next.map((g) => g.project)
  return next
}

/** "New session" from the sidebar or the collapsed rail: the dialog, for the project on screen. */
/** A pane as the sleep rules see it (shared/adeSleep.ts). */
export function paneLife(paneId: string): PaneLife {
  const info = terminals.infoOf(paneId)
  return { known: info.known, status: info.status, lastData: info.lastData, serving: terminals.devServers([paneId]).length > 0 }
}

/** How often auto-sleep looks for sessions gone quiet. */
const AUTO_SLEEP_EVERY_MS = 60_000

/**
 * Settings → ADE → "Sleep idle sessions": once a minute, any session that has
 * been quiet that long goes to sleep (never the open one, one with an agent
 * working, or one serving a local site). Mounted once, for the whole window.
 */
export function useAdeAutoSleep(): void {
  const minutes = useApp((s) => s.settings?.ade.autoSleepMinutes ?? 0)
  useEffect(() => {
    if (!minutes) return
    const look = (): void => {
      const { sessions, sleep } = useAdeSessions.getState()
      const current = useCode.getState().cwd
      const now = Date.now()
      for (const session of splitArchived(sessions).live) {
        const panes = useTerminals.getState().layout[session.cwd] ?? []
        if (shouldSleep(panes.map((p) => paneLife(p.id)), { current: session.cwd === current, minutes, now })) void sleep(session)
      }
    }
    const timer = window.setInterval(look, AUTO_SLEEP_EVERY_MS)
    return () => window.clearInterval(timer)
  }, [minutes])
}

export async function openNewSession(): Promise<void> {
  await useCode.getState().init()
  if (!useAdeSessions.getState().loaded) await useAdeSessions.getState().load()
  useAdeSessions.getState().newSession()
}
