import { existsSync, readFileSync } from 'node:fs'
import { app } from 'electron'
import { WHATS_NEW_RELEASE } from '@shared/whatsNew'
import type { Settings } from '@shared/types'
import { store } from '../store'
import { docPath } from '../storeFiles'

/**
 * The first-run setup and the tours (components/onboarding). This runs at
 * startup before anything writes the store, so it can still tell installs
 * apart by what's on disk:
 *
 * - A fresh install has no settings or chats. It gets the setup and the tour
 *   of the app, and nothing is "new" to it.
 * - An install updated from before 2026.7 never went through the setup (it
 *   didn't exist, or an earlier 2026.7 marked it done without showing it).
 *   It gets the setup now, to sign in with Tokn, connect models and pick a
 *   look, and then the tour of what's new.
 * - One that went through the setup in a 2026.7 beta gets only the tour of
 *   what's new.
 * - One set up before the IDE had its own tab is asked once which tabs it
 *   wants (shared/tabs.ts tabsPromptDue); the setup has its own Tabs step.
 *

 * `EAON_ONBOARDING=off` skips all of it: the end-to-end suite sets it, since
 * every scenario starts from a fresh profile, and a scenario about the setup
 * sets it back to `on`.
 */
export function noteFirstRun(): void {
  const current = store.getSettings().onboarding
  const version = app.getVersion()
  if (process.env.EAON_ONBOARDING === 'off') {
    if (current.setup === 'pending')
      store.patchSettings({ onboarding: { setup: 'done', tour: 'done', finishedAt: null, whatsNew: WHATS_NEW_RELEASE, tabsAsked: true, placeAsked: true, notesSeen: version } })
    else if (current.whatsNew !== WHATS_NEW_RELEASE || !current.tabsAsked || !current.placeAsked || current.notesSeen !== version)
      store.patchSettings({ onboarding: { ...current, whatsNew: WHATS_NEW_RELEASE, tabsAsked: true, placeAsked: true, notesSeen: version } })
    return
  }
  noteSetup(current)
  keepTabsWhereTheyWere()
}

/**
 * The tabs moved into the sidebar in 2026.7.9. An install set up before then
 * had them in the top bar and never chose otherwise: they stay there, and it
 * is asked once where it wants them (shared/tabs.ts placePromptDue) rather
 * than finding them moved. A setup still to come asks in its own step, and an
 * install that already picked a place keeps it.
 */
function keepTabsWhereTheyWere(): void {
  const { onboarding, general } = store.getSettings()
  if (onboarding.setup === 'pending' || onboarding.placeAsked || general.tabsPlace !== undefined) return
  store.patchSettings({ general: { ...general, tabsPlace: 'top' } })
}

function noteSetup(current: Settings['onboarding']): void {
  const version = app.getVersion()
  // Nothing is new to a fresh install: the popup of what changed comes with its first update.
  if (!existsSync(docPath('settings.json')) && !existsSync(docPath('chats.json'))) {
    store.patchSettings({ onboarding: { ...current, whatsNew: WHATS_NEW_RELEASE, fresh: true, notesSeen: version } })
    return
  }
  // When the what's-new tour is due, it is what's new this time: the popup isn't shown on top of it.
  const saved = savedOnboarding()
  if (saved && 'whatsNew' in saved) {
    // Seen by a build that knows about the what's-new tour: due again only for a later release's.
    if (saved.whatsNew !== null && saved.whatsNew !== WHATS_NEW_RELEASE) store.patchSettings({ onboarding: { ...current, whatsNew: null, notesSeen: version } })
    return
  }
  const setUp = typeof saved?.finishedAt === 'number'
  store.patchSettings({
    onboarding: setUp ? { ...current, whatsNew: null, notesSeen: version } : { setup: 'pending', tour: 'done', finishedAt: null, whatsNew: null, notesSeen: version }
  })
}

/** The setup's state as settings.json has it, or null if it says nothing about it. A file that can't be read counts as an older install's. */
function savedOnboarding(): Partial<Settings['onboarding']> | null {
  try {
    const saved = JSON.parse(readFileSync(docPath('settings.json'), 'utf8')) as Record<string, unknown>
    const onboarding = typeof saved === 'object' && saved !== null ? saved.onboarding : null
    return typeof onboarding === 'object' && onboarding !== null ? (onboarding as Partial<Settings['onboarding']>) : null
  } catch {
    return null
  }
}
