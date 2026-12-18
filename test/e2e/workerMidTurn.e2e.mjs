/**
 * Writing to a worker while it works, as in the Grok app: the message is sent
 * at once and read by the turn already running, at its next step, rather than
 * queued until the reply is done. The thread shows it where it was read, with
 * the rest of the reply after it.
 */
import assert from 'node:assert/strict'
import { reply } from './fakeProvider.mjs'
import { scenario, useFakeModel } from './fixtures.mjs'

scenario('a message sent while a worker works is read at its next step, in place', { timeout: 120_000 }, async (s) => {
  const fake = await s.fake()
  const app = await s.launch()
  const page = app.page
  await useFakeModel(page, fake)
  // Its first reply is held open while the test writes again; once it has read that, it answers it.
  fake.route((req) => {
    if (!req.worker) return reply.text('A side request answered.')
    if (/make it blue/.test(JSON.stringify(req.messages.at(-1) ?? ''))) return reply.text('Switching to blue now.')
    return reply.hold('Painting the fence red. ', 'first')
  })
  await page.eval(() =>
    window.api.workers.save({ name: 'Nova', color: '#3E86C6', personality: '', purpose: 'Odd jobs around the house', model: null, access: 'autonomous', trading: null })
  )
  await page.click('.mode-switch__option', { text: 'Workers' })
  await page.click('.nav-item--worker', { text: 'Nova' })
  await page.waitFor(() => document.querySelector('.worker-pill__name')?.textContent?.trim() === 'Nova', { message: 'Nova’s page' })

  await page.click('.composer__input')
  await page.type('Paint the fence red')
  await page.click('.send[aria-label="Send"]')
  const first = await fake.nextHeld((h) => h.label === 'first')

  // Written while it works: sent now, not queued behind the reply.
  await page.click('.composer__input')
  await page.type('Actually, make it blue')
  const hint = await page.eval(() => document.querySelector('.composer--worker .send[aria-label="Send"]')?.getAttribute('title') ?? '')
  assert.match(hint, /reads it at its next step, without stopping/)
  await page.click('.send[aria-label="Send"]')
  await page.waitFor(() => /Sent — Nova reads this at its next step/.test(document.querySelector('.msg__queued')?.textContent ?? ''), {
    message: 'the message marked as sent, to be read at the next step'
  })
  await s.shot(page, 'sent-while-working')

  // Its step ends; the same turn reads the message and goes on from it.
  first.finish('Started on the first coat.')
  await page.waitFor(() => /Switching to blue now/.test(document.querySelector('.thread__inner--worker')?.textContent ?? ''), {
    timeout: 30_000,
    message: 'the reply going on from the message'
  })
  await page.waitFor(async () => (await window.api.workers.list()).find((w) => w.name === 'Nova')?.status !== 'working', { message: 'Nova to finish' })

  const thread = await page.eval(() => document.querySelector('.thread__inner--worker')?.textContent ?? '')
  const at = (text) => thread.indexOf(text)
  for (const text of ['Paint the fence red', 'Painting the fence red', 'Actually, make it blue', 'Switching to blue now']) assert.ok(at(text) >= 0, `“${text}” is in the thread`)
  assert.ok(
    at('Paint the fence red') < at('Painting the fence red') && at('Painting the fence red') < at('Actually, make it blue') && at('Actually, make it blue') < at('Switching to blue now'),
    'in the order it happened: the message where it was read, the rest of the reply after it'
  )
  assert.equal(await page.eval(() => document.querySelectorAll('.msg-row--queued').length), 0, 'nothing left waiting')

  const calls = fake.chats.filter((r) => r.worker === 'Nova')
  assert.equal(calls.length, 2, 'one turn: its first step, then the step that read the message')
  assert.match(JSON.stringify(calls[1].messages.at(-1)), /sent this while you were working[\s\S]*Actually, make it blue/)
  await s.shot(page, 'read-in-place')
})
