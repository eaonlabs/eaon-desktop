import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { noteImage, noteItem, noteTopic, notesSince, parseChangelog, plainText, previewGroups } from '@shared/releaseNotes'

/*
 * "Here's what's new" after an update reads CHANGELOG.md (shared/releaseNotes).
 * Pure, so driven directly, against a small changelog and the real one.
 */

const SAMPLE = `# Changelog

## [Unreleased]

### Fixed
- **Not out yet.** Nobody has this.

## [1.2.0] — 2026-12-04

A release.

### Added
- **Chats keep their own model.** Picking one in a chat leaves the others
  as they were, across lines.
- **Tool activity** on Settings → Usage: which tools ran.

### Changed
- **Quieter code blocks.** Code sits on a faint panel.

### Fixed
- **The [browser](https://example.com) reconnects.** It used \`attach\` again.
- A plain item with no bold lead. And more after it.

## [1.1.0] — 2026-12-01

### Added
- **Terminals in the ADE.** New terminal offers pi.

### Fixed
- **Updating on Arch.** The package installs.

## [1.0.0] — 2026-11-20

### Added
- **First.** The start.
`

test('a changelog reads as releases, newest first, without Unreleased', () => {
  const releases = parseChangelog(SAMPLE)
  assert.deepEqual(releases.map((r) => r.name), ['1.2.0', '1.1.0', '1.0.0'])
  assert.equal(releases[0].date, '2026-12-04')
  assert.deepEqual(releases[0].groups.map((g) => [g.label, g.items.length]), [['New', 2], ['Better', 1], ['Fixed', 2]])
})

test('an item is its bold lead, then the rest, in plain text and across lines', () => {
  const [release] = parseChangelog(SAMPLE)
  const [first, second] = release.groups[0].items
  assert.equal(first.title, 'Chats keep their own model')
  assert.equal(first.detail, 'Picking one in a chat leaves the others as they were, across lines.')
  // A lead that runs on into its sentence takes the sentence with it.
  assert.equal(second.title, 'Tool activity on Settings → Usage')
  assert.equal(second.detail, 'which tools ran.')
  const fixed = release.groups[2].items
  assert.equal(fixed[0].title, 'The browser reconnects')
  assert.equal(fixed[0].detail, 'It used attach again.')
  assert.equal(fixed[1].title, 'A plain item with no bold lead')
  assert.equal(fixed[1].detail, 'And more after it.')
})

test('the notes for an update take in the releases it skipped', () => {
  const releases = parseChangelog(SAMPLE)
  const one = notesSince(releases, '1.2.0', '1.1.0')!
  assert.deepEqual(one.releases, ['1.2.0'])
  assert.equal(one.count, 5)
  const two = notesSince(releases, '1.2.0', '1.0.0')!
  assert.deepEqual(two.releases, ['1.2.0', '1.1.0'])
  assert.equal(two.count, 7)
  assert.deepEqual(two.groups.map((g) => g.label), ['New', 'Better', 'Fixed'])
  // An earlier version the changelog doesn't know, or none: this release alone.
  assert.deepEqual(notesSince(releases, '1.2.0', '0.9.0')!.releases, ['1.2.0'])
  assert.deepEqual(notesSince(releases, '1.2.0', null)!.releases, ['1.2.0'])
  // A build that isn't a release has no notes.
  assert.equal(notesSince(releases, '9.9.9', null), null)
})

test('a release after its betas tells the whole of it, since the release before it, to beta users too; a beta only what was skipped', () => {
  const releases = parseChangelog(
    [
      '## [Unreleased]',
      '## [2.0.0] — 2026-02-02',
      '### Added',
      '- **Last touch.** Since the betas.',
      '## [2.0.0-beta.2] — 2026-02-01',
      '### Added',
      '- **Beta two.** A thing.',
      '## [2.0.0-beta.1] — 2026-01-20',
      '### Fixed',
      '- **Beta one.** A fix.',
      '## [1.9.0] — 2026-01-01',
      '### Added',
      '- **Old.** Already had it.'
    ].join('\n')
  )
  const all = ['2.0.0', '2.0.0-beta.2', '2.0.0-beta.1']
  assert.deepEqual(notesSince(releases, '2.0.0', '1.9.0')!.releases, all, 'from the last release')
  assert.deepEqual(notesSince(releases, '2.0.0', '2.0.0-beta.2')!.releases, all, 'from its last beta: still the whole of it')
  assert.deepEqual(notesSince(releases, '2.0.0', null)!.releases, all, 'from Help → Release Notes')
  assert.equal(notesSince(releases, '2.0.0', '2.0.0-beta.2')!.count, 3)
  // A beta tells only what came since the one seen.
  assert.deepEqual(notesSince(releases, '2.0.0-beta.2', '2.0.0-beta.1')!.releases, ['2.0.0-beta.2'])
  assert.deepEqual(notesSince(releases, '2.0.0-beta.2', '1.9.0')!.releases, ['2.0.0-beta.2', '2.0.0-beta.1'])
})

