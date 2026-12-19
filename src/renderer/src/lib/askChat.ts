import type { ChatMessage } from '@shared/types'
import { useApp } from '../state/store'

/**
 * Sends a message into one of the user's chats from outside it, in the
 * background, the way a queued message is sent (the chat isn't opened and
 * the view doesn't move), waits for the reply to be written, and gives back
 * its text. The message and the reply stay in the chat, so the user sees
 * what was asked. A worker's question to a project chat (components/workers/
 * chatAsks.ts) and a voice call from a chat (components/call/) go this way.
 */

export type ChatAnswer = { ok: true; text: string } | { ok: false; error: string; busy?: boolean }

/** A reply's words, without its tool calls and the rest. */
export const replyText = (message: ChatMessage | undefined): string =>
  (message?.parts ?? [])
    .flatMap((part) => (part.type === 'text' ? [part.text] : []))
    .join('\n\n')
    .trim()

/** Resolves once `chatId` has no reply running (at once if it has none). */
export function whenIdle(chatId: string): Promise<void> {
  if (!useApp.getState().runs[chatId]) return Promise.resolve()
  return new Promise<void>((resolve) => {
    const off = useApp.subscribe((s) => {
      if (s.runs[chatId]) return
      off()
      resolve()
    })
  })
}

/**
 * Asks `chatId` and waits for its reply. A chat already replying to
 * something either answers busy (`wait` off: a worker asks again later, so
 * the user's own turn is never cut into) or is waited for first (`wait` on).
 */
export async function askChat(chatId: string, text: string, { wait = false }: { wait?: boolean } = {}): Promise<ChatAnswer> {
  if (wait) await whenIdle(chatId)
  const app = useApp.getState()
  const chat = app.chats.find((c) => c.id === chatId)
  if (!chat) return { ok: false, error: 'That chat is gone.' }
  if (app.runs[chat.id]) return { ok: false, busy: true, error: 'It’s replying to something else.' }
  const before = new Set(chat.messages.map((m) => m.id))
  try {
    await app.send(text, { chatId: chat.id })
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
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
  const after = useApp.getState().chats.find((c) => c.id === chat.id)
  const reply = after?.messages.filter((m) => !before.has(m.id) && m.role === 'assistant').at(-1)
  if (!reply) return { ok: false, error: 'It didn’t reply.' }
  if (reply.error) return { ok: false, error: reply.error }
  return { ok: true, text: replyText(reply) || '(It replied without any text: it may have only made changes.)' }
}
