import { store } from './store'
import { barTab } from '@shared/tabs'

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
