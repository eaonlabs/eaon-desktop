import type { JSX } from 'react'
import { DotMatrix, useElapsed } from '../agent/Loaders'

/**
 * The wait between sending and the reply's first word, as one small pill: the
 * transcript's dot matrix rippling, and a label that rolls on to the next
 * phrase as the wait gets longer, so a slow model reads as working rather
 * than stuck. The time itself is on the turn's "Working for" line above it.
 * `label` replaces the phrases; it rolls in the same way when it changes.
 */
const PHASES: { after: number; text: string }[] = [
  { after: 0, text: 'Thinking' },
  { after: 8, text: 'Thinking it through' },
  { after: 25, text: 'Still working on it' },
  { after: 60, text: 'Taking longer than usual' }
]

export function ThinkingPill({ since, label }: { since: number; label?: string }): JSX.Element {
  const seconds = Math.floor(useElapsed(since) / 1000)
  const text = label ?? [...PHASES].reverse().find((phase) => seconds >= phase.after)!.text
  return (
    // data-loading marks a reply still on its way, for whatever waits on it to end.
    <div className="thinking-pill" data-loading role="status" aria-live="polite" aria-label={text}>
      <DotMatrix motion="think" size={13} />
      {/* Keyed by its text: a new phrase rolls in from below as the old one leaves. */}
      <span className="thinking-pill__label" aria-hidden>
        <span key={text} className="thinking-pill__text step-shimmer">
          {text}
        </span>
      </span>
    </div>
  )
}
