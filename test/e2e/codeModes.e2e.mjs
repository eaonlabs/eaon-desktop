/**
 * Code's two modes: Chat, an agent coding in a project in a chat, and
 * Terminals, what was the ADE. The top bar has one Code tab for both; the
 * switch at the start of Code's top bar goes between them on the same
 * project, the sidebar of each points at the other, and Code comes back in
 * the mode it was left in. An install that kept the ADE as a tab has Code in
 * its place.
 */
import assert from 'node:assert/strict'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { scenario } from './fixtures.mjs'

/** @param {string} id @param {string | null} projectId @param {string} title @param {number} at */
const chat = (id, projectId, title, at) => ({
  id,
  workspaceId: 'work',
  projectId,
  title,
  messages: [{ id: `${id}-1`, role: 'user', parts: [{ type: 'text', text: title }], createdAt: at }],
  createdAt: at,
  updatedAt: at,
  archived: false,
  pinned: false,
  unread: false,
  modelId: null,
  effort: 'medium'
})

/** The top bar's tabs, the one in front marked. @param {import('./harness.mjs').Page} page */
const bar = (page) =>
  page.eval(() => [...document.querySelectorAll('.mode-switch__option')].map((tab) => `${tab.textContent?.trim()}${tab.hasAttribute('data-active') ? ' *' : ''}`))
/** Code's mode switch: the mode in front, or null when it isn't shown. @param {import('./harness.mjs').Page} page */
const mode = (page) => page.eval(() => document.querySelector('.code-modes__option[data-active]')?.textContent?.trim() ?? null)

scenario('Code: Chat and Terminals on the same project, one tab in the top bar', { timeout: 120_000 }, async (s) => {
  // Started clean here rather than by the launch, which would clear the lists written below.
  rmSync(s.profileDir, { recursive: true, force: true })
  rmSync(s.homeDir, { recursive: true, force: true })
  const folder = join(s.homeDir, 'shop-app')
  mkdirSync(folder, { recursive: true })
  const now = Date.now()
  const store = join(s.profileDir, 'store')
  mkdirSync(store, { recursive: true })
  writeFileSync(join(store, 'projects.json'), JSON.stringify([{ id: 'p-shop', workspaceId: 'work', name: 'shop-app', instructions: '', createdAt: now - 60_000, folder }]))
  writeFileSync(join(store, 'chats.json'), JSON.stringify([chat('c-code', 'p-shop', 'Fix the checkout', now - 20_000)]))
  const app = await s.launch({ fresh: false, seed: { 'settings.json': { activeWorkspaceId: 'work', chatSide: 'chat' } } })
  const page = app.page
  await page.find('.mode-switch__option[data-tab="chat"][data-active]')
  assert.deepEqual(await bar(page), ['Chat *', 'Workers', 'Code'], 'three tabs: the ADE is in Code')
  assert.equal(await mode(page), null, 'no mode switch outside Code')

  // Code opens in Chat, on the project.
  await page.click('.mode-switch__option', { text: 'Code' })
  await page.waitFor(() => document.querySelector('.code-modes__option[data-active]')?.textContent?.trim() === 'Chat', { message: 'Code in Chat' })
  await page.find('.sidebar', { text: 'shop-app' })

  // To Terminals: the same project, Code still the tab in front.
  await page.click('.code-modes__option', { text: 'Terminals' })
  await page.find('.code-header .code-folder', { text: 'shop-app' })
  assert.equal(await mode(page), 'Terminals')
  assert.deepEqual(await bar(page), ['Chat', 'Workers', 'Code *'])
  // The project's chats, a click away in its sidebar.
  await page.find('.ade-chats', { text: '1 chat' })
  await s.shot(page, 'terminals')

  // Away and back: Code comes back in Terminals.
  await page.click('.mode-switch__option', { text: 'Workers' })
  await page.find('.mode-switch__option[data-tab="workers"][data-active]')
  await page.click('.mode-switch__option', { text: 'Code' })
  await page.waitFor(() => document.querySelector('.code-modes__option[data-active]')?.textContent?.trim() === 'Terminals', { message: 'Code back in Terminals' })

  // From the sidebar to Chat, on the project; there, the project's Terminals a click away.
  await page.click('.ade-chats')
  await page.waitFor(() => document.querySelector('.code-modes__option[data-active]')?.textContent?.trim() === 'Chat', { message: 'Code in Chat again' })
  await page.find('.sidebar .nav-item', { text: /^Terminals/ })
  await s.shot(page, 'chat')
  await page.click('.sidebar .nav-item', { text: /^Terminals/ })
  await page.waitFor(() => document.querySelector('.code-modes__option[data-active]')?.textContent?.trim() === 'Terminals', { message: 'and Terminals from its sidebar' })
  await page.find('.code-header .code-folder', { text: 'shop-app' })
})

scenario('an install that kept the ADE as a tab has Code in its place', { timeout: 60_000 }, async (s) => {
  const app = await s.launch({ seed: { 'settings.json': { general: { tabs: ['chat', 'ade'] } } } })
  const page = app.page
  await page.find('.mode-switch__option[data-tab="ide"]')
  assert.deepEqual(await bar(page), ['Chat *', 'Code'])
  assert.deepEqual((await page.eval(() => window.api.settings.get())).general.tabs, ['chat', 'ide'], 'saved as Code')
})
