import { useMemo, type JSX } from 'react'
import { compactTokens } from '../chat/ContextMeter'
import { PALETTE_SIZE, contextBudget, modelsIn, type InsightTurn } from './chatInsightsData'

/**
 * Each reply as a thin bar, how full the model's context was after it,
 * coloured by the model that wrote it, under a dashed line. Why the bars are
 * the context's fill and not the tokens a reply spent, and where the line
 * sits, is explained at `contextBudget` (chatInsightsData.ts): in short, the
 * window bounds a request, not a reply's total, and Eaon summarizes older
 * messages before a chat reaches it. A reply that didn't report its request's
 * size has a short dim stub instead of a bar.
 *
 * Shown from the second reply on: one bar says nothing the context window
 * above it doesn't already.
 */

/** Bars that fit at their thinnest; a longer chat shows its newest replies (the average still counts all). */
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
}): JSX.Element | null {
  const budget = useMemo(() => contextBudget(turns, contextWindow, compactAt), [turns, contextWindow, compactAt])
  const models = useMemo(() => modelsIn(turns), [turns])
  if (budget.bars.length < 2) return null

  const colour = (model: string): number => models.indexOf(model) % PALETTE_SIZE
  const name = (model: string): string => (model ? modelLabel(model) : 'Unrecorded model')
  const lineLabel = budget.limitKind === 'summarize' ? 'Summarizes at' : 'Limit'
  const overText = budget.limitKind === 'summarize' ? 'reached the summarize line' : 'over the window'
  const at = (tokens: number): string => `${Math.min(100, (tokens / budget.top) * 100)}%`
  const bars = budget.bars.slice(-MAX_BARS)
  const cut = budget.bars.length - bars.length
  const average = budget.average !== null ? compactTokens(budget.average) : null

  return (
    <section className="ci-sec" aria-label="Context per reply">
      <header className="ci-sec__head">
        <h3 className="ci-sec__title">Context per reply</h3>
        <span className="ci-sec__meta">
          {average !== null ? `avg ${average} · ` : ''}
          {cut > 0 ? `newest ${bars.length} of ${budget.bars.length}` : `${budget.bars.length} replies`}
        </span>
      </header>

      <div className="ci-bars" role="img" aria-label={`Context after each reply. Average ${average ?? 'unknown'}${budget.limit !== null ? `, ${lineLabel.toLowerCase()} ${compactTokens(budget.limit)}` : ''}.`}>
        {budget.limit !== null && (
          <span className="ci-bars__limit" style={{ bottom: at(budget.limit) }} aria-hidden>
            <span className="ci-bars__limit-label">
              {lineLabel} {compactTokens(budget.limit)}
            </span>
          </span>
        )}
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

      {(models.length > 1 || budget.over > 0) && (
        <div className="ci-sec__foot">
          {models.length > 1 && (
            <ul className="ci-keys" aria-label="Models">
              {models.map((model) => (
                <li key={model || 'unknown'}>
                  <span className="ci-dot" data-cat={colour(model)} aria-hidden />
                  {name(model)}
                </li>
              ))}
            </ul>
          )}
          {budget.over > 0 && (
            <span className="ci-left" data-tone="over">
              {budget.over} {overText}
            </span>
          )}
        </div>
      )}
    </section>
  )
}
