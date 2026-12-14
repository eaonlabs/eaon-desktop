import { PANE_NAMES } from '@shared/terminals'
import type { CallCrewTerminal } from '@shared/voiceCall'
import { TerminalLink, type AgentStatus, type CallTerminal } from './terminalCall'

/**
 * A call from the ADE's hold on every terminal in a project: the coding
 * agents (Claude Code, Codex, …) and plain shells. The voice names the one it
 * means ("Sarah"), or means the one the user last talked to; it can open new
 * terminals running any CLI the ADE knows, close the ones it opened, and see
 * what each is doing. Each terminal is a TerminalLink (terminalCall.ts),
 * which types into it and hears when it stops.
 *
 * Nothing here touches Electron: the ADE comes in as a CrewHost, so a test
 * drives it with fake terminals and a fake clock.
 */

export interface CrewPane {
  id: string
  name: string
  /** The ADE's id for what runs in it: "claude", "codex", "shell". */
  agent: string
}

export interface CrewKind {
  id: string
  label: string
  installed: boolean
  installHint?: string
}

export interface CrewHost {
  /** The project's terminals now. */
  panes(): CrewPane[]
  /** Every agent and CLI the ADE knows, installed or not. */
  kinds(): Promise<CrewKind[]> | CrewKind[]
  terminal(paneId: string): CallTerminal
  /** Opens a terminal in the project and starts it, an agent on `prompt`, a shell running `command`; resolves to its id. */
  open(pane: { name: string; agent: string; prompt?: string }, command?: string): Promise<string>
  close(paneId: string): void
}

export interface CrewEvents {
  /** What a terminal was sent (`taskId`, from send or open) is over: `text` is its screen then. */
  finished(taskId: string, outcome: { ok: boolean; text: string }): void
  /** A task that began with a terminal the call opened, for the call to follow like one it sent. */
  started(taskId: string, task: string): void
  /** A terminal worked on something nobody on the call sent and stopped. */
  settled(name: string, runs: string, text: string): void
  /** The terminals, as the card shows them, and the one the user is talking to. */
  roster(terminals: CallCrewTerminal[], focus: string | null): void
}

/** Terminals the call may have open of its own in a project at once. */
export const MAX_CALL_TERMINALS = 8

interface Member {
  pane: CrewPane
  link: TerminalLink
  status: AgentStatus
  /** What the call last sent it, until that's over. */
  task: string | null
  opened: boolean
}

const clip = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text)
const norm = (text: string): string => text.trim().toLowerCase()

export class Crew {
  private readonly members = new Map<string, Member>()
  /**
   * Which terminal each task went to, and what ran in it then. A terminal's
   * CLI is told apart by its process, which can read as a shell for a moment
   * mid-task; the task is still reported as sent to the CLI it went to.
   */
  private readonly tasks = new Map<string, { paneId: string; runs: string }>()
  private kinds: CrewKind[] = []
  private focusId: string | null
  private closed = false
  private lastRoster = ''

  constructor(
    private readonly host: CrewHost,
    private readonly events: CrewEvents,
    focus: string | null,
    private readonly clock: { sleep?: (ms: number) => Promise<void>; now?: () => number } = {}
  ) {
    this.focusId = focus
  }

  /** Learns what can be opened and who is here; call once before the call starts. */
  async load(): Promise<void> {
    try {
      this.kinds = await this.host.kinds()
    } catch {
      this.kinds = []
    }
    this.sync()
    if (this.focusId && !this.members.has(this.focusId)) this.focusId = null
    await this.focused()?.link.screen(30)
  }

  /** What runs in a terminal, as the ADE names it. */
  runs(agent: string): string {
    if (agent === 'shell') return 'Shell'
    return this.kinds.find((k) => k.id === agent)?.label ?? agent
  }

  /** The CLIs that can be opened, by name (plain shells go without saying). */
  openable(): string[] {
    return this.kinds.filter((k) => k.installed && k.id !== 'shell').map((k) => k.label)
  }

