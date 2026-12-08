import { useState } from 'react'
import { PauseCircle } from '../icons'
import { Select } from '../ui'
import { useWorkers } from './workersStore'
import {
  BUDGET_PERIODS,
  budgetUsageLines,
  DEFAULT_RETRY,
  MAX_RETRY_ATTEMPTS,
  normalizeBudget,
  type BudgetPeriod,
  type SiteRules,
  type ToolRules,
  type WorkerBudget,
  type WorkerRetry
} from '@shared/workerLimits'
import type { Worker } from '@shared/workers'

/**
 * What the owner holds a worker to, in the Edit dialog: how much it may use
 * (spend cap), when a failed run is tried again, which sites its browser may
 * open, and which tools it has to ask about. The values are the draft's
 * (`WorkerDraft`), saved with Save; the rules themselves are in
 * shared/workerLimits.ts and the engine.
 */

export interface LimitsDraft {
  budget: WorkerBudget | null
  retry: WorkerRetry | null
  sites: SiteRules | null
  toolRules: ToolRules | null
}

/** The limits a worker has now, as the dialog starts from them. */
export function limitsOf(worker: Worker | null): LimitsDraft {
  return { budget: worker?.budget ?? null, retry: worker?.retry ?? null, sites: worker?.sites ?? null, toolRules: worker?.toolRules ?? null }
}

/** Whether any limit is set, so the section starts open for a worker that has one. */
const anySet = (value: LimitsDraft): boolean => Boolean(value.budget || value.retry || value.sites || value.toolRules)

/**
 * The spend cap and retries. `bare` leaves out the fold, for a section that
 * already says "Limits and safety" (a worker's Settings tab): there it was a
 * heading over a second, collapsed "Limits and safety".
 */
export function WorkerLimitsFields({
  worker,
  value,
  onChange,
  bare = false
}: {
  worker: Worker | null
  value: LimitsDraft
  onChange: (next: LimitsDraft) => void
  bare?: boolean
}): JSX.Element {
  const body = (
    <div className="worker-limits__body">
      <SpendCapField worker={worker} value={value.budget} onChange={(budget) => onChange({ ...value, budget })} />
      <RetryField value={value.retry} onChange={(retry) => onChange({ ...value, retry })} what="Each attempt is a run of its own in Activity." />
    </div>
  )
  if (bare) return body
  return (
    <details className="worker-limits" open={anySet(value) || undefined}>
      <summary className="worker-limits__summary">Limits and safety</summary>
      {body}
    </details>
  )
}

/* ------------------------------------------------------------ spend cap */

function SpendCapField({ worker, value, onChange }: { worker: Worker | null; value: WorkerBudget | null; onChange: (next: WorkerBudget | null) => void }): JSX.Element {
  const [tokens, setTokens] = useState(value?.tokens ? String(value.tokens) : '')
  const [usd, setUsd] = useState(value?.usd ? String(value.usd) : '')
  const [period, setPeriod] = useState<BudgetPeriod>(value?.period ?? 'day')
  const update = (next: { tokens?: string; usd?: string; period?: BudgetPeriod }): void => {
    const t = next.tokens ?? tokens
    const u = next.usd ?? usd
    const p = next.period ?? period
    if (next.tokens !== undefined) setTokens(next.tokens)
    if (next.usd !== undefined) setUsd(next.usd)
    if (next.period !== undefined) setPeriod(next.period)
    onChange(normalizeBudget({ tokens: t, usd: u, period: p }))
  }
  // What it has used so far comes from the saved worker, so it is only shown for the cap as saved.
  const now = useWorkers((s) => s.now)
  const used = worker?.budget ? budgetUsageLines(worker.budget, worker.spend, now) : []
  return (
    <div className="field">
      <span className="field-label">Spend cap</span>
      <div className="worker-limits__row">
        <input
          className="input worker-limits__number"
          type="number"
          min={1}
          inputMode="numeric"
          aria-label="Token cap"
          placeholder="No cap"
          value={tokens}
          onChange={(e) => update({ tokens: e.target.value })}
        />
        <span className="worker-limits__unit">tokens</span>
        <input
          className="input worker-limits__number"
          type="number"
          min={0}
          step="0.01"
          inputMode="decimal"
          aria-label="Dollar cap"
          placeholder="No cap"
          value={usd}
          onChange={(e) => update({ usd: e.target.value })}
        />
        <span className="worker-limits__unit">dollars</span>
        <Select width={120} label="Cap period" value={period} onChange={(next: BudgetPeriod) => update({ period: next })} options={BUDGET_PERIODS.map((p) => ({ value: p.id, label: `per ${p.id}` }))} />
      </div>
      <p className="worker-editor__hint">
        Counts the input and output tokens each run shows. Dollars count only runs billed per token on a model with a known price; runs on a plan or a local model count tokens only. It is checked before each run, so a run already going finishes
        even if it passes the cap. At the cap the worker pauses and says why; raise the cap here to let it carry on.
      </p>
      {used.length > 0 && <p className="worker-editor__hint worker-limits__used">Used so far: {used.join(' · ')}.</p>}
    </div>
  )
}

