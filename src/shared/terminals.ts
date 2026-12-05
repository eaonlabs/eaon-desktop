/**
 * The ADE's terminal view: a grid of real terminals in the project folder,
 * each running a shell or a CLI coding agent (Eaon Code, Eaon CLI, Claude Code, Codex…).
 * Shells live in the main process (`features/terminals/`) so they outlive the
 * renderer; the renderer only draws them (`components/code/terminal/`).
 */

/**
 * The ADE's own agents, offered in "New terminal" whether installed or not,
 * and brought back to their conversation after a quit.
 */
export const LAUNCH_AGENT_IDS = ['eaon-code', 'eaon-cli', 'claude', 'codex', 'antigravity', 'opencode'] as const

/**
 * Other coding CLIs. A pane running one shows its logo and name, it is offered
 * in "New terminal" once installed, and a pane left running one starts it
 * again after a quit (as a new conversation: the ADE can't tell which of
 * theirs it was).
 */
export const OTHER_AGENT_IDS = [
  'cursor',
  'gemini',
  'grok',
  'qwen',
  'copilot',
  'amp',
  'droid',
  'kimi',
  'cline',
  'goose',
  'kilo',
  'junie',
  'kiro',
  'openhands',
  'aider',
  'crush',
  'warp',
  'codebuddy',
  'qoder',
  'trae',
  'vibe',
  'hermes',
  'openclaw',
  'auggie',
  'codebuff',
  'continue',
  'plandex',
  'jules',
  'qodo',
  // Followed into its conversations, as Eaon Code is (it files them the same way): features/terminals/agentSessions.ts.
  'pi'
] as const

export const TERMINAL_AGENT_IDS = ['shell', ...LAUNCH_AGENT_IDS, ...OTHER_AGENT_IDS] as const
export type TerminalAgentId = (typeof TERMINAL_AGENT_IDS)[number]
export type OtherAgentId = (typeof OTHER_AGENT_IDS)[number]

/** A pane's agent as saved by an older version, made current: anything this version doesn't know comes back as a plain shell. */
export function knownAgent(agent: unknown): TerminalAgentId {
  return (TERMINAL_AGENT_IDS as readonly unknown[]).includes(agent) ? (agent as TerminalAgentId) : 'shell'
}

/** CLIs older versions ran in panes and this one no longer does, by their saved id. Gemini CLI is back (OTHER_AGENT_IDS). */
const RETIRED_AGENTS: Record<string, string> = {}

/**
 * A saved pane made current. One whose agent this version no longer runs
 * comes back as a shell — and says so in its name, rather than still being
 * called by that agent's name while a plain shell runs in it.
 */
export function currentPane(pane: TerminalPaneSpec): TerminalPaneSpec {
  const agent = knownAgent(pane.agent)
  if (agent === pane.agent) return pane
  const was = RETIRED_AGENTS[String(pane.agent)] ?? (typeof pane.agent === 'string' && pane.agent ? pane.agent : null)
  return { ...pane, agent, name: was ? `Shell (was ${was})` : pane.name || 'Shell' }
}

export interface TerminalAgent {
  id: TerminalAgentId
  label: string
  /** What is typed into the shell once its prompt appears; null for a plain shell. */
  command: string | null
  /** Whether the CLI was found on this machine's PATH (always true for the shell). */
  installed: boolean
  /** Where to get it when it is missing. */
  installHint?: string
  /** One of the other coding CLIs: offered only once it is installed. */
  other?: boolean
}

/** One pane in a folder's grid, as saved between launches. */
export interface TerminalPaneSpec {
  id: string
  name: string
  agent: TerminalAgentId
  /**
   * A conversation of `agent` to reopen when the pane first starts (a past
   * Claude Code or Codex conversation picked in the ADE's sidebar). After
   * that the pane's record of what it runs takes over, as for any pane.
   */
  resume?: string
  /**
   * A task the agent starts on, given on its command line (`claude "<task>"`)
   * the first time the pane starts: a PR to review, a Linear issue to do.
   * One line; the details are in a file the task points to.
   */
  prompt?: string
  /**
   * A command typed into this shell the first time it starts, so its output
   * is what the pane shows: a project's setup or run script (shared/adeScripts.ts).
   * Forgotten once the shell has started, as `prompt` is.
   */
  script?: string
  /**
   * The tab of its folder the pane is in, by the tab's name: the strip over
   * the grid ("1", "review", "+"). None is the first tab, "1", so every
   * layout saved before tabs is one tab.
   */
  tab?: string
  /** The pane whose agent opened this one (terminals/agentTools.ts); agents may close only panes an agent opened. */
  openedBy?: string
  /**
   * Put away under the grid, as a chip, so the others have its room. What
   * runs in it carries on; the chip brings it back. Saved, so a minimized
   * terminal stays put away when Eaon starts again.
   */
  minimized?: boolean
}

