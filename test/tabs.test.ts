import { test } from 'node:test'
import assert from 'node:assert/strict'
import { activeTab, APP_TABS, barTab, chatSideIn, CODE_MODE_LABEL, DEFAULT_TABS, shownTabs, sideOfChat, splitsChats, TAB_LABEL, tabsPromptDue } from '../src/shared/tabs'

/**
 * The top bar's tabs, as Settings → General → Tabs sets them: which are
 * there and in what order, and how Chat and the IDE share the chats.
 */

test('the tabs shown are the setting cleaned up, or a new install’s: Chat, Workers and Code, the ADE being Code’s', () => {
  assert.deepEqual(shownTabs(undefined), ['chat', 'workers', 'ide'])
  assert.deepEqual(shownTabs([]), [...DEFAULT_TABS], 'none left is a new install’s tabs, never an empty bar')
  assert.equal(TAB_LABEL.ide, 'Code', 'the IDE is called Code; its id stays, so saved tabs keep working')
  assert.ok(!APP_TABS.includes('ade'), 'the ADE is not a tab to pick: it is Code’s Terminals')
  assert.deepEqual([CODE_MODE_LABEL.ide, CODE_MODE_LABEL.ade], ['Chat', 'Terminals'])
  assert.equal(barTab('ade'), 'ide', 'in the ADE, the top bar has Code in front')
  assert.deepEqual(shownTabs(['ide', 'chat']), ['ide', 'chat'], 'in the order picked')
  assert.deepEqual(shownTabs(['ade', 'ade', 'code', 7, null, 'workers']), ['ide', 'workers'], 'unknown and repeated tabs dropped, a saved ADE tab Code')
})

test('Chat and the IDE split the chats only when both are tabs', () => {
  assert.equal(splitsChats(['chat', 'ide']), true)
  assert.equal(splitsChats(['chat', 'workers']), false)
  assert.equal(splitsChats(['ide', 'workers']), false)
  assert.equal(sideOfChat({ projectId: 'p1' }), 'ide', 'a chat in a project is the IDE’s')
  assert.equal(sideOfChat({ projectId: null }), 'chat')
  assert.equal(sideOfChat({}), 'chat')
})

test('the tab in front follows the workspace, and the side for the chat workspace', () => {
  const all = shownTabs(undefined)
  assert.equal(activeTab('workers', 'ide', all), 'workers')
  assert.equal(activeTab('code', null, all), 'ade')
  assert.equal(activeTab('chat', 'ide', all), 'ide')
  assert.equal(activeTab('chat', 'chat', all), 'chat')
  assert.equal(activeTab('chat', undefined, all), 'chat', 'unset is Chat')
  // One of the two alone has every chat, whichever side was last in front.
  assert.equal(activeTab('chat', 'chat', ['ide', 'workers']), 'ide')
  assert.equal(activeTab('chat', 'ide', ['chat', 'workers']), 'chat')
})

test('an install set up before the IDE tab is asked its tabs once, after the setup and what’s new', () => {
  const updated = { onboarding: { setup: 'done', tour: 'done', finishedAt: 1, whatsNew: '2026.7' } } as const
  assert.equal(tabsPromptDue(updated), true, 'updated into four tabs it never chose')
  assert.equal(tabsPromptDue({ ...updated, general: {} }), true)
  assert.equal(tabsPromptDue({ onboarding: { ...updated.onboarding, setup: 'skipped' } }), true)
  assert.equal(tabsPromptDue({ onboarding: { ...updated.onboarding, tabsAsked: true } }), false, 'asked already, here or in the setup')
  assert.equal(tabsPromptDue({ ...updated, general: { tabs: ['chat', 'ide'] } }), false, 'picked in Settings')
  assert.equal(tabsPromptDue({ onboarding: { ...updated.onboarding, setup: 'pending' } }), false, 'the setup has its own Tabs step')
  assert.equal(tabsPromptDue({ onboarding: { ...updated.onboarding, whatsNew: null } }), false, 'after the what’s-new tour')
  assert.equal(tabsPromptDue(null), false, 'settings not loaded')
})

test('the IDE lists only chats in a project, with Chat beside it or not; Chat without the IDE lists every chat', () => {
  const all = [...APP_TABS]
  assert.equal(chatSideIn('ide', all), 'ide')
  assert.equal(chatSideIn('chat', all), 'chat')
  assert.equal(chatSideIn(undefined, all), 'chat', 'unset is Chat')
  // The IDE alone is still the IDE: no plain chats in it.
  assert.equal(chatSideIn('chat', ['ide', 'workers']), 'ide')
  assert.equal(chatSideIn(null, ['workers', 'ide']), 'ide')
  // Chat alone has every chat, as before the IDE had a tab.
  assert.equal(chatSideIn('ide', ['chat', 'workers']), null)
  assert.equal(chatSideIn('chat', ['chat']), null)
})
