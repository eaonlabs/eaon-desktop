/**
 * The agent UI against the fake model: no Thinking pill while a reply has
 * nothing to show yet (only a status for screen readers), the top bar's Running pill and its Stop, the away card
 * after a reply finishes with the window in the background, the `?` shortcuts
 * sheet, and notices stacking instead of replacing each other.
 */
import assert from 'node:assert/strict'
import { reply } from './fakeProvider.mjs'
import { scenario, sendMessage, useFakeModel, waitForReply } from './fixtures.mjs'

scenario('a waiting reply shows no Thinking pill, and the Running pill; Stop from the list ends it', { timeout: 90_000 }, async (s) => {
  const fake = await s.fake()
  const app = await s.launch()
  const page = app.page
  await useFakeModel(page, fake)

  // Accepted and never answered: the reply has nothing to show.
  fake.route(() => reply.hang())
  await sendMessage(page, 'Plan the launch')
  // No Thinking pill: only the unseen status a screen reader hears.
  await page.find('.msg__waiting', { text: 'Thinking' })
  assert.equal(await page.eval(() => document.querySelector('.thinking-pill')), null)
  await page.find('.running-now', { text: '1 running' })
  await s.shot(page, 'thinking-and-running')

  await page.click('.running-now')
  await page.find('.running-list .run-row', { text: 'Plan the launch' })
  assert.equal(await page.eval(() => document.querySelector('.running-list .run-row__detail')?.textContent), 'Writing a reply')
  await s.shot(page, 'running-list')
  await page.click('.running-list [aria-label="Stop Plan the launch"]')
  await page.waitFor(() => !document.querySelector('.running-now') && !document.querySelector('.msg__waiting'), { message: 'the wait over once stopped' })
})

scenario('a reply that finishes while the window is in the background is on the away card', { timeout: 90_000 }, async (s) => {
  const fake = await s.fake()
  const app = await s.launch()
  const page = app.page
  await useFakeModel(page, fake)
  // Any time away counts here (the default is five minutes).
  await page.eval(() => sessionStorage.setItem('eaon.awayAfterMs', '0'))

  // Two chats left running: one finishes, one fails, both while the window is in the background.
  fake.route(() => reply.hold('Reading the repository. '))
  await sendMessage(page, 'Summarize the repo')
  const held = await fake.nextHeld()
  // The box's glide into the chat takes the page's clicks while it runs.
  await page.waitFor(() => !document.activeViewTransition, { message: 'the glide over' })
  await page.click('.sidebar .nav-item', { text: 'New chat' })
  await page.find('.home__title')
  // A 400 isn't retried: the reply fails at once.
  fake.route(() => reply.status(400, 'The request was too large for this model'))
  await page.eval(() => window.dispatchEvent(new Event('blur')))
  await sendMessage(page, 'Draft the changelog')
  await page.waitFor(() => !document.querySelector('[data-streaming], .msg__waiting'), { timeout: 30_000, message: 'the second reply to fail' })
  held.finish('Three packages, one app and a CLI.')
  await page.waitFor(() => !document.querySelector('.running-now'), { timeout: 20_000, message: 'both replies over' })
  await page.eval(() => window.dispatchEvent(new Event('focus')))

  await page.find('.away-card', { text: 'While you were away' })
  await page.find('.away-card .away-row[data-state="done"]', { text: 'Summarize the repo' })
  await page.find('.away-card .away-row[data-state="failed"]', { text: 'Draft the changelog' })
  assert.match(await page.eval(() => document.querySelector('.away-card .away-row[data-state="done"] .away-row__detail')?.textContent ?? ''), /Three packages/)
  assert.match(await page.eval(() => document.querySelector('.away-card__counts')?.textContent ?? ''), /1 failed.*1 done/)
  // When it happened: a curve with a dot for each, failed in its colour.
  assert.equal(await page.eval(() => document.querySelectorAll('.away-curve__dot').length), 2)
  await page.find('.away-curve__dot[data-state="failed"]')
  await page.find('.away-card .away-row[data-state="failed"] .btn', { text: 'Retry' })
  await s.shot(page, 'away-card')

  // Open takes the window to the chat; the row stays, quieter, until dismissed.
  await page.click('.away-card .away-row .btn', { text: 'Open' })
  await page.find('.away-card .away-row[data-handled]')
  await page.click('.away-card [aria-label="Dismiss"]')
  await page.waitFor(() => !document.querySelector('.away-card'), { message: 'the card dismissed' })

  // A quick look elsewhere with nothing new shows nothing.
  await page.eval(() => {
    window.dispatchEvent(new Event('blur'))
    window.dispatchEvent(new Event('focus'))
  })
  assert.equal(await page.eval(() => Boolean(document.querySelector('.away-card'))), false)
})

