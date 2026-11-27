/**
 * The first things someone new does, where they used to get stuck: typing a
 * task on Code's start page before opening a project (Send did nothing, with
 * only a tooltip to say why), and opening Plugins (it led with trading).
 */
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { scenario, sendMessage, useFakeModel, waitForReply } from './fixtures.mjs'

scenario('Code: a task sent before a project is open asks for the folder, then goes to it', { timeout: 90_000 }, async (s) => {
  const fake = await s.fake()
  const app = await s.launch()
  const page = app.page
  await useFakeModel(page, fake)
  const project = join(s.homeDir, 'todo-app')
  mkdirSync(project, { recursive: true })
  // The system's folder picker, answered with the project; how many times it was asked.
  await app.main((folder) => {
    const { dialog } = require('electron')
    globalThis.__picks = 0
    dialog.showOpenDialog = async () => {
      globalThis.__picks++
      return { canceled: false, filePaths: [folder] }
    }
  }, project)

  await page.click('.mode-switch__option[data-tab="ide"]')
  await page.find('.home__title', { text: 'Open a project to start coding' })
  await page.find('.main .composer-pill--project', { text: 'Open a project' })
  await sendMessage(page, 'Make a todo app')

  // Asked once for the folder, then sent there: the reply comes, in a chat of that project.
  await waitForReply(page, { text: 'Hello from the fake model.' })
  assert.equal(await app.main(() => globalThis.__picks), 1)
  assert.ok(fake.chats.some((chat) => JSON.stringify(chat.messages).includes('Make a todo app')), 'the task reached the model')
  await page.find('.sidebar', { text: 'todo-app' })
  await s.shot(page, 'sent-into-project')
})

scenario('Code: Send with nothing typed asks for nothing', { timeout: 60_000 }, async (s) => {
  const app = await s.launch()
  const page = app.page
  await page.click('.mode-switch__option[data-tab="ide"]')
  await page.find('.home__title', { text: 'Open a project to start coding' })
  assert.equal(await page.eval(() => document.querySelector('.main button[aria-label="Send"]')?.disabled), true)
})

scenario('Plugins: the everyday ones first, brokers after them', { timeout: 60_000 }, async (s) => {
  const app = await s.launch()
  const page = app.page
  await page.click('.sidebar .nav-item', { text: 'Plugins' })
  await page.find('.settings__section-label', { text: 'Available' })
  const labels = await page.eval(() => [...document.querySelectorAll('.main .settings__section-label')].map((l) => l.textContent))
  assert.ok(labels.indexOf('Available') < labels.indexOf('Brokers: let a worker trade for you'), labels.join(' / '))
  await s.shot(page, 'plugins')
})
