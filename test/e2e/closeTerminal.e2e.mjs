/**
 * Closing a terminal with something still running in it asks first
 * (code/terminal/CloseTerminal.tsx); a shell at its prompt closes at once.
 * Cancel keeps it, and "Don't ask again" closes it and stops asking
 * (Settings → ADE → Ask before closing a busy terminal).
 */
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { openAde, scenario } from './fixtures.mjs'

scenario('closing a terminal that is running something asks first', { timeout: 120_000 }, async (s) => {
  const project = join(s.homeDir, 'shop')
  const app = await s.launch({
    seed: {
      'ade-terminals.json': {
        [project]: [
          { id: 'pane-busy', name: 'Ana', agent: 'shell' },
          { id: 'pane-idle', name: 'Ben', agent: 'shell' }
        ]
      }
    }
  })
  mkdirSync(project, { recursive: true })
  const page = app.page
  await openAde(page, { eaonCode: { lastCwd: project } })
  await page.waitFor(() => document.querySelectorAll('.term-pane .xterm').length === 2, { message: 'both terminals up' })

  // Ana runs something; the watch names it. Her terminal can be on screen
  // before her shell is (slow CI), and keys sent before it is are dropped
  // (ptyManager write), so it's sent again until it runs.
  await page.waitFor(
    async () => {
      if ((await window.api.terminals.running(true))['pane-busy']?.program === 'sleep') return true
      if (!(Date.now() - (window.__anaTyped ?? 0) < 4000)) {
        window.__anaTyped = Date.now()
        window.api.terminals.write('pane-busy', 'sleep 300\r')
      }
      return false
    },
    { timeout: 30_000, message: 'sleep seen running' }
  )

  const pane = (name) => `.term-pane:has(.term-pane__title[title$="· ${name}"])`
  const panes = () => page.eval(() => [...document.querySelectorAll('.term-pane__name')].map((n) => n.textContent))

  // Ben is at his prompt: gone without a word.
  await page.click(`${pane('Ben')} .term-pane__btn--close`)
  await page.waitFor(async () => (await window.api.terminals.layout())[Object.keys(await window.api.terminals.layout())[0]]?.length === 1, { message: 'Ben closed' })
  assert.equal(await page.eval(() => Boolean(document.querySelector('[role="dialog"]'))), false, 'no ask for a shell at its prompt')

  // Ana is busy: asked, and Cancel keeps her.
  await page.click(`${pane('Ana')} .term-pane__btn--close`)
  await page.find('[role="dialog"]', { text: /A process is still running in this terminal/ })
  await page.find('[role="dialog"]', { text: /will end sleep/ })
  await s.shot(page, 'asked')
  await page.click('[role="dialog"] button', { text: 'Cancel' })
  await page.waitFor(() => !document.querySelector('[role="dialog"]'), { message: 'the ask gone' })
  assert.deepEqual(await panes(), ['Ana'])

  // Don't ask again, and close: she goes, and so does the asking.
  await page.click(`${pane('Ana')} .term-pane__btn--close`)
  await page.click('[role="dialog"] .ade-dialog__check input')
  await page.click('[role="dialog"] button', { text: 'Close terminal' })
  await page.waitFor(async () => Object.values(await window.api.terminals.layout()).flat().length === 0, { message: 'Ana closed' })
  assert.equal((await page.eval(() => window.api.settings.get())).ade.confirmClose, false)
})
