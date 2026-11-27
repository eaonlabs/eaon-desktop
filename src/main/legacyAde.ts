import { store } from './store'
import { APP_TABS, type AppTab } from '@shared/tabs'
import type { TerminalLayout } from '@shared/terminals'

/** The tabs every install had before the ADE became optional, for one that never picked its own. */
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
 * The ADE is a tab a new install starts without (shared/tabs.ts). An install
 * that used it keeps it, so nothing changes for the people working there:
 * tabs never picked, which used to mean every tab, are written down as every
 * tab, since no tabs now means a new install's. Tabs never picked by an
 * install that never used the ADE are left unset, which now leaves it out.
 * Tabs picked by hand stay as they are: the ADE is an option like the others.
 */
export function keepAdeForItsUsers(): void {
  const settings = store.getSettings()
  if (settings.general.tabs !== undefined || !usesAde()) return
  store.saveSettings({ ...settings, general: { ...settings.general, tabs: [...TABS_BEFORE] } })
}
