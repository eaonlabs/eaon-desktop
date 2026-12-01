import { useMemo, type JSX } from 'react'
import { compactTokens } from '../chat/ContextMeter'
import { PALETTE_SIZE, contextBudget, modelsIn, type InsightTurn } from './chatInsightsData'

/**
 * Each reply as a thin bar, how full the model's context was after it,
 * coloured by the model that wrote it, against a dashed line. Why the bars
 * are the context's fill and not the tokens a reply spent, and where the line
 * sits, is explained at `contextBudget` (chatInsightsData.ts): in short, the
 * window bounds a request, not a reply's total, and Eaon summarizes older
 * messages before a chat reaches it. A reply that didn't report its request's
 * size has a short dim stub instead of a bar.
 */

/** Bars that fit the card at their thinnest; a longer chat shows its newest replies (the average still counts all). */
const MAX_BARS = 90

export function TokenBudget({
  turns,
  contextWindow,
  compactAt,
  modelLabel
}: {
  turns: InsightTurn[]
  contextWindow: number | undefined
  /** Where summarizing starts, as a share of the window; null when summarizing is off. */
  compactAt: number | null
  modelLabel: (id: string) => string
}): JSX.Element {
  const budget = useMemo(() => contextBudget(turns, contextWindow, compactAt), [turns, contextWindow, compactAt])
  const models = useMemo(() => modelsIn(turns), [turns])
  const colour = (model: string): number => models.indexOf(model) % PALETTE_SIZE
  const name = (model: string): string => (model ? modelLabel(model) : 'Unrecorded model')

  if (budget.bars.length === 0) {
    return (
      <section className="ci-card" aria-label="Context per reply">
        <div className="ci-card__head">
          <h3 className="ci-card__title">Context per reply</h3>
        </div>
        <p className="ci-empty">No reply has reported its tokens yet.</p>
      </section>
    )
  }

  const lineLabel = budget.limitKind === 'summarize' ? 'Summarizes at' : 'Limit'
  const overText = budget.limitKind === 'summarize' ? 'reached the summarize line' : 'over the window'
  const at = (tokens: number): string => `${Math.min(100, (tokens / budget.top) * 100)}%`
  const bars = budget.bars.slice(-MAX_BARS)
  const cut = budget.bars.length - bars.length

  return (
    <section className="ci-card" aria-label="Context per reply">
      <div className="ci-card__head">
        <h3 className="ci-card__title">Context per reply</h3>
        <span className="ci-card__meta">
          {cut > 0 ? `Newest ${bars.length} of ${budget.bars.length} replies` : `${budget.bars.length} ${budget.bars.length === 1 ? 'reply' : 'replies'}`}
        </span>
      </div>
      <div className="ci-figure">
        <span className="ci-figure__big">{budget.average !== null ? compactTokens(budget.average) : '—'}</span>
        <span className="ci-figure__sub">avg / reply</span>
        <span className="ci-figure__aside">
          {budget.limit !== null && (
            <span className="ci-limit-label" title={budget.limitKind === 'summarize' ? 'Older messages are summarized once the context reaches this' : 'The model’s context window'}>
              <span className="ci-limit-label__dash" aria-hidden />
              {lineLabel} {compactTokens(budget.limit)}
            </span>
          )}
          {budget.over > 0 && (
            <span className="ci-over">
              {budget.over} {overText}
            </span>
          )}
        </span>
      </div>

      <div className="ci-bars" role="img" aria-label={`Context after each reply. Average ${budget.average !== null ? compactTokens(budget.average) : 'unknown'}${budget.limit !== null ? `, ${lineLabel.toLowerCase()} ${compactTokens(budget.limit)}` : ''}.`}>
        {budget.limit !== null && <span className="ci-bars__limit" style={{ bottom: at(budget.limit) }} aria-hidden />}
        {bars.map((bar) => (
          <span
            key={bar.id}
            className="ci-bars__bar"
            data-cat={colour(bar.model)}
            data-over={bar.over || undefined}
            data-missing={bar.value === null || undefined}
            style={bar.value !== null ? { height: at(bar.value) } : undefined}
            title={`Reply ${bar.number} · ${name(bar.model)} · ${bar.value !== null ? `${Math.round(bar.value).toLocaleString()} tokens in context` : 'context size not reported'}`}
          />
        ))}
      </div>

      <ul className="ci-legend ci-legend--inline" aria-label="Models">
        {models.map((model) => (
          <li key={model || 'unknown'} className="ci-legend__item">
            <span className="ci-dot" data-cat={colour(model)} aria-hidden />
            <span className="ci-legend__label">{name(model)}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
