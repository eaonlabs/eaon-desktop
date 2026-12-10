import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addressOf, attributedText, createMacApps, macAppTools, messagesTime, noteHtml } from '../src/main/features/workers/macApps'
import { firstOpen } from '../src/main/features/workers/service'
import type { ToolContext } from '../src/main/agent/tools'
import type { StreamRequest } from '@shared/types'
import { appOffered, isMacApp, MAC_TOOL, WORKER_APPS, workerApp } from '@shared/workerApps'
import { FIRST_WORKER, type Worker, type WorkerDraft } from '@shared/workers'

/**
 * The Mac apps a worker can be connected to (Messages, Mail, Notes, Contacts,
 * Location), the scripts and queries behind them, and the worker that is
 * there the first time the Workers tab opens.
 */

/** An archived NSAttributedString as Messages stores it, with `text` after the class name. */
function archived(text: string): string {
  const words = Buffer.from(text, 'utf8')
  const length = words.length < 0x80 ? Buffer.from([words.length]) : Buffer.concat([Buffer.from([0x81]), Buffer.from([words.length & 0xff, words.length >> 8])])
  return Buffer.concat([Buffer.from('streamtyped\u0081è\u0003\u0084\u0001@\u0084\u0084\u0084\u0012NSAttributedString\u0000\u0084\u0084\u0008NSObject\u0000\u0085\u0092\u0084\u0084\u0084\u0008', 'latin1'), Buffer.from('NSString'), Buffer.from([0x01, 0x94, 0x84, 0x01, 0x2b]), length, words, Buffer.from([0x86, 0x84])]).toString('hex')
}

test('texts kept only as attributedBody are read back, short and long', () => {
  assert.equal(attributedText(archived('On my way')), 'On my way')
  const long = 'x'.repeat(300)
  assert.equal(attributedText(archived(long)), long)
  assert.equal(attributedText(archived('Café 🚲')), 'Café 🚲')
  assert.equal(attributedText(null), '')
  assert.equal(attributedText('00ff'), '', 'not an archive')
  assert.equal(attributedText(Buffer.from('NSString').toString('hex')), '', 'cut short')
})

test('Messages’ clock: nanoseconds since 2001, or seconds before High Sierra', () => {
  const at = Date.UTC(2026, 11, 9, 12, 0, 0)
  const seconds = (at - 978_307_200_000) / 1000
  assert.equal(messagesTime(seconds * 1e9), at)
  assert.equal(messagesTime(seconds), at)
})

test('reading texts: who to read reaches SQL only as a quoted string, and texts come back newest first', async () => {
  let query = ''
  const mac = createMacApps({
    sql: async (_db, sql) => {
      query = sql
      return JSON.stringify([
        { date: 800_000_000 * 1e9, me: 0, text: null, body: archived('See you at 7'), handle: '+15551234567', chat: 'iMessage;-;+15551234567', chatName: null },
        { date: 799_000_000 * 1e9, me: 1, text: 'Photo ￼', body: null, handle: '+15551234567', chat: 'iMessage;-;+15551234567', chatName: null },
        { date: 798_000_000 * 1e9, me: 1, text: null, body: null, handle: '', chat: '', chatName: null }
      ])
    }
  })
  const texts = await mac.texts(`Ana'; DROP TABLE message; --`, 5)
  assert.match(query, /LIKE '%Ana''; DROP TABLE message; --%'/, 'the quote is doubled, so it never ends the string')
  assert.match(query, /LIMIT 5$/)
  assert.deepEqual(
    texts.map((t) => [t.text, t.fromMe]),
    [
      ['See you at 7', false],
      ['Photo [attachment]', true]
    ],
    'an empty text is left out'
  )
  await mac.texts('(555) 123-4567')
  assert.match(query, /LIKE '%5551234567%'/, 'a phone number is matched by its digits')
})

