import { useMemo, useState, type JSX } from 'react'
import { ChevronRight } from 'lucide-react'
import { compactTokens } from '../chat/ContextMeter'
import { dollars, runTotals, took, turnName, waterfall, type InsightTurn } from './chatInsightsData'

/**
 * What the chat cost: two totals, then each reply on a line with its figure
 * and a thin waterfall bar under it, starting where the reply before ended.
 * The axis is dollars when any reply has a price, tokens otherwise. A price is
 * only ever Eaon's own (the published per-token rates Settings → Usage uses,
 * through `chatContext.cost`); a reply whose model has none adds nothing to
 * the dollar axis. A reply opens to the tools it called, by name and count.
 * No cost is recorded per tool call, so none is shown.
 */

/** Rows shown before "Show earlier": the newest replies, since a long chat can run to hundreds. */
const ROWS_SHOWN = 40

export function CostWaterfall({ turns, costs, pricing }: { turns: InsightTurn[]; costs: Record<string, number | null>; pricing: boolean }): JSX.Element {
  const totals = useMemo(() => runTotals(turns, costs), [turns, costs])
  const mode = totals.cost !== null ? 'cost' : 'tokens'
  const fall = useMemo(() => waterfall(turns, costs, mode), [turns, costs, mode])
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [showAll, setShowAll] = useState(false)

  const head = (
    <header className="ci-sec__head">
      <h3 className="ci-sec__title">Cost</h3>
      <span className="ci-sec__meta" title="At published per-token rates. A subscription plan or a free model isn’t charged these.">
        at published rates
      </span>
    </header>
  )

  if (fall.steps.length === 0) {
    return (
      <section className="ci-sec" aria-label="Run cost">
        {head}
        <p className="ci-empty">No reply has reported its tokens yet.</p>
      </section>
    )
  }

  const hidden = showAll ? 0 : Math.max(0, fall.steps.length - ROWS_SHOWN)
  const steps = hidden > 0 ? fall.steps.slice(hidden) : fall.steps
  const unpriced = totals.unpriced > 0 ? `${totals.unpriced} ${totals.unpriced === 1 ? 'reply has' : 'replies have'} no known price and ${totals.unpriced === 1 ? 'is' : 'are'} left out.` : ''
  const axis = fall.total > 0 ? fall.total : 1
  const amount = (turn: InsightTurn, cost: number | null): string =>
    mode === 'cost' ? (cost !== null ? dollars(cost) : pricing ? '…' : '—') : compactTokens(turn.input + turn.output)

  return (
    <section className="ci-sec" aria-label="Run cost">
      {head}
      <dl className="ci-stats">
        <div className="ci-stat" title={unpriced || undefined}>
          <dt>Spent</dt>
          <dd>
            {totals.cost !== null ? (
              `${totals.unpriced > 0 ? '≥ ' : ''}${dollars(totals.cost)}`
            ) : pricing ? (
              '…'
            ) : (
              <span className="ci-stat__none" title="No published price is known for the models this chat used">
                Not priced
              </span>
            )}
          </dd>
        </div>
        <div className="ci-stat">
          <dt>Tokens</dt>
          <dd>
            {compactTokens(totals.tokens)}
            <span className="ci-stat__fine">
              {compactTokens(totals.input)} in · {compactTokens(totals.output)} out
            </span>
          </dd>
        </div>
      </dl>

      {/* One reply is the totals above: the list starts at two. */}
      {fall.steps.length > 1 && (
      <ol className="ci-runs" aria-label={mode === 'cost' ? 'Each reply’s cost' : 'Each reply’s tokens'}>
        {hidden > 0 && (
          <li>
            <button type="button" className="ci-link" onClick={() => setShowAll(true)}>
              Show {hidden} earlier {hidden === 1 ? 'reply' : 'replies'}
            </button>
          </li>
        )}
        {steps.map((step) => {
          const { turn } = step
          const expandable = turn.tools.length > 0
          const expanded = expandable && open[turn.id] === true
          const lasted = turn.ms !== null ? `took ${took(turn.ms)}` : turn.running ? 'running' : null
          return (
            <li key={turn.id} className="ci-run" data-top={fall.top === turn.id || undefined}>
              <div className="ci-run__line">
                {expandable ? (
                  <button
                    type="button"
                    className="ci-run__toggle"
                    aria-expanded={expanded}
                    aria-label={`${expanded ? 'Hide' : 'Show'} the tools reply ${turn.number} called`}
                    onClick={() => setOpen((now) => ({ ...now, [turn.id]: !expanded }))}
                  >
                    <ChevronRight size={12} strokeWidth={2.2} aria-hidden />
                  </button>
                ) : (
                  <span className="ci-run__toggle" aria-hidden />
                )}
                <span className="ci-run__name" title={turnName(turn)}>
                  {turnName(turn)}
                </span>
                <span
                  className="ci-run__amount"
                  title={`${compactTokens(turn.input)} in · ${compactTokens(turn.output)} out${lasted ? ` · ${lasted}` : ''}${step.cost === null && mode === 'cost' ? ' · no known price' : ''}`}
                >
                  {amount(turn, step.cost)}
                </span>
              </div>
              <span className="ci-run__track" aria-hidden>
                <span className="ci-run__bar" style={{ left: `${(step.start / axis) * 100}%`, width: `${(step.amount / axis) * 100}%` }} />
              </span>
              {expanded && (
                <ul className="ci-run__tools">
                  {turn.tools.map((tool) => (
                    <li key={tool.name}>
                      <span className="ci-run__tool">{tool.name}</span>
                      <span className="ci-run__times">×{tool.count}</span>
                      {tool.failed > 0 && <span className="ci-run__failed">{tool.failed} failed</span>}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          )
        })}
      </ol>
      )}
    </section>
  )
}