/** The panes the grid shows (not minimized), in their order. */
export const openPanes = <T extends Pick<TerminalPaneSpec, 'minimized'>>(panes: readonly T[]): T[] => panes.filter((p) => !p.minimized)

/** The panes put away under the grid, in their order. */
export const minimizedPanes = <T extends Pick<TerminalPaneSpec, 'minimized'>>(panes: readonly T[]): T[] => panes.filter((p) => p.minimized)

/** The panes with one minimized or brought back; the same array when it already was. */
export function withMinimized<T extends Pick<TerminalPaneSpec, 'id' | 'minimized'>>(panes: readonly T[], paneId: string, minimized: boolean): T[] {
  const pane = panes.find((p) => p.id === paneId)
  if (!pane || Boolean(pane.minimized) === minimized) return panes as T[]
  return panes.map((p) => {
    if (p.id !== paneId) return p
    if (minimized) return { ...p, minimized: true }
    const { minimized: _gone, ...rest } = p
    return rest as T
  })
}

/** The tab a pane is in: its own, or the first. */
export const paneTab = (pane: Pick<TerminalPaneSpec, 'tab'>): string => pane.tab || FIRST_TAB
export const FIRST_TAB = '1'

/** A folder's tabs, in the order their terminals were opened; a folder with none has the first. */
export function tabsOf(panes: readonly Pick<TerminalPaneSpec, 'tab'>[]): string[] {
  const tabs: string[] = []
  for (const pane of panes) if (!tabs.includes(paneTab(pane))) tabs.push(paneTab(pane))
  return tabs.length > 0 ? tabs : [FIRST_TAB]
}

/** The next free tab name: the lowest number no tab has. */
export function nextTabName(tabs: readonly string[]): string {
  for (let n = 1; ; n++) if (!tabs.includes(String(n))) return String(n)
}

/** Every folder's panes, keyed by folder path. */
export type TerminalLayout = Record<string, TerminalPaneSpec[]>

export interface TerminalSpawnRequest {
  paneId: string
  cwd: string
  cols: number
  rows: number
  /** Typed into the shell once it is ready. */
  command: string | null
  /** What runs in the pane; Eaon Code panes get Eaon's API keys when Settings → Eaon Code shares them. */
  agent?: TerminalAgentId
  /** A conversation of `agent` to reopen instead of starting a new one. */
  resume?: string
  /** A task to start the agent on (see TerminalPaneSpec.prompt). */
  prompt?: string
}

export interface TerminalSpawnResult {
  ok: boolean
  error?: string
  /** macOS's privacy settings keep Eaon out of the folder; the pane offers to open them. */
  privacy?: boolean
  /** The pane already had a live shell for this folder; nothing was restarted. */
  reattached?: boolean
  /**
   * With `reattached`: the shell's recent output, so a renderer that was
   * reloaded (and lost its scrollback) can draw the screen again.
   */
  replay?: string
  /**
   * The pane was brought back from the last time Eaon ran: what it showed
   * then, to draw before its shell starts. The agent it was running is
   * resumed by the command main typed into it.
   */
  restored?: string
}

/** What a pane is running, as read off the process table. */
export interface TerminalRunning {
  agent: TerminalAgentId
  /**
   * With a plain shell: the program in its foreground, named as you'd call it
   * (`vim`, `npm`, a CLI this version has never heard of). Every CLI shows up
   * in its pane's header, not just the agents above.
   */
  program?: string
}

/** What runs in a pane changed — the user quit one CLI and started another. */
export interface TerminalAgentEvent extends TerminalRunning {
  paneId: string
}