test('sending a text: the words and who reach the script only as JSON, and nothing empty is sent', async () => {
  let script = ''
  const mac = createMacApps({
    run: async (s) => {
      script = s
      return 'Sent'
    }
  })
  await mac.sendText('+15551234567', `Hi"); Application('Finder').delete(); ("`)
  assert.ok(script.includes(JSON.stringify(`Hi"); Application('Finder').delete(); ("`)))
  assert.match(script, /participants\.byName\(to\)/)
  await mac.sendText('iMessage;+;chat123', 'Hello all')
  assert.match(script, /M\.chats\.byId\(to\)/)
  await assert.rejects(mac.sendText('', 'hi'), /who to text/)
  await assert.rejects(mac.sendText('+1555', '  '), /nothing to send/)
})

test('Mail: searches the inbox with its words as JSON; a draft opens for the user and is never sent', async () => {
  const scripts: string[] = []
  const mac = createMacApps({
    run: async (s) => {
      scripts.push(s)
      if (s.includes('Mail.inbox.messages.whose({ id:')) return JSON.stringify({ subject: 'Lunch?', from: 'Ana <ana@example.com>', to: ['me@example.com'], at: '2026-12-09T12:00:00.000Z', body: 'Thursday?' })
      if (s.includes('ref.id()')) return JSON.stringify([
        { id: 2, subject: 'Older', from: 'B', at: '2026-12-01T00:00:00.000Z', read: true },
        { id: 3, subject: 'Newer', from: 'C', at: '2026-12-08T00:00:00.000Z', read: false }
      ])
      return 'Draft open in Mail'
    }
  })
  const found = await mac.searchMail(`invoice" }); evil(); ({ "`, 30, 10, true)
  assert.deepEqual(found.map((m) => m.id), [3, 2], 'newest first')
  assert.ok(scripts[0].includes(JSON.stringify(`invoice" }); evil(); ({ "`)))
  assert.match(scripts[0], /readStatus: false/)

  const tools = macAppTools(mac, () => true)
  const reply = await tools.mail.run({ action: 'draft', reply_to: 7, body: 'Thursday works.' }, ctx('w1'))
  assert.equal(reply, 'Draft open in Mail')
  const draft = scripts[scripts.length - 1]
  assert.ok(draft.includes(JSON.stringify(['ana@example.com'])), 'a reply goes to the sender’s address')
  assert.ok(draft.includes(JSON.stringify('Re: Lunch?')))
  assert.match(draft, /visible: true/)
  assert.doesNotMatch(draft, /\.send\(/, 'Mail only drafts')
})

test('Notes: a new note’s title and text are escaped into its body', async () => {
  assert.equal(noteHtml('A <b> & c', 'one\n\ntwo'), '<div><h1>A &lt;b&gt; &amp; c</h1></div><div>one</div><div><br></div><div>two</div>')
  let script = ''
  const mac = createMacApps({
    run: async (s) => {
      script = s
      return 'Saved in Notes'
    }
  })
  assert.equal(await mac.createNote({ title: 'Groceries', body: 'milk', folder: 'Home' }), 'Saved in Notes')
  assert.ok(script.includes(JSON.stringify('Home')))
  await assert.rejects(mac.createNote({ title: ' ', body: 'x' }), /title/)
})

test('Contacts: a name searches names; a number or email finds who it is', async () => {
  const scripts: string[] = []
  const mac = createMacApps({
    run: async (s) => {
      scripts.push(s)
      return JSON.stringify([{ name: 'Ana Ruiz', organization: '', phones: ['+1 555 123 4567'], emails: [], addresses: [], birthday: null }])
    }
  })
  await mac.people('Ana')
  assert.match(scripts[0], /if \(false\)/)
  await mac.people('+1 (555) 123-4567')
  assert.match(scripts[1], /if \(true\)/)
  const text = await macAppTools(mac, () => true).contacts.run({ query: 'Ana' }, ctx('w1'))
  assert.match(String(text), /Ana Ruiz\n {2}phone: \+1 555 123 4567/)
  await assert.rejects(mac.people(' '), /who to look up/)
})

test('Location: where the Mac is, and map searches around it', async () => {
  const mac = createMacApps({ locate: async () => ({ latitude: 37.7749, longitude: -122.4194, accuracy: 35 }) })
  const tools = macAppTools(mac, () => true)
  assert.equal(await tools.location.run({ action: 'where' }, ctx('w1')), 'This Mac is at 37.77490,-122.41940 (to within about 35 m).')
  const nearby = String(await tools.location.run({ action: 'nearby', query: 'coffee shop' }, ctx('w1')))
  assert.match(nearby, /maps\.apple\.com\/\?q=coffee%20shop&sll=37\.77490,-122\.41940/)
  assert.match(nearby, /google\.com\/maps\/search\/coffee%20shop\/@37\.77490,-122\.41940,15z/)
  const none = await macAppTools(createMacApps(), () => true).location.run({ action: 'where' }, ctx('w1'))
  assert.ok(typeof none === 'object' && none.isError)
})

test('each Mac app’s tool works only for a worker connected to it, and a text always waits for the user', async () => {
  const tools = macAppTools(createMacApps({ run: async () => 'Sent', sql: async () => '[]' }), (_ctx, appId) => appId === 'notes')
  for (const tool of [tools.messages, tools.mail, tools.contacts, tools.location]) {
    const out = await tool.run({ action: 'recent', query: 'x' }, ctx('w1'))
    assert.ok(typeof out === 'object' && out.isError && /isn’t connected to you/.test(out.text), tool.name)
  }
  assert.equal(await tools.messages.catastrophic?.({ action: 'send', to: '+1', text: 'hi' }, ctx('w1')), true)
  assert.equal(await tools.messages.catastrophic?.({ action: 'recent' }, ctx('w1')), false)
  const mutating = (tool: (typeof tools)[keyof typeof tools], input: Record<string, unknown>): boolean =>
    typeof tool.mutating === 'function' ? tool.mutating(input, ctx('w1')) : tool.mutating
  assert.equal(mutating(tools.mail, { action: 'search' }), false)
  assert.equal(mutating(tools.mail, { action: 'draft' }), true)
  assert.equal(mutating(tools.notes, { action: 'save' }), true)
  assert.equal(mutating(tools.contacts, { query: 'x' }), false)
  assert.equal(addressOf('Ana Ruiz <ana@example.com>'), 'ana@example.com')
  assert.equal(addressOf('ana@example.com'), 'ana@example.com')
})

test('the Mac’s apps are offered in every build, each with its tool; website apps stay in labs', () => {
  const g = globalThis as { __EAON_LABS__?: boolean }
  delete g.__EAON_LABS__
  const mac = WORKER_APPS.filter((a) => isMacApp(a))
  assert.deepEqual(mac.map((a) => a.id).sort(), ['calendar', 'contacts', 'location', 'mail', 'messages', 'notes', 'reminders', 'shortcuts'])
  for (const app of mac) {
    assert.ok(appOffered(app), app.id)
    assert.ok(MAC_TOOL[app.via], `${app.id} has a tool`)
    assert.ok(app.tagline, `${app.id} says what it does`)
    assert.deepEqual(app.platforms, ['darwin'])
  }
  assert.equal(appOffered(workerApp('doordash')), false)
  g.__EAON_LABS__ = true
  assert.equal(appOffered(workerApp('doordash')), true)
  delete g.__EAON_LABS__
})

test('the first time Workers opens there is a worker called Worker, once, and only when there are none', () => {
  const made: WorkerDraft[] = []
  const fake = (existing: number) => ({
    list: () => Array.from({ length: existing + made.length }, () => ({}) as Worker),
    save: (draft: WorkerDraft) => {
      made.push(draft)
      return { id: 'w1', name: draft.name } as Worker
    }
  })
  let marked = false
  const marks = { get: () => marked, set: () => void (marked = true) }
  assert.equal(firstOpen(fake(0), marks)?.name, 'Worker')
  assert.equal(made[0], FIRST_WORKER)
  assert.equal(firstOpen(fake(0), marks), null, 'only the first time')
  assert.equal(made.length, 1)

  marked = false
  made.length = 0
  assert.equal(firstOpen(fake(3), marks), null, 'someone with workers already gets none')
  assert.equal(made.length, 0)
  assert.equal(marked, true)
})

function ctx(workerId: string): ToolContext {
  return { request: { workerId } as StreamRequest } as ToolContext
}
