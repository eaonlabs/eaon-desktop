import type { Chat } from './types'

/**
 * Carrying on after a quit: work that Eaon's last quit (or a crash) cut off
 * mid-task picks up again when Eaon opens, under Settings → General → Carry
 * on interrupted work. Workers have long done this for their own runs
 * (main/features/workers/engine.ts); this does the same for the rest.
 *
 * - An agent in an ADE terminal (main/features/terminals.ts) comes back in
 *   its own conversation, as every pane does, and is started with the line
 *   below as its task. The pane's record (terminals/paneRecords.ts) says
 *   whether its agent was at work when Eaon closed.
 * - A chat whose last reply was still being written (marked `interrupted`)
 *   gets the line below as a new message. Main picks the chats, and hands
 *   each to one window only, however many windows open.
 *
 * Each is carried on once, and only within a day: work cut off longer ago
 * than that is left for the person to pick up, rather than starting unasked.
 */

export const CARRY_ON_MS = 24 * 60 * 60_000

/** What an agent cut off mid-task is told. One line: a terminal's agent gets it on its command line. */
export const CARRY_ON_PROMPT =
  'Eaon closed while you were working and cut your last turn short. Pick up where you left off. A command or edit that was running then may or may not have finished, so check before repeating it. If the task was already done, say so and stop.'

/**
 * The chats to carry on: those whose last message is a reply a quit or a
 * crash cut off before `launchedAt` (this run's start), within the day.
 * Not one the person stopped, one that ended in an error, or one some window
 * is still writing (`live`). A reply cut off later than `launchedAt` was cut
 * off by a window closing or reloading, not by Eaon closing, and is left be.
 */
export function chatsToCarryOn(chats: Chat[], launchedAt: number, now: number, live: ReadonlySet<string>): string[] {
  const out: string[] = []
  for (const chat of chats) {
    if (!chat || chat.archived || chat.temporary || !Array.isArray(chat.messages)) continue
    const last = chat.messages[chat.messages.length - 1]
    if (!last || last.role !== 'assistant' || last.interrupted !== true || last.stopped || last.error) continue
    if (live.has(last.id) || typeof last.createdAt !== 'number') continue
    if (last.createdAt >= launchedAt || now - last.createdAt > CARRY_ON_MS) continue
    out.push(chat.id)
  }
  return out
}
