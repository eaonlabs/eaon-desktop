import { FIRST_TAB, PANE_NAMES, nextTabName, paneTab, tabsOf, type TerminalAgent, type TerminalAgentId, type TerminalLayout, type TerminalPaneSpec } from '@shared/terminals'
import { screenText } from './screenText'

/**
 * What a coding agent in an ADE terminal may do with the ADE's other
 * terminals: see them, open more (a shell or any CLI agent, in its own tab or
 * a new one), type into them, read what they show, wait for them to finish,
 * and close the ones agents opened. One agent can so start Codex on a review,
 * wait, read the result and carry on, and the agents it starts can do the same.
 *
 * Every call comes from a pane (terminals/agentBridge.ts knows which, by its
 * key), and names other panes by id or by name. A pane never types into or
 * closes itself, and only panes an agent opened can be closed by one: the
 * user's own terminals stay theirs.
 *
 * The same tools are the `eaon-terminals` MCP server Claude Code and Codex
 * panes start with, and the `eaon-term` command every pane has on its PATH.
 */

export type PaneStatus = 'working' | 'idle' | 'exited' | 'stopped'

/** What the tools need from the ADE; terminals.ts fills it in, a test fakes it. */
export interface AgentTerminalsHost {
  layout(): TerminalLayout
  agents(): Promise<TerminalAgent[]> | TerminalAgent[]
  status(paneId: string): PaneStatus
  task(paneId: string): string | null
  /** Adds the pane to its folder's layout, tells the window, and starts it, `command` typed once it's up (a shell's). */
  open(cwd: string, pane: TerminalPaneSpec, command?: string): Promise<void>
  /** Starts a pane that is in the layout but has no shell yet (not shown since Eaon opened). */
  start(paneId: string): Promise<void>
  running(paneId: string): boolean
  write(paneId: string, data: string): void
  /** What the pane has printed, as a terminal would draw it, and its size. */
  snapshot(paneId: string): { data: string; cols: number; rows: number }
  /** Takes the pane out of the layout, ends its shell and tells the window. */
  close(cwd: string, paneId: string): void
  /** The window marks a pane another pane's agent just used. */
  touched(paneId: string, by: string, what: 'typed' | 'opened'): void
  /** Waits; a test makes time pass faster. */
  sleep?: (ms: number) => Promise<void>
  now?: () => number
}

export interface AgentTool {
  name: string
  /** The `eaon-term` subcommand. */
  command: string
  description: string
  input: Record<string, unknown>
  run: (caller: string, args: Record<string, unknown>) => Promise<unknown>
}

/** Panes agents may have open in one folder at once: a loop of agents starting agents stops here. */
export const MAX_AGENT_PANES = 12
const READ_LINES = 60
const MAX_READ_LINES = 500
const WAIT_DEFAULT_S = 120
const WAIT_MAX_S = 900
/** Idle this long, in a row, and a pane counts as done (an agent pauses between steps). */
const SETTLED_MS = 2500
/** Text and its Enter go separately: a TUI that sees them in one burst takes the Enter as part of a paste. */
const ENTER_AFTER_MS = 120

const KEYS: Record<string, string> = {
  enter: '\r',
  escape: '\x1b',
  esc: '\x1b',
  tab: '\t',
  'shift-tab': '\x1b[Z',
  up: '\x1b[A',
  down: '\x1b[B',
  right: '\x1b[C',
  left: '\x1b[D',
  backspace: '\x7f',
  space: ' ',
  'ctrl-c': '\x03',
  'ctrl-d': '\x04',
  'ctrl-l': '\x0c',
  'ctrl-u': '\x15'
}

type Schema = Record<string, unknown>
const object = (properties: Record<string, Schema>, required: string[] = []): Schema => ({ type: 'object', properties, required, additionalProperties: false })
const str = (description: string, extra: Schema = {}): Schema => ({ type: 'string', description, ...extra })

function text(args: Record<string, unknown>, key: string, required = true): string {
  const value = args[key]
  if (typeof value === 'string' && value.trim()) return value.trim()
  if (required) throw new Error(`\`${key}\` is required.`)
  return ''
}

