import { afterEach, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CONTROL_SOURCES, normalizeControl, type WorkerDraft } from '@shared/workers'
import { guidanceFor, registerToolSource, setWorkerSourceFilter, toolsFor, type AgentTool, type ToolQuery } from '../src/main/agent/tools'
import { createWorkersService, type WorkersService } from '../src/main/features/workers/service'
import type { FeatureContext } from '../src/main/features/types'
import { store } from '../src/main/store'

/**
 * A worker uses the user's own browsers or whole computer only when the user
 * switched that on for it (its Settings tab → Where it works): saved on the
 * worker, and the tools held back from every other worker's turn, while chats
 * keep them as before.
 */

let workers: WorkersService | null = null

beforeEach(() => {
  store.setJson('workers.json', [])
  const root = mkdtempSync(join(tmpdir(), 'eaon-worker-control-'))
  store.patchSettings({ work: { ...store.getSettings().work, defaultFolder: root } })
})

afterEach(async () => {
  workers?.stop()
  await workers?.engine.whenIdle()
  workers = null
  setWorkerSourceFilter(null)
  await store.flushWrites()
})

const context = (): FeatureContext => ({ ipcMain: { handle: () => {} }, getWindow: () => null, send: () => {}, emitStream: () => {} }) as unknown as FeatureContext
const draft = (name: string, extra: Partial<WorkerDraft> = {}): WorkerDraft => ({ name, color: '#3E86C6', personality: '', purpose: `${name}'s job`, ...extra })

const tool = (name: string): AgentTool => ({ name, description: name, inputSchema: { type: 'object' }, mutating: true, run: async () => 'ok' })

/** Stand-ins for the real sources, by their ids: Computer use, App control, Browser control, and one nothing holds back. */
function fakeSources(): void {
  registerToolSource({ id: 'computer', tools: () => [tool('computer')], guidance: () => 'computer guidance' })
  registerToolSource({ id: 'app-control', tools: () => [tool('app_control')] })
  registerToolSource({ id: 'browser-use', tools: () => [tool('browser_navigate')], guidance: () => 'browser guidance' })
  registerToolSource({ id: 'test-other', tools: () => [tool('read_file')] })
}

const query = (workerId?: string): ToolQuery =>
  ({ mode: 'work', cwd: '/w', depth: 0, readOnly: false, settings: store.getSettings(), request: { ...(workerId ? { workerId } : {}), work: {} } }) as unknown as ToolQuery
const offered = (workerId?: string): string[] =>
  toolsFor(query(workerId))
    .map((t) => t.name)
    .filter((n) => ['computer', 'app_control', 'browser_navigate', 'read_file'].includes(n))
    // A source replaced by id keeps its place, so compare what is offered, not in what order.
    .sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))
const ORDER = ['computer', 'app_control', 'browser_navigate', 'read_file']

test('a worker’s switches are saved repaired, and nothing switched on saves as none', () => {
  assert.equal(normalizeControl(undefined), null)
  assert.equal(normalizeControl({ browsers: false, computer: false }), null)
  assert.deepEqual(normalizeControl({ browsers: true, computer: 'yes' }), { browsers: true, computer: false })
  assert.deepEqual(CONTROL_SOURCES, { 'browser-use': 'browsers', computer: 'computer', 'app-control': 'computer' })
})

test('only the workers switched on get the user’s browsers or computer; chats keep them', async () => {
  fakeSources()
  workers = createWorkersService(context(), { startDelayMs: 60_000 })
  workers.start()
  const ada = workers.engine.save(draft('Ada', { control: { browsers: false, computer: true } }))
  const bo = workers.engine.save(draft('Bo', { control: { browsers: true, computer: false } }))
  const cy = workers.engine.save(draft('Cy'))
  assert.deepEqual(ada.control, { browsers: false, computer: true })
  assert.equal(cy.control, null)

  assert.deepEqual(offered(ada.id), ['computer', 'app_control', 'read_file'])
  assert.deepEqual(offered(bo.id), ['browser_navigate', 'read_file'])
  assert.deepEqual(offered(cy.id), ['read_file'])
  assert.deepEqual(offered(), ['computer', 'app_control', 'browser_navigate', 'read_file'], 'a chat isn’t a worker')
  // Nor is it told how to use what it hasn't got.
  assert.ok(guidanceFor(query(ada.id)).includes('computer guidance'))
  assert.ok(!guidanceFor(query(ada.id)).includes('browser guidance'))
  assert.ok(!guidanceFor(query(cy.id)).some((g) => g === 'computer guidance' || g === 'browser guidance'))

  // Left out of an edit, it stays; switched off, it goes.
  workers.engine.save(draft('Ada', { id: ada.id }))
  assert.deepEqual(offered(ada.id), ['computer', 'app_control', 'read_file'])
  workers.engine.save(draft('Ada', { id: ada.id, control: { browsers: false, computer: false } }))
  assert.deepEqual(offered(ada.id), ['read_file'])
  assert.equal(workers.engine.list().find((w) => w.id === ada.id)?.control, null)
})
