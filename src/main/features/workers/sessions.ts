import { statSync } from 'node:fs'
import { homedir } from 'node:os'
import type { Chat, ChatMessage, Project } from '@shared/types'
import { PANE_NAMES, type TerminalAgentId, type TerminalPaneSpec } from '@shared/terminals'
import { WORKER_PANE_REF } from '@shared/workerSessions'
import type { AgentTool, ToolContext, ToolResult, ToolSource } from '../../agent/tools'
import type { AgentTerminalsHost } from '../terminals/agentTools'
import { screenText } from '../terminals/screenText'

/**
 * A worker's way into the user's coding sessions: the coding agents running
 * in the ADE's terminals (Claude Code, Codex, Gemini…) and the project chats
 * in Chat (the chats that code in a project folder). Those sessions have been
 * working in a project for hours and know its spec, its code and its
 * decisions; a worker that lacks that context asks one of them rather than
 * guessing, and can ask it to check something against what it knows ("is
 * this PCB layout right for the spec?").
 *
 * The worker sticks to the sessions that are already open: they are where the
 * context is, and every new one starts from nothing and costs the user's
 * plan. open_session starts a new terminal only when none of a project's
 * sessions can help, and says why; close_session closes the ones it opened.
 *
 * Whatever a worker types into a session shows there under its name, so the
 * user sees who asked what. A session busy with the user's own work is never
 * interrupted. The tools are the worker's alone (never a guest's turn, see
 * guests.ts) and asking or opening counts as a change: a look-only worker can
 * list and read sessions but not drive them.
 */

/** What a project chat's ask comes back with (the renderer sends it and waits for the reply). */
export type ChatAskResult = { ok: true; text: string } | { ok: false; error: string; busy?: boolean }

export interface SessionsHost {
  /** The ADE's terminals, as terminals/agentTools.ts drives them; null without the ADE. */
  terminals: AgentTerminalsHost | null
  /** The agent the session watch sees running in a pane: `claude` typed into a plain shell. */
  agentIn?: (paneId: string) => TerminalAgentId | null
  chats(): Chat[]
  projects(): Project[]
  /** Whether a chat's reply is being written right now. */
  replying(chat: Chat): boolean
  /** Sends `text` into a chat as a message and resolves with the reply once it is done. */
  askChat(chatId: string, text: string, signal: AbortSignal, timeoutMs: number): Promise<ChatAskResult>
  workerName(id: string): string | null
  sleep?: (ms: number) => Promise<void>
  now?: () => number
}

/** Terminals one worker may have open at once: a worker that opens one for every question would bury the ADE. */
export const MAX_WORKER_TERMINALS = 2
const CHAT_DAYS = 14
const LIST_CHATS = 12
const READ_LINES = 80
const MAX_READ_LINES = 400
const READ_MESSAGES = 12
const MAX_READ_MESSAGES = 40
const READ_CHARS = 14_000
const ASK_CHARS = 4000
const REPLY_CHARS = 9000
const ASK_WAIT_S = 300
const MAX_WAIT_S = 900
/** How long an ask waits for a busy session to finish what it is doing before giving up. */
const BUSY_WAIT_MS = 90_000
const SETTLED_MS = 2500
/** The longest a terminal's agent is given to start before a question is typed into it. */
const STARTUP_MS = 30_000
const ENTER_AFTER_MS = 120
/** An ask this recent counts as having tried the existing sessions (open_session). */
const TRIED_MS = 60 * 60_000

const str = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')
const num = (value: unknown, fallback: number, max: number): number => {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN
  return Number.isFinite(n) && n > 0 ? Math.min(Math.round(n), max) : fallback
}
const fail = (text: string): ToolResult => ({ text, isError: true })
const home = homedir()
const short = (path: string): string => (path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path)
const clip = (text: string, max: number): string => (text.length > max ? `…${text.slice(text.length - max)}` : text)