/* -------------------------------------------------------------- retries */

const RETRY_TIMES = Array.from({ length: MAX_RETRY_ATTEMPTS + 1 }, (_, n) => n)
const RETRY_WAITS = [1, 2, 5, 10, 30, 60]

/**
 * How many times a run that fails for a passing reason is tried again, and
 * how long before the first retry (each later one waits twice as long). Used
 * for a worker's runs here and for an automation's in its editor.
 */
export function RetryField({ value, onChange, what }: { value: WorkerRetry | null; onChange: (next: WorkerRetry | null) => void; what: string }): JSX.Element {
  const attempts = value?.attempts ?? 0
  const minutes = value?.minutes ?? DEFAULT_RETRY.minutes
  // A wait the file holds that is not one of the choices still shows as itself.
  const waits = RETRY_WAITS.includes(minutes) ? RETRY_WAITS : [...RETRY_WAITS, minutes].sort((a, b) => a - b)
  return (
    <div className="field">
      <span className="field-label">Retry failed runs</span>
      <div className="worker-limits__row">
        <Select
          width={150}
          label="Retries"
          value={String(attempts)}
          onChange={(next: string) => onChange(Number(next) > 0 ? { attempts: Number(next), minutes } : null)}
          options={RETRY_TIMES.map((n) => ({ value: String(n), label: n === 0 ? 'Don’t retry' : n === 1 ? 'Retry once' : `Retry up to ${n} times` }))}
        />
        {attempts > 0 && (
          <>
            <span className="worker-limits__unit">first after</span>
            <Select
              width={110}
              label="Wait before the first retry"
              value={String(minutes)}
              onChange={(next: string) => onChange({ attempts, minutes: Number(next) })}
              options={waits.map((n) => ({ value: String(n), label: `${n} min` }))}
            />
          </>
        )}
      </div>
      <p className="worker-editor__hint">
        When a run fails for a passing reason (a dropped connection, a busy model, a stalled turn) Eaon tries it again after the wait, doubling it each time. A run that may already have changed things is not retried on its own, and neither
        is an error waiting won’t fix, such as a sign-in, a key or a plan’s limit. {what}
      </p>
    </div>
  )
}

/* ------------------------------------------------------------------ banner */

/** On a worker's page while it is paused for reaching its cap: why, and the way to raise it. */
export function WorkerHoldBanner({ worker }: { worker: Worker }): JSX.Element | null {
  const openEditor = useWorkers((s) => s.openEditor)
  if (!worker.budgetHold) return null
  return (
    <div className="worker-hold" role="status">
      <PauseCircle size={16} strokeWidth={1.9} />
      <span className="worker-hold__text">{worker.budgetHold.reason}</span>
      <button className="btn btn--sm" onClick={() => openEditor(worker.id)}>
        Raise the cap
      </button>
    </div>
  )
}