scenario('? opens the shortcuts sheet, which finds a shortcut; two notices stack', { timeout: 90_000 }, async (s) => {
  const fake = await s.fake()
  const app = await s.launch()
  const page = app.page
  await useFakeModel(page, fake)

  // `?` with no text field in use.
  await page.eval(() => {
    ;(document.activeElement instanceof HTMLElement ? document.activeElement : document.body).blur()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '?', shiftKey: true, bubbles: true }))
  })
  await page.find('.modal', { text: 'Keyboard shortcuts' })
  await page.find('.shortcut-sheet__row', { text: 'New chat' })
  assert.ok(await page.eval(() => document.querySelectorAll('.shortcut-sheet .kbd').length > 10), 'each shortcut with its keys')
  // Once the dialog has finished opening.
  await new Promise((resolve) => setTimeout(resolve, 600))
  await s.shot(page, 'shortcuts-sheet')
  await page.type('address bar')
  await page.waitFor(() => [...document.querySelectorAll('.shortcut-sheet__row')].length === 1, { message: 'one shortcut found' })
  await page.find('.shortcut-sheet__row', { text: 'Go to the browser’s address bar' })
  await page.press('Escape')
  await page.waitFor(() => !document.querySelector('.shortcut-sheet'), { message: 'the sheet closed' })

  // `?` typed into the message box is just a question mark.
  await page.click('.composer__input')
  await page.press('?')
  await page.waitFor(() => document.querySelector('.composer__input')?.value.endsWith('?'), { message: 'the ? typed into the box' })
  assert.equal(await page.eval(() => Boolean(document.querySelector('.shortcut-sheet'))), false)
  await page.eval(() => {
    const box = document.querySelector('.composer__input')
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
    set?.call(box, '')
    box?.dispatchEvent(new Event('input', { bubbles: true }))
  })

  // Two results, one after the other: both kept, the newest in front. ⌘S in
  // the empty box says nothing is saved; with words in it, it saves them.
  const save = process.platform === 'darwin' ? 'Meta+s' : 'Control+s'
  await page.click('.composer__input')
  await page.press(save)
  await page.find('.notice-stack .notice-toast[data-depth="0"]', { text: 'Nothing saved for later' })
  await page.type('Draft the release notes')
  await page.press(save)
  await page.find('.notice-stack .notice-toast[data-depth="0"]', { text: 'Prompt saved for later' })
  await page.find('.notice-stack .notice-toast[data-depth="1"]')
  await page.find('.notice-stack__more', { text: '+1' })
  await new Promise((resolve) => setTimeout(resolve, 500))
  await s.shot(page, 'notice-stack')
  await page.click('.notice-stack .notice-toast[data-depth="0"] [aria-label="Dismiss"]')
  await page.find('.notice-stack .notice-toast[data-depth="0"]', { text: 'Nothing saved for later' })
  assert.equal(await page.eval(() => document.querySelector('.notice-stack')?.getAttribute('data-count')), '1', 'the one behind came forward')
})

scenario('Tool activity, the week of automations and the workers Inbox show real data', { timeout: 120_000 }, async (s) => {
  const fake = await s.fake()
  const app = await s.launch()
  const page = app.page
  await useFakeModel(page, fake)
  const pause = () => new Promise((resolve) => setTimeout(resolve, 600))

  // A reply that reads a file before answering, with its tokens counted.
  fake.route((req) =>
    req.toolResultsSinceUser === 0
      ? reply.tool('list_files', { path: '.' }, 'Looking around first. ')
      : reply.text('There are two folders here.', { usage: { input: 1800, output: 240 } })
  )
  await sendMessage(page, 'What is in this folder?')
  await waitForReply(page, { text: 'two folders', streaming: false })

  // Settings → Usage: which tools the chats used, today included.
  await page.eval(() => window.api.settings.patch({}))
  await page.click('.sidebar .foot-bar__btn, .sidebar [aria-label="Settings"]')
  await page.click('.settings__nav .nav-item', { text: /^Usage$/ })
  await page.find('.tool-activity')
  await page.eval(() => document.querySelector('.tool-activity')?.scrollIntoView({ block: 'center' }))
  await pause()
  await s.shot(page, 'tool-activity')
  await page.click('.settings__back')

  // An automation every day at 9: the week board shows it on each day.
  await page.eval(() =>
    window.api.scheduler.save({ name: 'Morning digest', prompt: 'Summarize the news', schedule: { kind: 'daily', time: '09:00', days: [0, 1, 2, 3, 4, 5, 6] }, mode: 'chat', model: null, cwd: null, allowChanges: false, enabled: true })
  )
  await page.click('.mode-switch__option[data-tab="workers"], .sidebar [data-tab="workers"]')
  await page.click('.sidebar .wk-place', { text: 'Automations' })
  await page.click('.sr-view-switch [role="tab"], .sr-view-switch button', { text: 'Week' })
  await page.find('.sr-card', { text: 'Morning digest' })
  assert.ok(await page.eval(() => document.querySelectorAll('.sr-card').length >= 6), 'one run a day for the week ahead')
  await pause()
  await s.shot(page, 'scheduled-week')

  // Workers → Inbox: the board, empty of asks here.
  await page.click('.sidebar .wk-place', { text: 'Inbox' })
  await page.find('.inbox-crumbs')
  await pause()
  await s.shot(page, 'workers-inbox')
})

