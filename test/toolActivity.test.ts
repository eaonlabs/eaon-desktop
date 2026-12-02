import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Chat, ChatMessage, ChatToolPart } from '../src/shared/types'
import { DAYS, MAX_TOOLS, dotLevel, humanToolName, shortCount, toolActivity, toolRowOf, windowDays } from '../src/renderer/src/components/agentUi/toolActivityCounts'

/**
 * Settings → Usage's Tool activity card, its counting: calls per tool per
 * local day over the last two weeks, grouped as Chat's work log groups them,
 * the quietest tools folded into "Other", and the card's numbers.
 */

// Noon on a fixed day, so "days ago" never lands on a midnight or a DST change.
const NOW = new Date(2026, 10, 20, 12, 0, 0).getTime()
const daysAgo = (n: number, hour = 12): number => {
  const at = new Date(NOW)
  at.setDate(at.getDate() - n)
  at.setHours(hour, 0, 0, 0)
  return at.getTime()
}

let seq = 0
const call = (name: string, status: ChatToolPart['status'] = 'done'): ChatToolPart => ({ type: 'tool', id: `call-${++seq}`, name, input: {}, output: '', status })
const message = (createdAt: number, ...parts: ChatToolPart[]): ChatMessage => ({ id: `m-${++seq}`, role: 'assistant', parts, createdAt })
const chat = (id: string, messages: ChatMessage[], extra: Partial<Chat> = {}): Chat => ({
  id,
  workspaceId: 'w',
  projectId: null,
  title: id,
  messages,
  createdAt: messages[0]?.createdAt ?? NOW,
  updatedAt: NOW,
  archived: false,
  pinned: false,
  unread: false,
  modelId: null,
  effort: 'medium' as Chat['effort'],
  ...extra
})

test('the window is fourteen local days, today last, each starting at midnight', () => {
  const days = windowDays(NOW)
  assert.equal(days.length, DAYS)
  assert.equal(days[DAYS - 1], new Date(2026, 10, 20).getTime(), 'the last day is today')
  assert.equal(days[0], new Date(2026, 10, 7).getTime(), 'the first is thirteen days before')
  for (const start of days) assert.equal(new Date(start).getHours(), 0)
})

test('calls are counted per tool per day, grouped as the work log groups them', () => {
  const data = toolActivity(
    [
      chat('a', [
        message(daysAgo(0), call('run_command'), call('run_command'), call('read_file')),
        message(daysAgo(1), call('read'), call('read_file'), call('bash'))
      ])
    ],
    NOW
  )
  const byLabel = Object.fromEntries(data.rows.map((row) => [row.label, row.counts]))
  assert.deepEqual(Object.keys(byLabel).sort(), ['Ran commands', 'Read files'])
  assert.equal(byLabel['Ran commands'][DAYS - 1], 2, 'two commands today')
  assert.equal(byLabel['Ran commands'][DAYS - 2], 1, '`bash` is a command too')
  assert.equal(byLabel['Read files'][DAYS - 2], 2, '`read` and `read_file` are one row')
  assert.equal(data.total, 6)
  assert.equal(data.today, 3)
  assert.equal(data.tools, 2)
})

test('a call that was refused is not counted; one that failed or is still running is', () => {
  const data = toolActivity([chat('a', [message(daysAgo(0), call('run_command', 'denied'), call('run_command', 'error'), call('run_command', 'running'))])], NOW)
  assert.equal(data.total, 2)
})

test('archived chats count, temporary ones do not, and days outside the window are left out', () => {
  const data = toolActivity(
    [
      chat('kept', [message(daysAgo(2), call('grep'))], { archived: true }),
      chat('temp', [message(daysAgo(0), call('grep'))], { temporary: true }),
      chat('old', [message(daysAgo(DAYS), call('grep')), message(daysAgo(DAYS - 1, 0), call('grep'))]),
      chat('ahead', [message(daysAgo(-1), call('grep'))])
    ],
    NOW
  )
  const search = data.rows.find((row) => row.label === 'Searched the code')!
  assert.equal(search.counts[DAYS - 3], 1, 'the archived chat’s call')
  assert.equal(search.counts[0], 1, 'midnight at the start of the first day is in the window')
  assert.equal(data.total, 2, 'not the temporary chat’s, the one fifteen days ago, or tomorrow’s')
})

