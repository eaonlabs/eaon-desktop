/**
 * A worker that needs a plugin it has no tools for asks for it with a card it
 * lays out itself (show_ui with app and a connect action), the way a GitHub
 * card under a message asks for a repository: the plugin's logo from Eaon's
 * own set, what the worker needs it for, and one button Eaon words itself.
 * Giving it, here letting the worker use a plugin that is already connected,
 * takes one click, and the worker is told so it picks the job back up.
 *
 * No plugin is signed in to: Exa's row points at the fake server, so nothing
 * leaves this machine. A sign-in itself is the catalog's own (pluginCatalog
 * e2e); this covers the card and what its button does.
 */
import assert from 'node:assert/strict'
import { reply } from './fakeProvider.mjs'
import { scenario, sendMessage, useFakeModel, waitForReply, workers } from './fixtures.mjs'

const githubAsk = {
  app: 'GitHub',
  title: 'GitHub',
  subtitle: 'Nova can’t reach eaonlabs/eaon-desktop yet',
  actions: [{ label: 'Add repositories', connect: 'github' }]
}
const exaAsk = {
  app: 'exa',
  title: 'Exa',
  subtitle: 'Web search, to find the launch reviews',
  actions: [{ connect: 'exa' }]
}

scenario('a worker asks for a plugin with a card it designs; one click gives it, and the worker hears so', { timeout: 180_000 }, async (s) => {
  const fake = await s.fake()
  const app = await s.launch()
  const page = app.page
  await useFakeModel(page, fake)
  fake.route((req) => {
    if (/I connected Exa/.test(req.lastUser)) return reply.text('Thanks. Searching with Exa now.')
    if (req.toolResultsSinceUser > 0) return reply.text('I put a card above where you can give it to me. I’ll carry on once you have.')
    if (/README/.test(req.lastUser)) return reply.tool('show_ui', githubAsk)
    if (/reviews/.test(req.lastUser)) return reply.tool('show_ui', exaAsk)
    return reply.text('Hello.')
  })

  // Chat first: the same card, and Connect would sign in to the plugin itself.
  await sendMessage(page, 'Open a PR that rewrites the README')
  await waitForReply(page, { text: /I put a card above/, streaming: false, timeout: 30_000 })
  await page.find('.wui[data-inline] .wui__logo')
  await page.find('.wui[data-inline] .wbtn[data-primary]', { text: 'Connect GitHub' })
  assert.equal(await page.eval(() => document.querySelector('.wui[data-inline] .wcard__title')?.textContent), 'GitHub')
  assert.ok(!(await page.eval(() => document.body.textContent?.includes('Add repositories'))), 'the button is Eaon’s words, not the agent’s')
  await s.shot(page, 'chat-github-ask')

  // A worker that only uses the plugins it was given, and Exa connected but not one of them.
  await page.click('.mode-switch__option', { text: 'Workers' })
  await page.click('[aria-label="New worker"]')
  await page.fill('.worker-create__input[placeholder="Name your worker"]', 'Nova')
  await page.click('.wc-btn--go', { text: 'Create' })
  await page.waitFor(() => document.querySelector('.worker-pill__name')?.textContent?.trim() === 'Nova', { message: 'Nova’s page' })
  await page.eval(async (url) => {
    const nova = (await window.api.workers.list()).find((w) => w.name === 'Nova')
    await window.api.workers.save({ id: nova.id, name: nova.name, color: nova.color, personality: nova.personality, purpose: nova.purpose, plugins: [] })
    const rows = await window.api.mcp.get()
    await window.api.mcp.save([
      ...rows,
      { id: 'plugin-exa', name: 'Exa', transport: 'http', command: '', args: [], env: {}, url: `${url}/mcp`, enabled: true, official: false, pluginId: 'exa' }
    ])
  }, fake.url)
  await page.reload()
  await page.click('.mode-switch__option', { text: 'Workers' })
  await page.click('.nav-item--worker', { text: 'Nova' })
  await page.waitFor(() => document.querySelector('.worker-pill__name')?.textContent?.trim() === 'Nova', { message: 'back on Nova’s page' })

  await page.click('.composer__input')
  await page.type('Find the reviews of our launch')
  await page.click('.send[aria-label="Send"]')
  await waitForReply(page, { text: /I put a card above/, streaming: false, timeout: 30_000 })
  await page.find('.wui[data-inline] .wbtn[data-primary]', { text: 'Let Nova use Exa' })
  await s.shot(page, 'worker-exa-ask')

  await page.click('.wui[data-inline] .wbtn[data-primary]', { text: 'Let Nova use Exa' })
  await page.find('.wui[data-inline] .wbtn--granted', { text: 'Exa connected' })
  assert.deepEqual((await workers(page)).find((w) => w.name === 'Nova')?.plugins, ['plugin-exa'], 'Exa is Nova’s now')
  // Its tools never come up (the row points at the fake server), so the worker is told after a wait.
  await page.waitFor(() => document.body.textContent?.includes('Thanks. Searching with Exa now.'), { timeout: 45_000, message: 'Nova told, and carrying on' })
  assert.ok(fake.chats.some((r) => r.worker === 'Nova' && /I connected Exa\. You can use it now\./.test(r.lastUser)), 'the worker got word')
  await s.shot(page, 'worker-exa-given')

  // Light theme, the same card.
  await page.eval(async () => {
    const { appearance } = await window.api.settings.get()
    await window.api.settings.patch({ appearance: { ...appearance, mode: 'light' } })
  })
  await page.reload()
  await page.click('.mode-switch__option', { text: 'Workers' })
  await page.click('.nav-item--worker', { text: 'Nova' })
  await page.waitFor(() => document.documentElement.dataset.theme === 'light', { message: 'light theme' })
  await page.find('.wui[data-inline] .wbtn--granted', { text: 'Exa connected' })
  // The page's arrival (a blur that clears as it lands) over first.
  await page.waitFor(() => !document.activeViewTransition, { message: 'the page landed' })
  await new Promise((r) => setTimeout(r, 1200))
  await s.shot(page, 'worker-exa-given-light')
})
