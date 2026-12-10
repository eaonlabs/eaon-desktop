import { randomUUID } from 'node:crypto'
import type { ChatAskReply, ChatAskRequest } from '@shared/workerSessions'
import type { FeatureContext } from '../types'
import type { ChatAskResult } from './sessions'

/**
 * A worker's question to a project chat (workers/sessions.ts ask_session).
 * The window runs chats, so the question goes to the window in front, which
 * sends it into the chat as the user's composer would and answers with the
 * reply once it is written (renderer components/workers/chatAsks.ts). Running
 * past the wait doesn't stop the chat: its reply carries on in the chat, where
 * the user sees it, and read_session finds it later.
 */
export function createChatAsks(ctx: Pick<FeatureContext, 'ipcMain' | 'getWindow'>): {
  ask: (chatId: string, text: string, signal: AbortSignal, timeoutMs: number) => Promise<ChatAskResult>
} {
  const pending = new Map<string, (result: ChatAskResult) => void>()
  ctx.ipcMain.handle('workers:chat-asked', (_e, reply: ChatAskReply) => {
    const done = reply && typeof reply.id === 'string' ? pending.get(reply.id) : undefined
    if (!done) return
    done(
      reply.ok
        ? { ok: true, text: typeof reply.text === 'string' ? reply.text : '' }
        : { ok: false, error: typeof reply.error === 'string' && reply.error ? reply.error : 'It failed.', ...(reply.busy ? { busy: true } : {}) }
    )
  })

  return {
    ask: (chatId, text, signal, timeoutMs) => {
      const window = ctx.getWindow()
      if (!window || window.isDestroyed()) return Promise.resolve({ ok: false, error: 'Eaon’s window is closed, and a chat only replies in its window. Ask an ADE terminal instead.' })
      const id = randomUUID()
      return new Promise<ChatAskResult>((resolve) => {
        const finish = (result: ChatAskResult): void => {
          if (!pending.has(id)) return
          pending.delete(id)
          clearTimeout(timer)
          signal.removeEventListener('abort', stopped)
          resolve(result)
        }
        const stopped = (): void => finish({ ok: false, error: 'Stopped.' })
        const timer = setTimeout(
          () =>
            finish({
              ok: false,
              error: `no answer within ${Math.round(timeoutMs / 1000)}s. It may still be working (read_session it later), or be waiting for the user to approve something.`
            }),
          timeoutMs
        )
        timer.unref?.()
        pending.set(id, finish)
        signal.addEventListener('abort', stopped, { once: true })
        window.webContents.send('workers:ask-chat', { id, chatId, text } satisfies ChatAskRequest)
      })
    }
  }
}
