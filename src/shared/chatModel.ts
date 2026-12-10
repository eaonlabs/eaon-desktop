import type { Chat, ChatModelPick, Settings } from './types'
import { isCliEngine } from './engines'

/**
 * Each chat's own model. The model menu used to set one app-wide choice, so
 * switching models in one chat switched every chat in the project with it.
 * Now the open chat keeps what is picked in it (`Chat.modelPick`), and
 * Settings' choice is only the default: what a new chat starts on.
 *
 * Pure, so the store, storeRepair and tests share them.
 */

type DefaultFields = Pick<Settings, 'selectedModelId' | 'selectedProviderId' | 'selectedEngine' | 'selectedEngineModel' | 'adaptiveModel'>

/** The default model, as Settings keeps it. */
export function settingsPick(settings: Partial<DefaultFields>): ChatModelPick {
  return {
    providerId: settings.selectedProviderId ?? null,
    modelId: settings.selectedModelId ?? null,
    engine: settings.selectedEngine ?? null,
    engineModel: settings.selectedEngineModel ?? '',
    adaptive: Boolean(settings.adaptiveModel)
  }
}

/** The Settings fields that make `pick` the default. */
export function pickSettings(pick: ChatModelPick): Required<DefaultFields> {
  return {
    selectedModelId: pick.modelId,
    selectedProviderId: pick.providerId,
    selectedEngine: pick.engine,
    selectedEngineModel: pick.engineModel,
    adaptiveModel: pick.adaptive
  }
}

export function samePick(a: ChatModelPick, b: ChatModelPick): boolean {
  return a.providerId === b.providerId && a.modelId === b.modelId && a.engine === b.engine && a.engineModel === b.engineModel && a.adaptive === b.adaptive
}

/** A chat's model: its own, else the default. */
export function chatPick(chat: Pick<Chat, 'modelPick'> | null | undefined, fallback: ChatModelPick): ChatModelPick {
  return chat?.modelPick ?? fallback
}

/**
 * The chats after `next` is picked in the chat `chatId` (null: a new chat,
 * which only the default reaches). That chat runs on it from now on. The
 * default becomes `next` too, so the next new chat starts on it, and every
 * chat that had no model of its own, which ran on the default `before`,
 * keeps `before` as its own: picking in one chat never moves another.
 * Returns `chats` itself when nothing changes.
 */
export function withModelPick(chats: Chat[], chatId: string | null, before: ChatModelPick, next: ChatModelPick): Chat[] {
  const moved = !samePick(before, next)
  let changed = false
  const out = chats.map((chat) => {
    if (chat.id === chatId) {
      if (chat.modelPick && samePick(chat.modelPick, next)) return chat
      changed = true
      return { ...chat, modelPick: next }
    }
    if (!moved || chat.modelPick) return chat
    changed = true
    return { ...chat, modelPick: before }
  })
  return changed ? out : chats
}

/** A saved pick that's well formed; anything else is dropped (the chat runs on the default). */
export function isModelPick(value: unknown): value is ChatModelPick {
  if (!value || typeof value !== 'object') return false
  const pick = value as Record<string, unknown>
  const text = (v: unknown): boolean => v === null || typeof v === 'string'
  return (
    text(pick.providerId) &&
    text(pick.modelId) &&
    (pick.engine === null || isCliEngine(pick.engine)) &&
    typeof pick.engineModel === 'string' &&
    typeof pick.adaptive === 'boolean'
  )
}
