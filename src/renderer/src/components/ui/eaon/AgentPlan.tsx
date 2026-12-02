import { useId, useState, type JSX } from 'react'
import './eaonUi.css'

/**
 * Agent Plan: the agent's checklist as one card. Folded, it is a line (Plan,
 * 3/5, the step it is on) over a meter with a segment per step, so the plan's
 * shape shows before it is opened. Open, the steps run down a rail that fills
 * behind the ones that are done; the step being worked on circles while the
 * agent is live and wears a small "Now".
 */

export type PlanStepStatus = 'pending' | 'in_progress' | 'done' | 'failed'

export interface PlanStep {
  text: string
  status: PlanStepStatus
}

export interface AgentPlanProps {
  steps: PlanStep[]
  /** Heading on the folded line. */
  title?: string
  /** The agent is working through it now: the current step's mark circles. */
  live?: boolean
  defaultOpen?: boolean
  className?: string
}

const SAID: Record<PlanStepStatus, string> = { pending: 'To do', in_progress: 'In progress', done: 'Done', failed: 'Failed' }

function Mark({ status }: { status: PlanStepStatus }): JSX.Element {
  if (status === 'done' || status === 'failed') {
    return (
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
        <circle className="eui-plan__disc" cx="8" cy="8" r="7.25" />
        {status === 'done' ? (
          <path className="eui-plan__tick" d="M4.9 8.2 7 10.2 11.1 6" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        ) : (
          <path className="eui-plan__tick" d="M5.6 5.6 10.4 10.4M10.4 5.6 5.6 10.4" fill="none" strokeWidth="1.6" strokeLinecap="round" />
        )}
      </svg>
    )
  }
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
      <circle className="eui-plan__ring" cx="8" cy="8" r={status === 'pending' ? 4.5 : 6.5} fill="none" strokeWidth="1.5" />
      {status === 'in_progress' && <circle className="eui-plan__arc" cx="8" cy="8" r="6.5" fill="none" strokeWidth="1.6" strokeLinecap="round" strokeDasharray="10 31" />}
    </svg>
  )
}

export function AgentPlan({ steps, title = 'Plan', live = false, defaultOpen = false, className }: AgentPlanProps): JSX.Element {
  const [open, setOpen] = useState(defaultOpen)
  const id = useId()
  const done = steps.filter((s) => s.status === 'done').length
  const current = steps.find((s) => s.status === 'in_progress') ?? steps.find((s) => s.status === 'pending') ?? null
  const finished = done === steps.length

  return (
    <section className={['eui', 'eui-plan', className].filter(Boolean).join(' ')} data-live={live || undefined} data-open={open || undefined}>
      <button type="button" className="eui-plan__head" aria-expanded={open} aria-controls={`${id}-steps`} onClick={() => setOpen(!open)}>
        <span className="eui-plan__title">{title}</span>
        <span className="eui-plan__count" aria-label={`${done} of ${steps.length} done`}>
          <b key={done}>{done}</b>/{steps.length}
        </span>
        {/* Keyed, so a new current step slides in. */}
        <span key={current?.text ?? 'all'} className="eui-plan__now">
          {finished ? 'All steps done' : current?.text}
        </span>
        <svg className="eui-chev" width="14" height="14" viewBox="0 0 16 16" aria-hidden>
          <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <div className="eui-plan__meter" role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={done} aria-label={`${title} progress`}>
        {steps.map((step, index) => (
          <i key={index} data-status={step.status} />
        ))}
      </div>
      <div className="eui-fold" data-open={open || undefined}>
        <div>
          <ol className="eui-plan__steps" id={`${id}-steps`}>
            {steps.map((step, index) => (
              <li key={index} className="eui-plan__step" data-status={step.status} style={{ ['--i' as string]: Math.min(index, 12) }}>
                <span className="eui-plan__mark">
                  <Mark status={step.status} />
                </span>
                <span className="eui-sr">{SAID[step.status]}: </span>
                <span className="eui-plan__text">{step.text}</span>
                {live && step === current && step.status === 'in_progress' && <span className="eui-plan__tag">Now</span>}
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  )
}
