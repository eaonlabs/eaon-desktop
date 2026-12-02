import type { JSX } from 'react'
import { ArrowUpRight } from 'lucide-react'
import type { ChatHandoff } from '@shared/types'
import type { WorkerShape } from '@shared/workerLook'
import { useApp } from '../../state/store'
import { useWorkers } from '../workers/workersStore'
import { WorkerFace } from '../workers/WorkerFace'
import { Markdown } from '../agent/Markdown'

/**
 * Work this chat handed to a worker (@Nova in the box, or the agent's team
 * tool), in place of a reply: who has it, whether it has written back, and
 * what it said. The worker's thread, with everything it did on the way, is
 * one click away in Workers.
 */
export function HandoffCard({ handoff }: { handoff: ChatHandoff }): JSX.Element {
  const worker = useWorkers((s) => s.workers.find((w) => w.id === handoff.workerId))
  // Its thread has a turn going: the first, or another after the user wrote to it there.
  const working = useWorkers((s) => Boolean(s.workers.find((x) => x.id === handoff.workerId)?.threads.find((t) => t.id === handoff.threadId)?.runningMessageId))
  const color = worker?.color ?? handoff.workerColor
  const shape = (worker?.shape ?? handoff.workerShape) as WorkerShape | undefined
  const name = worker?.name ?? handoff.workerName

  const open = (): void => {
    const workers = useWorkers.getState()
    workers.select(handoff.workerId)
    if (worker?.threads.some((t) => t.id === handoff.threadId)) workers.selectThread(handoff.workerId, handoff.threadId)
    const app = useApp.getState()
    const tab = app.workspaces.find((w) => w.kind === 'workers')
    if (tab && app.settings?.activeWorkspaceId !== tab.id) app.setWorkspace(tab.id)
    if (app.view !== 'chat') app.setView('chat')
  }

  const state =
    handoff.state === 'failed'
      ? 'couldn’t finish'
      : working
        ? handoff.replies > 0
          ? 'is working on it again'
          : 'is working on it'
        : handoff.state === 'replied'
          ? handoff.replies > 1
            ? `replied (${handoff.replies} times)`
            : 'replied'
          : 'has it'

  return (
    <div className="handoff" data-state={handoff.state} data-working={working || undefined}>
      <div className="handoff__head">
        <WorkerFace color={color} shape={shape} size={22} busy={working} />
        <span className="handoff__who">{name}</span>
        <span className={`handoff__state${working ? ' step-shimmer' : ''}`}>{state}</span>
        <button className="handoff__open" onClick={open} title={worker ? `Open ${name}’s thread for this in Workers` : `${name} is no longer one of your workers`} disabled={!worker}>
          Open
          <ArrowUpRight size={13} strokeWidth={2} />
        </button>
      </div>
      {handoff.reply ? (
        <div className="handoff__reply">
          <Markdown text={handoff.reply} />
        </div>
      ) : handoff.state === 'failed' ? (
        <p className="handoff__note handoff__note--error">{handoff.error ?? 'Its turn ended with an error.'}</p>
      ) : (
        <p className="handoff__note">It works on this in a thread of its own in Workers, with the chat so far. What it writes back shows up here.</p>
      )}
    </div>
  )
}
