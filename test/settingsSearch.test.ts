import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SETTINGS_PAGES, SETTINGS_ROWS } from '../src/shared/settingsIndex'
import { findSettings, markWords, settingKey } from '../src/shared/settingsSearch'

/** Settings search finds a single setting, not only its page (SettingsShell's search field). */

const labels = new Map(SETTINGS_PAGES.map((page) => [page.id, page.label]))
const every = (page: string): string | undefined => labels.get(page)
const find = (query: string): string[] => findSettings(query, SETTINGS_ROWS, every).map((row) => `${row.page}: ${row.title}`)

test('a setting is found by its name, a word begun or the words in any order', () => {
  assert.equal(find('font smoothing')[0], 'appearance: Font smoothing')
  assert.equal(find('smoo')[0], 'appearance: Font smoothing')
  assert.equal(find('smoothing font')[0], 'appearance: Font smoothing')
  assert.ok(find('sandbox').includes('general: Run the agent’s commands in a sandbox'))
  assert.ok(find('launch login').includes('general: Launch at login'))
})

test('a name that begins with the search comes first', () => {
  const hits = find('blur')
  assert.deepEqual(hits.slice(0, 2), ['appearance: Blur', 'appearance: Blur'])
  assert.ok(hits.indexOf('appearance: Wallpaper blur') > 2)
})

test('a name that has the words comes before a description that does', () => {
  const hits = findSettings('wallpaper', SETTINGS_ROWS, every)
  const firstByDescription = hits.findIndex((row) => !/wallpaper/i.test(`${row.title} ${row.section}`))
  const lastByName = hits.map((row) => /wallpaper/i.test(row.title)).lastIndexOf(true)
  assert.ok(lastByName >= 0, 'Wallpaper is found by its name')
  assert.ok(firstByDescription === -1 || firstByDescription > lastByName, 'names first')
})

test('a page’s name alone lists the page, not every row on it', () => {
  const hits = findSettings('appearance', SETTINGS_ROWS, every)
  assert.ok(hits.every((row) => /appearance/i.test(`${row.title} ${row.section} ${row.description}`)), 'each is about appearance itself')
  assert.ok(!hits.some((row) => row.title === 'Font smoothing'))
  // The page's name still narrows a search that names a setting on it.
  assert.ok(find('appearance blur').includes('appearance: Blur'))
})

test('one name under two headings is two results', () => {
  const blur = findSettings('blur', SETTINGS_ROWS, every).filter((row) => row.page === 'appearance' && row.title === 'Blur')
  assert.deepEqual(blur.map((row) => row.section).sort(), ['ADE background', 'Glass'])
  assert.equal(new Set(blur.map(settingKey)).size, 2)
})

test('a hidden page’s settings are not listed, and one letter finds nothing', () => {
  const withoutGeneral = (page: string): string | undefined => (page === 'general' ? undefined : labels.get(page))
  assert.ok(!findSettings('sandbox', SETTINGS_ROWS, withoutGeneral).some((row) => row.page === 'general'))
  assert.deepEqual(find('a'), [])
  assert.deepEqual(find('  '), [])
})

test('the start of each word searched for is marked in a result', () => {
  assert.deepEqual(markWords('Font smoothing', 'smoo'), [
    { text: 'Font ', hit: false },
    { text: 'smoo', hit: true },
    { text: 'thing', hit: false }
  ])
  assert.deepEqual(markWords('Launch at login', 'login launch'), [
    { text: 'Launch', hit: true },
    { text: ' at ', hit: false },
    { text: 'login', hit: true }
  ])
  // A plural searched for marks its singular, and an apostrophe marks the whole word.
  assert.deepEqual(markWords('Run the agent’s commands', 'agents'), [
    { text: 'Run the ', hit: false },
    { text: 'agent’s', hit: true },
    { text: ' commands', hit: false }
  ])
  assert.deepEqual(markWords('Theme', ''), [{ text: 'Theme', hit: false }])
})
