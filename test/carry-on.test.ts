import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CARRY_ON_MS, CARRY_ON_PROMPT, chatsToCarryOn } from '@shared/carryOn'
import type { Chat, ChatMessage } from '@shared/types'

/**
 * Which chats carry on when Eaon opens (shared/carryOn.ts): a reply the last
 * quit or a crash cut off, within the day, and nothing else. The terminals'
 * side is in terminal-sessions.test.ts.
 */

const LAUNCH = 1_000_000_000_000
const NOW = LAUNCH + 5_000

const message = (id: string, role: ChatMessage['role'], createdAt: number, extra: Partial<ChatMessage> = {}): ChatMessage => ({
  id,
  role,
  parts: [{ type: 'text', text: 'x' }],
  createdAt,
  ...extra
})

const chat = (id: string, messages: ChatMessage[], extra: Partial<Chat> = {}): Chat => ({
  id,
  workspaceId: 'w',
  projectId: null,
  title: id,
  messages,
  createdAt: 0,
  updatedAt: 0,
  archived: false,
  pinned: false,
  unread: false,
  modelId: null,
  effort: 'medium',
  ...extra
})

const cut = (id: string, at = LAUNCH - 60_000, extra: Partial<ChatMessage> = {}): ChatMessage => message(id, 'assistant', at, { interrupted: true, ...extra })

test('a reply the last quit cut off carries on; finished, stopped and failed ones do not', () => {
  const chats = [
    chat('cut', [message('u1', 'user', LAUNCH - 61_000), cut('a1')]),
    chat('done', [message('u2', 'user', LAUNCH - 61_000), message('a2', 'assistant', LAUNCH - 60_000)]),
    chat('stopped', [cut('a3', LAUNCH - 60_000, { stopped: true })]),
    chat('failed', [cut('a4', LAUNCH - 60_000, { error: 'Rate limited' })]),
    // Answered since: the cut-off reply is no longer the last word.
    chat('answered', [cut('a5'), message('u5', 'user', LAUNCH - 30_000), message('a5b', 'assistant', LAUNCH - 29_000)]),
    chat('empty', [])
  ]
  assert.deepEqual(chatsToCarryOn(chats, LAUNCH, NOW, new Set()), ['cut'])
})

test('only work cut off by Eaon closing, within the day, in a chat that is kept', () => {
  const chats = [
    // A window closed or reloaded in this run: not Eaon closing.
    chat('this-run', [cut('a1', LAUNCH + 1000)]),
    chat('old', [cut('a2', NOW - CARRY_ON_MS - 1)]),
    chat('archived', [cut('a3')], { archived: true }),
    chat('temporary', [cut('a4')], { temporary: true }),
    // Another window is writing it right now.
    chat('live', [cut('a5')]),
    chat('yesterday-evening', [cut('a6', NOW - CARRY_ON_MS + 60_000)])
  ]
  assert.deepEqual(chatsToCarryOn(chats, LAUNCH, NOW, new Set(['a5'])), ['yesterday-evening'])
})

test('the line that carries on is one line, for a terminal agent’s command line', () => {
  assert.equal(CARRY_ON_PROMPT.includes('\n'), false)
  assert.ok(CARRY_ON_PROMPT.length < 300)
})
