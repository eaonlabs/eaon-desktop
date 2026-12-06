/**
 * The file tree in the dock (ide/surfaces/FilesView.tsx): folders spring open
 * and shut, a line runs down beside what an open folder holds, one highlight
 * glides to the row picked last, and the keys get around as in an explorer.
 * With Reduce motion on, folders open and shut at once.
 */
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { openAde, scenario } from './fixtures.mjs'

scenario('the file tree: folders spring open, the highlight glides, and the keys get around', { timeout: 150_000 }, async (s) => {
  const project = join(s.homeDir, 'shop')
  const app = await s.launch({ seed: { 'ade-terminals.json': { [project]: [{ id: 'pane-ana', name: 'Ana', agent: 'shell' }] } } })
  mkdirSync(join(project, 'src', 'lib'), { recursive: true })
  writeFileSync(join(project, 'src', 'app.ts'), 'export const app = 1\n')
  writeFileSync(join(project, 'src', 'lib', 'util.ts'), 'export const util = 2\n')
  writeFileSync(join(project, 'README.md'), '# Shop\n')
  writeFileSync(join(project, 'package.json'), '{}\n')
  const page = app.page
  await openAde(page, { eaonCode: { lastCwd: project } })
  await page.click('button[aria-label="Dock"]')
  await page.click('.dock-choice__main', { text: /^Files/ })

  const names = () => page.eval(() => [...document.querySelectorAll('.files-view__rows [role="treeitem"]')].map((r) => r.querySelector('.files-view__name')?.textContent))
  const focused = () => page.eval(() => document.activeElement?.closest('[role="treeitem"]')?.querySelector('.files-view__name')?.textContent ?? null)
  const picked = () => page.eval(() => [...document.querySelectorAll('.files-view__rows [aria-selected="true"]')].map((r) => r.querySelector('.files-view__name')?.textContent))
  /** The highlight sits on the picked row, its glide over. */
  const glideOn = (name) =>
    page.waitFor(
      (name) => {
        const glide = document.querySelector('.files-view__glide')
        const row = [...document.querySelectorAll('.files-view__rows [role="treeitem"]')].find((r) => r.querySelector('.files-view__name')?.textContent === name)
        if (!glide || !row || glide.hasAttribute('data-hidden')) return false
        const a = glide.getBoundingClientRect()
        const b = row.getBoundingClientRect()
        return Math.abs(a.top - b.top) < 1 && Math.abs(a.height - b.height) < 1
      },
      { args: [name], message: `the highlight on ${name}` }
    )

  await page.waitFor(() => document.querySelectorAll('.files-view__rows [role="treeitem"]').length === 3, { message: 'the top of the tree' })
  assert.deepEqual(await names(), ['src', 'package.json', 'README.md'])
  assert.equal(await page.eval(() => document.querySelectorAll('.files-view__rows [tabindex="0"]').length), 1, 'Tab stops at one row of the tree')

  // A folder springs open: its rows come in under a line from its chevron, and the highlight goes to it.
  await page.click('.files-view__row', { text: /^src$/ })
  await page.waitFor(() => document.querySelector('.files-view__kids')?.getAnimations().some((a) => a.playState === 'running'), { message: 'src springing open' })
  await page.waitFor(
    () => {
      const kids = document.querySelector('.files-view__kids')
      return kids && kids.getAnimations().length === 0 && !kids.hasAttribute('data-folding') && Math.abs(kids.getBoundingClientRect().height - kids.scrollHeight) < 1
    },
    { message: 'src open, at its full height' }
  )
  assert.deepEqual(await names(), ['src', 'lib', 'app.ts', 'package.json', 'README.md'])
  const guide = await page.eval(() => {
    const line = getComputedStyle(document.querySelector('.files-view__kids'), '::before')
    return { content: line.content, width: line.width }
  })
  assert.notEqual(guide.content, 'none', 'a line beside what src holds')
  assert.equal(guide.width, '1px')
  await glideOn('src')
  assert.deepEqual(await picked(), ['src'])
  await s.shot(page, 'src-open')

  // The keys: ↓ into it, → opens lib then goes into it, ← back up, ← shuts lib.
  await page.eval(() => document.querySelector('.files-view__rows [aria-selected="true"]').focus())
  await page.press('ArrowDown')
  assert.equal(await focused(), 'lib')
  assert.deepEqual(await picked(), ['lib'])
  await glideOn('lib')
  await page.press('ArrowRight')
  await page.waitFor(() => [...document.querySelectorAll('.files-view__name')].some((n) => n.textContent === 'util.ts'), { message: 'lib open' })
  await page.press('ArrowRight')
  assert.equal(await focused(), 'util.ts')
  await page.press('ArrowLeft')
  assert.equal(await focused(), 'lib')
  await page.press('ArrowLeft')
  await page.waitFor(() => document.querySelector('.files-view__kids .files-view__kids[data-closing]') !== null, { message: 'lib shutting' })
  await page.waitFor(() => ![...document.querySelectorAll('.files-view__name')].some((n) => n.textContent === 'util.ts'), { message: 'lib shut' })
  await page.press('End')
  assert.equal(await focused(), 'README.md')
  await page.press('Home')
  assert.equal(await focused(), 'src')

  // Shutting the folder the picked row is in picks the folder.
  await page.press('ArrowDown')
  await page.press('ArrowDown')
  assert.equal(await focused(), 'app.ts')
  await glideOn('app.ts')
  await page.click('.files-view__row', { text: /^src$/ })
  await page.waitFor(() => document.querySelectorAll('.files-view__rows [role="treeitem"]').length === 3, { message: 'src shut' })
  assert.deepEqual(await picked(), ['src'])
  await glideOn('src')

  // Reduce motion: open and shut at once.
  await page.eval(() => {
    document.body.dataset.reduceMotion = 'on'
  })
  await page.click('.files-view__row', { text: /^src$/ })
  await page.waitFor(() => document.querySelectorAll('.files-view__rows [role="treeitem"]').length === 5, { message: 'src open again' })
  assert.equal(await page.eval(() => document.querySelector('.files-view__kids').getAnimations().length), 0, 'no spring with Reduce motion on')
  await page.click('.files-view__row', { text: /^src$/ })
  await page.waitFor(() => document.querySelector('.files-view__kids') === null, { timeout: 2000, message: 'src shut at once' })

  // Enter on a file opens it in a tab of its own.
  await page.eval(() => document.querySelector('.files-view__rows [aria-selected="true"]').focus())
  await page.press('End')
  assert.equal(await focused(), 'README.md')
  await page.press('Enter')
  await page.find('.dock-tab__label', { text: 'README.md' })
})
