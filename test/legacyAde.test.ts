import { test } from 'node:test'
import assert from 'node:assert/strict'
import { store } from '../src/main/store'
import { retireUnusedAde, usesAde } from '../src/main/legacyAde'
import { shownTabs } from '../src/shared/tabs'

/**
 * The ADE is legacy: an install that never used it loses its tab, and one
 * that did keeps it exactly as it was, whether its tabs were picked or not.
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

test('a new install has Chat, Workers and Code, and no ADE', () => {
  install({})
  assert.equal(usesAde(), false)
  retireUnusedAde()
  assert.equal(tabs(), undefined, 'still never picked')
  assert.deepEqual(shownTabs(tabs() as never), ['chat', 'workers', 'ide'])
})

test('an install that never used the ADE loses its tab, and keeps the rest as picked', () => {
  install({ picked: ['ide', 'chat', 'ade', 'workers'] })
  retireUnusedAde()
  assert.deepEqual(tabs(), ['ide', 'chat', 'workers'])
  install({ picked: ['ade'] })
  retireUnusedAde()
  assert.equal(tabs(), undefined, 'only the ADE left: a new install’s tabs, never an empty bar')
  install({ picked: ['chat', 'workers'] })
  retireUnusedAde()
  assert.deepEqual(tabs(), ['chat', 'workers'], 'no ADE to take away')
})

test('an install that used the ADE keeps it, its tabs picked or not', () => {
  install({ sessions: 2 })
  assert.equal(usesAde(), true)
  retireUnusedAde()
  assert.deepEqual(tabs(), ['chat', 'workers', 'ide', 'ade'], 'never picked meant all four: written down as all four')
  install({ picked: ['ade', 'chat'], sessions: 1 })
  retireUnusedAde()
  assert.deepEqual(tabs(), ['ade', 'chat'], 'picked tabs stay as picked')
  install({ picked: ['chat', 'ide'], sessions: 1 })
  retireUnusedAde()
  assert.deepEqual(tabs(), ['chat', 'ide'], 'hidden already: not brought back')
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
  retireUnusedAde()
  retireUnusedAde()
  assert.deepEqual(tabs(), ['chat'])
  install({ sessions: 1 })
  retireUnusedAde()
  retireUnusedAde()
  assert.deepEqual(tabs(), ['chat', 'workers', 'ide', 'ade'])
})
