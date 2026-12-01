import { useMemo, useState, type JSX } from 'react'
import type { Chat } from '@shared/types'
import { compactTokens } from '../chat/ContextMeter'
import { WINDOW_PARTS, windowFill, type WindowPart } from './chatInsightsData'

/**
 * How full the model's context is: one slim bar, a segment for each part that
 * fills it and the empty rest of the window behind them. Hovering a row of the
 * legend lights its segment and dims the others; clicking it keeps it lit.
 * The total is the provider's own count of the latest request when there is
 * one. The split by part never is: Eaon doesn't record one, so it is
 * estimated from the chat's text the way the context meter estimates it
 * (state/contextUse.ts), fitted to that total. The "≈" says so, and the
 * legend's tooltip says how.
 */

/** Past this share of the window the figures turn amber: room is running short. */
const HIGH = 0.8
const ESTIMATE_NOTE =
  'Estimated from the chat’s text (about 3.6 characters a token) and fitted to the total. What the text doesn’t account for is the system prompt and tools.'

export function ContextWindow({
  chat,
  contextWindow,
  modelName,
  onNewChat
}: {
  chat: Chat
  contextWindow: number | undefined
  modelName: string | null
  onNewChat: () => void
}): JSX.Element {
  // Estimating walks the whole chat, so only when its messages change.
  const messages = chat.messages
  const summary = chat.summary
  const fill = useMemo(() => windowFill(chat, contextWindow), [messages, summary, contextWindow]) // eslint-disable-line react-hooks/exhaustive-deps
  // Hovered previews a part; pinned keeps one lit after a click.
  const [hovered, setHovered] = useState<WindowPart | null>(null)
  const [pinned, setPinned] = useState<WindowPart | null>(null)
  const lit = hovered ?? pinned

  const head = (
    <header className="ci-sec__head">
      <h3 className="ci-sec__title">Context window</h3>
      {modelName && (
        <span className="ci-sec__meta" title={`The model chosen for the next message: ${modelName}`}>
          {modelName}
        </span>
      )}
    </header>
  )

  if (!fill) {
    return (
      <section className="ci-sec" aria-label="Context window">
        {head}
        <p className="ci-empty">Nothing measured yet. Once a reply reports its tokens, this shows how full the model’s context is.</p>
      </section>
    )
  }

  const high = fill.share !== null && fill.share >= HIGH
  const tone = fill.over ? 'over' : high ? 'warn' : undefined
  const percent = fill.share !== null ? Math.round(fill.share * 100) : null
  const parts = WINDOW_PARTS.filter((p) => fill.parts[p.key] >= 1)
  const whole = Math.max(fill.window ?? fill.used, fill.used, 1)
  const counted = fill.counted ? 'as the provider counted the latest request' : 'estimated from the chat’s text'

  return (
    <section className="ci-sec" aria-label="Context window">
      {head}
      <div className="ci-figure">
        <span className="ci-figure__big" title={`${Math.round(fill.used).toLocaleString()} tokens, ${counted}`}>
          {fill.counted ? '' : '≈'}
          {compactTokens(fill.used)}
        </span>
        <span className="ci-figure__sub">{fill.window ? `of ${compactTokens(fill.window)}` : 'tokens'}</span>
        {percent !== null && (
          <span className="ci-figure__end" data-tone={tone}>
            {percent}%
          </span>
        )}
      </div>

      <div
        className="ci-meter"
        role="img"
        aria-label={`${percent !== null ? `${percent}% of the context window used. ` : ''}${parts.map((p) => `${p.label} about ${compactTokens(fill.parts[p.key])}`).join(', ')}.`}
      >
        {parts.map((p) => (
          <span key={p.key} className="ci-meter__part" data-part={p.key} data-dim={(lit !== null && lit !== p.key) || undefined} style={{ width: `${(fill.parts[p.key] / whole) * 100}%` }} />
        ))}
      </div>

      <ul className="ci-legend" aria-label="What fills the context, estimated" title={ESTIMATE_NOTE}>
        {parts.map((p) => (
          <li key={p.key}>
            <button
              type="button"
              className="ci-legend__row"
              aria-pressed={pinned === p.key}
              onMouseEnter={() => setHovered(p.key)}
              onMouseLeave={() => setHovered(null)}
              onFocus={() => setHovered(p.key)}
              onBlur={() => setHovered(null)}
              onClick={() => setPinned(pinned === p.key ? null : p.key)}
            >
              <span className="ci-dot" data-part={p.key} aria-hidden />
              <span className="ci-legend__label">{p.label}</span>
              <span className="ci-legend__count">≈{compactTokens(fill.parts[p.key])}</span>
            </button>
          </li>
        ))}
      </ul>

      <div className="ci-sec__foot">
        <span className="ci-left" data-tone={tone}>
          {fill.left === null
            ? 'Window size not reported'
            : fill.over
              ? `${compactTokens(fill.used - (fill.window ?? 0))} over the window`
              : `${compactTokens(fill.left)} left`}
        </span>
        <button type="button" className="ci-link" onClick={onNewChat} title="Start a fresh chat with an empty context">
          Start a new chat
        </button>
      </div>
    </section>
  )
}
