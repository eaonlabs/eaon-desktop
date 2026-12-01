import { useMemo, useState, type JSX } from 'react'
import { ArrowRight } from 'lucide-react'
import type { Chat } from '@shared/types'
import { compactTokens } from '../chat/ContextMeter'
import { WINDOW_PARTS, windowCells, windowFill, type WindowPart } from './chatInsightsData'

/**
 * How full the model's context is, drawn as a field of small cells: each one
 * a slice of the window, coloured by what fills it, the empty ones dim.
 * Hovering a row of the legend lights its cells and dims the rest; clicking
 * it keeps them lit. The total is the provider's own count of the latest
 * request when there is one. The split by part never is: Eaon doesn't record
 * one, so it is estimated from the chat's text the way the context meter
 * estimates it (state/contextUse.ts), fitted to that total, and the rest is
 * the system prompt and tools. The "≈" says so.
 */

const COLUMNS = 40
const ROWS = 5
/** Past this share of the window the figures turn amber: room is running short. */
const HIGH = 0.8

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
    <div className="ci-card__head">
      <h3 className="ci-card__title">Context window</h3>
      {modelName && (
        <span className="ci-chip" title={`The model chosen for the next message: ${modelName}`}>
          {modelName}
        </span>
      )}
    </div>
  )

  if (!fill) {
    return (
      <section className="ci-card" aria-label="Context window">
        {head}
        <p className="ci-empty">Nothing measured yet. Once a reply reports its tokens, this shows how full the model’s context is.</p>
      </section>
    )
  }

  const cells = windowCells(fill, COLUMNS * ROWS)
  const high = fill.share !== null && fill.share >= HIGH
  const percent = fill.share !== null ? Math.round(fill.share * 100) : null
  const parts = WINDOW_PARTS.filter((p) => fill.parts[p.key] >= 1)
  const counted = fill.counted ? 'as the provider counted the latest request' : 'estimated from the chat’s text'

  return (
    <section className="ci-card" aria-label="Context window">
      {head}
      <div className="ci-figure">
        <span className="ci-figure__big" title={`${Math.round(fill.used).toLocaleString()} tokens, ${counted}`}>
          {fill.counted ? '' : '≈'}
          {compactTokens(fill.used)}
        </span>
        <span className="ci-figure__sub">{fill.window ? `of ${compactTokens(fill.window)} tokens` : 'tokens · window size unknown'}</span>
        {percent !== null && (
          <span className="ci-badge" data-tone={fill.over ? 'over' : high ? 'warn' : undefined}>
            {percent}%
          </span>
        )}
      </div>

      <div
        className="ci-cells"
        role="img"
        style={{ gridTemplateColumns: `repeat(${COLUMNS}, minmax(0, 1fr))` }}
        aria-label={`${percent !== null ? `${percent}% of the context window used. ` : ''}${parts.map((p) => `${p.label} about ${compactTokens(fill.parts[p.key])}`).join(', ')}.`}
      >
        {cells.map((part, index) => (
          <i key={index} data-part={part} data-dim={(lit !== null && part !== lit) || undefined} />
        ))}
      </div>

      <ul className="ci-legend" aria-label="What fills the context, estimated">
        {parts.map((p) => (
          <li key={p.key}>
            <button
              type="button"
              className="ci-legend__row"
              aria-pressed={pinned === p.key}
              title={pinned === p.key ? 'Show every part again' : `Light the cells ${p.label.toLowerCase()} fill`}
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

      <div className="ci-card__foot">
        {fill.left !== null ? (
          <span className="ci-left" data-tone={fill.over ? 'over' : high ? 'warn' : undefined}>
            {fill.over ? `${compactTokens(fill.used - (fill.window ?? 0))} over the window` : `${compactTokens(fill.left)} left`}
          </span>
        ) : (
          <span className="ci-left">The model doesn’t say how big its window is</span>
        )}
        <button type="button" className="ci-btn" onClick={onNewChat} title="Start a fresh chat with an empty context">
          New chat
          <ArrowRight size={13} strokeWidth={2} aria-hidden />
        </button>
      </div>
      <p className="ci-note">≈ The split is estimated from the chat’s text (about 3.6 characters a token) and fitted to the total; what the text doesn’t account for is the system prompt and tools.</p>
    </section>
  )
}
