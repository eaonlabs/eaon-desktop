/**
 * Which chats a window is running a reply in right now, by chat: a worker
 * waits for a project chat to finish rather than sending into it mid-reply
 * (features/workers/sessions.ts). Kept by the `chat:stream` handler.
 */

const running = new Map<string, Set<string>>()

export function chatRunStarted(chatId: string, messageId: string): void {
  const runs = running.get(chatId) ?? new Set<string>()
  runs.add(messageId)
  running.set(chatId, runs)
}

export function chatRunEnded(chatId: string, messageId: string): void {
  const runs = running.get(chatId)
  if (!runs) return
  runs.delete(messageId)
  if (runs.size === 0) running.delete(chatId)
}

export function chatReplying(chatId: string): boolean {
  return running.has(chatId)
}
