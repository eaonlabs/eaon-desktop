import { useState, type JSX } from 'react'
import { create } from 'zustand'
import { useApp } from '../../../state/store'
import { Modal } from '../../ui'
import { terminals } from './registry'
import { useTerminals } from './terminalStore'
import type { TerminalAgent, TerminalPaneSpec, TerminalRunning } from '@shared/terminals'

/**
 * Closing a terminal ends whatever runs in it. With an agent or another
 * program still running there, the close is asked about first (unless
 * Settings → ADE → Ask before closing a busy terminal is off, which the
 * ask's own "Don't ask again" does). A bare shell at its prompt, or one whose
 * program already exited, closes at once.
 */
interface Ask {
  cwd: string
  /** The terminals to close: one, or a tab's. */
  paneIds: string[]
  /** A tab being closed, which goes with its terminals. */
  tab?: string
  /** What runs in each busy one, as its header names it. */
  busy: string[]
}

const useCloseAsk = create<{ ask: Ask | null; set: (ask: Ask | null) => void }>((set) => ({ ask: null, set: (ask) => set({ ask }) }))

/** What runs in a pane right now, named; null for a shell at its prompt or a terminal that has exited. */
function runningIn(pane: TerminalPaneSpec, agents: TerminalAgent[], table: Record<string, TerminalRunning>): string | null {
  if (terminals.statusOf(pane.id).status === 'exited') return null
  const running = table[pane.id]
  // Not watched (Windows has no watch): what it was opened as.
  const agent = running?.agent ?? pane.agent
  if (agent !== 'shell') return agents.find((a) => a.id === agent)?.label ?? agent
  return running?.program ?? null
}

/** Closes terminals, or a tab with its terminals, asking first when something still runs in them. */
export async function closeTerminals(cwd: string, paneIds: string[], tab?: string): Promise<void> {
  const store = useTerminals.getState()
  const close = (): void => {
    if (tab !== undefined) store.closeTab(cwd, tab)
    else for (const id of paneIds) store.close(cwd, id)
  }
  if (useApp.getState().settings?.ade.confirmClose === false) return close()
  const panes = (store.layout[cwd] ?? []).filter((p) => paneIds.includes(p.id))
  // Read now: a program started a moment ago is in no tick yet.
  const table = await window.api.terminals.running(true).catch((): Record<string, TerminalRunning> => ({}))
  const busy = panes.map((p) => runningIn(p, store.agents, table)).filter((x): x is string => x !== null)
  if (busy.length === 0) return close()
  useCloseAsk.getState().set({ cwd, paneIds, tab, busy })
}

/** The ask itself, mounted once in the ADE. */
export function CloseTerminalDialog(): JSX.Element | null {
  const ask = useCloseAsk((s) => s.ask)
  const dismiss = useCloseAsk((s) => s.set)
  const patchSettings = useApp((s) => s.patchSettings)
  const [dontAsk, setDontAsk] = useState(false)
  if (!ask) return null
  // A tab with more than one terminal in it is asked about as the tab.
  const many = ask.tab !== undefined && ask.paneIds.length > 1
  const shut = (): void => {
    dismiss(null)
    setDontAsk(false)
  }
  const confirm = (): void => {
    const store = useTerminals.getState()
    if (ask.tab !== undefined) store.closeTab(ask.cwd, ask.tab)
    else for (const id of ask.paneIds) store.close(ask.cwd, id)
    if (dontAsk) void patchSettings({ ade: { confirmClose: false } })
    shut()
  }
  // "Claude Code", "2 Claude Code sessions", "Codex and vim".
  const what = [...new Set(ask.busy)].map((name) => {
    const count = ask.busy.filter((b) => b === name).length
    return count > 1 ? `${count} ${name} sessions` : name
  })
  const named = what.length === 1 ? what[0] : `${what.slice(0, -1).join(', ')} and ${what[what.length - 1]}`
  return (
    <Modal
      open
      onClose={shut}
      showClose={false}
      width={440}
      title={many ? 'Processes are still running in this tab' : 'A process is still running in this terminal'}
      actions={
        <>
          <button type="button" className="btn btn--ghost" autoFocus onClick={shut}>
            Cancel
          </button>
          <button type="button" className="btn btn--danger close-ask__go" onClick={confirm}>
            {many ? 'Close tab' : 'Close terminal'}
          </button>
        </>
      }
    >
      <div className="ade-dialog">
        <p className="ade-dialog__lede">
          {many ? `Closing this tab will end ${named}.` : `Closing this terminal will end ${named}.`}
        </p>
        <label className="ade-dialog__check">
          <input type="checkbox" checked={dontAsk} onChange={(e) => setDontAsk(e.target.checked)} />
          <span>Don’t ask again</span>
        </label>
      </div>
    </Modal>
  )
}
