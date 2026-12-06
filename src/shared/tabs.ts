import type { Settings, Workspace } from './types'

/**
 * The top bar's tabs, which the user picks and orders in Settings → General
 * → Tabs (and in the first-run setup).
 *
 * Chat holds every chat: the ones in a project folder, which code there with
 * the code panel beside them, under Projects, and the ordinary ones, in no
 * folder, under Chats. Code (`ide`, once the IDE) was a tab of its own for the
 * project chats; it's part of Chat again, and a saved `ide` reads as Chat.
 *
 * The ADE (`ade`) is a tab like the others, offered everywhere tabs are
 * picked. A new install starts without it; one that never used it lost it
 * when updated (main/legacyAde.ts).
 */
export type AppTab = 'chat' | 'workers' | 'ade'

/** Every tab, in the order they're listed. */
export const APP_TABS: readonly AppTab[] = ['chat', 'workers', 'ade']

/** The tabs a new install shows, in order. */
export const DEFAULT_TABS: readonly AppTab[] = ['chat', 'workers']

/** The workspace behind each tab. */
export const TAB_KIND: Record<AppTab, Workspace['kind']> = { chat: 'chat', workers: 'workers', ade: 'code' }

export const TAB_LABEL: Record<AppTab, string> = { chat: 'Chat', workers: 'Workers', ade: 'ADE' }

/** What each tab is for, for its tooltip and the Tabs settings. */
export const TAB_HINT: Record<AppTab, string> = {
  chat: 'Ask anything, or code in a project folder',
  workers: 'Agents that keep working in the background',
  ade: 'Coding agents side by side in terminals'
}

/** Tabs as once saved, by what they're now: Code (`ide`) is part of Chat. */
const SAVED_AS: Record<string, AppTab> = { ide: 'chat' }

/** The tabs shown, in order: the setting cleaned of unknown and repeated tabs; a new install's when none is left. */
export function shownTabs(tabs: readonly unknown[] | null | undefined): AppTab[] {
  const known = new Set<string>(APP_TABS)
  const read = (tabs ?? []).map((tab) => (typeof tab === 'string' ? (SAVED_AS[tab] ?? tab) : tab))
  const out = [...new Set(read.filter((tab): tab is AppTab => typeof tab === 'string' && known.has(tab)))]
  return out.length > 0 ? out : [...DEFAULT_TABS]
}

/**
 * An install set up before Code (then the IDE) had its own tab updated into
 * tabs it never chose, so it's asked once which it wants (components/onboarding/
 * TabsPrompt.tsx). Not while the setup, which has its own Tabs step, or the
 * what's-new tour is still to come, and not once it has picked them in
 * Settings.
 */
export function tabsPromptDue(settings: (Pick<Settings, 'onboarding'> & { general?: { tabs?: unknown } }) | null | undefined): boolean {
  if (!settings) return false
  const { onboarding } = settings
  return onboarding.setup !== 'pending' && onboarding.whatsNew !== null && !onboarding.tabsAsked && settings.general?.tabs === undefined
}

/**
 * An install from before the tabs could sit in the sidebar keeps them in the
 * top bar (main/features/onboarding.ts) and is asked once where it wants them
 * (components/onboarding/PlacePrompt.tsx): after the setup, the what's-new
 * tour and "Pick your tabs", and only with two tabs or more, since one tab
 * has no switch to place.
 */
export function placePromptDue(
  settings: (Pick<Settings, 'onboarding'> & { general?: { tabs?: unknown; tabsPlace?: unknown } }) | null | undefined
): boolean {
  if (!settings) return false
  const { onboarding } = settings
  if (onboarding.setup === 'pending' || onboarding.whatsNew === null || onboarding.placeAsked || tabsPromptDue(settings)) return false
  const tabs = Array.isArray(settings.general?.tabs) ? settings.general.tabs : undefined
  return shownTabs(tabs).length > 1
}

/** The tab in front: the active workspace's. */
export function activeTab(kind: Workspace['kind'] | undefined): AppTab {
  if (kind === 'workers') return 'workers'
  if (kind === 'code') return 'ade'
  return 'chat'
}
