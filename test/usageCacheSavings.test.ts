import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { UsageModelRow } from '../src/shared/usage'
import { cacheSavings } from '../src/main/features/usage/rows'

/** What cache reads saved on Settings → Usage: each cached token at its input price, less what it cost as a read. */

const row = (modelId: string, cacheRead: number, extra: Partial<UsageModelRow> = {}): UsageModelRow => ({
  providerId: 'cli:claude-code',
  modelId,
  toknModel: modelId,
  costUsd: 0,
  local: false,
  billing: 'plan',
  requests: 1,
  input: 0,
  output: 0,
  cacheRead,
  cacheWrite: 0,
  ...extra
})

test('a million cached tokens save their input price less the read price', () => {
  const pricing = { 'claude-opus-5-5': { input: 5, output: 25, cacheRead: 0.5 } }
  assert.equal(cacheSavings([row('claude-opus-5-5', 1_000_000)], pricing), 4.5)
})

test('a read price Tokn does not give is a tenth of input', () => {
  assert.equal(cacheSavings([row('gpt-5.5-codex', 2_000_000)], { 'gpt-5.5-codex': { input: 1, output: 10 } }), 1.8)
})

test('local and unpriced models save nothing', () => {
  const pricing = { 'claude-opus-5-5': { input: 5, output: 25 } }
  assert.equal(cacheSavings([row('llama-3', 1_000_000, { local: true }), row('mystery-model', 1_000_000)], pricing), 0)
})
