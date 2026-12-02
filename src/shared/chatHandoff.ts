import type { Chat, ChatHandoff, ChatHandoffUpdate, ChatMessage } from './types'

/**
 * Work handed from a chat to a worker (@Nova in the message box, or the chat
 * agent's team tool), and its replies coming back. Main keeps each hand-off
 * and tells the windows when the worker writes back; each window puts the
 * card in its chat by the same rules here, so two windows make the same card
 * and a window that was closed catches up when it opens.
 */

/** Most of a reply kept on the card; the whole of it is in the worker's thread. */
export const HANDOFF_REPLY_CHARS = 20_000
/** How much of the chat the worker is given, most recent last. */
const RECENT_CHARS = 6000
const RECENT_MESSAGE_CHARS = 1500

const clip = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max)}…` : text)

/** A message's words: its text parts, joined. */
export function messageWords(message: Pick<ChatMessage, 'parts'>): string {
  return message.parts
    .map((part) => (part.type === 'text' ? part.text : ''))
    .join('')
    .trim()
}

/** What was said in the chat before the hand-off, for the worker: the latest messages that fit, oldest first. */
export function recentForHandoff(messages: readonly ChatMessage[]): string {
  const lines: string[] = []
  let size = 0
  for (const message of [...messages].reverse()) {
    if (message.role !== 'user' && message.role !== 'assistant') continue
    const words = message.handoff ? `(Handed to ${message.handoff.workerName}: ${message.handoff.task})` : messageWords(message)
    if (!words) continue
    const line = `${message.role === 'user' ? 'User' : 'Assistant'}: ${clip(words, RECENT_MESSAGE_CHARS)}`
    if (size + line.length > RECENT_CHARS) break
    lines.unshift(line)
    size += line.length
  }
  return lines.join('\n\n')
}

/**
 * What a worker is told about a job handed to it from a chat, beside the
 * user's own words (which are all its thread shows): where it came from, and
 * that what it writes goes back there.
 */
export function handoffNote(from: { chatTitle: string; cwd?: string | null }): string {
  const where = from.cwd ? `a coding session ("${from.chatTitle}") in ${from.cwd}` : `a chat ("${from.chatTitle}")`
  return `(The user handed this to you from ${where}. What you write in this thread goes back to that chat, so finish with a reply that has the result in it.${
    from.cwd ? ` If it is about that project, work in ${from.cwd}.` : ''
  })`
}

/** What the chat's own model reads in place of the card: who has it, and what it said back. */
export function handoffText(handoff: ChatHandoff): string {
  if (handoff.state === 'failed') return `Handed to ${handoff.workerName} (one of the user's workers), whose turn on it failed: ${handoff.error ?? 'no reason given'}.`
  if (handoff.state === 'working' || !handoff.reply) return `Handed to ${handoff.workerName} (one of the user's workers), who is working on it.`
  return `${handoff.workerName} (one of the user's workers) replied:\n\n${handoff.reply}`
}

/** The card's message, as every window makes it. */
export function handoffMessage(update: ChatHandoffUpdate): ChatMessage {
  return { id: update.messageId, role: 'assistant', parts: [{ type: 'text', text: handoffText(update.handoff) }], createdAt: update.at, handoff: update.handoff }
}

const sameHandoff = (a: ChatHandoff | undefined, b: ChatHandoff): boolean =>
  Boolean(a) && a!.state === b.state && a!.replies === b.replies && a!.reply === b.reply && a!.error === b.error

/**
 * The chats with the update in: the card changed where it is, or added at
 * the end of its chat. Null when nothing changes (the chat is gone, or this
 * window has it already), so nothing is saved for nothing.
 */
export function applyHandoffUpdate(chats: readonly Chat[], update: ChatHandoffUpdate): Chat[] | null {
  const chat = chats.find((c) => c.id === update.chatId)
  if (!chat) return null
  const index = chat.messages.findIndex((m) => m.id === update.messageId || m.handoff?.id === update.handoff.id)
  if (index >= 0 && sameHandoff(chat.messages[index].handoff, update.handoff)) return null
  const card = handoffMessage(update)
  const messages =
    index >= 0 ? chat.messages.map((m, i) => (i === index ? { ...card, id: m.id, createdAt: m.createdAt } : m)) : [...chat.messages, card]
  const changed: Chat = { ...chat, messages, updatedAt: Math.max(chat.updatedAt, update.at) }
  return chats.map((c) => (c === chat ? changed : c))
}

/** What a worker's reply says, for the card: its text, cut to size. */
export function replyForCard(message: Pick<ChatMessage, 'parts'>): string {
  return clip(messageWords(message), HANDOFF_REPLY_CHARS)
}
