import type { ReactNode } from 'react'
import { useApp, useTabs } from '../state/store'
import { CodeModes } from './CodeModes'
import { CollapsedNav } from './CollapsedNav'
import { ModeSwitch } from './ModeSwitch'

/**
 * The top row of every screen: whatever the screen puts on the left (after
 * Code's Chat | Terminals switch, while Code is in front), the Chat / Workers
 * / Code switch dead centre, and the screen's actions on the right.
 *
 * A three-column grid (1fr · auto · 1fr) rather than an absolutely centred
 * switch: the side columns are always equal, so the switch stays centred in
 * the window, and when space runs out a long chat title ellipsises instead of
 * sliding underneath it. `variant` keeps each screen's existing row class —
 * `.chat-header` or `.page__bar` — for its padding and drag region.
 */
export function TopBar({
  left,
  right,
  variant = 'chat-header',
  className
}: {
  left?: ReactNode
  right?: ReactNode
  variant?: 'chat-header' | 'page__bar'
  className?: string
}): JSX.Element {
  const sidebarOpen = useApp((s) => s.sidebarOpen)
  const view = useApp((s) => s.view)
  const { mode } = useTabs()
  return (
    <div className={`${variant} topbar ${className ?? ''}`} data-collapsed={!sidebarOpen || undefined}>
      <div className="topbar__side topbar__side--left">
        {!sidebarOpen && <CollapsedNav />}
        {mode && view === 'chat' && variant === 'chat-header' && <CodeModes mode={mode} />}
        {left}
      </div>
      <ModeSwitch />
      <div className="topbar__side topbar__side--right">{right}</div>
    </div>
  )
}
