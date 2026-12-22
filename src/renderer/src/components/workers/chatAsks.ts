import type { ChatAskRequest } from '@shared/workerSessions'
import { askChat } from '../../lib/askChat'

/**
 * A worker's question to one of the user's project chats (main/features/
 * workers/sessions.ts ask_session). Main hands it to the window in front;
 * this sends it into the chat in the background (lib/askChat.ts), waits for
 * the reply to be written, and answers main with its text. The question and
 * the reply stay in the chat, so the user sees what was asked.
 *
 * A chat already replying gets nothing: the worker is told it's busy and asks
 * again later, so the user's own turn is never cut into.
 */

async function answer(ask: ChatAskRequest): Promise<void> {
  const result = await askChat(ask.chatId, ask.text)
  if (result.ok) return window.api.workers.chatAsked({ id: ask.id, ok: true, text: result.text })
  return window.api.workers.chatAsked({ id: ask.id, ok: false, error: result.error, ...(result.busy ? { busy: true } : {}) })
}

/** Listens for workers' questions to project chats, for as long as the window is open. */
export function installChatAsks(): () => void {
  return window.api.workers.onAskChat((ask) => {
    void answer(ask).catch((error) => console.error('worker chat ask failed', error))
  })
}