  /** For the voice's instructions: who is here, who the user is with, and what that one shows. */
  brief(): { terminals: { name: string; runs: string; shell: boolean; working: boolean }[]; focus: string | null; screen: string } {
    const focused = this.focused()
    return {
      terminals: [...this.members.values()].map((m) => ({ name: m.pane.name, runs: this.runs(m.pane.agent), shell: m.pane.agent === 'shell', working: m.status === 'working' })),
      focus: focused?.pane.name ?? null,
      screen: focused?.link.latest ?? ''
    }
  }

  /** Called every half second while the call is up. */
  tick(): void {
    if (this.closed) return
    this.sync()
    for (const member of this.members.values()) member.link.tick()
  }

  /**
   * send_to_agent: types `message` into the terminal called `name` (or the
   * one the user is with) and presses Enter; returns the task's id.
   */
  send(name: unknown, message: string): string {
    const member = this.resolve(name)
    const local = member.link.send(message)
    return this.began(member, local, message)
  }

  /** The terminal a task went to, by name. */
  taskTerminal(taskId: string): string | undefined {
    const paneId = this.tasks.get(taskId)?.paneId
    return paneId ? (this.members.get(paneId)?.pane.name ?? undefined) : undefined
  }

  /** What ran in the terminal a task went to, when it was sent. */
  taskRuns(taskId: string): string | undefined {
    const task = this.tasks.get(taskId)
    return task && this.members.has(task.paneId) ? task.runs : undefined
  }

  /** read_screen. */
  async check(name: unknown): Promise<string> {
    const member = this.resolve(name)
    this.focus(member)
    return `${member.pane.name} (${this.runs(member.pane.agent)}): ${await member.link.check()}`
  }

  /** press_keys, in the terminal called `name`; answers as the tool's JSON. */
  press(name: unknown, keys: unknown): string {
    let member: Member
    try {
      member = this.resolve(name)
    } catch (error) {
      return JSON.stringify({ ok: false, error: (error as Error).message })
    }
    this.focus(member)
    const answer = JSON.parse(member.link.press(keys)) as Record<string, unknown>
    return JSON.stringify({ ...answer, terminal: member.pane.name })
  }

  /** team_status: a line for each terminal. */
  async status(): Promise<string> {
    const members = [...this.members.values()]
    if (members.length === 0) return JSON.stringify({ ok: true, status: 'No terminal is open in this project yet.' })
    const lines = await Promise.all(
      members.map(async (m) => {
        const screen = await m.link.screen(12)
        const last = screen.split('\n').map((l) => l.trim()).filter(Boolean).pop() ?? ''
        const state = m.status === 'working' ? 'working' : m.status === 'idle' ? 'not working' : 'stopped'
        const on = m.task ? ` on "${clip(m.task, 90)}"` : ''
        const focus = m.pane.id === this.focusId ? ', the one the user is with' : ''
        return `${m.pane.name} (${this.runs(m.pane.agent)}${focus}): ${state}${on}.${last ? ` Last line: ${clip(last, 160)}` : ''}`
      })
    )
    return JSON.stringify({ ok: true, status: lines.join('\n') })
  }

