import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readPi, sourceRoots } from '../src/main/features/usage/cliSources'
import { piTurns } from '../src/main/features/terminals/handoff'

/**
 * pi's own session files (pi's docs/session-format.md), read for Settings →
 * Usage and for handing a pi conversation to another agent in the ADE.
 */

const usage = (input: number, output: number, cacheRead = 0, cacheWrite = 0) => ({ input, output, cacheRead, cacheWrite, totalTokens: input + output + cacheRead + cacheWrite, cost: { total: 0 } })

const SESSION = [
  { type: 'session', version: 3, id: 'sess', timestamp: '2026-12-03T10:00:00.000Z', cwd: '/p' },
  { type: 'message', id: 'u1', parentId: null, timestamp: '2026-12-03T10:00:01.000Z', message: { role: 'user', content: 'Fix the failing test' } },
  {
    type: 'message',
    id: 'a1',
    parentId: 'u1',
    timestamp: '2026-12-03T10:00:02.000Z',
    message: {
      role: 'assistant',
      model: 'claude-sonnet-5',
      provider: 'anthropic',
      content: [
        { type: 'text', text: 'Looking at it.' },
        { type: 'toolCall', id: 'c1', name: 'read', arguments: { path: 'a.test.ts' } },
        { type: 'toolCall', id: 'c2', name: 'bash', arguments: { command: 'npm test' } }
      ],
      usage: usage(1000, 200, 5000, 300),
      stopReason: 'toolUse'
    }
  },
  { type: 'message', id: 't1', parentId: 'a1', timestamp: '2026-12-03T10:00:03.000Z', message: { role: 'toolResult', toolCallId: 'c2', toolName: 'bash', content: [{ type: 'text', text: '1 failing' }] } },
  // A branch the user went back from: counted for usage (it was a real call), left out of the hand-off.
  { type: 'message', id: 'a2', parentId: 't1', timestamp: '2026-12-03T10:00:04.000Z', message: { role: 'assistant', model: 'claude-sonnet-5', content: [{ type: 'text', text: 'An answer that was edited away' }], usage: usage(1500, 50) } },
  { type: 'message', id: 'a3', parentId: 't1', timestamp: '2026-12-03T10:00:05.000Z', message: { role: 'assistant', model: 'claude-sonnet-5', content: [{ type: 'toolCall', id: 'c3', name: 'edit', arguments: { path: 'src/a.ts', edits: [] } }, { type: 'text', text: 'Fixed it.' }], usage: usage(1600, 80) } },
  { type: 'usage', id: 'w1', parentId: 'a3', timestamp: '2026-12-04T09:00:00.000Z', kind: 'cache_warm', provider: 'anthropic', model: 'claude-sonnet-5', usage: usage(0, 0, 40000) },
  { type: 'model_change', id: 'm1', parentId: 'a3', timestamp: '2026-12-04T09:00:01.000Z', provider: 'openai', modelId: 'gpt-mini' }
]

test('pi’s usage is read per day and model, cache apart, branches and cache warming counted', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'eaon-pi-usage-'))
  try {
    const file = join(dir, 's.jsonl')
    writeFileSync(file, SESSION.map((e) => JSON.stringify(e)).join('\n') + '\n')
    const days = await readPi(file)
    const day1 = Object.keys(days).sort()[0]
    const model = days[day1]['claude-sonnet-5']
    assert.equal(model.input, 1000 + 1500 + 1600)
    assert.equal(model.output, 200 + 50 + 80)
    assert.equal(model.cacheRead, 5000)
    assert.equal(model.cacheWrite, 300)
    const day2 = Object.keys(days).sort()[1]
    assert.equal(days[day2]['claude-sonnet-5'].cacheRead, 40000, 'cache warming is model work too')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('pi’s sessions folder follows pi’s own overrides', () => {
  assert.equal(sourceRoots({}, '/home/me').pi, '/home/me/.pi/agent/sessions')
  assert.equal(sourceRoots({ PI_CODING_AGENT_DIR: '/x/agent' }, '/home/me').pi, '/x/agent/sessions')
  assert.equal(sourceRoots({ PI_CODING_AGENT_SESSION_DIR: '/y', PI_CODING_AGENT_DIR: '/x' }, '/home/me').pi, '/y')
})

test('a pi conversation handed off reads the branch pi is on, with what it did', () => {
  const turns = piTurns(SESSION.map((e) => JSON.stringify(e)).join('\n'))
  assert.deepEqual(turns, [
    { role: 'user', text: 'Fix the failing test', actions: [] },
    { role: 'assistant', text: 'Looking at it.\n\nFixed it.', actions: ['ran `npm test`', 'edited src/a.ts'] }
  ])
})