function ago(ms: number): string {
  const minutes = Math.round(ms / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.round(minutes / 60)
  return hours < 48 ? `${hours}h ago` : `${Math.round(hours / 24)}d ago`
}

function workerOf(ctx: ToolContext): string {
  const id = ctx.request.workerId
  if (!id) throw new Error('Only a worker can use this tool.')
  return id
}

/** The marker a pane a worker opened carries (TerminalPaneSpec.openedBy), and the touch the ADE shows. */
export const workerRef = (workerId: string): string => `${WORKER_PANE_REF}${workerId}`

interface TerminalSession {
  kind: 'terminal'
  id: string
  paneId: string
  name: string
  runs: string
  agent: TerminalAgentId
  folder: string
  status: string
  task: string | null
  openedBy: string | null
}

interface ChatSession {
  kind: 'chat'
  id: string
  chat: Chat
  name: string
  folder: string
  status: 'replying' | 'idle'
  at: number
}

type Session = TerminalSession | ChatSession

function textOf(message: ChatMessage): string {
  return message.parts
    .map((part) => {
      // Its thinking is its own; what it said and did is the session.
      if (part.type !== 'tool') return part.type === 'text' ? part.text : ''
      const detail = String(part.input.path ?? part.input.command ?? part.input.query ?? part.input.url ?? '').slice(0, 120)
      return `[${part.name}${detail ? ` ${detail}` : ''}]`
    })
    .join('\n')
    .trim()
}

export function sessionsToolSource(host: SessionsHost): ToolSource {
  const sleep = host.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  const now = host.now ?? Date.now
  /** When each worker last asked a session on each folder: open_session wants the existing ones tried first. */
  const asked = new Map<string, number>()
  const askedKey = (workerId: string, folder: string): string => `${workerId}\n${folder}`

  const terminalSessions = async (): Promise<TerminalSession[]> => {
    const t = host.terminals
    if (!t) return []
    const labels = new Map((await t.agents()).map((a) => [a.id as string, a.label]))
    return Object.entries(t.layout()).flatMap(([folder, panes]) =>
      panes
        .filter((pane) => !pane.id.startsWith('guest-'))
        .flatMap((pane): TerminalSession[] => {
          // A plain shell is a session only while a coding agent runs in it.
          const agent = pane.agent !== 'shell' ? pane.agent : (host.agentIn?.(pane.id) ?? null)
          if (!agent || agent === 'shell') return []
          return [
            {
              kind: 'terminal',
              id: `terminal:${pane.id}`,
              paneId: pane.id,
              name: pane.name,
              runs: labels.get(agent) ?? agent,
              agent,
              folder,
              status: t.status(pane.id),
              task: t.task(pane.id),
              openedBy: pane.openedBy ?? null
            }
          ]
        })
    )
  }

  const chatSessions = (): ChatSession[] => {
    const folders = new Map(host.projects().flatMap((p) => (p.folder ? [[p.id, p.folder] as const] : [])))
    return host
      .chats()
      .filter((c) => c.projectId && folders.has(c.projectId) && !c.archived && !c.temporary && c.messages.length > 0)
      .map((chat) => ({
        kind: 'chat' as const,
        id: `chat:${chat.id}`,
        chat,
        name: chat.title || 'Untitled chat',
        folder: folders.get(chat.projectId!)!,
        status: host.replying(chat) ? ('replying' as const) : ('idle' as const),
        at: chat.updatedAt
      }))
      .sort((a, b) => b.at - a.at)
  }

  const everySession = async (): Promise<Session[]> => [...(await terminalSessions()), ...chatSessions()]

  /** A session named by id (`terminal:…`, `chat:…`, a bare pane or chat id) or by its name. */
  const find = async (ref: string): Promise<Session> => {
    if (!ref) throw new Error('`session` is required: an id from list_sessions.')
    const all = await everySession()
    const exact = all.find((s) => s.id === ref || (s.kind === 'terminal' ? s.paneId === ref : s.chat.id === ref))
    if (exact) return exact
    const named = all.filter((s) => s.name.toLowerCase() === ref.toLowerCase())
    if (named.length === 1) return named[0]
    if (named.length > 1) throw new Error(`More than one session is called "${ref}": use its id (${named.map((s) => s.id).join(', ')}).`)
    throw new Error(`No session "${ref}". list_sessions shows the ones there are.`)
  }

  const matches = (s: Session, project: string): boolean => {
    const q = project.toLowerCase()
    return s.folder.toLowerCase().includes(q) || short(s.folder).toLowerCase().includes(q) || s.name.toLowerCase().includes(q)
  }

  const line = (s: Session): string => {
    if (s.kind === 'terminal') {
      const status = s.status === 'stopped' ? 'not started since Eaon opened (asking starts it)' : s.status
      return `- ${s.id} "${s.name}": ${s.runs} in ${short(s.folder)}, ${status}${s.task ? `, on: ${s.task.slice(0, 120)}` : ''}${s.openedBy ? ' (opened by a worker)' : ''}`
    }
    const model = s.chat.modelId ? `, model ${s.chat.modelId}` : ''
    return `- ${s.id} "${s.name}": project chat in ${short(s.folder)}${model}, ${s.status === 'replying' ? 'replying now' : `last active ${ago(now() - s.at)}`}`
  }

  const readScreen = async (paneId: string, lines: number): Promise<string> => {
    const shot = host.terminals!.snapshot(paneId)
    return screenText(shot.data, shot.cols, shot.rows, lines)
  }

  /** Waits while a session is busy with something else; false when it still is. */
  const untilFree = async (s: Session, signal: AbortSignal): Promise<boolean> => {
    const from = now()
    const busy = (): boolean => (s.kind === 'terminal' ? host.terminals!.status(s.paneId) === 'working' : host.replying(s.chat))
    while (busy()) {
      if (signal.aborted || now() - from >= BUSY_WAIT_MS) return false
      await sleep(1000)
    }
    return true
  }

  const listSessions: AgentTool = {
    name: 'list_sessions',
    description:
      "The user's coding sessions: coding agents in the ADE's terminals (Claude Code, Codex…) and project chats in Chat. Each has an id, its project folder, and whether it is busy. `project` keeps the ones whose folder or name contains it.",
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string', description: 'Part of a folder path or a name, e.g. "pcb" or "~/Code/router".' },
        all: { type: 'boolean', description: 'Also stopped terminals and chats older than two weeks.' }
      }
    },
    mutating: false,
    run: async (input) => {
      const project = str(input.project)
      const all = input.all === true
      const cutoff = now() - CHAT_DAYS * 86_400_000
      let sessions = (await everySession()).filter((s) => all || (s.kind === 'terminal' ? s.status !== 'exited' : s.at >= cutoff))
      if (project) sessions = sessions.filter((s) => matches(s, project))
      const terminals = sessions.filter((s) => s.kind === 'terminal')
      const chats = sessions.filter((s) => s.kind === 'chat').slice(0, project ? LIST_CHATS * 2 : LIST_CHATS)
      if (terminals.length === 0 && chats.length === 0) {
        return project
          ? `No coding session is on a project matching "${project}". list_sessions without \`project\` shows them all${host.terminals ? '; open_session starts one if you really need it' : ''}.`
          : 'The user has no coding sessions open: no coding agents in the ADE and no project chats.'
      }
      const parts: string[] = []
      if (terminals.length) parts.push(`ADE terminals:\n${terminals.map(line).join('\n')}`)
      if (chats.length) parts.push(`Project chats:\n${chats.map(line).join('\n')}`)
      parts.push('read_session shows what one has been doing; ask_session asks it. Never interrupt one that is working or replying.')
      return parts.join('\n\n')
    }
  }

  const readSession: AgentTool = {
    name: 'read_session',
    description: "What a coding session shows: a terminal's last lines, or a project chat's last messages. Read before asking, so you don't ask what it already said.",
    inputSchema: {
      type: 'object',
      properties: {
        session: { type: 'string', description: 'Its id from list_sessions, or its name.' },
        lines: { type: 'number', description: `A terminal's lines from the bottom (default ${READ_LINES}, up to ${MAX_READ_LINES}).` },
        messages: { type: 'number', description: `A chat's last messages (default ${READ_MESSAGES}, up to ${MAX_READ_MESSAGES}).` }
      },
      required: ['session']
    },
    mutating: false,
    run: async (input) => {
      let s: Session
      try {
        s = await find(str(input.session))
      } catch (error) {
        return fail((error as Error).message)
      }
      if (s.kind === 'terminal') {
        const screen = await readScreen(s.paneId, num(input.lines, READ_LINES, MAX_READ_LINES))
        return `${s.runs} "${s.name}" in ${short(s.folder)}, ${s.status}.\n\n${screen || '(nothing on its screen yet)'}`
      }
      const count = num(input.messages, READ_MESSAGES, MAX_READ_MESSAGES)
      const said = s.chat.messages
        .filter((m) => m.role !== 'system')
        .slice(-count)
        .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${textOf(m) || '(nothing)'}`)
        .join('\n\n')
      const summary = s.chat.summary?.text ? `Earlier, in summary: ${s.chat.summary.text.slice(0, 2000)}\n\n` : ''
      return `Project chat "${s.name}" in ${short(s.folder)}, ${s.status}.\n\n${clip(summary + said, READ_CHARS)}`
    }
  }

  const askSession: AgentTool = {
    name: 'ask_session',
    description: [
      'Ask one of the user’s coding sessions something, and wait for its answer: what a project’s spec says, how a part is meant to work, or to check work against what it knows ("is this PCB layout right for the spec?").',
      'Your message shows in that session under your name. Give the context it needs and say what you want back.',
      'It acts with its own access. A session that is busy is waited for briefly, never interrupted.'
    ].join(' '),
    inputSchema: {
      type: 'object',
      properties: {
        session: { type: 'string', description: 'Its id from list_sessions, or its name.' },
        message: { type: 'string', description: 'What to ask or tell it, self-contained.' },
        wait_seconds: { type: 'number', description: `How long to wait for its answer (default ${ASK_WAIT_S}, up to ${MAX_WAIT_S}).` }
      },
      required: ['session', 'message']
    },
    mutating: true,
    describe: (input) => `Ask ${str(input.session) || 'a session'}`,
    run: async (input, ctx) => {
      const workerId = workerOf(ctx)
      const message = str(input.message)
      if (!message) return fail('`message` is required.')
      let s: Session
      try {
        s = await find(str(input.session))
      } catch (error) {
        return fail((error as Error).message)
      }
      const who = host.workerName(workerId) ?? 'a worker'
      const text = `[From ${who}, one of the user's Eaon workers] ${message}`.replace(/\s*[\r\n]+\s*/g, ' ').slice(0, ASK_CHARS)
      const limit = num(input.wait_seconds, ASK_WAIT_S, MAX_WAIT_S) * 1000
      ctx.progress(`Waiting for ${s.name}…`)

      if (s.kind === 'chat') {
        if (!(await untilFree(s, ctx.signal))) {
          return fail(`"${s.name}" is still replying to something else. Don't interrupt it: ask again later, or ask another session.`)
        }
        asked.set(askedKey(workerId, s.folder), now())
        const result = await host.askChat(s.chat.id, text, ctx.signal, limit)
        if (!result.ok) return fail(result.busy ? `"${s.name}" is busy. Ask again later, or ask another session.` : `"${s.name}" couldn't answer: ${result.error}`)
        return `"${s.name}" answered:\n\n${clip(result.text || '(an empty reply)', REPLY_CHARS)}`
      }

      const t = host.terminals!
      if (t.status(s.paneId) === 'exited') return fail(`${s.runs} in "${s.name}" has exited. Ask another session.`)
      if (!t.running(s.paneId)) {
        // Not started since Eaon opened: start it, and let its agent come back up before anything is typed.
        await t.start(s.paneId)
        const from = now()
        let quietSince: number | null = null
        let sawWork = false
        while (now() - from < STARTUP_MS && !ctx.signal.aborted) {
          if (t.status(s.paneId) === 'working') {
            sawWork = true
            quietSince = null
          } else {
            quietSince ??= now()
            if (now() - quietSince >= SETTLED_MS && (sawWork || now() - from >= 4 * SETTLED_MS)) break
          }
          await sleep(500)
        }
      }
      if (!(await untilFree(s, ctx.signal))) {
        const screen = await readScreen(s.paneId, 20)
        return fail(`"${s.name}" is busy with something else, so it wasn't interrupted. Ask again later, or ask another session. Its screen:\n\n${screen}`)
      }
      asked.set(askedKey(workerId, s.folder), now())
      t.touched(s.paneId, workerRef(workerId), 'typed')
      t.write(s.paneId, text)
      await sleep(ENTER_AFTER_MS)
      t.write(s.paneId, '\r')

      const from = now()
      let quietSince: number | null = null
      let sawWork = false
      let ended: 'answered' | 'exited' | 'timeout' | 'stopped' = 'timeout'
      while (now() - from < limit) {
        if (ctx.signal.aborted) {
          ended = 'stopped'
          break
        }
        const status = t.status(s.paneId)
        if (status === 'exited' || status === 'stopped') {
          ended = 'exited'
          break
        }
        if (status === 'working') {
          sawWork = true
          quietSince = null
        } else {
          quietSince ??= now()
          // An agent takes a moment to start on a message: quiet only counts once it has worked, or after a while.
          if (now() - quietSince >= SETTLED_MS && (sawWork || now() - from >= 4 * SETTLED_MS)) {
            ended = 'answered'
            break
          }
        }
        await sleep(500)
      }
      const screen = await readScreen(s.paneId, 120)
      // What it printed after the question, when the question can still be found on its screen.
      const mark = screen.lastIndexOf(`[From ${who}`)
      const reply = clip(mark >= 0 ? screen.slice(mark) : screen, REPLY_CHARS)
      if (ended === 'answered') return `"${s.name}" (${s.runs}) answered:\n\n${reply}`
      if (ended === 'timeout')
        return `"${s.name}" is still working on it after ${Math.round(limit / 1000)}s. read_session later for its answer. So far:\n\n${reply}`
      if (ended === 'stopped') return fail('Stopped.')
      return fail(`${s.runs} in "${s.name}" stopped before answering. Its screen:\n\n${reply}`)
    }
  }

  const openSession: AgentTool = {
    name: 'open_session',
    description: [
      'Start a new coding agent (Claude Code by default) in a new ADE terminal on a project folder, with a task. Rarely needed: the sessions already open hold the context, a new one starts from nothing.',
      'Only when none of that project’s sessions can help (there are none, or each is busy on the user’s own work), and `why` says which. Close it with close_session when you are done.'
    ].join(' '),
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string', description: 'Absolute path of the project folder, open in the ADE.' },
        task: { type: 'string', description: 'What it should do or answer, self-contained.' },
        why: { type: 'string', description: 'Why none of the open sessions on this project could do it.' },
        agent: { type: 'string', description: 'What runs in it: "claude" (default), "codex", or another agent the ADE has.' }
      },
      required: ['project', 'task', 'why']
    },
    mutating: true,
    describe: (input) => `Open a session in ${str(input.project)}`,
    run: async (input, ctx) => {
      const workerId = workerOf(ctx)
      const t = host.terminals
      if (!t) return fail('The ADE isn’t available here, so no terminal can be opened. Ask an existing session.')
      const folder = str(input.project).replace(/^~(?=\/|$)/, home).replace(/\/+$/, '')
      const task = str(input.task).replace(/\s*[\r\n]+\s*/g, ' ')
      const why = str(input.why)
      if (!folder || !task) return fail('`project` and `task` are required.')
      if (why.length < 12) return fail('Say in `why` which sessions you tried, or why none of them can do this.')
      const layout = t.layout()
      if (!(folder in layout)) {
        let exists = false
        try {
          exists = statSync(folder).isDirectory()
        } catch {
          /* not there */
        }
        const open = Object.keys(layout).map(short).join(', ')
        return fail(
          exists
            ? `${short(folder)} isn't open in the ADE, so a terminal there wouldn't show. Ask a project chat on it, or ask_user to open it in the ADE.${open ? ` Open in the ADE: ${open}.` : ''}`
            : `${short(folder)} isn't a folder that exists.`
        )
      }
      const mine = (await terminalSessions()).filter((s) => s.openedBy === workerRef(workerId) && s.status !== 'exited')
      if (mine.length >= MAX_WORKER_TERMINALS) {
        return fail(`You already have ${mine.length} sessions open (${mine.map((s) => s.id).join(', ')}). Ask one of them, or close_session one first.`)
      }
      // The project's own sessions first: one that's free and hasn't been asked yet is where the context is.
      const here = (await everySession()).filter((s) => s.folder === folder && (s.kind === 'chat' ? s.at >= now() - CHAT_DAYS * 86_400_000 : s.status !== 'exited'))
      // A terminal not started since Eaon opened is free too: asking starts it.
      const free = here.filter((s) => s.status === 'idle' || s.status === 'stopped')
      const tried = now() - (asked.get(askedKey(workerId, folder)) ?? 0) < TRIED_MS
      if (free.length > 0 && !tried) {
        return fail(`These sessions on ${short(folder)} are free and know the project:\n${free.map(line).join('\n')}\nask_session one of them first. Open a new one only if they can't help.`)
      }
      const agents = await t.agents()
      const want = (str(input.agent) || 'claude').toLowerCase()
      const agent = agents.find((a) => a.id === want || a.label.toLowerCase() === want)
      if (!agent || agent.id === 'shell') return fail(`No coding agent "${want}". Installed: ${agents.filter((a) => a.installed && a.id !== 'shell').map((a) => a.id).join(', ')}.`)
      if (!agent.installed) return fail(`${agent.label} isn't installed here.${agent.installHint ? ` (${agent.installHint})` : ''}`)
      const panes = layout[folder] ?? []
      const taken = new Set(panes.map((p) => p.name.toLowerCase()))
      const name = PANE_NAMES.find((n) => !taken.has(n.toLowerCase())) ?? `Terminal ${panes.length + 1}`
      const who = host.workerName(workerId) ?? 'a worker'
      const pane: TerminalPaneSpec = {
        id: `pane-${Math.random().toString(36).slice(2, 10)}${now().toString(36)}`,
        name,
        agent: agent.id as TerminalAgentId,
        openedBy: workerRef(workerId),
        prompt: `[From ${who}, one of the user's Eaon workers] ${task}`.slice(0, ASK_CHARS)
      }
      await t.open(folder, pane)
      t.touched(pane.id, workerRef(workerId), 'opened')
      asked.set(askedKey(workerId, folder), now())
      return `Opened terminal:${pane.id} "${name}" running ${agent.label} in ${short(folder)}, started on the task. read_session it in a while for the answer, ask_session to tell it more, close_session when you're done.`
    }
  }

  const closeSession: AgentTool = {
    name: 'close_session',
    description: 'Close a terminal you opened with open_session, ending what runs in it. The user’s own sessions can’t be closed.',
    inputSchema: { type: 'object', properties: { session: { type: 'string', description: 'Its id from list_sessions.' } }, required: ['session'] },
    mutating: true,
    run: async (input, ctx) => {
      const workerId = workerOf(ctx)
      let s: Session
      try {
        s = await find(str(input.session))
      } catch (error) {
        return fail((error as Error).message)
      }
      if (s.kind !== 'terminal' || s.openedBy !== workerRef(workerId)) return fail(`"${s.name}" isn't one you opened; only the user closes it.`)
      host.terminals!.close(s.folder, s.paneId)
      return `Closed "${s.name}".`
    }
  }

  const reading = [listSessions, readSession]
  const driving = host.terminals ? [askSession, openSession, closeSession] : [askSession]
  return {
    id: 'worker-sessions',
    tools: (query) => {
      if (query.mode !== 'work' || !query.request.workerId) return []
      // A worker's sub-agents may look; only the worker itself talks to the user's sessions.
      return query.depth === 0 ? [...reading, ...driving] : reading
    }
  }
}

export const SESSION_TOOLS = new Set(['list_sessions', 'read_session', 'ask_session', 'open_session', 'close_session'])
