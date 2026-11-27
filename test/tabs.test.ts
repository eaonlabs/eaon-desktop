import { test } from 'node:test'
import assert from 'node:assert/strict'
import { activeTab, APP_TABS, DEFAULT_TABS, shownTabs, TAB_LABEL, tabsPromptDue } from '../src/shared/tabs'

/**
 * The top bar's tabs, as Settings → General → Tabs sets them: which are
 * there and in what order. Chat holds every chat, in a project or not.
 */

test('the tabs shown are the setting cleaned up, or a new install’s: Chat and Workers', () => {
  assert.deepEqual(shownTabs(undefined), ['chat', 'workers'])
  assert.deepEqual(shownTabs([]), [...DEFAULT_TABS], 'none left is a new install’s tabs, never an empty bar')
  assert.ok(APP_TABS.includes('ade') && !DEFAULT_TABS.includes('ade'), 'the ADE is a tab to pick, off to start with')
  assert.equal(TAB_LABEL.ade, 'ADE')
  assert.deepEqual(shownTabs(['ade', 'chat']), ['ade', 'chat'], 'in the order picked')
  assert.deepEqual(shownTabs(['ade', 'ade', 'code', 7, null, 'workers']), ['ade', 'workers'], 'unknown and repeated tabs dropped')
})

test('Code, once its own tab, is part of Chat: a saved Code reads as Chat', () => {
  assert.deepEqual(shownTabs(['ide', 'workers']), ['chat', 'workers'])
  assert.deepEqual(shownTabs(['chat', 'workers', 'ide', 'ade']), ['chat', 'workers', 'ade'], 'with Chat there too, one Chat')
  assert.deepEqual(shownTabs(['ide', 'ade', 'chat']), ['chat', 'ade'], 'where Code was')
})

test('the tab in front follows the workspace', () => {
  assert.equal(activeTab('workers'), 'workers')
  assert.equal(activeTab('code'), 'ade')
  assert.equal(activeTab('chat'), 'chat')
  assert.equal(activeTab(undefined), 'chat')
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