export interface TerminalDataEvent {
  paneId: string
  data: string
}

export interface TerminalExitEvent {
  paneId: string
  exitCode: number
  signal?: number
  /** True when the app ended it (close, restart); false when it exited on its own. */
  requested: boolean
}

/** Names panes get, in order — a grid of "Cynthia" and "Andy" is easier to talk about than "Terminal 3". */
export const PANE_NAMES = [
  'Cynthia',
  'Andy',
  'Sarah',
  'David',
  'Maya',
  'Leo',
  'Iris',
  'Theo',
  'Nora',
  'Felix',
  'Ruby',
  'Oscar',
  'Hazel',
  'Milo',
  'Ada',
  'Jonah'
]

/** Grid shape for a pane count: 1 → 1×1, 2 → 2×1, 3–4 → 2×2, 5–6 → 3×2, 7–9 → 3×3, more → 4 wide. */
export function gridColumns(count: number): number {
  if (count <= 1) return 1
  if (count <= 4) return 2
  if (count <= 9) return 3
  return 4
}

/**
 * What to tell someone whose terminal couldn't start because macOS keeps Eaon
 * out of its folder (Privacy & Security → Files and Folders). Everything Eaon
 * starts is held to Eaon's permissions, so a shell there can't even list it:
 * Homebrew's startup says "the current working directory must be readable"
 * and Claude Code fails with "An unknown error occurred (Unexpected)".
 */
export function privacyBlockedMessage(cwd: string, home: string): string {
  const h = home.replace(/[\\/]+$/, '')
  const top = cwd.startsWith(`${h}/`) ? cwd.slice(h.length + 1).split('/')[0] : null
  const named: Record<string, string> = { Downloads: 'Downloads Folder', Documents: 'Documents Folder', Desktop: 'Desktop Folder' }
  const where = top && named[top] ? `turn on Eaon → ${named[top]}` : 'give Eaon access to this folder (or Full Disk Access)'
  return `macOS isn’t letting Eaon open this folder, so nothing started here could read it. In System Settings → Privacy & Security → Files and Folders, ${where}, then restart this terminal.`
}

/**
 * Files dropped on a terminal, as a terminal app types them: each path quoted
 * for the shell where it needs it, separated by spaces, with a space after.
 * Claude Code and Codex take a pasted image path as an attached image.
 */
export function pathsForTerminal(paths: string[]): string {
  const quote = (p: string): string => (/^[A-Za-z0-9_@%+=:,./-]+$/.test(p) ? p : `'${p.replace(/'/g, `'\\''`)}'`)
  const listed = paths.filter(Boolean).map(quote)
  return listed.length ? `${listed.join(' ')} ` : ''
}

/** Handing a pane's work to another agent (features/terminals/handoff.ts). */
export interface HandoffRequest {
  /** The pane whose conversation is handed over. */
  paneId: string
  cwd: string
  /** The agent running in it. */
  from: TerminalAgentId
  /** The agent that takes over, in a new pane. */
  to: TerminalAgentId
  /** Anything the user wants to tell the new agent. */
  note?: string
  /** The pane's terminal text, used when Eaon can't read the agent's own transcript. */
  screen?: string
}

export type HandoffResult =
  | {
      ok: true
      /** The file written, relative to the project. */
      file: string
      /** The line the new agent starts on. */
      prompt: string
      /** Where the conversation came from. */
      source: 'transcript' | 'screen'
    }
  | { ok: false; error: string }

/**
 * How each agent takes a first task on its command line, checked against each
 * CLI's own --help. An agent not listed gets the task typed in once it is up.
 */
export const PROMPT_ARG: Partial<Record<TerminalAgentId, 'positional' | '--prompt' | '-i'>> = {
  claude: 'positional',
  codex: 'positional',
  cursor: 'positional',
  'eaon-code': 'positional',
  pi: 'positional',
  opencode: '--prompt',
  'eaon-cli': '--prompt',
  copilot: '-i',
  gemini: '-i',
  qwen: '-i'
}

/** Agents whose own transcript Eaon reads for a handoff; any other hands over its terminal's text. */
export const HANDOFF_TRANSCRIPT_AGENTS: readonly TerminalAgentId[] = ['claude', 'codex', 'pi']
