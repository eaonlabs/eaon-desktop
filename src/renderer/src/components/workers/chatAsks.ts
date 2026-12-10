import type { ChatMessage } from '@shared/types'
import type { ChatAskRequest } from '@shared/workerSessions'
import { useApp } from '../../state/store'

/**
 * A worker's question to one of the user's project chats (main/features/
 * workers/sessions.ts ask_session). Main hands it to the window in front;
 * this sends it into the chat as a message, in the background, the way a
 * queued message is sent (the chat isn't opened and the view doesn't move),
 * waits for the reply to be written, and answers main with its text. The
 * question and the reply stay in the chat, so the user sees what was asked.
 *
 * A chat already replying gets nothing: the worker is told it's busy and asks
 * again later, so the user's own turn is never cut into.
 */

const replyText = (message: ChatMessage | undefined): string =>
  (message?.parts ?? [])
    .flatMap((part) => (part.type === 'text' ? [part.text] : []))
    .join('\n\n')
    .trim()

async function answer(ask: ChatAskRequest): Promise<void> {
  const app = useApp.getState()
  const chat = app.chats.find((c) => c.id === ask.chatId)
  if (!chat) return window.api.workers.chatAsked({ id: ask.id, ok: false, error: 'That chat is gone.' })
  if (app.runs[chat.id]) return window.api.workers.chatAsked({ id: ask.id, ok: false, busy: true, error: 'It’s replying to something else.' })
  const before = new Set(chat.messages.map((m) => m.id))
  try {
    await app.send(ask.text, { chatId: chat.id })
    // A reply the send started and is still writing (an engine's, a goal's next step): wait for it to end.
    const running = useApp.getState().runs[chat.id]
    if (running) {
      await new Promise<void>((resolve) => {
        const off = useApp.subscribe((s) => {
          if (s.runs[chat.id] === running) return
          off()
          resolve()
        })
      })
    }
  } catch (error) {
    return window.api.workers.chatAsked({ id: ask.id, ok: false, error: error instanceof Error ? error.message : String(error) })
  }
  const after = useApp.getState().chats.find((c) => c.id === chat.id)
  const reply = after?.messages.filter((m) => !before.has(m.id) && m.role === 'assistant').at(-1)
  if (!reply) return window.api.workers.chatAsked({ id: ask.id, ok: false, error: 'It didn’t reply.' })
  if (reply.error) return window.api.workers.chatAsked({ id: ask.id, ok: false, error: reply.error })
  return window.api.workers.chatAsked({ id: ask.id, ok: true, text: replyText(reply) || '(It replied without any text: it may have only made changes.)' })
}

/** Listens for workers' questions to project chats, for as long as the window is open. */
export function installChatAsks(): () => void {
  return window.api.workers.onAskChat((ask) => {
    void answer(ask).catch((error) => console.error('worker chat ask failed', error))
  })
}
