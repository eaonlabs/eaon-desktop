import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { store } from '../src/main/store'
import { docPath, storeDir } from '../src/main/storeFiles'
import { noteFirstRun } from '../src/main/features/onboarding'
import { WHATS_NEW_RELEASE } from '@shared/whatsNew'

/** The version the test build of Electron says it is (test/stubs/electron.ts). */
const VERSION = '0.0.0-test'

/**
 * Which installs get the first-run setup and which tour, decided at startup
 * from what's on disk (main/features/onboarding.ts).
 */

/** A profile with these store files, and nothing else. */
async function profile(files: Record<string, unknown>): Promise<void> {
  await store.flushWrites()
  rmSync(storeDir(), { recursive: true, force: true })
  mkdirSync(storeDir(), { recursive: true })
  for (const [name, value] of Object.entries(files)) writeFileSync(join(storeDir(), name), JSON.stringify(value))
}

const onboarding = (): unknown => {
  const { finishedAt, ...rest } = store.getSettings().onboarding
  return { ...rest, finished: finishedAt !== null }
}

test('a fresh install gets the setup and the tour of the app, and nothing is new to it', async () => {
  delete process.env.EAON_ONBOARDING
  await profile({})
  noteFirstRun()
  // `fresh`: the star card may welcome it to Eaon; an updated install is never marked.
  assert.deepEqual(onboarding(), { setup: 'pending', tour: 'pending', whatsNew: WHATS_NEW_RELEASE, fresh: true, notesSeen: VERSION, finished: false })
  // Quitting halfway: the next launch sees its own settings, and changes nothing.
  noteFirstRun()
  assert.deepEqual(onboarding(), { setup: 'pending', tour: 'pending', whatsNew: WHATS_NEW_RELEASE, fresh: true, notesSeen: VERSION, finished: false })
})

test('an install updated from 2026.6 gets the setup, then what’s new', async () => {
  delete process.env.EAON_ONBOARDING
  await profile({ 'settings.json': { activeWorkspaceId: 'work', appearance: { mode: 'dark' } }, 'chats.json': [] })
  noteFirstRun()
  assert.deepEqual(onboarding(), { setup: 'pending', tour: 'done', whatsNew: null, notesSeen: VERSION, finished: false })
  // Its own settings are untouched.
  assert.equal(store.getSettings().appearance.mode, 'dark')
  // The next launch, before it's been through the setup, leaves it due.
  noteFirstRun()
  assert.deepEqual(onboarding(), { setup: 'pending', tour: 'done', whatsNew: null, notesSeen: VERSION, finished: false })
})

test('an install with chats but no settings counts as updated, not fresh', async () => {
  delete process.env.EAON_ONBOARDING
  await profile({ 'chats.json': [] })
  noteFirstRun()
  assert.deepEqual(onboarding(), { setup: 'pending', tour: 'done', whatsNew: null, notesSeen: VERSION, finished: false })
})

test('a 2026.7 beta that marked the setup done without showing it gets the setup now', async () => {
  delete process.env.EAON_ONBOARDING
  await profile({ 'settings.json': { onboarding: { setup: 'done', tour: 'done', finishedAt: null } } })
  noteFirstRun()
  assert.deepEqual(onboarding(), { setup: 'pending', tour: 'done', whatsNew: null, notesSeen: VERSION, finished: false })
})

test('a 2026.7 beta that went through the setup gets only what’s new', async () => {
  delete process.env.EAON_ONBOARDING
  await profile({ 'settings.json': { onboarding: { setup: 'skipped', tour: 'skipped', finishedAt: 1_760_000_000_000 } } })
  noteFirstRun()
  assert.deepEqual(onboarding(), { setup: 'skipped', tour: 'skipped', whatsNew: null, notesSeen: VERSION, finished: true })
})

test('an install that has seen this release’s what’s new isn’t shown it again; one from an earlier release’s is', async () => {
  delete process.env.EAON_ONBOARDING
  await profile({ 'settings.json': { onboarding: { setup: 'done', tour: 'done', finishedAt: 1_760_000_000_000, whatsNew: WHATS_NEW_RELEASE } } })
  noteFirstRun()
  assert.deepEqual(onboarding(), { setup: 'done', tour: 'done', whatsNew: WHATS_NEW_RELEASE, finished: true })

  await profile({ 'settings.json': { onboarding: { setup: 'done', tour: 'done', finishedAt: 1_760_000_000_000, whatsNew: '2026.1' } } })
  noteFirstRun()
  assert.deepEqual(onboarding(), { setup: 'done', tour: 'done', whatsNew: null, notesSeen: VERSION, finished: true })
})

