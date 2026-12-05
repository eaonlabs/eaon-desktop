import type { Feature } from './types'
import { createWorkersService, type WorkersService } from './workers/service'
import { registerSetupFileDialogs } from './workers/files'
import { sessionsToolSource } from './workers/sessions'
import { createChatAsks } from './workers/chatAsks'
import { terminalsFeature } from './terminals'
import { registerToolSource } from '../agent/tools'
import { chatReplying } from '../chatRuns'
import { store } from '../store'

/**
 * Eaon Workers: always-on agents with one endless thread each, that wake on
 * mail from the user or each other and on heartbeats they schedule
 * themselves. The engine (`workers/engine.ts`) decides when a worker runs, the
 * runner (`workers/runner.ts`) runs one turn headlessly, `workers/tools.ts`
 * is how workers reach each other, `workers/sessions.ts` how they reach the
 * user's coding sessions, and the service connects it all to storage, the
 * window and IPC. Main owns workers, so they keep working with no window open.
 */

let service: WorkersService | null = null

/** The running service, for features built on workers (chat apps). Null before registration. */
export function workersService(): WorkersService | null {
  return service
}

export const workersFeature: Feature = {
  id: 'workers',
  register: (ctx) => {
    service = createWorkersService(ctx)
    // Load before the IPC exists, so the renderer's first `workers:list` sees them.
    service.start()
    service.registerIpc()
    registerSetupFileDialogs(ctx)
    // The coding agents in the ADE's terminals and the project chats, for a worker that needs their context.
    const chatAsks = createChatAsks(ctx)
    registerToolSource(
      sessionsToolSource({
        terminals: terminalsFeature.agentHost,
        agentIn: terminalsFeature.agentIn,
        chats: () => store.getChats(),
        projects: () => store.getProjects(),
        replying: (chat) => chatReplying(chat.id),
        askChat: chatAsks.ask,
        workerName: (id) => service?.engine.list().find((w) => w.id === id)?.name ?? null
      })
    )
  },
  dispose: () => service?.stop()
}
