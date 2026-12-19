import type { ReactNode } from 'react'
import { useApp } from '../state/store'
import { CollapsedNav } from './CollapsedNav'
import { ModeSwitch, useTabsPlace } from './ModeSwitch'
import { RunningNow } from './agentUi/RunningNow'

/**
 * The top row of every screen: whatever the screen puts on the left and the
 * screen's actions on the right. The tabs are the sidebar's first row (or in
 * CollapsedNav here once it's hidden), so the row's middle is the screen's;
 * unless they're kept in the top bar (Settings → General → Tabs), where the
 * named switch sits dead centre as it used to.
 *
 * A grid: two columns (1fr · up to half), or with the switch three
 * (1fr · auto · 1fr) so the switch stays centred in the window. When space
 * runs out a long chat title ellipsises instead of sliding under the rest.
 * `variant` keeps each screen's existing row class — `.chat-header` or
 * `.page__bar` — for its padding and drag region.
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
  const tabsPlace = useTabsPlace()
  return (
    <div className={`${variant} topbar ${className ?? ''}`} data-collapsed={!sidebarOpen || undefined} data-tabs={tabsPlace === 'top' || undefined}>
      <div className="topbar__side topbar__side--left">
        <CollapsedNav shown={!sidebarOpen} />
        {left}
      </div>
      {tabsPlace === 'top' && <ModeSwitch place="top" />}
      <div className="topbar__side topbar__side--right">
        {/* What every agent is doing, on every screen; gone while nothing runs. */}
        <RunningNow />
        {right}
      </div>
    </div>
  )
}