  /**
   * open_terminal: a new terminal running `runs` ("Codex", "shell"), started
   * on `task` if there is one; answers as the tool's JSON.
   */
  async open(runs: unknown, task: unknown, name: unknown): Promise<string> {
    const fail = (error: string): string => JSON.stringify({ ok: false, error })
    const want = typeof runs === 'string' ? norm(runs) : ''
    if (!want) return fail('Say what to run: an agent or CLI, or a shell.')
    const kind = this.kindFor(want)
    if (!kind) {
      const can = this.openable()
      return fail(`Nothing here called "${runs}". ${can.length ? `You can open ${can.join(', ')}, or a shell.` : 'You can open a shell.'}`)
    }
    if (!kind.installed) return fail(`${kind.label} isn't installed on this computer.${kind.installHint ? ` ${kind.installHint}` : ''}`)
    const opened = [...this.members.values()].filter((m) => m.opened).length
    if (opened >= MAX_CALL_TERMINALS) return fail(`This call has ${opened} terminals open already. Close one first.`)
    const taken = new Set(this.host.panes().map((p) => norm(p.name)))
    const asked = typeof name === 'string' ? name.trim().slice(0, 40) : ''
    if (asked && taken.has(norm(asked))) return fail(`A terminal here is already called ${asked}.`)
    const named = asked || PANE_NAMES.find((n) => !taken.has(norm(n))) || `Terminal ${taken.size + 1}`
    const work = typeof task === 'string' ? task.replace(/\s*[\r\n]+\s*/g, ' ').trim().slice(0, 4000) : ''
    const shell = kind.id === 'shell'
    let paneId: string
    try {
      paneId = await this.host.open({ name: named, agent: kind.id, ...(work && !shell ? { prompt: work } : {}) }, shell && work ? work : undefined)
    } catch (error) {
      return fail(`It didn't open: ${(error as Error).message}`)
    }
    this.sync()
    const member = this.members.get(paneId)
    if (!member) return fail("It didn't open.")
    member.opened = true
    this.focus(member)
    if (work) {
      const id = this.began(member, member.link.expect(), work)
      this.events.started(id, work)
    } else this.emitRoster()
    return JSON.stringify({
      ok: true,
      terminal: named,
      runs: kind.label,
      note: work ? `It's starting on that. You'll be told here when it stops.` : `It's starting. Send it work with send_to_agent and the name ${named}.`
    })
  }

  /** close_terminal: only one the call opened. */
  closeTerminal(name: unknown): string {
    let member: Member
    try {
      member = this.resolve(name, false)
    } catch (error) {
      return JSON.stringify({ ok: false, error: (error as Error).message })
    }
    if (!member.opened) return JSON.stringify({ ok: false, error: `${member.pane.name} was opened by the user, so it stays open.` })
    member.link.close()
    this.members.delete(member.pane.id)
    if (this.focusId === member.pane.id) this.focusId = null
    this.host.close(member.pane.id)
    this.emitRoster()
    return JSON.stringify({ ok: true, closed: member.pane.name })
  }

  close(): void {
    this.closed = true
    for (const member of this.members.values()) member.link.close()
  }

  /* ------------------------------------------------------------------ */

  private began(member: Member, local: string, task: string): string {
    const id = `${member.pane.id}#${local}`
    this.tasks.set(id, { paneId: member.pane.id, runs: this.runs(member.pane.agent) })
    member.task = task
    this.focus(member, false)
    this.emitRoster()
    return id
  }

  private focus(member: Member, emit = true): void {
    if (this.focusId === member.pane.id) return
    this.focusId = member.pane.id
    if (emit) this.emitRoster()
  }

  private focused(): Member | undefined {
    return this.focusId ? this.members.get(this.focusId) : undefined
  }

  /**
   * The terminal the voice means: by its name, or by what runs in it when
   * only one runs that ("Codex"), or a name it starts with; with no name, the
   * one the user is with (or the only one there is).
   */
  private resolve(name: unknown, orFocus = true): Member {
    const members = [...this.members.values()]
    const list = (): string => members.map((m) => `${m.pane.name} (${this.runs(m.pane.agent)})`).join(', ')
    if (members.length === 0) throw new Error('No terminal is open in this project. Open one with open_terminal.')
    const want = typeof name === 'string' ? norm(name) : ''
    if (!want) {
      if (!orFocus) throw new Error(`Say which terminal: ${list()}.`)
      const focused = this.focused()
      if (focused) return focused
      if (members.length === 1) return members[0]
      throw new Error(`Say which terminal: ${list()}.`)
    }
    const exact = members.find((m) => norm(m.pane.name) === want)
    if (exact) return exact
    const byKind = members.filter((m) => norm(this.runs(m.pane.agent)) === want || norm(m.pane.agent) === want)
    if (byKind.length === 1) return byKind[0]
    const prefix = members.filter((m) => norm(m.pane.name).startsWith(want))
    if (prefix.length === 1) return prefix[0]
    if (byKind.length > 1) throw new Error(`More than one terminal runs ${this.runs(byKind[0].pane.agent)}: ${byKind.map((m) => m.pane.name).join(', ')}. Say which.`)
    throw new Error(`No terminal called "${String(name)}". Open now: ${list()}.`)
  }