test('the popup of what changed: an update keeps the version it last saw, so the popup shows what changed since', async () => {
  delete process.env.EAON_ONBOARDING
  // Updated from an earlier version that had the popup: left as it was, for the popup to compare with this one.
  await profile({ 'settings.json': { onboarding: { setup: 'done', tour: 'done', finishedAt: 1_760_000_000_000, whatsNew: WHATS_NEW_RELEASE, notesSeen: '0.0.0-older' } } })
  noteFirstRun()
  assert.equal(store.getSettings().onboarding.notesSeen, '0.0.0-older')
  // From before the popup: nothing recorded, so it shows this version's.
  await profile({ 'settings.json': { onboarding: { setup: 'done', tour: 'done', finishedAt: 1_760_000_000_000, whatsNew: WHATS_NEW_RELEASE } } })
  noteFirstRun()
  assert.equal(store.getSettings().onboarding.notesSeen, undefined)
})

test('EAON_ONBOARDING=off skips the setup, both tours, Pick your tabs and where they go, even on an updated install', async () => {
  process.env.EAON_ONBOARDING = 'off'
  try {
    await profile({ 'settings.json': { activeWorkspaceId: 'work' } })
    noteFirstRun()
    assert.deepEqual(onboarding(), { setup: 'done', tour: 'done', whatsNew: WHATS_NEW_RELEASE, tabsAsked: true, placeAsked: true, notesSeen: VERSION, finished: false })
    await profile({ 'settings.json': { onboarding: { setup: 'done', tour: 'done', finishedAt: 1_760_000_000_000 } } })
    noteFirstRun()
    assert.deepEqual(onboarding(), { setup: 'done', tour: 'done', whatsNew: WHATS_NEW_RELEASE, tabsAsked: true, placeAsked: true, notesSeen: VERSION, finished: true })
  } finally {
    delete process.env.EAON_ONBOARDING
    await store.flushWrites()
    rmSync(docPath('settings.json'), { force: true })
  }
})

test('an install set up before the tabs could sit in the sidebar keeps them in the top bar until it picks', async () => {
  delete process.env.EAON_ONBOARDING
  const { placePromptDue } = await import('@shared/tabs')
  // Set up, shown what's new, its tabs picked, and nothing said about where they go.
  await profile({ 'settings.json': { general: { tabs: ['chat', 'workers'] }, onboarding: { setup: 'done', tour: 'done', finishedAt: 1_760_000_000_000, whatsNew: WHATS_NEW_RELEASE, tabsAsked: true } } })
  noteFirstRun()
  assert.equal(store.getSettings().general.tabsPlace, 'top', 'where they were, not moved')
  assert.equal(placePromptDue(store.getSettings()), true, 'and asked')

  // Picked: kept as picked, and not asked again.
  store.patchSettings({ general: { tabsPlace: 'sidebar' }, onboarding: { placeAsked: true } })
  noteFirstRun()
  assert.equal(store.getSettings().general.tabsPlace, 'sidebar')
  assert.equal(placePromptDue(store.getSettings()), false)

  // One that chose a place in Settings before is left where it chose.
  await profile({ 'settings.json': { general: { tabsPlace: 'sidebar' }, onboarding: { setup: 'done', tour: 'done', finishedAt: 1_760_000_000_000, whatsNew: WHATS_NEW_RELEASE, tabsAsked: true } } })
  noteFirstRun()
  assert.equal(store.getSettings().general.tabsPlace, 'sidebar')
})

test('where the tabs go waits for the setup, what’s new and Pick your tabs, and isn’t asked with one tab', async () => {
  const { placePromptDue } = await import('@shared/tabs')
  const base = { setup: 'done', tour: 'done', finishedAt: 1, whatsNew: WHATS_NEW_RELEASE, tabsAsked: true } as const
  assert.equal(placePromptDue({ onboarding: base, general: { tabs: ['chat', 'workers'] } }), true)
  // A fresh install's setup asks in its own step.
  assert.equal(placePromptDue({ onboarding: { ...base, setup: 'pending' }, general: { tabs: ['chat', 'workers'] } }), false)
  // The what's-new tour first.
  assert.equal(placePromptDue({ onboarding: { ...base, whatsNew: null }, general: { tabs: ['chat', 'workers'] } }), false)
  // Pick your tabs first.
  assert.equal(placePromptDue({ onboarding: { ...base, tabsAsked: false }, general: {} }), false)
  // One tab: no switch to place.
  assert.equal(placePromptDue({ onboarding: base, general: { tabs: ['chat'] } }), false)
  assert.equal(placePromptDue({ onboarding: { ...base, placeAsked: true }, general: { tabs: ['chat', 'workers'] } }), false)
})
