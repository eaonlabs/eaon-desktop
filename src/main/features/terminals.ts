import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { app } from 'electron'
import type { Feature } from './types'
import { loginShell, PtyManager, type RestorePlan } from './terminals/ptyManager'
import { quoteArg, quoteCommand, shellKindOf, type ShellKind } from './terminals/shellQuote'
import { AGENT_KINDS, setAgentScript, setExtraAgentBin } from './terminals/agentSessions'
import { PaneRecords, restoredScreen, type PaneRecord } from './terminals/paneRecords'
import { CARRY_ON_MS, CARRY_ON_PROMPT } from '@shared/carryOn'
import { outsidePaneEnv } from './terminals/outsidePanes'
import { cwdsOf, SessionWatch } from './terminals/sessionWatch'
import { onPath, refreshWindowsPath } from '../shellEnv'
import { secrets } from '../secrets'
import { store } from '../store'
import { buildChildEnv } from './eaonCode/env'
import { findInstallerCopy } from './eaonCode/locate'
import { eaonCliBinary, eaonCliEnv } from './eaonCli'
import { appControlPaneEnv } from './appControl'
import { cliAccountDirs, cliAccountEnv, cliToolEnv } from './cliAccounts'
import { claudeFolder, claudeReportRoot, prepareClaudeReport } from './cliAccounts/usageReport'
import { defaultDir, hasRollout } from './cliAccounts/folders'
import { adeHistory } from './ade/history'
import { sshHosts } from './ade'
import { remoteExec, remotePaneCommand, remotePaneKill, sshArgv, sshBinary } from './ade/ssh'
import type { SshHost } from '@shared/adeRemote'
import { onTerminalActivity, onWorktreeRemoval } from './ade/git'
import { remoteLocation } from '@shared/adeRemote'
import type { CodexPane } from '@shared/cliAccounts'
import { currentPane, OTHER_AGENT_IDS, PANE_NAMES, PROMPT_ARG, privacyBlockedMessage, type HandoffRequest, type HandoffResult, type OtherAgentId, type TerminalAgent, type TerminalAgentId, type TerminalLayout, type TerminalPaneSpec, type TerminalSpawnRequest, type TerminalSpawnResult } from '@shared/terminals'
import { noteOutput, quietActivity, wentQuiet, type Activity } from '@shared/terminalActivity'
import { effectivePermission, permissionArgs, permissionEnv, type PermissionPrefs } from '@shared/agentPermissions'
import { taskFromTerminalTitle } from '@shared/adeSessions'
import { randomUUID } from 'node:crypto'
import { gitSummary, handoffDocument, handoffFileName, handoffPrompt, transcriptTurns, writeHandoff } from './terminals/handoff'
import type { GuestLaunch } from './terminals/guestSandbox'
import { AgentBridge } from './terminals/agentBridge'
import { createAgentTools, type AgentTerminalsHost, type AgentTool } from './terminals/agentTools'
import { keepAwakeFor } from './awake'

/**
 * The ADE's terminal view: real shells in the project folder, each optionally
 * running a CLI coding agent. See `terminals/ptyManager.ts` for why the shells
 * live here rather than in the renderer.
 */

const LAYOUT_FILE = 'ade-terminals.json'

/**
 * The Ghostty engine's code (Settings → ADE → Engine): Ghostty's terminal
 * core compiled to WebAssembly, which the window compiles once and runs
 * (renderer code/terminal/ghostty.ts). It ships in the package rather than in
 * the window's bundle, so windows that never use it never load it; and it is
 * read when asked for, not kept here.
 */
function ghosttyEngine(): Promise<Uint8Array> {
  return fs.promises.readFile(createRequire(import.meta.url).resolve('ghostty-web/ghostty-vt.wasm'))
}

/**
 * The other coding CLIs a pane recognises (agentSessions.ts), and how each is
 * started. A full record, so one added to OTHER_AGENT_IDS without a line here
 * doesn't build. They're offered once installed, except those marked
 * `featured`: offered always, like the ADE's own, greyed with how to get them
 * until they're installed.
 */
const OTHER_AGENTS: Record<OtherAgentId, { label: string; bin: string; featured?: boolean; installHint?: string }> = {
  cursor: { label: 'Cursor CLI', bin: 'cursor-agent' },
  gemini: { label: 'Gemini CLI', bin: 'gemini' },
  // xAI's Grok Build (docs.x.ai/build), whose command is `grok`.
  grok: {
    label: 'Grok CLI',
    bin: 'grok',
    featured: true,
    installHint: process.platform === 'win32' ? 'See x.ai/cli' : 'curl -fsSL https://x.ai/cli/install.sh | bash'
  },
  qwen: { label: 'Qwen Code', bin: 'qwen' },
  copilot: { label: 'GitHub Copilot', bin: 'copilot' },
  amp: { label: 'Amp', bin: 'amp' },
  droid: { label: 'Droid', bin: 'droid' },
  kimi: { label: 'Kimi CLI', bin: 'kimi' },
  cline: { label: 'Cline', bin: 'cline' },
  goose: { label: 'Goose', bin: 'goose' },
  kilo: { label: 'Kilo Code', bin: 'kilocode' },
  junie: { label: 'Junie', bin: 'junie' },
  kiro: { label: 'Kiro', bin: 'kiro-cli' },
  openhands: { label: 'OpenHands', bin: 'openhands' },
  aider: { label: 'Aider', bin: 'aider' },
  crush: { label: 'Crush', bin: 'crush' },
  warp: { label: 'Warp', bin: 'warp' },
  codebuddy: { label: 'CodeBuddy', bin: 'codebuddy' },
  qoder: { label: 'Qoder', bin: 'qodercli' },
  trae: { label: 'Trae Agent', bin: 'trae-cli' },
  vibe: { label: 'Mistral Vibe', bin: 'vibe' },
  hermes: { label: 'Hermes Agent', bin: 'hermes' },
  openclaw: { label: 'OpenClaw', bin: 'openclaw' },
  auggie: { label: 'Auggie', bin: 'auggie' },
  codebuff: { label: 'Codebuff', bin: 'codebuff' },
  continue: { label: 'Continue', bin: 'cn' },
  plandex: { label: 'Plandex', bin: 'plandex' },
  jules: { label: 'Jules', bin: 'jules' },
  qodo: { label: 'Qodo', bin: 'qodo' },
  // Offered always: Chat can run on pi too (engines/pi), so it's worth knowing it's there.
  pi: { label: 'pi', bin: 'pi', featured: true, installHint: 'npm install -g @earendil-works/pi-coding-agent' }
}

