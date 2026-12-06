/**
 * The first things someone new does: a first task, in a project folder or
 * not, and opening Plugins (it used to lead with trading).
 */
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { scenario, sendMessage, useFakeModel, waitForReply } from './fixtures.mjs'

scenario('Chat: a task sent with no project is a chat under Chats; one sent in a project codes there', { timeout: 90_000 }, async (s) => {
  const fake = await s.fake()
  const app = await s.launch()
  const page = app.page
  await useFakeModel(page, fake)
  const project = join(s.homeDir, 'todo-app')
  mkdirSync(project, { recursive: true })
  // The system's folder picker, answered with the project.
  await app.main((folder) => {
    const { dialog } = require('electron')
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
  }, project)

  // No folder picked: an ordinary chat, under Chats.
  await page.find('.main .composer-pill--project', { text: 'Work in a project' })
  await sendMessage(page, 'What is a closure?')
  await waitForReply(page, { text: 'Hello from the fake model.' })
  await page.find('#sidebar-chats', { text: 'What is a closure?' })

  // A folder picked first: the chat is the project's, under Projects.
  await page.click('.sidebar .nav-item', { text: 'New chat' })
  await page.click('.main .composer-pill--project', { text: 'Work in a project' })
  await page.find('.main .composer-pill--project', { text: 'todo-app' })
  await sendMessage(page, 'Make a todo app')
  await waitForReply(page, { text: 'Hello from the fake model.' })
  assert.ok(fake.chats.some((chat) => JSON.stringify(chat.messages).includes('Make a todo app')), 'the task reached the model')
  await page.find('.sidebar .nav-item--project', { text: 'todo-app' })
  assert.equal(await page.eval(() => document.querySelector('#sidebar-chats')?.textContent?.includes('Make a todo app') ?? false), false, 'not under Chats')
  await s.shot(page, 'sent-into-project')
})

scenario('Plugins: the everyday ones first, brokers after them', { timeout: 60_000 }, async (s) => {
  const app = await s.launch()
  const page = app.page
  await page.click('.sidebar .nav-item', { text: 'Plugins' })
  await page.find('.apps-section__title', { text: 'Apps' })
  const labels = await page.eval(() => [...document.querySelectorAll('.main .apps-section__title')].map((l) => l.textContent))
  assert.ok(labels.includes('Brokers: let a worker trade for you'), labels.join(' / '))
  assert.ok(labels.indexOf('Apps') < labels.indexOf('Brokers: let a worker trade for you'), labels.join(' / '))
  await s.shot(page, 'plugins')
})
