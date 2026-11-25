import { isRemote } from '@shared/adeRemote'
import type { CodeMode } from '@shared/tabs'
import { useApp } from '../state/store'
import { useCode } from '../components/code/codeStore'
import { useAdeSessions } from '../components/code/sessionsStore'

/**
 * Code's two modes for a project (shared/tabs.ts): Chat, an agent coding in
 * a chat, and Terminals, agents side by side in terminals (what was the
 * ADE). Switching keeps the project: Terminals opens on the project Chat is
 * in (its session, or the folder itself the first time), and Chat opens on
 * the project Terminals has open, made a project the first time.
 */

/** The folder of the project Code's Chat is in: the open chat's, else its start page's. */
function chatFolder(): string | null {
  const app = useApp.getState()
  const projectId = app.activeChat()?.projectId ?? app.pendingProjectId
  return app.projects.find((p) => p.id === projectId)?.folder ?? null
}

/** The project folder Terminals has open: its session's project (a worktree's main folder), else the folder. */
function terminalsFolder(): string | null {
  const cwd = useCode.getState().cwd
  if (!cwd) return null
  return useAdeSessions.getState().sessions.find((s) => s.cwd === cwd)?.project ?? cwd
}

/** To `mode`, on the project the mode it leaves is in, or on `to` (a project's folder, from the sidebar). */
export async function switchCodeMode(mode: CodeMode, to?: string): Promise<void> {
  const app = useApp.getState()
  if (mode === 'ade') {
    const folder = to ?? chatFolder()
    // Terminals' own folder first, so the project opened below isn't then replaced by the last one it had.
    await useCode.getState().init()
    if (!useAdeSessions.getState().loaded) await useAdeSessions.getState().load()
    app.setTab('ade')
    if (!folder || terminalsFolder() === folder) return
    const sessions = useAdeSessions.getState().sessions.filter((s) => !s.archivedAt && !s.missing && (s.cwd === folder || s.project === folder))
    const session = sessions.find((s) => s.cwd === folder) ?? sessions[0]
    if (session) await useAdeSessions.getState().open(session)
    else await useCode.getState().openFolder(folder)
    return
  }
  const folder = to ?? terminalsFolder()
  app.setTab('ide')
  // A session on another machine has no folder here for a chat to work in.
  if (!folder || isRemote(folder) || chatFolder() === folder) return
  const project = useApp.getState().projectForFolder(folder)
  useApp.setState({ activeChatId: null, pendingProjectId: project.id, pendingTemporary: false })
}
