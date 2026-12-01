import { useEffect, useMemo, useState, type JSX } from 'react'
import { FilePen, MessageSquare, RotateCcw } from 'lucide-react'
import type { Chat } from '@shared/types'
import { useApp } from '../../state/store'
import { editPlan } from '../../state/chatEdits'
import { toolPartChanges } from '../agent/ToolCall'
import { checkpoints, clock, dollars, turnName, type InsightTurn } from './chatInsightsData'

/**
 * The points this chat can go back to, on a line. In a coding chat that is
 * every reply that changed files (main checkpoints the folder around each
 * one, main/features/chatCheckpoints.ts); in any other chat, every reply.
 * Clicking a point scrolls the conversation to it.
 *
 * Going back uses what the conversation already has, nothing new: "Edit from
 * here" on the message after that point (the store's `editMessage`). It opens
 * that message in the message box with the usual editing bar, and nothing
 * changes until it is sent. In a coding chat the bar's "Undo file changes"
 * puts the files back as they were at this point (rewindFiles, with its own
 * error shown there); Cancel or Esc leaves everything as it was.
 */

/** Files each reply changed: by its checkpoints where it has them, by its edit calls where it doesn't. */
function useFilesChanged(turns: InsightTurn[], folder: string | null, coding: boolean): Record<string, number> {
  const byEdits = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const turn of turns) counts[turn.id] = new Set(toolPartChanges(turn.toolParts).map((change) => change.file)).size
    return counts
  }, [turns])
  // An agent that changes files with commands (`sed -i`, a script) leaves no edit call; the checkpoints see those too.
  const ids = coding && folder ? turns.filter((t) => !t.running && t.toolParts.length > 0).map((t) => t.id) : []
  const key = folder ? `${folder}\n${ids.join(',')}` : ''
  const [byDisk, setByDisk] = useState<{ key: string; counts: Record<string, number> } | null>(null)
  useEffect(() => {
    if (!folder || ids.length === 0) return
    let live = true
    window.api.chatCode
      .replyDiffs(folder, ids)
      .then((all) => {
        if (!live) return
        const counts: Record<string, number> = {}
        for (const [id, files] of Object.entries(all)) if (Array.isArray(files)) counts[id] = files.length
        setByDisk({ key, counts })
      })
      // Without checkpoints (outside git, an older chat) the edit calls' counts stand.
      .catch(() => live && setByDisk({ key, counts: {} }))
    return () => {
      live = false
    }
    // Asked again when the folder or the replies change, by the key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return useMemo(() => ({ ...byEdits, ...(byDisk?.key === key ? byDisk.counts : {}) }), [byEdits, byDisk, key])
}

/** Brings a reply into view: its question's row, as the minimap does (chat/Minimap.tsx). */
function scrollToTurn(turn: InsightTurn): void {
  if (!turn.askedId) return
  const row = document.querySelector<HTMLElement>(`.thread [data-user-message="${CSS.escape(turn.askedId)}"]`)
  const thread = row?.closest<HTMLElement>('.thread')
  if (!row || !thread) return
  const offset = row.getBoundingClientRect().top - thread.getBoundingClientRect().top
  thread.scrollBy({ top: offset - 56, behavior: document.body.dataset.reduceMotion === 'on' ? 'auto' : 'smooth' })
}

export function ChatCheckpoints({
  chat,
  turns,
  costs,
  coding,
  folder,
  busy,
  onRewind
}: {
  chat: Chat
  turns: InsightTurn[]
  costs: Record<string, number | null>
  coding: boolean
  folder: string | null
  /** A reply is being written: going back waits until it ends. */
  busy: boolean
  /** Called after the message box has been handed a message to edit, so the panel can step aside. */
  onRewind: () => void
}): JSX.Element {
  const files = useFilesChanged(turns, folder, coding)
  const points = useMemo(() => checkpoints(turns, files, coding), [turns, files, coding])
  const known = points.map((p) => costs[p.turn.id]).filter((c): c is number => typeof c === 'number')
  const cost = known.length > 0 ? known.reduce((a, b) => a + b, 0) : null

  const rewind = (turn: InsightTurn): void => {
    if (!turn.nextAskId) return
    useApp.getState().editMessage(turn.nextAskId)
    onRewind()
  }
  // Whether the message after a point can be edited now: the user's own, and no tool call still running.
  const canRewind = (turn: InsightTurn): boolean => !busy && turn.nextAskId !== null && editPlan(chat, turn.nextAskId) !== null
  const rewindTitle = coding
    ? 'Go back to here: opens your next message to edit. Turn on “Undo file changes” there to put the files back as they were after this reply. Nothing changes until you send.'
    : 'Go back to here: opens your next message to edit. Sending replaces it and every reply after it.'

  return (
    <section className="ci-card ci-card--points" aria-label="Checkpoints">
      <div className="ci-card__head">
        <h3 className="ci-card__title">
          Checkpoints
          <span className="ci-card__title-fine" title={chat.title}>
            {chat.title}
          </span>
        </h3>
        <span className="ci-card__meta">
          {points.length} {points.length === 1 ? 'checkpoint' : 'checkpoints'}
          {cost !== null ? ` · ${dollars(cost)}` : ''}
        </span>
      </div>

      {points.length === 0 ? (
        <p className="ci-empty">{coding ? 'No reply has changed files yet.' : 'No finished replies yet.'}</p>
      ) : (
        <ol className="ci-points">
          {points.map(({ turn, files: count }) => (
            <li key={turn.id} className="ci-point" data-undone={turn.undone || undefined}>
              <span className="ci-point__dot" aria-hidden />
              <button
                type="button"
                className="ci-point__main"
                disabled={!turn.askedId}
                onClick={() => scrollToTurn(turn)}
                title={`Show reply ${turn.number} in the conversation`}
              >
                <span className="ci-point__icon" aria-hidden>
                  {count > 0 ? <FilePen size={13} strokeWidth={1.9} /> : <MessageSquare size={13} strokeWidth={1.9} />}
                </span>
                <span className="ci-point__label">{turnName(turn)}</span>
                {count > 0 && (
                  <span className="ci-chip ci-chip--sm">
                    {count} {count === 1 ? 'file' : 'files'}
                  </span>
                )}
                {turn.undone && <span className="ci-chip ci-chip--sm ci-chip--muted">Undone</span>}
                <span className="ci-point__time" title={turn.finishedAt ? `Took ${clock(turn.ms ?? 0)} · finished ${new Date(turn.finishedAt).toLocaleString()}` : undefined}>
                  {turn.ms !== null ? clock(turn.ms) : '—'}
                </span>
              </button>
              {turn.nextAskId && (
                <button
                  type="button"
                  className="ci-icon-btn"
                  disabled={!canRewind(turn)}
                  onClick={() => rewind(turn)}
                  aria-label={`Go back to reply ${turn.number}`}
                  title={busy ? 'Wait for the reply to finish' : rewindTitle}
                >
                  <RotateCcw size={13} strokeWidth={1.9} />
                </button>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