function count(args: Record<string, unknown>, key: string, fallback: number, max: number): number {
  const value = typeof args[key] === 'string' ? Number(args[key]) : args[key]
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.min(Math.round(value), max) : fallback
}

interface Found {
  cwd: string
  pane: TerminalPaneSpec
}

export function createAgentTools(host: AgentTerminalsHost): AgentTool[] {
  const sleep = host.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  const now = host.now ?? Date.now

  const everyPane = (): Found[] => Object.entries(host.layout()).flatMap(([cwd, panes]) => panes.map((pane) => ({ cwd, pane })))

  const self = (caller: string): Found => {
    const found = everyPane().find((p) => p.pane.id === caller)
    if (!found) throw new Error('This terminal isn’t in the ADE any more.')
    return found
  }

  /** A pane named by id, or by name (in the caller's folder first). */
  const find = (caller: string, ref: string): Found => {
    const all = everyPane().filter((p) => !p.pane.id.startsWith('guest-'))
    const me = self(caller)
    const byId = all.find((p) => p.pane.id === ref)
    if (byId) return byId
    const named = (p: Found): boolean => p.pane.name.toLowerCase() === ref.toLowerCase()
    const here = all.filter((p) => p.cwd === me.cwd && named(p))
    if (here.length === 1) return here[0]
    if (here.length > 1) throw new Error(`More than one terminal here is called "${ref}": use its id (${here.map((p) => p.pane.id).join(', ')}).`)
    const elsewhere = all.filter(named)
    if (elsewhere.length === 1) return elsewhere[0]
    throw new Error(`No terminal "${ref}". list_terminals says which there are.`)
  }

  const other = (caller: string, ref: string): Found => {
    const found = find(caller, ref)
    if (found.pane.id === caller) throw new Error('That’s this terminal. Name another one.')
    return found
  }

  const describe = (p: Found, caller: string, labels: Map<string, string>): Record<string, unknown> => ({
    id: p.pane.id,
    name: p.pane.name,
    runs: labels.get(p.pane.agent) ?? p.pane.agent,
    tab: paneTab(p.pane),
    status: host.status(p.pane.id),
    ...(host.task(p.pane.id) ? { task: host.task(p.pane.id) } : {}),
    ...(p.pane.openedBy ? { opened_by: everyPane().find((q) => q.pane.id === p.pane.openedBy)?.pane.name ?? p.pane.openedBy } : {}),
    ...(p.pane.id === caller ? { you: true } : {})
  })

  const read = async (paneId: string, lines: number): Promise<string> => {
    const shot = host.snapshot(paneId)
    return screenText(shot.data, shot.cols, shot.rows, lines)
  }

  const started = async (paneId: string): Promise<void> => {
    if (!host.running(paneId)) await host.start(paneId)
  }

  const tools: AgentTool[] = [
    {
      name: 'list_terminals',
      command: 'list',
      description:
        "The ADE's terminals in this project (`all`: in every project): each one's id, name, what runs in it (Claude Code, Codex, a shell…), its tab, and whether it's working, idle, exited or stopped. The one marked `you` is this terminal.",
      input: object({ all: { type: 'boolean', description: 'Every project’s terminals, not only this one’s.' } }),
      run: async (caller, args) => {
        const me = self(caller)
        const labels = new Map((await host.agents()).map((a) => [a.id as string, a.label]))
        const shown = everyPane().filter((p) => !p.pane.id.startsWith('guest-') && (args.all === true || p.cwd === me.cwd))
        return {
          project: me.cwd,
          tabs: tabsOf(host.layout()[me.cwd] ?? []),
          terminals: shown.map((p) => ({ ...describe(p, caller, labels), ...(args.all === true ? { project: p.cwd } : {}) }))
        }
      }
    },
    {
      name: 'open_terminal',
      command: 'open',
      description: [
        'Open a new terminal in this project running a coding agent (claude, codex, gemini, opencode, …) or a plain `shell`, beside this one or in another tab, and start it.',
        '`task` starts the agent on it (for a shell: a command to run). Then use wait_for_terminal and read_terminal to see what it did, and send_to_terminal to tell it more.',
        `Agents may have ${MAX_AGENT_PANES} terminals open in a project; close the ones you're done with.`
      ].join(' '),
      input: object(
        {
          agent: str('What runs in it: an agent id from list_terminals’ `runs`, e.g. "claude", "codex", or "shell".'),
          name: str('What to call it (default: a free name like "Ana").'),
          task: str('The first thing to tell the agent, or the command a shell runs.'),
          tab: str('"new" for a tab of its own, a tab’s name to put it there, or leave out for this terminal’s tab.'),
          project: str('Absolute path of another project open in the ADE (default: this one).')
        },
        ['agent']
      ),
      run: async (caller, args) => {
        const me = self(caller)
        const known = await host.agents()
        const want = text(args, 'agent').toLowerCase()
        const agent = known.find((a) => a.id === want || a.label.toLowerCase() === want)
        if (!agent) throw new Error(`No agent "${want}". Installed: ${known.filter((a) => a.installed).map((a) => a.id).join(', ')}.`)
        if (!agent.installed) throw new Error(`${agent.label} isn’t installed here.${agent.installHint ? ` (${agent.installHint})` : ''}`)
        const cwd = text(args, 'project', false) || me.cwd
        const layout = host.layout()
        if (!(cwd in layout)) throw new Error(`${cwd} isn’t open in the ADE. Projects: ${Object.keys(layout).join(', ')}.`)
        const panes = layout[cwd] ?? []
        const opened = panes.filter((p) => p.openedBy).length
        if (opened >= MAX_AGENT_PANES) throw new Error(`Agents have ${opened} terminals open in this project already. Close some with close_terminal first.`)
        const tabs = tabsOf(panes)
        const asked = text(args, 'tab', false)
        const tab = asked.toLowerCase() === 'new' ? nextTabName(tabs) : asked || (cwd === me.cwd ? paneTab(me.pane) : tabs[0])
        const taken = new Set(panes.map((p) => p.name.toLowerCase()))
        const wanted = text(args, 'name', false).slice(0, 40)
        if (wanted && taken.has(wanted.toLowerCase())) throw new Error(`A terminal here is already called "${wanted}".`)
        const name = wanted || PANE_NAMES.find((n) => !taken.has(n.toLowerCase())) || `Terminal ${panes.length + 1}`
        const task = text(args, 'task', false).replace(/[\r\n]+/g, ' ').slice(0, 4000)
        const pane: TerminalPaneSpec = {
          id: `pane-${Math.random().toString(36).slice(2, 10)}${now().toString(36)}`,
          name,
          agent: agent.id as TerminalAgentId,
          ...(tab !== FIRST_TAB ? { tab } : {}),
          openedBy: caller,
          ...(task && agent.id !== 'shell' ? { prompt: task } : {})
        }
        await host.open(cwd, pane, agent.id === 'shell' && task ? task : undefined)
        host.touched(pane.id, caller, 'opened')
        return {
          id: pane.id,
          name,
          runs: agent.label,
          tab,
          project: cwd,
          next: task ? 'It’s starting on the task. wait_for_terminal, then read_terminal.' : 'It’s starting. wait_for_terminal until it’s ready, then send_to_terminal.'
        }
      }
    },
    {
      name: 'send_to_terminal',
      command: 'send',
      description:
        'Type into another terminal, as if at its keyboard: a message for the agent in it, or a command for a shell. Enter is pressed after the text unless `enter` is false. `keys` presses keys after it: enter, escape, tab, shift-tab, up, down, left, right, backspace, space, ctrl-c, ctrl-d, ctrl-l, ctrl-u.',
      input: object(
        {
          terminal: str('Its id or name.'),
          text: str('What to type.'),
          enter: { type: 'boolean', description: 'Press Enter after the text (default true).' },
          keys: { type: 'array', items: { type: 'string' }, description: 'Keys to press after the text, in order.' }
        },
        ['terminal']
      ),
      run: async (caller, args) => {
        const target = other(caller, text(args, 'terminal'))
        const typed = typeof args.text === 'string' ? args.text.replace(/\r\n?/g, '\n') : ''
        const keys = Array.isArray(args.keys) ? args.keys.map((k) => String(k).toLowerCase().trim()) : []
        const unknown = keys.filter((k) => !(k in KEYS))
        if (unknown.length) throw new Error(`Unknown key${unknown.length > 1 ? 's' : ''}: ${unknown.join(', ')}. Use: ${Object.keys(KEYS).join(', ')}.`)
        if (!typed && keys.length === 0 && args.enter === false) throw new Error('Nothing to type: give `text` or `keys`.')
        await started(target.pane.id)
        host.touched(target.pane.id, caller, 'typed')
        if (typed) host.write(target.pane.id, typed)
        const after = [...(args.enter === false || (!typed && keys.length > 0) ? [] : ['enter']), ...keys]
        for (const [i, key] of after.entries()) {
          if (typed || i > 0) await sleep(ENTER_AFTER_MS)
          host.write(target.pane.id, KEYS[key])
        }
        return { sent: target.pane.name, ...(after.length ? { pressed: after } : {}) }
      }
    },
    {
      name: 'read_terminal',
      command: 'read',
      description: 'What another terminal shows: its last `lines` lines (default 60) as plain text, and whether it is working, idle, exited or stopped.',
      input: object({ terminal: str('Its id or name.'), lines: { type: 'number', description: `How many lines from the bottom (up to ${MAX_READ_LINES}).` } }, ['terminal']),
      run: async (caller, args) => {
        const target = find(caller, text(args, 'terminal'))
        const lines = count(args, 'lines', READ_LINES, MAX_READ_LINES)
        return { terminal: target.pane.name, status: host.status(target.pane.id), screen: await read(target.pane.id, lines) }
      }
    },
    {
      name: 'wait_for_terminal',
      command: 'wait',
      description: `Wait until another terminal is done: its agent has stopped working (idle), it exited, or \`text\` shows on its screen. Up to \`timeout\` seconds (default ${WAIT_DEFAULT_S}, at most ${WAIT_MAX_S}). Answers with how it ended and its last lines.`,
      input: object(
        {
          terminal: str('Its id or name.'),
          text: str('Wait for this text to show instead.'),
          timeout: { type: 'number', description: 'Seconds to wait at most.' },
          lines: { type: 'number', description: 'How many lines of its screen to answer with (default 40).' }
        },
        ['terminal']
      ),
      run: async (caller, args) => {
        const target = other(caller, text(args, 'terminal'))
        const id = target.pane.id
        await started(id)
        const wanted = text(args, 'text', false)
        const limit = count(args, 'timeout', WAIT_DEFAULT_S, WAIT_MAX_S) * 1000
        const lines = count(args, 'lines', 40, MAX_READ_LINES)
        const from = now()
        let quietSince: number | null = null
        let sawWork = false
        let ended: 'idle' | 'exited' | 'stopped' | 'text' | 'timeout' = 'timeout'
        while (now() - from < limit) {
          const status = host.status(id)
          if (status === 'exited' || status === 'stopped') {
            ended = status
            break
          }
          if (wanted) {
            if ((await read(id, MAX_READ_LINES)).includes(wanted)) {
              ended = 'text'
              break
            }
          } else if (status === 'working') {
            sawWork = true
            quietSince = null
          } else {
            quietSince ??= now()
            // Just asked, an agent can take a moment to start: idle only counts once it has worked, or after a while.
            if (now() - quietSince >= SETTLED_MS && (sawWork || now() - from >= 4 * SETTLED_MS)) {
              ended = 'idle'
              break
            }
          }
          await sleep(500)
        }
        return { terminal: target.pane.name, ended, waited_s: Math.round((now() - from) / 1000), status: host.status(id), screen: await read(id, lines) }
      }
    },
    {
      name: 'close_terminal',
      command: 'close',
      description: 'Close a terminal an agent opened, ending what runs in it. The terminals the user opened can’t be closed this way.',
      input: object({ terminal: str('Its id or name.') }, ['terminal']),
      run: async (caller, args) => {
        const target = other(caller, text(args, 'terminal'))
        if (!target.pane.openedBy) throw new Error(`${target.pane.name} was opened by the user; only they can close it.`)
        host.close(target.cwd, target.pane.id)
        return { closed: target.pane.name }
      }
    }
  ]
  return tools
}
