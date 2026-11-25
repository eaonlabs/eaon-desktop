import type { Settings, Workspace } from './types'

/**
 * The top bar's tabs, which the user picks and orders in Settings → General
 * → Tabs (and in the first-run setup).
 *
 * Chat and Code share the chat workspace, its chats and its projects. An
 * ordinary chat is Chat's; a chat that works in a project folder, with the
 * code panel beside it, is Code's. Code only ever lists its own, Chat there
 * or not: plain chats in Code would make it a second Chat. Chat without Code
 * beside it has every chat, as it did before Code had a tab.
 *
 * Code was called the IDE, and keeps that id (`ide`) in saved settings.
 *
 * Code has two modes for a project, switched in its header: Chat (`ide`), an
 * agent coding in a chat with the code panel beside it, and Terminals
 * (`ade`, what was the ADE), Claude Code, Codex and the rest side by side in
 * terminals. The top bar has one Code tab for both. A saved `ade` tab (from
 * when the ADE had a tab of its own) is Code's (main/codeModes.ts).
 */
export type AppTab = 'chat' | 'ide' | 'workers' | 'ade'

/** The tabs the top bar can have, in the order they're listed. */
export const APP_TABS: readonly AppTab[] = ['chat', 'workers', 'ide']

/** The tabs a new install shows, in order. */
export const DEFAULT_TABS: readonly AppTab[] = ['chat', 'workers', 'ide']

/** Code's two modes: Chat (`ide`) and Terminals (`ade`). */
export type CodeMode = 'ide' | 'ade'
export const CODE_MODE_LABEL: Record<CodeMode, string> = { ide: 'Chat', ade: 'Terminals' }
export const CODE_MODE_HINT: Record<CodeMode, string> = {
  ide: 'An agent codes in this project in a chat, the code panel beside it',
  ade: 'Claude Code, Codex and other agents side by side in terminals, in this project'
}

/** The top bar's tab a place is under: Code's Terminals are Code's. */
export const barTab = (tab: AppTab): AppTab => (tab === 'ade' ? 'ide' : tab)

/** The workspace behind each tab. */
export const TAB_KIND: Record<AppTab, Workspace['kind']> = { chat: 'chat', ide: 'chat', workers: 'workers', ade: 'code' }

export const TAB_LABEL: Record<AppTab, string> = { chat: 'Chat', ide: 'Code', workers: 'Workers', ade: 'Terminals' }

/** What each tab is for, for its tooltip and the Tabs settings. */
export const TAB_HINT: Record<AppTab, string> = {
  chat: 'Ask anything, or hand Eaon a task',
  ide: 'Coding in a project: an agent in a chat, or agents side by side in terminals',
  workers: 'Agents that keep working in the background',
  ade: CODE_MODE_HINT.ade
}

/** The tabs shown, in order: the setting cleaned of unknown and repeated tabs (the ADE is Code's); a new install's when none is left. */
export function shownTabs(tabs: readonly unknown[] | null | undefined): AppTab[] {
  const known = new Set<string>([...APP_TABS, 'ade'])
  const out = [...new Set((tabs ?? []).filter((tab): tab is AppTab => typeof tab === 'string' && known.has(tab)).map(barTab))]
  return out.length > 0 ? out : [...DEFAULT_TABS]
}

/** Chat and Code each list only their own chats: when both are tabs. */
export const splitsChats = (tabs: readonly AppTab[]): boolean => tabs.includes('chat') && tabs.includes('ide')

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

/** The chat workspace's two sides. */
export type ChatSide = 'chat' | 'ide'

/**
 * The side of the chat workspace in front, given the side last shown: the
 * IDE's whenever the IDE is the tab in front, even without Chat; null for
 * Chat with no IDE tab, which lists every chat.
 */
export function chatSideIn(side: ChatSide | null | undefined, tabs: readonly AppTab[]): ChatSide | null {
  if (!tabs.includes('ide')) return null
  return activeTab('chat', side, tabs) === 'ide' ? 'ide' : 'chat'
}

/** The tab a chat belongs to: the IDE once it works in a project. */
export const sideOfChat = (chat: { projectId?: string | null }): ChatSide => (chat.projectId ? 'ide' : 'chat')

/**
 * The tab in front: the active workspace's, and for the chat workspace the
 * side last shown. When only one of Chat and the IDE is a tab, that one.
 */
export function activeTab(kind: Workspace['kind'] | undefined, side: ChatSide | null | undefined, tabs: readonly AppTab[]): AppTab {
  if (kind === 'workers') return 'workers'
  if (kind === 'code') return 'ade'
  if (!splitsChats(tabs)) return tabs.includes('ide') && !tabs.includes('chat') ? 'ide' : 'chat'
  return side === 'ide' ? 'ide' : 'chat'
}