scenario('a reply’s code shows in the quiet code block: numbered lines, a plain command, and copy that turns into a check', { timeout: 90_000 }, async (s) => {
  const fake = await s.fake()
  const app = await s.launch()
  const page = app.page
  await useFakeModel(page, fake)

  const file = [
    "import { defineAgent } from '@acme/agents'",
    '',
    'export const reviewer = defineAgent({',
    "  name: 'Code reviewer',",
    "  tools: ['github', 'linear'],",
    '  // Ask before anything leaves the repo',
    '  approval: { required: true, timeout: 7200 },',
    '  maxSteps: 24',
    '})'
  ].join('\n')
  fake.route(() => reply.text(`Here is the agent:\n\n\`\`\`ts\n${file}\n\`\`\`\n\nThen run it:\n\n\`\`\`bash\nnpm install @acme/agents\nnpx acme run reviewer --watch\n\`\`\``))
  await sendMessage(page, 'Write me a reviewer agent')
  await waitForReply(page, { text: 'Then run it', streaming: false })

  await page.find('.code-block .code-block__lang', { text: 'TypeScript' })
  await page.find('.code-block .code-block__lang', { text: 'Bash' })
  const shape = await page.eval(() =>
    [...document.querySelectorAll('.code-block')].map((block) => ({
      lang: block.querySelector('.code-block__lang')?.textContent,
      lines: block.querySelectorAll('.code-line').length,
      numbers: block.querySelectorAll('.code-line__n').length,
      coloured: block.querySelectorAll('[class^="tok-"]').length
    }))
  )
  s.t.diagnostic(JSON.stringify(shape))
  assert.deepEqual(
    shape.map(({ lang, lines, numbers }) => ({ lang, lines, numbers })),
    [
      { lang: 'TypeScript', lines: 9, numbers: 9 },
      { lang: 'Bash', lines: 2, numbers: 0 }
    ],
    'the file numbered line by line, the commands not'
  )
  assert.ok(shape[0].coloured > 5, 'the TypeScript is coloured')
  // The numbers sit beside the code, not in it: they can't be selected along with it.
  assert.equal(await page.eval(() => document.querySelector('.code-block .code-line__text')?.textContent?.trim()), "import { defineAgent } from '@acme/agents'")
  assert.equal(await page.eval(() => getComputedStyle(document.querySelector('.code-block .code-line__n')).userSelect), 'none')
  await new Promise((resolve) => setTimeout(resolve, 400))
  await s.shot(page, 'code-blocks')

  await page.click('.code-block .code-block__copy')
  await page.find('.code-block .code-block__copy[data-copied]')
  await s.shot(page, 'code-block-copied')
})

scenario('the window never scrolls: nothing makes the page taller than it, and a stray scroll goes straight back', { timeout: 90_000 }, async (s) => {
  const fake = await s.fake()
  const app = await s.launch()
  const page = app.page
  await useFakeModel(page, fake)
  // In a chat, where the message box's veil runs past the window's foot.
  fake.route(() => reply.text('Done.'))
  await sendMessage(page, 'Hello')
  await waitForReply(page, { text: 'Done.', streaming: false })

  const size = await page.eval(() => ({ page: document.documentElement.scrollHeight, window: innerHeight }))
  assert.equal(size.page, size.window, `the page is ${size.page - size.window}px taller than the window`)

  // Something reaching for an element past the edge, as a focus or scrollIntoView would.
  await page.eval(() => {
    document.documentElement.style.paddingBottom = '200px'
    window.scrollTo(0, 120)
  })
  await page.waitFor(() => window.scrollY === 0, { message: 'the page back at the top' })
  await page.eval(() => {
    document.documentElement.style.paddingBottom = ''
  })
  const top = await page.eval(() => Math.round(document.querySelector('.sidebar__panel')?.getBoundingClientRect().top ?? -1))
  assert.ok(top >= 0, `the sidebar starts at ${top}, under the window's top edge`)
})
