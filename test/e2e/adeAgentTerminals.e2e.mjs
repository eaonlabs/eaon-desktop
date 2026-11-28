/**
 * Agents in the ADE's terminals use the other terminals (main/features/
 * terminals/agentTools.ts). Here the "agent" is a plain shell running
 * `eaon-term`, the command every pane has on its PATH (Claude Code and Codex
 * get the same tools as MCP): it opens a helper terminal in a tab of its own,
 * starts it on a command, waits for the answer, types more into it, reads it
 * and closes it. The window shows the new tab, the helper marked as opened by
 * the first terminal, and the tab gone again once it's closed.
 */
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { within } from './harness.mjs'
import { openAde, scenario } from './fixtures.mjs'

scenario('an agent in one terminal opens another, talks to it, reads it and closes it', { timeout: 120_000 }, async (s) => {
  const project = join(s.homeDir, 'shop')
  const app = await s.launch({ seed: { 'ade-terminals.json': { [project]: [{ id: 'pane-ana', name: 'Ana', agent: 'shell' }] } } })
  mkdirSync(project, { recursive: true })
  const page = app.page
  await openAde(page, { eaonCode: { lastCwd: project } })
  await page.find('.term-workspace .term-pane .xterm')
  // One tab, in the top bar.
  assert.deepEqual(await page.eval(() => [...document.querySelectorAll('.code-header .term-tab:not(.term-tab--new)')].map((t) => t.textContent)), ['Tab 1'])

  const type = (text) => page.eval((t) => window.api.terminals.write('pane-ana', t), text)
  const out = (name) => join(s.homeDir, name)
  const until = (file, what) =>
    within(
      (async () => {
        while (!existsSync(file) || !readFileSync(file, 'utf8').includes(what)) await new Promise((r) => setTimeout(r, 200))
      })(),
      30_000,
      `${file} to say ${what}`
    )

  // A helper in a new tab, started on a sum: its answer (42) is on no command line.
  await type(`eaon-term open shell --name Helper --tab new --task 'echo $((40+2))' > "$HOME/opened.json" && eaon-term wait Helper --text 42 --timeout 30 > "$HOME/waited.json"\r`)
  await until(out('waited.json'), '"ended"')
  const opened = JSON.parse(readFileSync(out('opened.json'), 'utf8'))
  assert.equal(opened.name, 'Helper')
  assert.equal(opened.tab, '2')
  const waited = JSON.parse(readFileSync(out('waited.json'), 'utf8'))
  assert.equal(waited.ended, 'text', JSON.stringify(waited))
  assert.match(waited.screen, /^42$/m)

  // The window has it: a second tab, the helper in it, opened by Ana.
  const layout = await page.eval(() => window.api.terminals.layout())
  const helper = Object.values(layout).flat().find((p) => p.name === 'Helper')
  assert.equal(helper.tab, '2')
  assert.equal(helper.openedBy, 'pane-ana')
  await page.find('.term-tab', { text: '2' })
  assert.equal(await page.eval(() => document.querySelectorAll('.term-pane').length), 1, 'the new tab is not switched to')

  // Typed into and read.
  await type(`eaon-term send Helper 'echo typed-$((6*7))' && eaon-term wait Helper --text typed-42 --timeout 30 > /dev/null && eaon-term read Helper > "$HOME/read.json"\r`)
  await until(out('read.json'), 'typed-42')
  const read = JSON.parse(readFileSync(out('read.json'), 'utf8'))
  assert.match(read.screen, /^typed-42$/m)

  // Its tab: the helper, marked as Ana's.
  await page.click('.term-tab', { text: '2' })
  await page.find('.term-pane .term-pane__via', { text: 'via Ana' })
  await page.find('.term-pane .xterm')
  // (Its screen is drawn on a canvas; what it says was read above.)
  await new Promise((r) => setTimeout(r, 800))
  await s.shot(page, 'helper-tab')
  await page.click('.term-tab', { text: '1' })
  await page.find('.term-pane .xterm')

  // The user's own terminal can't be closed by an agent; the helper can.
  await type(`eaon-term close Ana 2> "$HOME/refused.txt"; eaon-term close Helper > "$HOME/closed.json"\r`)
  await until(out('closed.json'), 'Helper')
  assert.match(readFileSync(out('refused.txt'), 'utf8'), /That’s this terminal/)
  await page.waitFor(() => document.querySelectorAll('.term-tab:not(.term-tab--new)').length === 1, { message: 'the helper’s tab gone with it' })
  const after = await page.eval(() => window.api.terminals.layout())
  assert.deepEqual(Object.values(after).flat().map((p) => p.name), ['Ana'])
  await s.shot(page, 'helper-closed')
})

scenario('tabs: a new one from a terminal’s menu, a terminal opened in it, renamed, and the folder back on its first', { timeout: 90_000 }, async (s) => {
  const project = join(s.homeDir, 'shop')
  const app = await s.launch({ seed: { 'ade-terminals.json': { [project]: [{ id: 'pane-ana', name: 'Ana', agent: 'shell' }] } } })
  mkdirSync(project, { recursive: true })
  const page = app.page
  await openAde(page, { eaonCode: { lastCwd: project } })
  await page.find('.term-pane .xterm')

  // New tab in the terminal's menu makes tab 2, empty: the agents to start in it. The strip shows now there are two.
  await page.click('.term-pane__title')
  await page.click('[role="menuitem"]', { text: 'New tab' })
  await page.find('.term-tab[aria-selected="true"]', { text: '2' })
  await page.click('.code-header .header-btn', { text: /New terminal/ })
  await page.click('.menu [role="menuitem"], .menu button', { text: /^Shell/ })
  await page.find('.term-pane .xterm')
  const panes = async () => Object.values(await page.eval(() => window.api.terminals.layout())).flat()
  await page.waitFor(async () => (await window.api.terminals.layout())[Object.keys(await window.api.terminals.layout())[0]]?.length === 2, { message: 'the new terminal saved' })
  assert.deepEqual((await panes()).map((p) => p.tab ?? '1'), ['1', '2'])

  // Renamed: its terminals move with it.
  await page.eval(() => [...document.querySelectorAll('.term-tab')].find((t) => t.textContent === 'Tab 2')?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
  await page.fill('.term-tab--rename', 'review')
  await page.press('Enter')
  await page.find('.term-tab[aria-selected="true"]', { text: 'review' })
  await page.waitFor(async () => Object.values(await window.api.terminals.layout()).flat().some((p) => p.tab === 'review'), { message: 'the rename saved' })

  // Back to the first: one terminal there, Ana.
  await page.click('.term-tab', { text: '1' })
  await page.waitFor(() => [...document.querySelectorAll('.term-pane__name')].map((n) => n.textContent).join() === 'Ana', { message: 'tab 1 shows Ana alone' })
})
