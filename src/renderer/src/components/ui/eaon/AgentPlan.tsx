import { useEffect, useId, useRef, useState, type JSX } from 'react'
import './eaonUi.css'

/**
 * Agent Plan: the agent's checklist as one card. Folded, it is a line (Plan,
 * 3/5, the step it is on) over a meter with a segment per step, so the plan's
 * shape shows before it is opened. Open, the steps run down a rail.
 *
 * Motion follows the work rather than decorating it. The step being worked
 * on wears a ring with a comet running round it while the agent is live; when
 * a step is done its mark fills from the centre, the tick draws, and the rail
 * below it fills down towards the next step, while that step's meter segment
 * fills across. Marks keep one element through every state, so each change is
 * a transition, and nothing replays when a finished plan is first shown.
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
  /** The agent is working through it now: the current step's comet runs. */
  live?: boolean
  defaultOpen?: boolean
  className?: string
}

const SAID: Record<PlanStepStatus, string> = { pending: 'To do', in_progress: 'In progress', done: 'Done', failed: 'Failed' }

/** The card's endless loops: the meter's sweep, the comet, and the light across a working step's words. */
const LOOPS = new Set(['eui-sweep', 'eui-spin', 'eui-glint'])

/**
 * Pins every endless loop on the card to the document's clock. A CSS animation starts when its rule first
 * applies, so steps that went into progress at different moments would sweep and spin out of step with one
 * another; with a shared start time, any number of running steps (on this card or another) move together.
 */
function useSharedClock(root: React.RefObject<HTMLElement | null>): void {
  useEffect(() => {
    for (const animation of root.current?.getAnimations({ subtree: true }) ?? []) {
      if (animation instanceof CSSAnimation && LOOPS.has(animation.animationName) && animation.startTime !== 0) animation.startTime = 0
    }
  })
}

/**
 * One mark for every state: a ring, a centre dot, the glyph, and the comet. CSS moves between them; a
 * finished step's ring thickens inward into a solid disc, its outer edge holding still.
 */
function Mark({ status }: { status: PlanStepStatus }): JSX.Element {
  return (
    <span className="eui-plan__mark" data-status={status} aria-hidden>
      {/* Under the svg, so a finishing step's filling ring covers it as it fades. */}
      <i className="eui-plan__comet" />
      <svg width="16" height="16" viewBox="0 0 16 16">
        <circle className="eui-plan__ring" cx="8" cy="8" r="6.75" />
        <circle className="eui-plan__core" cx="8" cy="8" r="2" />
        {status === 'failed' ? (
          <path className="eui-plan__glyph" d="M5.75 5.75 10.25 10.25M10.25 5.75 5.75 10.25" pathLength={1} />
        ) : (
          <path className="eui-plan__glyph" d="M5 8.3 7.05 10.3 11 6.05" pathLength={1} />
        )}
      </svg>
    </span>
  )
}

export function AgentPlan({ steps, title = 'Plan', live = false, defaultOpen = false, className }: AgentPlanProps): JSX.Element {
  const [open, setOpen] = useState(defaultOpen)
  const id = useId()
  const done = steps.filter((s) => s.status === 'done').length
  const running = steps.filter((s) => s.status === 'in_progress').length
  const current = steps.find((s) => s.status === 'in_progress') ?? steps.find((s) => s.status === 'pending') ?? null
  const finished = done === steps.length
  const root = useRef<HTMLElement>(null)
  useSharedClock(root)

  // The count rolls only when a step is finished, not when the card first appears.
  const shownDone = useRef(done)
  const bumped = shownDone.current !== done
  useEffect(() => {
    shownDone.current = done
  }, [done])

  return (
    <section ref={root} className={['eui', 'eui-plan', className].filter(Boolean).join(' ')} data-live={live || undefined} data-open={open || undefined}>
      <button type="button" className="eui-plan__head" aria-expanded={open} aria-controls={`${id}-steps`} onClick={() => setOpen(!open)}>
        <span className="eui-plan__title">{title}</span>
        <span className="eui-plan__count" aria-label={`${done} of ${steps.length} done`}>
          <b key={done} data-bump={bumped || undefined}>
            {done}
          </b>
          /{steps.length}
        </span>
        <span className="eui-plan__nowline">
          {/* Keyed, so a new current step slides in. */}
          <span key={current?.text ?? 'all'} className="eui-plan__now">
            {finished ? 'All steps done' : current?.text}
          </span>
          {/* Several steps worked on at once: the line names the first and counts the rest. */}
          {running > 1 && (
            <span key={running} className="eui-plan__more" aria-label={`and ${running - 1} more in progress`}>
              +{running - 1}
            </span>
          )}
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
            {steps.map((step, index) => {
              const working = live && step.status === 'in_progress'
              return (
                <li key={index} className="eui-plan__step" data-status={step.status} style={{ ['--i' as string]: Math.min(index, 12) }}>
                  <Mark status={step.status} />
                  <span className="eui-sr">{SAID[step.status]}: </span>
                  <span className="eui-plan__text">
                    <span className={working ? 'eui-working' : undefined}>{step.text}</span>
                  </span>
                  {working && <span className="eui-plan__tag">Now</span>}
                </li>
              )
            })}
          </ol>
        </div>
      </div>
    </section>
  )
}
