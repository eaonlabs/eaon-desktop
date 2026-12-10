/**
 * Each chat keeps its own model. Picking a model in one chat of a project
 * used to change the one app-wide choice, so every other chat in the
 * project switched with it, chats from before included.
 */
import assert from 'node:assert/strict'
import { mkdirSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { reply } from './fakeProvider.mjs'
import { FAKE_MODEL, scenario, sendMessage, useFakeModel, waitForReply } from './fixtures.mjs'

const OTHER = 'fake-other'

/** The model chip's label. */
const chip = (page) => page.eval(() => document.querySelector('.chip--model .chip__model')?.textContent ?? '')

/** The project row's New chat button, which shows only while the pointer is on the row. */
const newSession = (page) =>
  page.eval(() => {
    const button = document.querySelector('.sidebar [aria-label="New chat in shop"]')
    if (!button) throw new Error('no New chat button on the project')
    button.click()
  })

/** Waits for the chip to name `label`. */
const chipShows = (page, label, message) =>
  page.waitFor((want) => document.querySelector('.chip--model .chip__model')?.textContent === want, { args: [label], message })

/** Picks the model `label` names in the open chat's model menu, by searching for it. */
async function pick(page, label) {
  // Clicked while the button is still being swapped in, the menu didn't open: click until it is there.
  for (let attempt = 0; ; attempt++) {
    await page.click('.chip--model')
    const opened = await page
      .waitFor(() => Boolean(document.querySelector('.mp')), { message: 'the model picker to open', timeout: 3000 })
      .then(() => true, () => false)
    if (opened) break
    if (attempt === 2) assert.fail('the model picker never opened')
  }
  await page.click('.mp__search input')
  await page.type(label)
  // The list redraws as the search narrows it, and a click that lands mid-redraw picks nothing: click again until the chip says it.
  for (let attempt = 0; ; attempt++) {
    const open = await page.eval(() => Boolean(document.querySelector('.mp')))
    if (open) await page.click('.mp__list .mp__row:not(.mp__row--follow)', { text: label })
    const picked = await chipShows(page, label, `the chip to show ${label} once picked`).then(() => true, () => false)
    if (picked) return
    if (attempt === 2) assert.fail(`picking ${label} never reached the chip`)
  }
}

scenario('each chat in a project keeps its own model', { timeout: 150_000 }, async (s) => {
  const fake = await s.fake()
  fake.setModels([FAKE_MODEL, OTHER])
  fake.route((req) => reply.text(`Answered by ${req.model}.`))
  const app = await s.launch()
  const page = app.page
  await useFakeModel(page, fake)
  const label = await chip(page)
  // Names as the menu and the chip show them ("fake other").
  const otherLabel = await page.eval(
    async (id) => (await window.api.providers.list()).find((p) => p.id === 'lm-studio')?.models.find((m) => m.id === id)?.label ?? id,
    OTHER
  )

  // A project, and a chat in it from before chats had a model of their own.
  const folder = join(realpathSync(s.homeDir), 'projects', 'shop')
  mkdirSync(folder, { recursive: true })
  await page.eval(async (folder) => {
    const workspaceId = (await window.api.workspaces.get()).find((w) => w.kind === 'chat')?.id
    await window.api.projects.save([...(await window.api.projects.get()), { id: 'proj-shop', workspaceId, name: 'shop', instructions: '', createdAt: 1, folder }])
    const now = Date.now()
    await window.api.chats.apply(
      [
        {
          id: 'chat-older',
          workspaceId,
          projectId: 'proj-shop',
          title: 'Older chat',
          messages: [
            { id: 'm1', role: 'user', parts: [{ type: 'text', text: 'Older chat' }], createdAt: now - 2000 },
            { id: 'm2', role: 'assistant', parts: [{ type: 'text', text: 'From before.' }], createdAt: now - 1000, model: 'fake-model' }
          ],
          createdAt: now - 2000,
          updatedAt: now - 1000,
          archived: false,
          pinned: false,
          unread: false,
          modelId: 'fake-model',
          effort: 'medium'
        }
      ],
      []
    )
  }, folder)
  await page.reload()

  // A new session in the project, on the default model.
  await newSession(page)
  await sendMessage(page, 'First session')
  await waitForReply(page, { text: `Answered by ${FAKE_MODEL}.`, streaming: false })

  // Switched to the other model in this session: it runs there.
  await pick(page, otherLabel)
  await sendMessage(page, 'Again, please')
  await waitForReply(page, { text: `Answered by ${OTHER}.`, streaming: false })
  assert.equal(fake.chats.at(-1)?.model, OTHER)
  await s.shot(page, 'session-on-other-model')

  // The older chat in the same project kept its model, and sends with it.
  await page.click('.nav-item, .chat-thread', { text: 'Older chat' })
  await chipShows(page, label, 'the older chat to keep its model')
  await sendMessage(page, 'Still here?')
  await waitForReply(page, { text: `Answered by ${FAKE_MODEL}.`, streaming: false })
  assert.equal(fake.chats.at(-1)?.model, FAKE_MODEL)
  await s.shot(page, 'older-chat-kept-its-model')

  // Back in the session: still on the model picked there.
  await page.click('.nav-item, .chat-thread', { text: 'First session' })
  await chipShows(page, otherLabel, 'the session to keep the model picked in it')

  // A new session starts on the model picked last.
  await newSession(page)
  await chipShows(page, otherLabel, 'a new session to start on the model picked last')

  // Saved with each chat, so a relaunch keeps them.
  await page.waitFor(
    async () => {
      const chats = await window.api.chats.get()
      const of = (title) => chats.find((c) => c.title === title)?.modelPick?.modelId
      return of('Older chat') === 'fake-model' && of('First session') === 'fake-other'
    },
    { message: 'each chat to be saved with its own model' }
  )
})