test('the first few items show each group', () => {
  const groups = notesSince(parseChangelog(SAMPLE), '1.2.0', '1.0.0')!.groups
  const preview = previewGroups(groups, 5)
  assert.equal(preview.reduce((n, g) => n + g.items.length, 0), 5)
  assert.deepEqual(preview.map((g) => g.label), ['New', 'Better', 'Fixed'])
  assert.ok(preview.every((g) => g.items.length >= 1))
})

test('each item gets an icon for what it is about', () => {
  assert.equal(noteTopic('Terminals in the ADE'), 'terminal')
  assert.equal(noteTopic('Chats keep their own model'), 'model')
  assert.equal(noteTopic('An Inbox for Workers'), 'worker')
  assert.equal(noteTopic('Updating on Arch'), 'platform')
  assert.equal(noteTopic('Quieter code blocks', 'Quieter code blocks'), 'general')
  assert.equal(noteItem('**Keyboard shortcuts at a glance.** Press ?').topic, 'keyboard')
})

test('markdown marks come out as their words', () => {
  assert.equal(plainText('a [link](https://x.y) and `code` and **bold** and *it*'), 'a link and code and bold and it')
})

test('the real changelog: this version and every beta read with items', () => {
  const releases = parseChangelog(readFileSync(join(process.cwd(), 'CHANGELOG.md'), 'utf8'))
  assert.ok(releases.length > 10, `${releases.length} releases`)
  assert.ok(!releases.some((r) => r.name.toLowerCase() === 'unreleased'))
  const beta4 = notesSince(releases, '2026.7.9-beta.4', '2026.7.9-beta.3')
  assert.ok(beta4 && beta4.count >= 2, 'beta 4 has its two items')
  const since1 = notesSince(releases, '2026.7.9-beta.4', '2026.7.9-beta.1')!
  assert.deepEqual(since1.releases, ['2026.7.9-beta.4', '2026.7.9-beta.3', '2026.7.9-beta.2'])
  for (const release of releases.slice(0, 12))
    for (const g of release.groups)
      for (const item of g.items) {
        assert.ok(item.title.length > 0 && item.title.length < 200, `${release.name}: a title of ${item.title.length} characters: ${item.title.slice(0, 80)}`)
        assert.ok(!/\*\*|\]\(/.test(item.title + item.detail), `${release.name}: markdown left in ${item.title}`)
      }
})

test('an item’s picture: its first image from docs/whats-new, kept out of its words; anything else isn’t one', () => {
  const item = noteItem('**A livelier file tree.** Folders spring open. ![The file tree, a folder open](docs/whats-new/file-tree.webp)')
  assert.deepEqual(item.image, { file: 'file-tree.webp', alt: 'The file tree, a folder open' })
  assert.equal(item.detail, 'Folders spring open.')
  assert.equal(noteItem('**Plain.** No picture.').image, undefined)
  assert.equal(noteImage('![x](https://example.com/a.png)'), undefined, 'not one of ours')
  assert.equal(noteImage('![x](docs/whats-new/../secrets.png)'), undefined)
  assert.deepEqual(noteImage('![](./docs/whats-new/a-b.png)'), { file: 'a-b.png', alt: '' })
  // The repo's own changelog names only pictures that are there.
  const root = process.cwd()
  for (const release of parseChangelog(readFileSync(join(root, 'CHANGELOG.md'), 'utf8')))
    for (const group of release.groups)
      for (const it of group.items) if (it.image) assert.ok(readFileSync(join(root, 'docs', 'whats-new', it.image.file)).length > 0, `${it.image.file} is in docs/whats-new`)
})
