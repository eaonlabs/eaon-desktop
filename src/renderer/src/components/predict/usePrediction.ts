import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { useApp } from '../../state/store'
import { consumePrediction, shouldPredict, type PredictSurface } from '@shared/predict'
import type { ChatMessage } from '@shared/types'

/** How long typing pauses before a prediction is asked for. */
const PAUSE_MS = 260

/**
 * The last few turns of a conversation as the prediction's context: "user: …"
 * and "assistant: …" lines, the text alone (no reasoning, no tool calls).
 */
export function conversationLines(messages: readonly ChatMessage[], count = 6): string[] {
  const lines: string[] = []
  for (let i = messages.length - 1; i >= 0 && lines.length < count; i--) {
    const m = messages[i]
    if (m.role === 'system') continue
    const text = m.parts
      .map((p) => (p.type === 'text' ? p.text : ''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
    if (text) lines.unshift(`${m.role}: ${text.length > 600 ? `${text.slice(0, 600)}…` : text}`)
  }
  return lines
}

export interface PredictionOptions {
  surface: PredictSurface
  /** The box asking; a newer request from it ends the one before. */
  id: string
  text: string
  setText: (text: string) => void
  textarea: RefObject<HTMLTextAreaElement | null>
  /** False while something else owns the keys and the caret (a menu, dictation, a read-only box). */
  active: boolean
  /** The conversation so far, read when a prediction is asked for. */
  context: () => string[]
  /** Who the message is for. */
  to?: string
}

export interface PredictionState {
  /** What shows in grey after the caret; null when nothing does. */
  ghost: string | null
  /** Call first in the textarea's onKeyDown: Tab takes the prediction, → its next word, Esc hides it. True when it used the key. */
  onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => boolean
  /** Writes the prediction in, as Tab does. */
  accept: () => void
}

/** The next word of a prediction, with the space before it: what → takes. */
function nextWord(ghost: string): string {
  return ghost.match(/^\s*\S+/)?.[0] ?? ghost
}

/**
 * Predictive text for a message box (shared/predict.ts): once typing pauses
 * with the caret at the end, the next few words are asked for; they stay
 * while what is typed matches them, and Tab writes them in.
 */
export function usePrediction(options: PredictionOptions): PredictionState {
  const { surface, id, text, setText, textarea, active } = options
  const enabled = useApp((s) => s.settings?.predict?.enabled ?? false)
  const [held, setHeld] = useState<{ base: string; text: string } | null>(null)
  const [atEnd, setAtEnd] = useState(false)
  const [hiddenFor, setHiddenFor] = useState<string | null>(null)
  const latest = useRef({ text, options })
  latest.current = { text, options }
  const asked = useRef(0)

  // Whether the caret sits at the end of the text, in a focused box: the only place a prediction shows.
  useEffect(() => {
    const node = textarea.current
    if (!node) return
    const check = (): void => {
      setAtEnd(document.activeElement === node && node.selectionStart === node.selectionEnd && node.selectionEnd === node.value.length)
    }
    const later = (): void => void requestAnimationFrame(check)
    check()
    const events = ['focus', 'blur', 'keyup', 'mouseup', 'input', 'select'] as const
    for (const name of events) node.addEventListener(name, later)
    document.addEventListener('selectionchange', later)
    return () => {
      for (const name of events) node.removeEventListener(name, later)
      document.removeEventListener('selectionchange', later)
    }
  }, [textarea])

  const standing = held && text.startsWith(held.base) ? consumePrediction(held.text, text.slice(held.base.length)) : null

  useEffect(() => {
    if (standing) return
    if (held) setHeld(null)
    if (!enabled || !active || !shouldPredict(text)) {
      asked.current++
      return
    }
    const timer = window.setTimeout(() => {
      const ask = ++asked.current
      const { options: o } = latest.current
      void window.api.predict
        .next({ surface, key: id, text, context: o.context(), ...(o.to ? { to: o.to } : {}) })
        .then((prediction) => {
          if (ask !== asked.current || !prediction) return
          // Typed on while it was asked: kept if what was typed matches its start.
          const now = latest.current.text
          if (!now.startsWith(text) || !consumePrediction(prediction.text, now.slice(text.length))) return
          setHeld({ base: text, text: prediction.text })
        })
        .catch(() => undefined)
    }, PAUSE_MS)
    return () => window.clearTimeout(timer)
    // `held` is read, not watched: clearing it must not ask again.
  }, [text, enabled, active, surface, id, standing !== null])

  // A box that goes away ends its request.
  useEffect(() => () => void window.api.predict.cancel(id).catch(() => undefined), [id])

  const ghost = enabled && active && atEnd && standing && hiddenFor !== text ? standing : null

  const write = useCallback(
    (piece: string) => {
      const node = textarea.current
      const next = latest.current.text + piece
      setText(next)
      requestAnimationFrame(() => {
        if (!node) return
        node.setSelectionRange(next.length, next.length)
        // A long box scrolls to keep the caret in view.
        node.scrollTop = node.scrollHeight
      })
    },
    [setText, textarea]
  )

  const accept = useCallback(() => {
    if (ghost) write(ghost)
  }, [ghost, write])

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (!ghost || event.nativeEvent.isComposing || event.metaKey || event.ctrlKey || event.altKey) return false
    if (event.key === 'Tab' && !event.shiftKey) {
      event.preventDefault()
      write(ghost)
      return true
    }
    if (event.key === 'ArrowRight' && !event.shiftKey) {
      event.preventDefault()
      write(nextWord(ghost))
      return true
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      setHiddenFor(text)
      return true
    }
    return false
  }

  return { ghost, onKeyDown, accept }
}

/** Remembers a sent message to predict from (main/features/predict.ts). */
export function learnSent(text: string): void {
  if (!useApp.getState().settings?.predict?.enabled) return
  void window.api.predict.learn(text).catch(() => undefined)
}
