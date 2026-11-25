import { test } from 'node:test'
import assert from 'node:assert/strict'
import { store } from '../src/main/store'
import { foldAdeIntoCode } from '../src/main/codeModes'
import { barTab, shownTabs } from '../src/shared/tabs'

/**
 * The ADE is Code's Terminals, not a tab: tabs picked with the ADE among them
 * have Code in its place, and nothing else about them changes.
 */

const tabs = (): unknown => store.getSettings().general.tabs

function picked(list?: string[]): void {
  const settings = store.getSettings()
  const { tabs: _was, ...general } = settings.general
  store.saveSettings({ ...settings, general: { ...general, ...(list ? { tabs: list as never } : {}) } })
}

test('the ADE picked as a tab becomes Code, where it was', () => {
  picked(['chat', 'ade', 'workers'])
  foldAdeIntoCode()
  assert.deepEqual(tabs(), ['chat', 'ide', 'workers'])
  picked(['ade'])
  foldAdeIntoCode()
  assert.deepEqual(tabs(), ['ide'], 'someone who kept only the ADE still has a way into it')
})

test('with Code already there, the ADE goes; tabs without it, or never picked, stay as they are', () => {
  picked(['ide', 'chat', 'ade', 'workers'])
  foldAdeIntoCode()
  assert.deepEqual(tabs(), ['ide', 'chat', 'workers'])
  picked(['workers', 'chat'])
  foldAdeIntoCode()
  assert.deepEqual(tabs(), ['workers', 'chat'])
  picked()
  foldAdeIntoCode()
  assert.equal(tabs(), undefined)
  assert.deepEqual(shownTabs(tabs() as never), ['chat', 'workers', 'ide'])
})

test('the top bar reads an ADE tab as Code even before the move', () => {
  assert.deepEqual(shownTabs(['ade', 'chat']), ['ide', 'chat'])
  assert.deepEqual(shownTabs(['ide', 'ade']), ['ide'])
  assert.equal(barTab('ade'), 'ide')
  assert.equal(barTab('workers'), 'workers')
})
