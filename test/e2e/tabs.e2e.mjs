/**
 * One Chat tab for every chat: the ones in a project folder under Projects,
 * and the ones in none under Chats, below them. Code, once a tab of its own
 * for the project chats, is part of Chat; a saved Code tab reads as Chat.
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

/** The sidebar's headings and whether each chat is listed. @param {import('./harness.mjs').Page} page */
const sidebar = (page) =>
  page.eval(() => {
    const side = document.querySelector('.sidebar')
    const text = side?.textContent ?? ''
    return {
      heads: [...(side?.querySelectorAll('.sidebar-head__label, .sidebar-head') ?? [])].map((h) => h.textContent?.trim().split('\n')[0]).filter(Boolean),
      plain: text.includes('A plain question'),
      project: text.includes('shop-app'),
      models: [...(side?.querySelectorAll('.nav-item') ?? [])].some((item) => item.textContent?.trim() === 'Models')
    }
  })

scenario('Chat lists projects over Chats; a saved Code tab is Chat', { timeout: 120_000 }, async (s) => {
  // Started clean here rather than by the launch, which would clear the lists written below.
  rmSync(s.profileDir, { recursive: true, force: true })
  rmSync(s.homeDir, { recursive: true, force: true })
  const folder = join(s.homeDir, 'shop-app')
  mkdirSync(folder, { recursive: true })
  const now = Date.now()
  // Lists, which the launch's seed (merged as objects) can't write.
  const store = join(s.profileDir, 'store')
  mkdirSync(store, { recursive: true })
  writeFileSync(join(store, 'projects.json'), JSON.stringify([{ id: 'p-shop', workspaceId: 'work', name: 'shop-app', instructions: '', createdAt: now - 60_000, folder }]))
  writeFileSync(join(store, 'chats.json'), JSON.stringify([chat('c-plain', null, 'A plain question', now - 30_000), chat('c-code', 'p-shop', 'Fix the checkout', now - 20_000)]))
  // Tabs picked when Code had its own, Code in front.
  const app = await s.launch({
    fresh: false,
    seed: { 'settings.json': { activeWorkspaceId: 'work', chatSide: 'ide', general: { tabs: ['chat', 'ide', 'workers'] } } }
  })
  const page = app.page
  await page.find('.mode-switch__option[data-tab="chat"][data-active]')
  assert.deepEqual(await page.eval(() => [...document.querySelectorAll('.mode-switch__option')].map((tab) => tab.getAttribute('data-tab'))), ['chat', 'workers'], 'Code is part of Chat')

  // Every chat in the one sidebar: Projects first, Chats under them.
  await page.waitFor(() => document.querySelector('.sidebar')?.textContent?.includes('A plain question'), { message: 'the plain chat listed' })
  const seen = await sidebar(page)
  assert.equal(seen.project, true, 'the project listed')
  assert.equal(seen.models, true, 'Chat keeps Models, the Library and Plugins')
  assert.ok(seen.heads.indexOf('Projects') >= 0 && seen.heads.indexOf('Projects') < seen.heads.indexOf('Chats'), `Projects over Chats: ${seen.heads.join(' / ')}`)
  await page.waitFor(() => document.querySelector('.sidebar')?.textContent?.includes('Fix the checkout'), { message: 'the project chat under its project' })

  // A project chat codes, a plain one doesn't: both open in the same tab.
  await page.click('.sidebar [role="button"]', { text: /Fix the checkout/ })
  await page.find('.main .panel-toggles')
  await page.waitFor(() => Boolean(document.querySelector('.main .panel-toggles [aria-label*="erminal"]')), { message: 'the coding switches in a project chat' })
  // The box's glide into the first chat opened takes the page's clicks while it runs.
  await page.waitFor(() => !document.activeViewTransition, { message: 'the glide over' })
  await page.click('#sidebar-chats [role="button"]', { text: /A plain question/ })
  await page.waitFor(() => document.querySelector('.sidebar [aria-current="page"]')?.textContent?.includes('A plain question'), { message: 'the plain chat open' })
  await page.waitFor(() => !document.querySelector('.main .panel-toggles [aria-label*="erminal"]'), { message: 'none in a plain chat' })
  await page.find('.mode-switch__option[data-tab="chat"][data-active]')
  await s.shot(page, 'one-chat')
})
