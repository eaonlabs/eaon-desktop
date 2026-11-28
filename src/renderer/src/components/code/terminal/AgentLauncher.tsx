import { useEffect, useRef, useState, type JSX } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { EyeOff, Plus, Settings } from 'lucide-react'
import { useApp } from '../../../state/store'
import { arrangeAgents } from '../../../lib/agentPrefs'
import { MenuItem, MenuSeparator, Popover, useDisclosure } from '../../ui'
import { useCode } from '../codeStore'
import { folderName } from '../CodeHeader'
import { useTerminals } from './terminalStore'
import { AgentMark } from './TerminalWorkspace'
import { ContextMenu } from '../../Sidebar'
import type { TerminalAgent } from '@shared/terminals'

/** Whether the row of agents is on (Settings → ADE → Look → Row of agents). */
export function useAgentRow(): boolean {
  return useApp((s) => s.settings?.ade.agentRow ?? false)
}

/**
 * The ADE's row of agents, under its top bar: every CLI installed here, in
 * the order picked in Settings → Agent providers, then a plain shell. One
 * click opens it in a new terminal in the tab on screen. The gear opens
 * that settings page, where agents are ordered, hidden and installed.
 *
 * What doesn't fit scrolls sideways, fading at the edge it continues past.
 * Turned off in Settings → ADE, New terminal in the top bar takes its place.
 */
export function AgentLauncher(): JSX.Element | null {
  const on = useAgentRow()
  const cwd = useCode((s) => s.cwd)
  const { agents, add, load, refreshAgents } = useTerminals(
    useShallow((s) => ({ agents: s.agents, add: s.add, load: s.load, refreshAgents: s.refreshAgents }))
  )
  const prefs = useApp((s) => s.settings?.agentProviders)
  const setSettingsPage = useApp((s) => s.setSettingsPage)
  const row = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState<{ left: boolean; right: boolean }>({ left: false, right: false })
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const patchSettings = useApp((s) => s.patchSettings)

  useEffect(() => {
    void load()
    // A CLI installed since the list was read shows up the next time the ADE opens.
    void refreshAgents().catch(() => undefined)
  }, [load, refreshAgents])

  const installed = arrangeAgents(agents, prefs).filter((agent) => agent.installed)
  // The shell last, after the agents.
  const shown = [...installed.filter((a) => a.id !== 'shell'), ...installed.filter((a) => a.id === 'shell')]

  useEffect(() => {
    const el = row.current
    if (!el) return
    const measure = (): void => {
      const left = el.scrollLeft > 1
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1
      setMore((m) => (m.left === left && m.right === right ? m : { left, right }))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    el.addEventListener('scroll', measure, { passive: true })
    return () => {
      observer.disconnect()
      el.removeEventListener('scroll', measure)
    }
  }, [shown.length])

  if (!cwd || !on) return null
  return (
    <nav
      className="ade-launcher"
      aria-label="Start an agent"
      // Right-click: hide the row (New terminal in the top bar takes over; Settings → ADE brings it back).
      onContextMenu={(e) => {
        e.preventDefault()
        setMenu({ x: e.clientX, y: e.clientY })
      }}
    >
      <button type="button" className="ade-launcher__gear" aria-label="Agent settings" title="Order, hide and install agents" onClick={() => setSettingsPage('agent-providers')}>
        <Settings size={15} strokeWidth={1.9} />
      </button>
      <div ref={row} className="ade-launcher__row" data-more-left={more.left || undefined} data-more-right={more.right || undefined}>
        {shown.map((agent) => (
          <button
            key={agent.id}
            type="button"
            className="ade-launcher__agent"
            title={agent.id === 'shell' ? 'Open a terminal' : `Open ${agent.label} in a new terminal`}
            onClick={() => add(cwd, agent.id)}
          >
            <AgentMark agent={agent.id} size={15} />
            <span>{agent.id === 'shell' ? 'Terminal' : agent.label}</span>
          </button>
        ))}
      </div>
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          items={[
            { icon: <Settings size={15} strokeWidth={1.9} />, label: 'Agent settings…', action: () => setSettingsPage('agent-providers') },
            { icon: <EyeOff size={15} strokeWidth={1.9} />, label: 'Hide this row', action: () => void patchSettings({ ade: { agentRow: false } }) }
          ]}
        />
      )}
    </nav>
  )
}

/** Offered to start: the ADE's own agents always (greyed when missing), the other CLIs once installed. */
const offered = (agent: TerminalAgent): boolean => agent.installed || !agent.other

/** "New terminal" in the ADE's top bar, with the row of agents off: pick what runs in it. */
export function NewTerminalButton(): JSX.Element | null {
  const row = useAgentRow()
  const cwd = useCode((s) => s.cwd)
  const { agents, add, load, refreshAgents } = useTerminals(
    useShallow((s) => ({ agents: s.agents, add: s.add, load: s.load, refreshAgents: s.refreshAgents }))
  )
  const agentPrefs = useApp((s) => s.settings?.agentProviders)
  const anchor = useRef<HTMLButtonElement>(null)
  const menu = useDisclosure()
  useEffect(() => {
    void load()
  }, [load])
  if (!cwd || row) return null
  const arranged = arrangeAgents(agents, agentPrefs)
  const installed = arranged.filter((a) => a.installed)
  const missing = arranged.filter((a) => !a.installed && offered(a))
  return (
    <>
      <button
        ref={anchor}
        className="header-btn"
        aria-label="New terminal"
        title="New terminal"
        data-open={menu.open || undefined}
        onClick={() => {
          void refreshAgents()
          menu.toggle()
        }}
      >
        <Plus size={14} strokeWidth={2} />
        <span>New terminal</span>
      </button>
      <Popover anchor={anchor} open={menu.open} onClose={menu.close} placement="bottom-end" width={260}>
        <div className="menu__label">Open in {folderName(cwd)}</div>
        {installed.map((agent) => (
          <MenuItem
            key={agent.id}
            icon={<AgentMark agent={agent.id} size={16} />}
            title={agent.label}
            onClick={() => {
              add(cwd, agent.id)
              menu.close()
            }}
          />
        ))}
        {missing.length > 0 && (
          <>
            <MenuSeparator />
            <div className="menu__label">Not installed</div>
            {missing.map((agent) => (
              <MenuItem key={agent.id} icon={<AgentMark agent={agent.id} size={16} />} title={agent.label} description={agent.installHint} disabled />
            ))}
          </>
        )}
      </Popover>
    </>
  )
}
