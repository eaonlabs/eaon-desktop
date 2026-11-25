import { test } from 'node:test'
import assert from 'node:assert/strict'
import { store } from '../src/main/store'
import { foldAdeIntoCode, keepAdeForItsUsers, usesAde } from '../src/main/codeModes'
import { barTab, shownTabs } from '../src/shared/tabs'

/**
 * The ADE is in Code, not a tab: tabs picked with the ADE among them
 * have Code in its place, and nothing else about them changes. It is legacy:
 * Code has it only for an install that used it, or once it's turned on.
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

const shown = (): boolean => store.getSettings().ade.shown

function install({ sessions = 0, panes = 0, launch, shown: on = false }: { sessions?: number; panes?: number; launch?: 'ade' | 'chat'; shown?: boolean }): void {
  const settings = store.getSettings()
  const { launchMode: _launch, ...general } = settings.general
  store.saveSettings({ ...settings, activeWorkspaceId: 'work', general: { ...general, ...(launch ? { launchMode: launch } : {}) }, ade: { ...settings.ade, shown: on } })
  store.setJson('ade-sessions.json', { sessions: Array.from({ length: sessions }, (_, i) => ({ id: `s${i}`, project: `/p${i}` })) })
  store.setJson('ade-terminals.json', panes ? { '/p': Array.from({ length: panes }, (_, i) => ({ id: `t${i}`, agent: 'shell' })) } : {})
}

test('a new install’s Code has no ADE; one that used the ADE keeps it', () => {
  install({})
  assert.equal(usesAde(), false)
  keepAdeForItsUsers()
  assert.equal(shown(), false)
  install({ sessions: 2 })
  keepAdeForItsUsers()
  assert.equal(shown(), true)
  keepAdeForItsUsers()
  assert.equal(shown(), true, 'running it again changes nothing')
})

test('terminals, opening on the ADE, or being in it count as using it', () => {
  install({ panes: 1 })
  assert.equal(usesAde(), true, 'terminals saved in it')
  install({ launch: 'ade' })
  assert.equal(usesAde(), true, 'opens on it')
  install({})
  const ade = store.getWorkspaces().find((w) => w.kind === 'code')
  assert.ok(ade)
  store.saveSettings({ ...store.getSettings(), activeWorkspaceId: ade.id })
  assert.equal(usesAde(), true, 'in it now')
})
