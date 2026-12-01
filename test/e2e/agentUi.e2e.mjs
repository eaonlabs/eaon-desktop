/**
 * The agent UI against the fake model: the thinking pill while a reply has
 * nothing to show yet, the top bar's Running pill and its Stop, the away card
 * after a reply finishes with the window in the background, the `?` shortcuts
 * sheet, and notices stacking instead of replacing each other.
 */
import assert from 'node:assert/strict'
import { reply } from './fakeProvider.mjs'
import { scenario, sendMessage, useFakeModel, waitForReply } from './fixtures.mjs'

scenario('a waiting reply shows the thinking pill and the Running pill; Stop from the list ends it', { timeout: 90_000 }, async (s) => {
  const fake = await s.fake()
  const app = await s.launch()
  const page = app.page
  await useFakeModel(page, fake)

  // Accepted and never answered: the reply has nothing to show.
  fake.route(() => reply.hang())
  await sendMessage(page, 'Plan the launch')
  await page.find('.thinking-pill', { text: 'Thinking' })
  await page.find('.running-now', { text: '1 running' })
  await s.shot(page, 'thinking-and-running')

  await page.click('.running-now')
  await page.find('.running-list .run-row', { text: 'Plan the launch' })
  assert.equal(await page.eval(() => document.querySelector('.running-list .run-row__detail')?.textContent), 'Writing a reply')
  await s.shot(page, 'running-list')
  await page.click('.running-list [aria-label="Stop Plan the launch"]')
  await page.waitFor(() => !document.querySelector('.running-now') && !document.querySelector('.thinking-pill'), { message: 'the pill gone once stopped' })
})

scenario('a reply that finishes while the window is in the background is on the away card', { timeout: 90_000 }, async (s) => {
  const fake = await s.fake()
  const app = await s.launch()
  const page = app.page
  await useFakeModel(page, fake)
  // Any time away counts here (the default is five minutes).
  await page.eval(() => sessionStorage.setItem('eaon.awayAfterMs', '0'))

  fake.route(() => reply.hold('Reading the repository. '))
  await sendMessage(page, 'Summarize the repo')
  const held = await fake.nextHeld()
  await page.eval(() => window.dispatchEvent(new Event('blur')))
  held.finish('Three packages, one app and a CLI.')
  await waitForReply(page, { text: 'one app and a CLI', streaming: false })
  await page.eval(() => window.dispatchEvent(new Event('focus')))

  await page.find('.away-card', { text: 'While you were away' })
  await page.find('.away-card .away-row[data-state="done"]', { text: 'Summarize the repo' })
  assert.match(await page.eval(() => document.querySelector('.away-card .away-row__detail')?.textContent ?? ''), /Three packages/)
  assert.match(await page.eval(() => document.querySelector('.away-card__counts')?.textContent ?? ''), /1 done/)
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
