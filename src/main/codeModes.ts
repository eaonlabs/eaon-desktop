import { store } from './store'
import { barTab } from '@shared/tabs'
import type { TerminalLayout } from '@shared/terminals'

/**
 * The ADE has no tab of its own any more: it is one of Code's two modes
 * (shared/tabs.ts). Tabs picked with the ADE among them have Code in its
 * place, once, so Settings → General → Tabs shows what the top bar does and
 * someone who kept only the ADE still has a way into it. Tabs never picked
 * are left so: a new install's include Code.
 */
export function foldAdeIntoCode(): void {
  const settings = store.getSettings()
  const tabs = settings.general.tabs as unknown
  if (!Array.isArray(tabs) || !tabs.includes('ade')) return
  const folded = [...new Set((tabs as Parameters<typeof barTab>[0][]).map(barTab))]
  store.saveSettings({ ...settings, general: { ...settings.general, tabs: folded } })
}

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
 * The ADE is legacy (Settings → ADE): a new install's Code has no ADE side,
 * and one that never used it loses it. One that used it keeps it, so nothing
 * changes for the people working there.
 */
export function keepAdeForItsUsers(): void {
  if (!usesAde()) return
  const settings = store.getSettings()
  store.saveSettings({ ...settings, ade: { ...settings.ade, shown: true } })
}
