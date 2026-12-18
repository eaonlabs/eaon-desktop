import { ipcRenderer } from 'electron'
import type { CodexPane } from '@shared/cliAccounts'
import type {
  HandoffRequest,
  HandoffResult,
  TerminalAgent,
  TerminalAgentEvent,
  TerminalDataEvent,
  TerminalExitEvent,
  TerminalLayout,
  TerminalPaneSpec,
  TerminalRunning,
  TerminalSpawnRequest,
  TerminalSpawnResult
} from '@shared/terminals'

/** Renderer bridge for the ADE's terminal view. Exposed as `window.api.terminals`. */

function subscribe<T>(channel: string, handler: (payload: T) => void): () => void {
  const listener = (_e: unknown, payload: T): void => handler(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

export const terminalsApi = {
  /** Which agent CLIs are installed on this machine. */
  agents: (): Promise<TerminalAgent[]> => ipcRenderer.invoke('terminal:agents'),
  /** Starts (or reattaches to) the shell behind a pane. */
  spawn: (req: TerminalSpawnRequest): Promise<TerminalSpawnResult> => ipcRenderer.invoke('terminal:spawn', req),
  /** The Ghostty engine's WebAssembly, for panes drawn with it (Settings → ADE → Engine). */
  ghosttyEngine: (): Promise<Uint8Array<ArrayBuffer>> => ipcRenderer.invoke('terminal:ghostty-engine'),
  write: (paneId: string, data: string): void => ipcRenderer.send('terminal:write', paneId, data),
  resize: (paneId: string, cols: number, rows: number): void => ipcRenderer.send('terminal:resize', paneId, cols, rows),
  kill: (paneId: string): void => ipcRenderer.send('terminal:kill', paneId),
  layout: (): Promise<TerminalLayout> => ipcRenderer.invoke('terminal:layout'),
  saveLayout: (layout: TerminalLayout): Promise<void> => ipcRenderer.invoke('terminal:save-layout', layout),
  onData: (handler: (event: TerminalDataEvent) => void): (() => void) => subscribe('terminal:data', handler),
  onExit: (handler: (event: TerminalExitEvent) => void): (() => void) => subscribe('terminal:exit', handler),
  /** What each live pane is running, as last read off the process table; `fresh` reads it now. */
  running: (fresh?: boolean): Promise<Record<string, TerminalRunning>> => ipcRenderer.invoke('terminal:running', fresh === true),
  /** The conversation each pane is in, where its agent has one the watch has seen. */
  conversations: (paneIds: string[]): Promise<Record<string, string | null>> => ipcRenderer.invoke('terminal:conversations', paneIds),
  /** Panes running Codex, with the account each started on (Settings → Accounts' "move" offer). */
  codexPanes: (): Promise<CodexPane[]> => ipcRenderer.invoke('terminal:codex-panes'),
  /** Writes a pane's conversation into its project for another agent, and says what to start that agent on. */
  handoff: (req: HandoffRequest): Promise<HandoffResult> => ipcRenderer.invoke('terminal:handoff', req),
  /** A pane's agent changed — the user quit one CLI and started another in it. */
  onAgent: (handler: (event: TerminalAgentEvent) => void): (() => void) => subscribe('terminal:agent', handler),
  /** The layout changed from outside the window (a pane started from Eaon Remote). */
  onLayoutChanged: (handler: (layout: TerminalLayout) => void): (() => void) => subscribe('terminal:layout-changed', handler),
  /** An agent in another pane opened a terminal (main/features/terminals/agentTools.ts). */
  onPaneAdded: (handler: (event: { cwd: string; pane: TerminalPaneSpec }) => void): (() => void) => subscribe('terminal:pane-added', handler),
  /** An agent closed a terminal one had opened. */
  onPaneRemoved: (handler: (event: { cwd: string; paneId: string }) => void): (() => void) => subscribe('terminal:pane-removed', handler),
  /** An agent in pane `by` just typed into (or opened) this pane. */
  onTouched: (handler: (event: { paneId: string; by: string; what: 'typed' | 'opened' }) => void): (() => void) => subscribe('terminal:touched', handler)
}
