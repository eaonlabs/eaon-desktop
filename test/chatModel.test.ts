import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Chat, ChatModelPick } from '@shared/types'
import { chatPick, isModelPick, pickSettings, samePick, settingsPick, withModelPick } from '@shared/chatModel'
import { repairChats } from '../src/main/storeRepair'

/*
 * Each chat keeps its own model (shared/chatModel). Picking a model in one
 * chat used to change the one app-wide choice, so every other chat in the
 * project switched with it.
 */

const gpt: ChatModelPick = { providerId: 'openai', modelId: 'gpt-5', engine: null, engineModel: '', adaptive: false }
const claude: ChatModelPick = { providerId: 'anthropic', modelId: 'claude-sonnet', engine: null, engineModel: '', adaptive: false }
const codex: ChatModelPick = { providerId: null, modelId: null, engine: 'codex', engineModel: 'gpt-5-codex', adaptive: false }

const chat = (id: string, modelPick?: ChatModelPick): Chat => ({
  id,
  workspaceId: 'w',
  projectId: 'p',
  title: id,
  messages: [],
  createdAt: 1,
  updatedAt: 1,
  archived: false,
  pinned: false,
  unread: false,
  modelId: null,
  effort: 'medium',
  ...(modelPick ? { modelPick } : {})
})

test('picking in one chat changes that chat only', () => {
  const chats = [chat('a', gpt), chat('b', gpt), chat('c', codex)]
  const next = withModelPick(chats, 'a', gpt, claude)
  assert.deepEqual(next.map((c) => c.modelPick), [claude, gpt, codex])
  assert.equal(next[1], chats[1], 'a chat that keeps its model is left as it was')
})

test('chats from before keep the default they ran on when the default moves', () => {
  // Chats saved before chats had their own model follow the default; picking in another chat
  // moves the default, so they keep the old one as their own instead of switching with it.
  const chats = [chat('a'), chat('b'), chat('c', codex)]
  const next = withModelPick(chats, 'a', gpt, claude)
  assert.deepEqual(next.map((c) => c.modelPick), [claude, gpt, codex])
})

test('on a new chat only the default changes, and other chats are pinned to theirs', () => {
  const chats = [chat('a'), chat('b', codex)]
  const next = withModelPick(chats, null, gpt, claude)
  assert.deepEqual(next.map((c) => c.modelPick), [gpt, codex])
})

test('nothing changes when the pick is what the chat already has', () => {
  const chats = [chat('a', gpt), chat('b')]
  assert.equal(withModelPick(chats, 'a', gpt, { ...gpt }), chats)
})

test('a chat without its own model runs on the default', () => {
  assert.equal(chatPick(chat('a'), gpt), gpt)
  assert.equal(chatPick(chat('a', codex), gpt), codex)
  assert.equal(chatPick(null, gpt), gpt)
})

test('the default round-trips through Settings', () => {
  for (const pick of [gpt, codex, { ...claude, adaptive: true }]) assert.ok(samePick(settingsPick(pickSettings(pick)), pick))
  assert.deepEqual(settingsPick({}), { providerId: null, modelId: null, engine: null, engineModel: '', adaptive: false })
})

test('a malformed saved pick is dropped on load', () => {
  assert.ok(isModelPick(gpt) && isModelPick(codex))
  assert.equal(isModelPick({ ...gpt, engine: 'nope' }), false)
  assert.equal(isModelPick({ providerId: 1 }), false)
  const value = repairChats([chat('a', gpt), { ...chat('b'), modelPick: { modelId: 3 } as unknown as ChatModelPick }])!.value
  assert.deepEqual(value.find((c) => c.id === 'a')?.modelPick, gpt)
  assert.equal('modelPick' in value.find((c) => c.id === 'b')!, false)
})