const AGENTS: { id: TerminalAgentId; label: string; bin: string | null; installHint?: string; other?: boolean }[] = [
  { id: 'eaon-code', label: 'Eaon Code', bin: 'eaon-code', installHint: 'Settings → Eaon Code' },
  // Ships inside the app; a source checkout builds it with scripts/build-eaon-cli.sh.
  { id: 'eaon-cli', label: 'Eaon CLI', bin: 'eaon-cli', installHint: 'npm run build:eaon-cli' },
  { id: 'claude', label: 'Claude Code', bin: 'claude', installHint: 'npm install -g @anthropic-ai/claude-code' },
  { id: 'codex', label: 'Codex', bin: 'codex', installHint: 'npm install -g @openai/codex' },
  {
    id: 'antigravity',
    label: 'Antigravity',
    bin: 'agy',
    installHint:
      process.platform === 'win32'
        ? 'irm https://antigravity.google/cli/install.ps1 | iex'
        : 'curl -fsSL https://antigravity.google/cli/install.sh | bash'
  },
  { id: 'opencode', label: 'OpenCode', bin: 'opencode', installHint: 'npm install -g opencode-ai' },
  ...OTHER_AGENT_IDS.map((id) => {
    const { featured, ...agent } = OTHER_AGENTS[id]
    return { id, ...agent, other: !featured }
  }),
  { id: 'shell', label: 'Shell', bin: null }
]

/**
 * How a pane starts an agent found on PATH: its binary, then the flags for
 * what Settings → Agent providers lets it do without asking
 * (shared/agentPermissions.ts). Out of the box that is Claude Code on full
 * access (`--dangerously-skip-permissions`), as the ADE has always run it, and
 * every other agent on its own settings. A resume, `--continue`, a first task
 * and a handoff all build on this command, so they keep the flags; the session
 * watch knows the agent by the first word, which is still its binary.
 */
export function agentCommand(id: TerminalAgentId, bin: string, prefs: PermissionPrefs | undefined = store.getSettings().agentProviders): string {
  const flags = permissionArgs(id, effectivePermission(id, prefs))
  return flags ? `${bin} ${flags}` : bin
}