  /** A CLI by what the user called it: its name ("Claude Code", "claude"), its id, or the start of either. */
  private kindFor(want: string): CrewKind | undefined {
    if (['shell', 'terminal', 'a shell', 'plain shell', 'bash', 'zsh'].includes(want)) {
      return this.kinds.find((k) => k.id === 'shell') ?? { id: 'shell', label: 'Shell', installed: true }
    }
    const kinds = this.kinds.filter((k) => k.id !== 'shell')
    return (
      kinds.find((k) => norm(k.label) === want || norm(k.id) === want) ??
      kinds.find((k) => norm(k.label).replace(/\s+/g, '') === want.replace(/\s+/g, '')) ??
      kinds.find((k) => norm(k.label).startsWith(want) || norm(k.id).startsWith(want) || want.startsWith(norm(k.id)))
    )
  }

  /** Brings the members in line with the project's terminals: links for new ones, none for closed ones. */
  private sync(): void {
    const panes = this.host.panes()
    const here = new Set(panes.map((p) => p.id))
    let changed = false
    for (const [id, member] of this.members) {
      if (here.has(id)) continue
      member.link.close()
      this.members.delete(id)
      if (this.focusId === id) this.focusId = null
      changed = true
    }
    for (const pane of panes) {
      const known = this.members.get(pane.id)
      if (known) {
        if (known.pane.name !== pane.name || known.pane.agent !== pane.agent) {
          known.pane = { ...pane }
          changed = true
        }
        continue
      }
      this.members.set(pane.id, this.member(pane))
      changed = true
    }
    if (changed) this.emitRoster()
  }

  private member(pane: CrewPane): Member {
    const id = pane.id
    const member: Member = { pane: { ...pane }, status: 'idle', task: null, opened: false, link: null as unknown as TerminalLink }
    member.link = new TerminalLink(
      this.host.terminal(id),
      {
        finished: (taskId, outcome) => {
          const current = this.members.get(id)
          if (current) current.task = null
          this.emitRoster()
          this.events.finished(`${id}#${taskId}`, outcome)
        },
        status: (status) => {
          const current = this.members.get(id)
          if (!current || current.status === status) return
          current.status = status
          this.emitRoster()
        },
        gone: () => {
          // Closed by the user: the next sync drops it.
        },
        settled: (text) => {
          const current = this.members.get(id)
          if (current) this.events.settled(current.pane.name, this.runs(current.pane.agent), text)
        }
      },
      this.clock
    )
    return member
  }

  /** The terminals as the card shows them, and the one the user is with: for the start of the call, before any roster event can reach the window. */
  snapshot(): { terminals: CallCrewTerminal[]; focus: string | null } {
    return {
      terminals: [...this.members.values()].map((m) => ({
        paneId: m.pane.id,
        name: m.pane.name,
        agent: m.pane.agent,
        runs: this.runs(m.pane.agent),
        status: m.status,
        task: m.task,
        opened: m.opened
      })),
      focus: this.focusId
    }
  }

  private emitRoster(): void {
    if (this.closed) return
    const { terminals } = this.snapshot()
    const key = JSON.stringify([terminals, this.focusId])
    if (key === this.lastRoster) return
    this.lastRoster = key
    this.events.roster(terminals, this.focusId)
  }
}
