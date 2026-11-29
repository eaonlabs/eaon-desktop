import { test } from 'node:test'
import assert from 'node:assert/strict'
import { store } from '../src/main/store'
import { keepAdeForItsUsers, usesAde } from '../src/main/legacyAde'
import { shownTabs } from '../src/shared/tabs'

/**
 * The ADE is an option a new install starts without: an install that used it
 * keeps it, one that never did doesn't get it, and tabs picked by hand are
 * never touched.
 */

const tabs = (): unknown => store.getSettings().general.tabs

function install({ picked, sessions = 0, panes = 0, launch }: { picked?: string[]; sessions?: number; panes?: number; launch?: 'ade' | 'chat' }): void {
  const settings = store.getSettings()
  const { tabs: _was, launchMode: _launch, ...general } = settings.general
  store.saveSettings({
    ...settings,
    activeWorkspaceId: 'work',
    general: { ...general, ...(picked ? { tabs: picked as never } : {}), ...(launch ? { launchMode: launch } : {}) }
  })
  store.setJson('ade-sessions.json', { sessions: Array.from({ length: sessions }, (_, i) => ({ id: `s${i}`, project: `/p${i}` })) })
  store.setJson('ade-terminals.json', panes ? { '/p': Array.from({ length: panes }, (_, i) => ({ id: `t${i}`, agent: 'shell' })) } : {})
}

test('a new install has Chat and Workers, and no ADE', () => {
  install({})
  assert.equal(usesAde(), false)
  keepAdeForItsUsers()
  assert.equal(tabs(), undefined, 'still never picked')
  assert.deepEqual(shownTabs(tabs() as never), ['chat', 'workers'])
})

test('tabs picked by hand stay as picked, the ADE used or not', () => {
  install({ picked: ['ide', 'chat', 'ade', 'workers'] })
  keepAdeForItsUsers()
  assert.deepEqual(tabs(), ['ide', 'chat', 'ade', 'workers'], 'the ADE is an option: never taken away')
  assert.deepEqual(shownTabs(tabs() as never), ['chat', 'ade', 'workers'], 'Code reads as Chat')
  install({ picked: ['chat', 'workers'], sessions: 1 })
  keepAdeForItsUsers()
  assert.deepEqual(tabs(), ['chat', 'workers'], 'hidden already: not brought back')
})

test('an install that used the ADE, its tabs never picked, keeps it', () => {
  install({ sessions: 2 })
  assert.equal(usesAde(), true)
  keepAdeForItsUsers()
  assert.deepEqual(tabs(), ['chat', 'workers', 'ade'], 'never picked meant every tab: written down as every tab')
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

test('running it again changes nothing', () => {
  install({ picked: ['chat', 'ade'] })
  keepAdeForItsUsers()
  keepAdeForItsUsers()
  assert.deepEqual(tabs(), ['chat', 'ade'])
  install({ sessions: 1 })
  keepAdeForItsUsers()
  keepAdeForItsUsers()
  assert.deepEqual(tabs(), ['chat', 'workers', 'ade'])
})
