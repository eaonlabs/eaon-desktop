/**
 * A worker asking one of the user's project chats something
 * (main/features/workers/sessions.ts). Chats are run by the window, so main
 * hands the question to the window in front, which sends it into the chat as
 * a message and answers with the reply once it is written.
 */

export interface ChatAskRequest {
  id: string
  chatId: string
  text: string
}

export interface ChatAskReply {
  id: string
  ok: boolean
  /** The reply's text, when `ok`. */
  text?: string
  error?: string
  /** The chat was replying to something else, so nothing was sent. */
  busy?: boolean
}

/** Whose a pane is when a worker opened or typed into it (TerminalPaneSpec.openedBy, the ADE's touch marker). */
export const WORKER_PANE_REF = 'worker:'

export function workerOfRef(ref: string | null | undefined): string | null {
  return ref?.startsWith(WORKER_PANE_REF) ? ref.slice(WORKER_PANE_REF.length) : null
}
