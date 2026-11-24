import { store } from './store'
import { APP_TABS, type AppTab } from '@shared/tabs'
import type { TerminalLayout } from '@shared/terminals'

/** The tabs every install had before the ADE was legacy, for one that never picked its own. */
const TABS_BEFORE: readonly AppTab[] = APP_TABS

/**
 * Whether this install has used the ADE: a session in it, terminals saved in
 * it, opening on it, or being in it now. Sessions made by a pull request
 * review or an issue count: they are ADE work too.
 */
export function usesAde(): boolean {
  const settings = store.getSettings()
  const sessions = store.getJson<{ sessions?: unknown }>('ade-sessions.json', { sessions: [] }).sessions
  if (Array.isArray(sessions) && sessions.length > 0) return true
  const layout = store.getJson<TerminalLayout>('ade-terminals.json', {})
  if (layout && typeof layout === 'object' && Object.values(layout).some((panes) => Array.isArray(panes) && panes.length > 0)) return true
  if (settings.general.launchMode === 'ade') return true
  return store.getWorkspaces().find((w) => w.id === settings.activeWorkspaceId)?.kind === 'code'
}

/**
 * The ADE is legacy (shared/tabs.ts): a new install doesn't get it, and an
 * install that never used it loses it. One that used it keeps it, so nothing
 * changes for the people working there: tabs never picked, which used to
 * mean all four, are written down as all four, since no tabs now means a new
 * install's three. Tabs picked by hand that have the ADE keep it when it was
 * used, and drop it when it never was.
 */
export function retireUnusedAde(): void {
  const settings = store.getSettings()
  const tabs = settings.general.tabs as unknown
  if (usesAde()) {
    if (tabs === undefined) store.saveSettings({ ...settings, general: { ...settings.general, tabs: [...TABS_BEFORE] } })
    return
  }
  if (!Array.isArray(tabs) || !tabs.includes('ade')) return
  const rest = (tabs as AppTab[]).filter((tab) => tab !== 'ade')
  const { tabs: _was, ...others } = settings.general
  // Only the ADE was left: no tabs is a new install's.
  store.saveSettings({ ...settings, general: rest.length > 0 ? { ...others, tabs: rest } : others })
}