test('tools the work log does not name get their own row under their own name', () => {
  assert.deepEqual(toolRowOf('message_worker'), { key: 'tool:message_worker', label: 'Message worker' })
  assert.deepEqual(toolRowOf('mcp__eaon-app__list_chats'), { key: 'tool:list_chats', label: 'List chats' })
  assert.equal(toolRowOf('edit_file').label, 'Changed files')
  assert.equal(toolRowOf('write_file').key, toolRowOf('edit_file').key, 'every change to a file is one row')
  assert.equal(humanToolName('generateImage'), 'Generate image')
})

test('past six tools the quietest are summed as Other, busiest first', () => {
  const names = ['run_command', 'read_file', 'grep', 'web_search', 'web_fetch', 'edit_file', 'load_skill', 'browser', 'computer']
  // The first tool is used most, the last least.
  const messages = names.map((name, i) => message(daysAgo(i % 3), ...Array.from({ length: names.length - i }, () => call(name))))
  const data = toolActivity([chat('a', messages)], NOW)
  assert.equal(data.rows.length, MAX_TOOLS + 1)
  assert.deepEqual(
    data.rows.slice(0, MAX_TOOLS).map((row) => row.label),
    ['Ran commands', 'Read files', 'Searched the code', 'Searched the web', 'Read web pages', 'Changed files']
  )
  const other = data.rows[MAX_TOOLS]
  assert.equal(other.label, 'Other')
  assert.equal(other.other, true)
  assert.equal(other.total, 3 + 2 + 1, 'skills, the browser and the computer')
  assert.equal(data.tools, names.length)
  assert.equal(data.total, data.rows.reduce((sum, row) => sum + row.total, 0), 'nothing is lost in the fold')
})

test('each dot knows the latest chat behind it, and each row its latest overall', () => {
  const data = toolActivity(
    [chat('early', [message(daysAgo(0, 9), call('run_command'))]), chat('late', [message(daysAgo(0, 11), call('run_command'))]), chat('before', [message(daysAgo(3), call('run_command'))])],
    NOW
  )
  const row = data.rows[0]
  assert.equal(row.latest[DAYS - 1]?.chatId, 'late')
  assert.equal(row.latest[DAYS - 4]?.chatId, 'before')
  assert.equal(row.latest[DAYS - 2], null)
  assert.equal(row.last?.chatId, 'late')
})

test('a chat is counted again only when it changes', () => {
  const first = chat('a', [message(daysAgo(0), call('run_command'))])
  assert.equal(toolActivity([first], NOW).total, 1)
  // The same object again is remembered; a new object (the store's update) is read afresh.
  const grown = { ...first, messages: [...first.messages, message(daysAgo(0), call('run_command'))] }
  assert.equal(toolActivity([grown], NOW).total, 2)
  assert.equal(toolActivity([first], NOW).total, 1)
  // A new day moves the window, and the remembered count with it.
  assert.equal(toolActivity([first], NOW + 14 * 86_400_000).total, 0)
})

test('nothing used reads as empty', () => {
  const data = toolActivity([chat('a', [])], NOW)
  assert.deepEqual(data.rows, [])
  assert.equal(data.total, 0)
  assert.equal(data.today, 0)
})

test('a dot is unlit with no calls, and brighter the closer its day is to the tool’s busiest', () => {
  assert.equal(dotLevel(0, 10), 0)
  assert.equal(dotLevel(10, 10), 1)
  assert.ok(dotLevel(1, 100) >= 0.32, 'a quiet day still reads as used')
  assert.ok(dotLevel(5, 10) > dotLevel(2, 10))
  assert.ok(dotLevel(2, 10) > dotLevel(1, 10))
})

test('the total shortens when it is large', () => {
  assert.equal(shortCount(0), '0')
  assert.equal(shortCount(1782), (1782).toLocaleString())
  assert.equal(shortCount(12_345), '12.3k')
  assert.equal(shortCount(128_000), '128k')
  assert.equal(shortCount(999_499), '999k')
  assert.equal(shortCount(999_500), '1M')
  assert.equal(shortCount(1_290_000), '1.29M')
  assert.equal(shortCount(1_200_000), '1.2M')
})
