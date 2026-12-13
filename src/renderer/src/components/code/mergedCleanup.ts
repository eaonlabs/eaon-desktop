import { useEffect } from 'react'
import { CLEANUP_EVERY_MS, CLEANUP_FIRST_MS, cleanedNotice, mayCleanUp } from '@shared/adeCleanup'
import { sessionTitle, type AdeSession } from '@shared/adeSessions'
import { useApp } from '../../state/store'
import { useCode } from './codeStore'
import { useTerminals } from './terminal/terminalStore'
import { paneLife, useAdeSessions } from './sessionsStore'
import { notify } from '../Notice'

/**
 * Settings → ADE → "Clean up merged worktrees" (shared/adeCleanup.ts): every
 * few minutes, each session whose pull request has merged has its worktree
 * removed, the way Remove session with "Delete its worktree" does: its
 * terminals end, git removes the folder, the branch stays. Mounted once, for
 * the whole window.
 */

/** Sessions git wouldn't remove this run (it said why once): not tried again until Eaon restarts. */
const refused = new Set<string>()

/** Whether the window still sees nothing that rules the session out (it may have been opened while main looked, or the setting turned off). */
function stillIdle(session: AdeSession): boolean {
  if (!useApp.getState().settings?.ade.cleanMergedWorktrees) return false
  const panes = (useTerminals.getState().layout[session.cwd] ?? []).map((p) => paneLife(p.id))
  return mayCleanUp(session, panes, { current: useCode.getState().cwd === session.cwd, now: Date.now() })
}

/** One look over the sessions: removes the merged ones' worktrees; what was removed. */
export async function cleanMergedWorktrees(): Promise<{ title: string; pr: number }[]> {
  // The ADE may not have been opened yet this launch: its sessions are read the way opening it would.
  if (!useAdeSessions.getState().loaded) await useAdeSessions.getState().load()
  const { loaded, sessions } = useAdeSessions.getState()
  if (!loaded) return []
  const done: { title: string; pr: number }[] = []
  for (const session of sessions) {
    if (refused.has(session.id) || !stillIdle(session)) continue
    const verdict = await window.api.ade.merged(session.id).catch(() => null)
    if (!verdict?.merged || !stillIdle(session)) continue
    const failed = await useAdeSessions.getState().remove(session, true)
    if (failed) {
      refused.add(session.id)
      continue
    }
    done.push({ title: sessionTitle(session), pr: verdict.pr })
  }
  return done
}

export function useAdeMergedCleanup(): void {
  const on = useApp((s) => s.settings?.ade.cleanMergedWorktrees ?? false)
  useEffect(() => {
    if (!on) return
    let looking = false
    const look = async (): Promise<void> => {
      if (looking) return
      looking = true
      try {
        const done = await cleanMergedWorktrees()
        if (done.length > 0) notify(cleanedNotice(done), 'done')
      } catch {
        /* the next look tries again */
      } finally {
        looking = false
      }
    }
    const first = window.setTimeout(() => void look(), CLEANUP_FIRST_MS)
    const timer = window.setInterval(() => void look(), CLEANUP_EVERY_MS)
    return () => {
      window.clearTimeout(first)
      window.clearInterval(timer)
    }
  }, [on])
}