/** Whether a pane's line starts Claude Code: its first word is `claude`, bare or as a path. */
const runsClaude = (command: string | null | undefined): boolean =>
  path.basename((/^\S+/.exec(command ?? '')?.[0] ?? '').replace(/^['"]|['"]$/g, '')) === 'claude'

/**
 * A local pane's Claude Code, started with the status line that reports its
 * plan's limits to the usage meter (cliAccounts/usageReport.ts) — your own
 * status line still shows. Only here, not in an SSH pane (the file is on this
 * computer) or a friend's (they get the bare binary). Any other line, or one
 * that brings its own settings, is left as it is.
 */
export function withUsageReport(command: string | null, settings: string | null, kind: ShellKind): string | null {
  if (!command || !settings || !runsClaude(command) || /\s--settings(?:\s|=)/.test(command)) return command
  const first = /^\S+/.exec(command)?.[0] ?? ''
  return `${first} --settings ${quoteArg(settings, kind)}${command.slice(first.length)}`
}

/** The settings file for that, made ready for every Claude Code account; null where it can't be used. */
function usageReportSettings(): string | null {
  return prepareClaudeReport(claudeReportRoot(), cliAccountDirs('claude').map(claudeFolder))
}

/** The syntax a local pane's shell reads (shellQuote.ts): PowerShell on Windows, POSIX elsewhere. */
function paneShellKind(): ShellKind {
  return shellKindOf(loginShell())
}

/**
 * How an Eaon Code pane starts it: the path pinned in Settings, else the
 * installer's copy, else `eaon-code` off PATH (the same order as Settings →
 * Eaon Code). The installer's copy runs as `node …/cli.js`, not through the
 * `eaon-code` wrapper it writes: the wrapper fetches and rebuilds on start,
 * and the panes a launch restores would all rebuild one folder at once.
 */
function eaonCodeCommand(pinned: string | null, kind: ShellKind): string | null {
  if (pinned) return /\.[cm]?js$/i.test(pinned) ? `node ${quoteArg(pinned, kind)}` : quoteCommand(pinned, kind)
  const copy = findInstallerCopy()
  if (copy) return `node ${quoteArg(copy.cli, kind)}`
  return onPath('eaon-code') ? 'eaon-code' : null
}

/** Every agent the ADE knows, with the command it runs as, for Settings → Agent providers. */
export function terminalAgentList(): (TerminalAgent & { bin: string | null })[] {
  const bins = new Map(AGENTS.map((a) => [a.id, a.bin]))
  return agents().map((a) => ({ ...a, bin: bins.get(a.id) ?? null }))
}

function agents(): TerminalAgent[] {
  const eaonBinary = store.getSettings().eaonCode.binaryPath
  const copy = eaonBinary ? null : findInstallerCopy()
  // Eaon Code run from a pinned binary shows up under that binary's name, and
  // the installer's copy under its script's whole path (`cli` alone could be anything).
  setExtraAgentBin(eaonBinary || null, 'eaon-code')
  setAgentScript(copy?.cli ?? (eaonBinary && /\.[cm]?js$/i.test(eaonBinary) ? eaonBinary : null), 'eaon-code')
  // Eaon CLI runs from inside the app, wherever the app is — spaces and all.
  const eaonCli = eaonCliBinary()
  setAgentScript(eaonCli, 'eaon-cli')
  const kind = paneShellKind()
  return AGENTS.map(({ id, label, bin, installHint, other }) => {
    if (!bin) return { id, label, command: null, installed: true }
    if (id === 'eaon-code') {
      const command = eaonCodeCommand(eaonBinary || null, kind)
      return { id, label, command: command ?? bin, installed: Boolean(command), ...(installHint ? { installHint } : {}) }
    }
    if (id === 'eaon-cli') {
      return { id, label, command: eaonCli ? quoteCommand(eaonCli, kind) : bin, installed: Boolean(eaonCli), ...(installHint ? { installHint } : {}) }
    }
    return {
      id,
      label,
      command: agentCommand(id, bin),
      installed: Boolean(onPath(bin)),
      ...(installHint ? { installHint } : {}),
      ...(other ? { other } : {})
    }
  })
}

/**
 * Extra environment for a pane's agent. An Eaon Code pane gets the API keys
 * saved in Eaon (as the provider variables Eaon Code reads) when Settings →
 * Eaon Code shares them; a key already exported in the shell still wins. An
 * Eaon CLI pane gets where Eaon serves the downloaded models, starting the
 * server if it is off; without it, Eaon CLI says what is wrong itself.
 * While Settings → App control lets coding agents use it, every pane gets
 * `eaon-apps` on its PATH and the key it needs.
 */
async function agentEnv(agent: TerminalAgentId | undefined): Promise<Record<string, string>> {
  // Every pane runs `claude` and `codex` as the accounts chosen in Settings → Accounts.
  return { ...cliAccountEnv(), ...(await appControlPaneEnv()), ...(await toolEnv(agent)), ...(agent ? permissionEnv(agent, effectivePermission(agent, store.getSettings().agentProviders)) : {}) }
}

async function toolEnv(agent: TerminalAgentId | undefined): Promise<Record<string, string>> {
  if (agent === 'eaon-cli') return eaonCliEnv().catch(() => ({}))
  if (agent !== 'eaon-code' || !store.getSettings().eaonCode.shareKeys) return {}
  const { env, shared } = buildChildEnv({}, true, (providerId) => secrets.get(providerId))
  const extra: Record<string, string> = {}
  for (const name of shared) {
    const value = env[name]
    if (value && !process.env[name]) extra[name] = value
  }
  return extra
}

/** A saved grid with each pane's agent made current (a Gemini CLI pane from before comes back as a shell). */
function currentLayout(layout: TerminalLayout): TerminalLayout {
  return Object.fromEntries(
    Object.entries(layout ?? {}).map(([cwd, panes]) => [cwd, (panes ?? []).map(currentPane)])
  )
}

/** Every pane id in the saved grid, across folders. */
function layoutPaneIds(layout: TerminalLayout): Set<string> {
  return new Set(Object.values(layout ?? {}).flatMap((panes) => (panes ?? []).map((pane) => pane.id)))
}

function isDir(dir: string | undefined): dir is string {
  try {
    return Boolean(dir) && fs.statSync(dir as string).isDirectory()
  } catch {
    return false
  }
}

/**
 * A pane opened on a past conversation starts its agent on that
 * conversation (`claude --resume <id>`, `codex resume <id>`). The id goes into
 * a shell command line, so only an id shaped like the agent's own is used.
 */

/**
 * A pane given a task starts its agent on it: `claude '<task>'`. Quoted for
 * the pane's shell whole, so nothing in it is run; one line, as the ADE makes it.
 */
export function promptLine(req: TerminalSpawnRequest, kind: ShellKind = paneShellKind()): TerminalSpawnRequest {
  if (!req.prompt || req.resume || !req.command || !req.agent) return req
  const command = withTask(req.command, req.agent, req.prompt, kind)
  return command ? { ...req, command } : req
}

/**
 * `command` with a task on it, the way `agent` takes one on its command line
 * (PROMPT_ARG): null for an agent that takes none, or an empty task. After a
 * resume too (`claude --resume <id> '<task>'`, `codex resume <id> '<task>'`),
 * which is how an agent cut off by a quit is told to carry on.
 */
export function withTask(command: string, agent: TerminalAgentId, task: string, kind: ShellKind = paneShellKind()): string | null {
  let prompt = task.replace(/[\r\n]+/g, ' ').trim()
  const style = PROMPT_ARG[agent]
  if (!prompt || !style) return null
  // Windows PowerShell 5.1 hands an argument's double quotes to the program
  // unescaped, and cmd can't escape one inside quotes: either way the task
  // would arrive cut in pieces. It reads the same with single ones.
  if (kind !== 'posix') prompt = prompt.replace(/"/g, "'")
  return `${command} ${style === 'positional' ? '' : `${style} `}${quoteArg(prompt, kind)}`
}

export function resumeLine(req: TerminalSpawnRequest): TerminalSpawnRequest {
  const agent = req.agent
  if (!req.resume || !req.command || !agent || agent === 'shell') return req
  if (!/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(req.resume) && !/^ses_[A-Za-z0-9]+$/.test(req.resume)) return req
  return { ...req, command: AGENT_KINDS[agent].resume(req.command, req.resume) }
}

/**
 * Whether macOS's privacy settings (Files and Folders) keep this app out of
 * `cwd`. Denied, listing it fails with EPERM — not EACCES, which is ordinary
 * file permissions — while the folder can still be stat'ed, so it looks fine
 * until anything inside it is read.
 */
async function blockedByPrivacy(cwd: string): Promise<boolean> {
  if (process.platform !== 'darwin') return false
  try {
    await fs.promises.readdir(cwd)
    return false
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

export interface TerminalsOptions {
  /** Where pane records and saved screens live (default: userData/terminals). */
  dir?: string
  /** Which agents are installed and how each is launched (default: read off PATH). */
  agents?: () => TerminalAgent[]
  /** How long a pane counts as still starting after its command is typed. */
  settleMs?: number
  /** Where `eaon-term` and the panes' MCP files go (default: userData/ade). */
  bridgeDir?: string
  /** How long after starting the panes a quit cut off mid-task are started again (default: a couple of seconds, once the window is up). */
  carryOnDelayMs?: number
}

/** How often each pane's agent is checked for being at work, for the record a crash leaves behind. */
const BUSY_CHECK_MS = 5000
/** Panes cut off mid-task start this long after Eaon does, so the window comes up first. */
const CARRY_ON_DELAY_MS = 2500

/** Whether Settings → General says to carry on interrupted work (shared/carryOn.ts). */
const carryOnWanted = (): boolean => store.getSettings().general?.carryOn !== false

/**
 * The ADE's terminals: shells for the grid, and bringing them back after a
 * quit. The watch notes what each pane is running (and which conversation),
 * the records keep that with each pane's last screen, and a pane's first
 * spawn in a run becomes its restore.
 *
 * A factory so a test can run it twice — once to quit, once to come back.
 */
/** What Eaon Remote (features/rc) may see and do with the ADE's terminals. */
export interface TerminalsControl {
  agents(): Promise<TerminalAgent[]> | TerminalAgent[]
  layout(): TerminalLayout
  status(paneId: string): 'working' | 'idle' | 'exited' | 'stopped'
  task(paneId: string): string | null
  snapshot(paneId: string): { data: string; cols: number; rows: number; running: boolean }
  write(paneId: string, data: string): void
  tap(listener: (channel: string, payload: unknown) => void): () => void
  addPane(cwd: string, agent: TerminalAgentId): Promise<TerminalPaneSpec>
  startPane(paneId: string): Promise<void>
  /** A guest's sandboxed terminal (guestSandbox.ts), outside the ADE's layout. */
  startGuest(paneId: string, launch: GuestLaunch, size?: { cols: number; rows: number }): void
  /** Ends a terminal: a guest's when its share is revoked or runs out. */
  kill(paneId: string): void
  running(paneId: string): boolean
}

export function createTerminals(options: TerminalsOptions = {}): Feature & {
  tick: () => Promise<void>
  control: TerminalsControl
  /** The terminals as an agent drives them: the panes' agents' own tools, and a worker's coding sessions (workers/sessions.ts). */
  agentHost: AgentTerminalsHost
  /** The coding agent the session watch sees running in a pane (one typed into a plain shell), if any. */
  agentIn: (paneId: string) => TerminalAgentId | null
} {
  const manager = new PtyManager(options.settleMs)
  const listAgents = options.agents ?? agents
  let records: PaneRecords | null = null
  let watch: SessionWatch | null = null
  /** Panes that have had their restore this run; a later Restart starts them as asked. */
  const restored = new Set<string>()
  /** Panes that were given their task this run. */
  const prompted = new Set<string>()
  /**
   * The CODEX_HOME each local pane's shell started with (null: Codex's
   * default), so the account switcher can tell which Codex panes still run
   * as the account it moved off. Remote panes run their host's Codex.
   */
  const codexHomes = new Map<string, string | null>()
  /** Panes on other machines, by id, for ending their tmux session there when they are closed. */
  const remotePanes = new Map<string, SshHost>()
  /**
   * Each pane's start while it is under way: the window asking for a pane
   * that is being started already (a pane cut off mid-task starts as Eaon
   * does) joins that start rather than making a second shell beside it.
   */
  const starting = new Map<string, Promise<TerminalSpawnResult>>()
  /** Eaon is quitting: the shells it ends are not agents finishing their work. */
  let quitting = false
  let busyTimer: NodeJS.Timeout | null = null

  const paneRecords = (): PaneRecords => {
    if (!records) {
      const made = new PaneRecords(options.dir ?? path.join(app.getPath('userData'), 'terminals'))
      // The ADE's history of conversations that ran in its panes (ade/history.ts), from what is open now on.
      if (!options.dir) {
        void adeHistory().then((history) => {
          made.onConversation = (agent, sessionId, cwd) => history.note(agent, sessionId, cwd)
          for (const r of made.all()) if (r.sessionId && r.cwd) history.note(r.agent, r.sessionId, r.cwd)
        })
      }
      records = made
    }
    return records
  }

  /**
   * Writes a pane's conversation into its project for another agent to pick
   * up (terminals/handoff.ts) and says what to start that agent on. The pane
   * itself is left as it is.
   */
  const handOff = async (req: HandoffRequest): Promise<HandoffResult> => {
    if (!req || typeof req.paneId !== 'string' || typeof req.cwd !== 'string' || !req.cwd) return { ok: false, error: 'No terminal to hand off from.' }
    if (remoteLocation(req.cwd)) return { ok: false, error: 'Handing off works in folders on this computer for now, not on a remote host.' }
    if (!isDir(req.cwd)) return { ok: false, error: `${req.cwd} isn't there any more.` }
    const known = await listAgents()
    const label = (id: TerminalAgentId): string => known.find((a) => a.id === id)?.label ?? id
    const to = known.find((a) => a.id === req.to)
    if (!to || to.id === 'shell' || !to.installed || !to.command) return { ok: false, error: `${label(req.to)} isn't installed on this computer.` }
    const record = paneRecords().get(req.paneId)
    // What the watch saw running wins over what the pane was opened as: Codex typed into a Claude pane is Codex.
    const from = record && record.agent !== 'shell' ? record.agent : req.from
    const fromLabel = from === 'shell' ? 'the previous agent' : label(from)
    const at = new Date()
    try {
      // Filed under the folder the agent itself reported (the real path, past any symlink).
      const [turns, git] = await Promise.all([transcriptTurns(from, record?.cwd || req.cwd, record?.sessionId), gitSummary(req.cwd)])
      const screen = turns ? null : typeof req.screen === 'string' ? req.screen.slice(-400_000) : null
      const markdown = handoffDocument({ fromLabel, toLabel: to.label, turns, screen, note: typeof req.note === 'string' ? req.note.slice(0, 4000) : '', git, at })
      const file = await writeHandoff(req.cwd, handoffFileName(fromLabel, to.label, at), markdown)
      return { ok: true, file, prompt: handoffPrompt(file, fromLabel), source: turns ? 'transcript' : 'screen' }
    } catch (error) {
      return { ok: false, error: `Couldn't write the handoff: ${error instanceof Error ? error.message : String(error)}` }
    }
  }

  /**
   * How a pane comes back from the last run, or null when there is nothing
   * to bring back. The record of what was running wins over what the pane was
   * opened as: most agents are started by typing their name into a shell, and
   * the pane's own spec never learns that.
   */
  const planRestore = async (req: TerminalSpawnRequest): Promise<{ plan: RestorePlan; agent: TerminalAgentId } | null> => {
    const rec = paneRecords().get(req.paneId)
    const saved = paneRecords().takeScrollback(req.paneId)
    if (!rec && !saved) return null
    const screen = saved ? restoredScreen(saved.text, saved.at) : null
    const installed = listAgents()
    const commandOf = (id: TerminalAgentId): string | null => installed.find((a) => a.id === id && a.installed)?.command ?? null

    if (rec) {
      // Its agent was cut off mid-task: back in its conversation, it is told to
      // carry on (shared/carryOn.ts). Once — this launch has used it up.
      const carryOn = cutOff(rec)
      if (rec.busy) paneRecords().setBusy(req.paneId, false)
      const cwd = isDir(rec.cwd) ? rec.cwd : req.cwd
      if (rec.agent === 'shell') return { agent: 'shell', plan: { cwd, command: rec.program ?? null, screen } }
      const command = commandOf(rec.agent)
      // The agent was uninstalled (or can't be found) since: the pane comes
      // back as its shell, and says why rather than leaving the user to wonder.
      if (!command) {
        const missing = installed.find((a) => a.id === rec.agent)
        const note = `\x1b[2m── ${missing?.label ?? rec.agent} isn't on this computer any more, so this pane opened as a plain shell.${missing?.installHint ? ` To get it back: ${missing.installHint}` : ''} ──\x1b[0m\r\n`
        return { agent: 'shell', plan: { cwd, command: null, screen: `${screen ?? ''}${note}` } }
      }
      const kind = AGENT_KINDS[rec.agent]
      if (rec.sessionId && (await kind.resumable(cwd, rec.sessionId).catch(() => false))) {
        const line = kind.resume(command, rec.sessionId)
        // The agent draws its own conversation again; the old screen would only repeat it.
        return { agent: rec.agent, plan: { cwd, command: (carryOn && withTask(line, rec.agent, CARRY_ON_PROMPT)) || line, screen: null } }
      }
      return { agent: rec.agent, plan: { cwd, command, screen } }
    }

    const agent = req.agent ?? 'shell'
    const command = agent === 'shell' ? null : commandOf(agent)
    // Where there is a watch, no record means the pane never got going
    // (closed within seconds of opening): it starts as it was opened.
    if (!command || agent === 'shell' || SessionWatch.supported()) return { agent, plan: { cwd: req.cwd, command: req.command, screen } }
    /*
     * Windows, where there is no process table to watch. The pane comes back
     * as what it was opened as, carrying on the folder's latest conversation
     * when it is the only pane of its agent there — with two, which one was
     * whose cannot be told, and both would open the same one.
     */
    const siblings = (store.getJson<TerminalLayout>(LAYOUT_FILE, {})[req.cwd] ?? []).filter((pane) => pane.agent === agent)
    const line = siblings.length === 1 ? AGENT_KINDS[agent].continueLatest(command) : command
    return { agent, plan: { cwd: req.cwd, command: line, screen } }
  }

  /** Whether a pane's record says its agent was cut off mid-task recently enough, and Settings say, to carry on. */
  const cutOff = (rec: PaneRecord): boolean =>
    rec.busy === true && rec.agent !== 'shell' && Date.now() - rec.at <= CARRY_ON_MS && carryOnWanted()

  /** Notes which panes' agents are at work, so a crash too leaves the next launch knowing whom it cut off. */
  const noteBusy = (working: (paneId: string) => boolean): void => {
    if (!records) return
    for (const paneId of manager.pids().keys()) {
      const rec = records.get(paneId)
      if (rec && rec.agent !== 'shell') records.setBusy(paneId, working(paneId))
    }
  }
  const isWorking = (paneId: string): boolean => control.status(paneId) === 'working'

  /**
   * The panes whose agent the last quit (or a crash) cut off mid-task start
   * now, rather than when the window first shows them, so the work goes on in
   * sessions nobody has opened yet. Their restore tells them to carry on.
   */
  const carryOnAtLaunch = async (): Promise<void> => {
    if (quitting || !carryOnWanted()) return
    for (const [cwd, list] of Object.entries(readLayout())) {
      if (remoteLocation(cwd)) continue
      for (const pane of list) {
        const rec = paneRecords().get(pane.id)
        if (quitting || !rec || rec.agent === 'shell' || !cutOff(rec) || !rec.sessionId || !PROMPT_ARG[rec.agent]) continue
        if (manager.has(pane.id) || restored.has(pane.id) || starting.has(pane.id)) continue
        // Only one there is a conversation to go back to: a fresh agent nobody asked for would be no help.
        if (!(await AGENT_KINDS[rec.agent].resumable(isDir(rec.cwd) ? rec.cwd : cwd, rec.sessionId).catch(() => false))) continue
        await launchFor(cwd, pane).catch(() => undefined)
      }
    }
  }

  /** Puts down what each live pane was doing, for its next launch. Before the shells are killed. */
  const rememberPanes = async (): Promise<void> => {
    // Which agents are at work as Eaon closes, read before the looks below take their time.
    const working = new Set([...manager.pids().keys()].filter(isWorking))
    // One last look — an agent quit in the last few seconds is not still running.
    if (watch) await Promise.race([watch.tick(), new Promise((resolve) => setTimeout(resolve, 1000))])
    watch?.stop()
    const live = manager.pids()
    const recs = paneRecords()
    if (live.size > 0 && SessionWatch.supported()) {
      // The folder each shell is in, so a pane that had cd'd elsewhere comes back there.
      const cwds = await cwdsOf([...live.values()], 1000).catch(() => new Map<number, string>())
      for (const [paneId, pid] of live) {
        const rec = recs.get(paneId)
        // A pane still starting what it was given keeps the record it started from.
        if (manager.settling(paneId) && rec) continue
        if (!rec || rec.agent === 'shell') recs.set(paneId, { agent: 'shell', ...(rec?.program ? { program: rec.program } : {}), cwd: cwds.get(pid) ?? rec?.cwd })
      }
    }
    // The agents this quit cuts off mid-task carry on when Eaon opens again (shared/carryOn.ts).
    noteBusy((paneId) => working.has(paneId))
    for (const paneId of live.keys()) recs.saveScrollback(paneId, manager.historyOf(paneId))
    recs.flush()
  }

  let send: (channel: string, payload: unknown) => void = () => undefined

  /**
   * The ADE's other terminals, for the agents in them (terminals/agentTools.ts):
   * a server of their own on this computer, started with the first pane that
   * gets it, while Settings → ADE lets agents use the terminals.
   */
  let bridge: AgentBridge | null = null
  const agentTerminals = (): AgentBridge | null => {
    if (store.getSettings().ade?.agentTerminals === false) return null
    bridge ??= new AgentBridge({
      dir: options.bridgeDir ?? path.join(app.getPath('userData'), 'ade'),
      tools: () => agentTools,
      execPath: process.execPath,
      enabled: () => store.getSettings().ade?.agentTerminals !== false
    })
    return bridge
  }

  /** A grid pane's environment: its agent's, and the way to the other terminals with its own key. */
  const paneEnv = async (paneId: string, agent: TerminalAgentId | undefined): Promise<Record<string, string>> => {
    const env = await agentEnv(agent)
    const tools = await agentTerminals()?.paneEnv(paneId, env.PATH ?? process.env.PATH ?? '')
    return tools ? { ...env, ...tools } : env
  }

  /** A local shell started (not reattached) with `env`: its Codex account is noted. */
  const startLocal = (req: TerminalSpawnRequest, env: Record<string, string>, plan: RestorePlan | null = null, inGrid = true): TerminalSpawnResult => {
    const kind = paneShellKind()
    // Claude Code's plan limits reach the usage meter after each reply (withUsageReport).
    if (runsClaude(req.command) || runsClaude(plan?.command)) {
      const settings = usageReportSettings()
      if (req.command) req = { ...req, command: withUsageReport(req.command, settings, kind) }
      if (plan) plan = { ...plan, command: withUsageReport(plan.command, settings, kind) }
    }
    // Claude Code and Codex start with the other terminals as MCP tools.
    if (inGrid && env.EAON_TERM_KEY && bridge) {
      const tools = bridge
      if (req.command) req = { ...req, command: tools.withTools(req.command, req.paneId, kind) }
      if (plan) plan = { ...plan, command: tools.withTools(plan.command, req.paneId, kind) }
    }
    const result = manager.spawn(req, env, plan)
    if (result.ok && !result.reattached) codexHomes.set(req.paneId, env.CODEX_HOME ?? null)
    return result
  }

  /** The panes running Codex right now, with the account each started on. */
  const codexPanes = (): CodexPane[] => {
    const running = watch?.snapshot() ?? {}
    const target = cliToolEnv('codex').CODEX_HOME ?? defaultDir('codex')
    const out: CodexPane[] = []
    for (const [paneId, { agent }] of Object.entries(running)) {
      if (agent !== 'codex' || !manager.has(paneId) || !codexHomes.has(paneId)) continue
      const sessionId = paneRecords().get(paneId)?.sessionId ?? null
      out.push({
        paneId,
        dir: codexHomes.get(paneId) ?? null,
        sessionId,
        busy: control.status(paneId) === 'working',
        resumable: sessionId !== null && hasRollout(target, sessionId)
      })
    }
    return out
  }

  /**
   * Starts a pane's shell (its restore, the first time this run), or
   * reattaches to the one it has. A pane already being started (one cut off
   * mid-task starts as Eaon does, while the window may be asking for it too)
   * is joined once that start is done, so it gets the shell made, not another.
   */
  const spawnPane = (req: TerminalSpawnRequest): Promise<TerminalSpawnResult> => {
    const under = starting.get(req.paneId)
    if (under) return under.then(() => spawnPane(req), () => spawnPane(req))
    const run = spawnPaneNow(req).finally(() => {
      if (starting.get(req.paneId) === run) starting.delete(req.paneId)
    })
    starting.set(req.paneId, run)
    return run
  }

  const spawnPaneNow = async (req: TerminalSpawnRequest): Promise<TerminalSpawnResult> => {
      // A friend's terminal (rc/guestTerminals.ts) only ever runs in its sandbox,
      // started by startGuest. One of yours under its id is a shell they could type into.
      if (/^guest-/.test(req.paneId)) return { ok: false, error: 'That terminal is a friend’s. It only runs locked, in its own sandbox.' }
      // A session on another machine: the pane is `ssh` to its host, landing in its folder.
      const remote = remoteLocation(req.cwd)
      if (remote) {
        restored.add(req.paneId)
        const host = await sshHosts.find(remote.hostId)
        if (!host) return { ok: false, error: 'This session’s SSH host isn’t in ~/.ssh/config or Eaon’s hosts any more.' }
        // Its agent starts inside the pane's tmux session there, rather than being typed in: a pane opened
        // again joins the session with the agent still at work, and must not type it in a second time.
        const line = resumeLine(req)
        const argv = [...sshArgv(host, { interactive: true }), remotePaneCommand(remote.path, req.paneId, line.command ?? null)]
        remotePanes.set(req.paneId, host)
        return manager.spawn({ ...line, command: null }, {}, null, { bin: sshBinary(), argv })
      }
      // A folder macOS keeps Eaon out of: say so, instead of a shell whose every command fails.
      if (!manager.has(req.paneId) && (await blockedByPrivacy(req.cwd))) {
        return { ok: false, privacy: true, error: privacyBlockedMessage(req.cwd, app.getPath('home')) }
      }
      // A pane outside the grid (the Trading tab's Claude Code) starts as asked, never restored.
      const outside = outsidePaneEnv(req.paneId)
      if (outside) return startLocal(req, { ...(await agentEnv(req.agent)), ...outside }, null, false)
      // A pane with a live shell reattaches to it; only a pane's first
      // start in a run is its restore.
      if (!manager.has(req.paneId) && !restored.has(req.paneId)) {
        restored.add(req.paneId)
        const restore = await planRestore(req).catch(() => null)
        if (restore) {
          const result = startLocal(req, await paneEnv(req.paneId, restore.agent), restore.plan)
          if (result.ok && restore.agent !== (req.agent ?? 'shell')) send('terminal:agent', { paneId: req.paneId, agent: restore.agent })
          watch?.expect(req.paneId, restore.agent)
          return result
        }
      }
      restored.add(req.paneId)
      // The task is given once: a Restart later starts the agent plain.
      const first = !prompted.has(req.paneId)
      prompted.add(req.paneId)
      return startLocal(first ? promptLine(resumeLine(req)) : resumeLine(req), await paneEnv(req.paneId, req.agent))
  }

  /* --------------------------------------------- Eaon Remote (features/rc) */

  /** Per pane: what decides working (shared/terminalActivity.ts), and the task its title names. */
  const panes = new Map<string, { activity: Activity; working: boolean; exited: boolean; task: string | null }>()
  const paneState = (paneId: string): { activity: Activity; working: boolean; exited: boolean; task: string | null } => {
    let st = panes.get(paneId)
    if (!st) panes.set(paneId, (st = { activity: quietActivity(), working: false, exited: false, task: null }))
    return st
  }
  const poke = (paneId: string): void => {
    paneState(paneId).activity.poked = Date.now()
  }
  manager.tap((channel, payload) => {
    const { paneId, data } = payload as { paneId: string; data?: string }
    const st = paneState(paneId)
    if (channel === 'terminal:exit') {
      st.exited = true
      st.working = false
      // Its shell ended (closed, restarted, put to sleep): nothing there was cut off. Not so for the shells a quit ends.
      if (!quitting) records?.setBusy(paneId, false)
      return
    }
    if (typeof data !== 'string') return
    st.exited = false
    st.working = noteOutput(st.activity, Date.now(), st.working && !wentQuiet(st.activity, Date.now()))
    // The task an agent names in its terminal title (Claude Code does), as the sidebar shows it.
    for (const m of data.matchAll(/\x1b\](?:0|2);([^\x07\x1b]*)(?:\x07|\x1b\\)/g)) {
      const task = taskFromTerminalTitle(m[1])
      if (task) st.task = task
    }
  })

  const readLayout = (): TerminalLayout => currentLayout(store.getJson<TerminalLayout>(LAYOUT_FILE, {}))
  const findPane = (paneId: string): { cwd: string; pane: TerminalPaneSpec } | null => {
    for (const [cwd, list] of Object.entries(readLayout())) {
      const pane = list.find((p) => p.id === paneId)
      if (pane) return { cwd, pane }
    }
    return null
  }
  const launchFor = async (cwd: string, pane: TerminalPaneSpec, size = { cols: 120, rows: 32 }, command?: string): Promise<TerminalSpawnResult> => {
    const agent = (await listAgents()).find((a) => a.id === pane.agent)
    return spawnPane({
      paneId: pane.id,
      cwd,
      cols: size.cols,
      rows: size.rows,
      command: command ?? agent?.command ?? null,
      agent: pane.agent,
      ...(pane.resume ? { resume: pane.resume } : {}),
      ...(pane.prompt ? { prompt: pane.prompt } : {})
    })
  }

  /** A pane put into a folder's layout by main; the window adds it to its own (and saves), so neither loses the other's change. */
  const addToLayout = (cwd: string, pane: TerminalPaneSpec): void => {
    const layout = readLayout()
    store.setJson(LAYOUT_FILE, { ...layout, [cwd]: [...(layout[cwd] ?? []), pane] })
    send('terminal:pane-added', { cwd, pane })
  }

  const removeFromLayout = (cwd: string, paneId: string): void => {
    const layout = readLayout()
    store.setJson(LAYOUT_FILE, { ...layout, [cwd]: (layout[cwd] ?? []).filter((p) => p.id !== paneId) })
    send('terminal:pane-removed', { cwd, paneId })
  }

  const control: TerminalsControl = {
    agents: () => listAgents(),
    layout: readLayout,
    status(paneId: string): 'working' | 'idle' | 'exited' | 'stopped' {
      if (!manager.has(paneId)) return panes.get(paneId)?.exited ? 'exited' : 'stopped'
      const st = paneState(paneId)
      return st.working && !wentQuiet(st.activity, Date.now()) ? 'working' : 'idle'
    },
    task: (paneId: string): string | null => panes.get(paneId)?.task ?? null,
    snapshot(paneId: string): { data: string; cols: number; rows: number; running: boolean } {
      const size = manager.sizeOf(paneId)
      return { data: manager.historyOf(paneId), cols: size?.cols ?? 120, rows: size?.rows ?? 32, running: Boolean(size) }
    },
    write(paneId: string, data: string): void {
      poke(paneId)
      manager.write(paneId, data)
    },
    tap: (listener: (channel: string, payload: unknown) => void) => manager.tap(listener),
    /** A new pane in a session's folder, started now; the window is told its layout changed. */
    async addPane(cwd: string, agent: TerminalAgentId): Promise<TerminalPaneSpec> {
      const layout = readLayout()
      const list = layout[cwd] ?? []
      const taken = new Set(list.map((p) => p.name))
      const pane: TerminalPaneSpec = { id: `pane-${randomUUID().slice(0, 8)}${Date.now().toString(36)}`, name: PANE_NAMES.find((n) => !taken.has(n)) ?? `Terminal ${list.length + 1}`, agent }
      const next = { ...layout, [cwd]: [...list, pane] }
      store.setJson(LAYOUT_FILE, next)
      send('terminal:layout-changed', next)
      const result = await launchFor(cwd, pane)
      if (!result.ok) throw new Error(result.error ?? 'The terminal didn’t start.')
      return pane
    },
    startGuest(paneId: string, launch: GuestLaunch, size = { cols: 120, rows: 32 }): void {
      if (manager.has(paneId)) return
      const result = manager.spawn({ paneId, cwd: launch.cwd, cols: size.cols, rows: size.rows, command: null }, {}, null, null, launch)
      if (!result.ok) throw new Error(result.error ?? 'The terminal didn’t start.')
    },
    kill: (paneId: string): void => manager.kill(paneId),
    running: (paneId: string): boolean => manager.has(paneId),
    /** Starts a pane the window hasn't shown since Eaon opened (its shell starts when shown). */
    async startPane(paneId: string): Promise<void> {
      if (manager.has(paneId)) return
      const found = findPane(paneId)
      if (!found) throw new Error('That terminal isn’t in the ADE any more.')
      const result = await launchFor(found.cwd, found.pane)
      if (!result.ok) throw new Error(result.error ?? 'The terminal didn’t start.')
    }
  }

  /** The agents' side of the terminals (terminals/agentTools.ts). */
  const agentHost: AgentTerminalsHost = {
    layout: readLayout,
    agents: () => listAgents(),
    status: (paneId) => control.status(paneId),
    task: (paneId) => control.task(paneId),
    running: (paneId) => manager.has(paneId),
    start: (paneId) => control.startPane(paneId),
    write: (paneId, data) => control.write(paneId, data),
    snapshot: (paneId) => {
      const size = manager.sizeOf(paneId)
      return { data: manager.historyOf(paneId), cols: size?.cols ?? 120, rows: size?.rows ?? 32 }
    },
    async open(cwd, pane, command) {
      addToLayout(cwd, pane)
      // Its task (or a shell's command) is given on this first start.
      const result = await launchFor(cwd, pane, manager.sizeOf(pane.openedBy ?? '') ?? undefined, command)
      if (!result.ok) {
        removeFromLayout(cwd, pane.id)
        throw new Error(result.error ?? 'The terminal didn’t start.')
      }
    },
    close(cwd, paneId) {
      removeFromLayout(cwd, paneId)
      manager.kill(paneId)
      codexHomes.delete(paneId)
      bridge?.forget(paneId)
    },
    touched: (paneId, by, what) => send('terminal:touched', { paneId, by, what })
  }
  const agentTools: AgentTool[] = createAgentTools(agentHost)

  return {
    id: 'terminals',
    control,
    agentHost,
    agentIn: (paneId) => {
      const agent = watch?.snapshot()[paneId]?.agent
      return agent && agent !== 'shell' ? agent : null
    },
    tick: () => watch?.tick() ?? Promise.resolve(),
    register: ({ ipcMain, send: sendToWindow }) => {
      send = sendToWindow
      manager.setSender(sendToWindow)
      // Closed panes leave nothing behind for a launch that will never ask.
      paneRecords().prune(layoutPaneIds(store.getJson<TerminalLayout>(LAYOUT_FILE, {})))
      watch = new SessionWatch(
        () => manager.pids(),
        (paneId) => manager.settling(paneId),
        paneRecords(),
        (paneId, agent, program) => send('terminal:agent', { paneId, agent, ...(program ? { program } : {}) })
      )
      watch.start()
      // Which agents are at work, kept as it changes: a crash gives no warning to note it then.
      busyTimer = setInterval(() => {
        noteBusy(isWorking)
        // Anything at work in a terminal (an agent, a build) keeps the computer awake
        // through a locked screen, and with the lid closed if Settings say so (features/awake).
        keepAwakeFor('ade', [...manager.pids().keys()].some(isWorking))
      }, BUSY_CHECK_MS)
      busyTimer.unref?.()
      // Agents the last quit or a crash cut off mid-task pick up again (shared/carryOn.ts).
      setTimeout(() => void carryOnAtLaunch().catch(() => undefined), options.carryOnDelayMs ?? CARRY_ON_DELAY_MS).unref?.()

      // Asked again whenever the ADE is looked at, so a CLI installed since shows up. On
      // Windows the PATH Eaon started with doesn't have what was installed after it.
      ipcMain.handle('terminal:agents', async () => {
        await refreshWindowsPath()
        return listAgents()
      })
      ipcMain.handle('terminal:ghostty-engine', () => ghosttyEngine())
      // A session's worktree is deleted only once every shell in it is gone:
      // Windows won't delete a folder a process is in.
      onWorktreeRemoval((dir) => manager.closeIn(dir))
      // Cleaning up merged worktrees leaves one alone while a terminal in it, in any window, is printing.
      onTerminalActivity((dir, withinMs) => manager.activeIn(dir, withinMs))
      ipcMain.handle('terminal:spawn', (_e, req: TerminalSpawnRequest) => spawnPane(req))
      // Another agent takes over a pane's work: its conversation written into the project for it to read.
      ipcMain.handle('terminal:handoff', (_e, req: HandoffRequest) => handOff(req))
      // `fresh`: read the process table now rather than answer from the last tick (up to
      // 25 s old with the window in the background): closing a terminal asks only if it's busy.
      ipcMain.handle('terminal:running', async (_e, fresh?: boolean) => {
        if (fresh) await watch?.tick()
        return watch?.snapshot() ?? {}
      })
      // The conversation each pane is in, as far as the watch has seen: the ADE's
      // sidebar lists a folder's past conversations without the ones open in a pane.
      ipcMain.handle('terminal:conversations', (_e, paneIds: unknown) =>
        Object.fromEntries(
          (Array.isArray(paneIds) ? paneIds : [])
            .filter((id): id is string => typeof id === 'string')
            .slice(0, 200)
            .map((id) => [id, paneRecords().get(id)?.sessionId ?? null])
        )
      )
      // Settings → Accounts and the usage meter: Codex panes still on an account the user moved off.
      ipcMain.handle('terminal:codex-panes', () => codexPanes())
      ipcMain.handle('terminal:layout', () => currentLayout(store.getJson<TerminalLayout>(LAYOUT_FILE, {})))
      ipcMain.handle('terminal:save-layout', (_e, layout: TerminalLayout) => {
        store.setJson(LAYOUT_FILE, layout)
        paneRecords().prune(layoutPaneIds(layout))
      })
      // Keystrokes and resizes are fire-and-forget: a round trip per key would
      // put IPC latency between the user and every character they type.
      ipcMain.on('terminal:write', (_e, paneId: string, data: string) => {
        poke(paneId)
        manager.write(paneId, data)
      })
      ipcMain.on('terminal:resize', (_e, paneId: string, cols: number, rows: number) => {
        poke(paneId)
        manager.resize(paneId, cols, rows)
      })
      ipcMain.on('terminal:kill', (_e, paneId: string) => {
        manager.kill(paneId)
        codexHomes.delete(paneId)
        bridge?.forget(paneId)
        // Closed (or restarted) on purpose: its tmux session there goes too, and what ran in it.
        const host = remotePanes.get(paneId)
        if (host) {
          remotePanes.delete(paneId)
          void remoteExec(host, remotePaneKill(paneId), { timeoutMs: 20_000 })
        }
      })
    },
    shutdown: async () => {
      quitting = true
      if (busyTimer) clearInterval(busyTimer)
      await rememberPanes().catch(() => undefined)
      await manager.shutdown()
      await bridge?.close()
    }
  }
}

export const terminalsFeature = createTerminals()
