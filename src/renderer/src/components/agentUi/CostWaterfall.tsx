import { Fragment, useMemo, useState, type JSX } from 'react'
import { ChevronRight } from 'lucide-react'
import { compactTokens } from '../chat/ContextMeter'
import { Segmented } from '../ui'
import { clock, dollars, runTotals, turnName, waterfall, type InsightTurn, type WaterfallMode } from './chatInsightsData'

/**
 * What the chat cost, reply by reply, as a waterfall: each reply's bar starts
 * where the one before ended, along an axis of dollars or of tokens. A price
 * is only ever Eaon's own (the published per-token rates Settings → Usage
 * uses, through `chatContext.cost`); a reply whose model has none shows "—"
 * and adds nothing to the dollar axis. A reply opens to the tools it called,
 * by name and count. No cost is recorded per tool call, so none is shown.
 */

/** Rows shown before "Show all": the newest replies, since a long chat can run to hundreds. */
const ROWS_SHOWN = 40

export function CostWaterfall({ turns, costs, pricing }: { turns: InsightTurn[]; costs: Record<string, number | null>; pricing: boolean }): JSX.Element {
  const totals = useMemo(() => runTotals(turns, costs), [turns, costs])
  // Dollars when any reply has a price, tokens otherwise; the reader can switch either way.
  const [chosen, setChosen] = useState<WaterfallMode | null>(null)
  const mode: WaterfallMode = chosen ?? (totals.cost !== null ? 'cost' : 'tokens')
  const fall = useMemo(() => waterfall(turns, costs, mode), [turns, costs, mode])
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [showAll, setShowAll] = useState(false)

  const head = (
    <div className="ci-card__head">
      <div>
        <h3 className="ci-card__title">Run cost</h3>
        <p className="ci-card__subtitle">Each reply, at published per-token rates</p>
      </div>
      <Segmented<WaterfallMode>
        value={mode}
        onChange={setChosen}
        options={[
          { value: 'cost', label: 'Cost' },
          { value: 'tokens', label: 'Tokens' }
        ]}
      />
    </div>
  )

  if (fall.steps.length === 0) {
    return (
      <section className="ci-card" aria-label="Run cost">
        {head}
        <p className="ci-empty">No reply has reported its tokens yet.</p>
      </section>
    )
  }

  const topStep = fall.steps.find((s) => s.turn.id === fall.top) ?? null
  const hidden = showAll ? 0 : Math.max(0, fall.steps.length - ROWS_SHOWN)
  const steps = hidden > 0 ? fall.steps.slice(hidden) : fall.steps
  const unpricedNote = totals.unpriced > 0 ? `${totals.unpriced} ${totals.unpriced === 1 ? 'reply has' : 'replies have'} no known price and ${totals.unpriced === 1 ? 'is' : 'are'} left out.` : ''
  const axis = fall.total > 0 ? fall.total : 1
  const amountText = (amount: number): string => (mode === 'cost' ? dollars(amount) : compactTokens(amount))

  return (
    <section className="ci-card" aria-label="Run cost">
      {head}
      <dl className="ci-stats">
        <div className="ci-stat" title={`${unpricedNote} A subscription plan or a free model isn’t charged these rates.`.trim()}>
          <dt>Total cost</dt>
          <dd>
            {totals.cost !== null ? `${totals.unpriced > 0 ? '≥ ' : ''}${dollars(totals.cost)}` : pricing ? '…' : '—'}
          </dd>
        </div>
        <div className="ci-stat">
          <dt>Total tokens</dt>
          <dd>
            {compactTokens(totals.tokens)}
            <span className="ci-stat__fine">
              {compactTokens(totals.input)} in · {compactTokens(totals.output)} out
            </span>
          </dd>
        </div>
        <div className="ci-stat">
          <dt>Most expensive</dt>
          <dd className="ci-stat__name" title={topStep ? turnName(topStep.turn) : undefined}>
            {topStep ? turnName(topStep.turn) : '—'}
            {topStep && <span className="ci-stat__fine">{amountText(topStep.amount)}</span>}
          </dd>
        </div>
      </dl>

      <div className="ci-table-wrap">
        <table className="ci-table">
          <thead>
            <tr>
              <th scope="col">Step</th>
              <th scope="col" className="ci-table__bar-col">
                <span className="ci-sr">{mode === 'cost' ? 'Share of the cost' : 'Share of the tokens'}</span>
              </th>
              <th scope="col" className="ci-num">In</th>
              <th scope="col" className="ci-num">Out</th>
              <th scope="col" className="ci-num">Cost</th>
              <th scope="col" className="ci-num">Time</th>
            </tr>
          </thead>
          <tbody>
            {hidden > 0 && (
              <tr>
                <td colSpan={6}>
                  <button type="button" className="ci-link" onClick={() => setShowAll(true)}>
                    Show {hidden} earlier {hidden === 1 ? 'reply' : 'replies'}
                  </button>
                </td>
              </tr>
            )}
            {steps.map((step) => {
              const { turn } = step
              const expandable = turn.tools.length > 0
              const expanded = expandable && open[turn.id] === true
              return (
                <Fragment key={turn.id}>
                  <tr className="ci-table__row" data-top={fall.top === turn.id || undefined}>
                    <th scope="row" className="ci-table__step">
                      <span className="ci-table__stepin">
                        {expandable ? (
                          <button
                            type="button"
                            className="ci-table__toggle"
                            aria-expanded={expanded}
                            aria-label={`${expanded ? 'Hide' : 'Show'} the tools reply ${turn.number} called`}
                            onClick={() => setOpen((now) => ({ ...now, [turn.id]: !expanded }))}
                          >
                            <ChevronRight size={12} strokeWidth={2.2} aria-hidden />
                          </button>
                        ) : (
                          <span className="ci-table__toggle-gap" aria-hidden />
                        )}
                        <span className="ci-table__name" title={turnName(turn)}>
                          {turnName(turn)}
                        </span>
                        {fall.top === turn.id && <span className="ci-tag">Top</span>}
                      </span>
                    </th>
                    <td className="ci-table__bar-col">
                      <span className="ci-fall" aria-hidden>
                        <span
                          className="ci-fall__bar"
                          data-empty={step.amount === 0 || undefined}
                          style={{ left: `${(step.start / axis) * 100}%`, width: `${(step.amount / axis) * 100}%` }}
                        />
                      </span>
                    </td>
                    <td className="ci-num">{compactTokens(turn.input)}</td>
                    <td className="ci-num">{compactTokens(turn.output)}</td>
                    <td className="ci-num" title={step.cost === null ? (turn.model ? `No price is known for ${turn.model}` : 'No model was recorded') : undefined}>
                      {step.cost !== null ? dollars(step.cost) : pricing ? '…' : '—'}
                    </td>
                    <td className="ci-num" title={turn.finishedAt ? new Date(turn.finishedAt).toLocaleString() : undefined}>
                      {turn.ms !== null ? clock(turn.ms) : turn.running ? '…' : '—'}
                    </td>
                  </tr>
                  {expanded &&
                    turn.tools.map((tool) => (
                      <tr key={`${turn.id}:${tool.name}`} className="ci-table__child">
                        <th scope="row" className="ci-table__step" colSpan={2}>
                          <span className="ci-table__stepin">
                            <span className="ci-table__toggle-gap" aria-hidden />
                            <span className="ci-table__tool">{tool.name}</span>
                            <span className="ci-table__times">×{tool.count}</span>
                            {tool.failed > 0 && <span className="ci-table__failed">{tool.failed} failed</span>}
                          </span>
                        </th>
                        <td className="ci-num" colSpan={4} title="Tokens and cost aren’t recorded per tool call">
                          —
                        </td>
                      </tr>
                    ))}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}
