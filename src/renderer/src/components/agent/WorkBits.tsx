import { memo, useMemo, useState, type JSX } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Check,
  Lightbulb,
  Pause,
  Pencil,
  Play,
  Plus,
  Target,
  Trash2,
  TriangleAlert,
  X
} from 'lucide-react'
import type { Chat, ChatMessage, GoalState, PlanProposal, SubagentRun, TodoItem, TokenUsage } from '@shared/types'
import { useApp } from '../../state/store'
import { MAX_PLAN_STEPS, MAX_STEP_CHARS, cleanPlanSteps, moveStep } from '@shared/planEdit'
import { fileUrl } from '../../lib/files'
import { revealLabel } from '../../lib/platform'
import { AgentPlan } from '../ui/eaon/AgentPlan'
import { AgentTree } from '../ui/eaon/AgentTree'
import '../../styles/tasklist.css'

/**
 * The pieces of a Work turn that are not text or a single tool call: the plan
 * waiting for approval, the agent's checklist, the goal it is pursuing, the
 * sub-agents a swarm started, screenshots, and what the turn cost.
 */

/* ------------------------------------------------------------------ plan */

export function PlanCard({ message, plan }: { message: ChatMessage; plan: PlanProposal }): JSX.Element {
  const approvePlan = useApp((s) => s.approvePlan)
  const editPlanSteps = useApp((s) => s.editPlanSteps)
  // The steps while they are being edited; null when they are not.
  const [draft, setDraft] = useState<string[] | null>(null)
  // Approving waits until this chat's reply is done.
  const streaming = useApp((s) => s.chats.some((c) => c.id in s.runs && c.messages.some((m) => m.id === message.id)))
  const setComposerDraft = useApp((s) => s.setComposerDraft)
  const pending = plan.status === 'pending'

  return (
    <div className="plan-card" data-status={plan.status}>
      <div className="plan-card__head">
        <Lightbulb size={15} strokeWidth={1.9} />
        <span className="plan-card__title">{plan.title}</span>
        {plan.status === 'approved' && (
          <span className="plan-card__badge">
            <Check size={12} strokeWidth={2.4} />
            Approved
          </span>
        )}
      </div>
      {plan.summary && <p className="plan-card__summary">{plan.summary}</p>}
      {draft ? (
        <PlanStepsEditor steps={draft} onChange={setDraft} />
      ) : (
        <ol className="plan-card__steps">
          {plan.steps.map((step, index) => (
            <li key={index}>{step}</li>
          ))}
        </ol>
      )}
      {plan.edited && !draft && <p className="plan-card__edited">You changed this plan. The agent is told to follow your version.</p>}
      {pending && draft && (
        <div className="plan-card__actions">
          <button className="btn btn--ghost btn--sm" onClick={() => setDraft(null)}>
            Cancel
          </button>
          <button
            className="btn btn--primary btn--sm"
            disabled={cleanPlanSteps(draft).length === 0}
            onClick={() => {
              editPlanSteps(message.id, draft)
              setDraft(null)
            }}
          >
            Save plan
          </button>
        </div>
      )}
      {pending && !draft && (
        <div className="plan-card__actions">
          <button className="btn btn--ghost btn--sm" disabled={streaming} onClick={() => setDraft([...plan.steps])}>
            <Pencil size={13} strokeWidth={2} />
            Edit steps
          </button>
          <button className="btn btn--ghost btn--sm" disabled={streaming} onClick={() => setComposerDraft('Change the plan: ')}>
            Ask for changes
          </button>
          <button className="btn btn--primary btn--sm" disabled={streaming} onClick={() => approvePlan(message.id)}>
            <Play size={13} strokeWidth={2} />
            Approve and run
          </button>
        </div>
      )}
    </div>
  )
}

/** The plan's steps as text boxes: reworded, moved, removed or added. */
function PlanStepsEditor({ steps, onChange }: { steps: string[]; onChange: (steps: string[]) => void }): JSX.Element {
  const set = (index: number, text: string): void => onChange(steps.map((s, i) => (i === index ? text : s)))
  return (
    <div className="plan-edit">
      <ol className="plan-edit__steps">
        {steps.map((step, index) => (
          <li key={index} className="plan-edit__row">
            <input
              className="input plan-edit__input"
              aria-label={`Step ${index + 1}`}
              value={step}
              maxLength={MAX_STEP_CHARS}
              autoFocus={index === steps.length - 1 && step === ''}
              onChange={(e) => set(index, e.target.value)}
            />
            <button className="icon-btn" aria-label={`Move step ${index + 1} up`} disabled={index === 0} onClick={() => onChange(moveStep(steps, index, -1))}>
              <ArrowUp size={13} strokeWidth={2} />
            </button>
            <button className="icon-btn" aria-label={`Move step ${index + 1} down`} disabled={index === steps.length - 1} onClick={() => onChange(moveStep(steps, index, 1))}>
              <ArrowDown size={13} strokeWidth={2} />
            </button>
            <button className="icon-btn" aria-label={`Remove step ${index + 1}`} disabled={steps.length === 1} onClick={() => onChange(steps.filter((_, i) => i !== index))}>
              <Trash2 size={13} strokeWidth={2} />
            </button>
          </li>
        ))}
      </ol>
      <button className="btn btn--ghost btn--sm" disabled={steps.length >= MAX_PLAN_STEPS} onClick={() => onChange([...steps, ''])}>
        <Plus size={13} strokeWidth={2} />
        Add a step
      </button>
    </div>
  )
}

/* --------------------------------------------------------------- checklist */

/**
 * The checklist of the chat's latest reply, pinned above the composer while it
 * has open items. A plan an earlier reply left behind is not pinned: it no
 * longer says what the agent is doing. Once the reply has finished, a step
 * still marked in progress stops spinning, since nothing is working on it.
 */
export function TodoPanel({ chat }: { chat: Chat }): JSX.Element | null {
  const todos = useMemo<TodoItem[] | null>(() => {
    for (let i = chat.messages.length - 1; i >= 0; i--) {
      if (chat.messages[i].role !== 'assistant') continue
      const list = chat.messages[i].todos
      return list && list.length > 0 ? list : null
    }
    return null
  }, [chat.messages])
  const live = useApp((s) => chat.id in s.runs)

  if (!todos) return null
  const done = todos.filter((t) => t.status === 'done').length
  // A finished list has done its job; it stays in the transcript, not pinned.
  if (done === todos.length) return null
  // Folded, Agent Plan is one line (the step in progress) so it does not take a third of the window above the composer.
  return <AgentPlan steps={todos} live={live} className="tasks-plan" />
}

/* ------------------------------------------------------------------ goal */

const GOAL_LABEL: Record<GoalState['status'], string> = {
  active: 'Working toward goal',
  achieved: 'Goal achieved',
  blocked: 'Blocked — needs you',
  paused: 'Goal paused'
}

export function GoalBanner({ chat }: { chat: Chat }): JSX.Element | null {
  const setGoalStatus = useApp((s) => s.setGoalStatus)
  // Paused while a reply is still being written: the step in hand finishes first.
  const running = useApp((s) => chat.id in s.runs)
  const goal = chat.goal
  if (!goal) return null
  const pausing = goal.status === 'paused' && running
  return (
    <div className="goal-banner" data-status={goal.status} data-pausing={pausing || undefined}>
      <span className="goal-banner__icon">
        {goal.status === 'blocked' ? <TriangleAlert size={14} strokeWidth={2} /> : goal.status === 'achieved' ? <Check size={14} strokeWidth={2.4} /> : <Target size={14} strokeWidth={2} />}
      </span>
      <span className="goal-banner__body">
        <span className="goal-banner__label">
          {pausing ? 'Pausing after this step' : GOAL_LABEL[goal.status]}
          {goal.until && goal.status === 'active'
            ? ` · until ${new Date(goal.until).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
            : goal.iterations > 0 && goal.status === 'active'
              ? ` · ${goal.iterations} continuation${goal.iterations === 1 ? '' : 's'}`
              : ''}
          {goal.status === 'paused' && goal.summary ? ` · ${goal.summary}` : ''}
        </span>
        <span className="goal-banner__text" title={goal.text}>
          {goal.text}
        </span>
      </span>
      {goal.status === 'active' && (
        <button className="icon-btn" aria-label="Pause goal" title="Pause goal" onClick={() => setGoalStatus('paused')}>
          <Pause size={14} strokeWidth={2} />
        </button>
      )}
      {goal.status === 'paused' && !pausing && (
        <button className="icon-btn" aria-label="Resume goal" title="Resume goal on the next message" onClick={() => setGoalStatus('active')}>
          <Play size={14} strokeWidth={2} />
        </button>
      )}
      <button className="icon-btn" aria-label="Clear goal" title="Clear goal" onClick={() => setGoalStatus(null)}>
        <X size={14} strokeWidth={2} />
      </button>
    </div>
  )
}

/* ----------------------------------------------------------------- swarm */

/** A swarm's sub-agents as Eaon's Agent Tree: the lead's summary, then a branch per agent with what it is doing now. */
export const SwarmCard = memo(function SwarmCard({ agents }: { agents: SubagentRun[] }): JSX.Element {
  const modelLabel = agents.find((a) => a.modelLabel)?.modelLabel
  return (
    <AgentTree
      lead={modelLabel ? `Swarm · ${modelLabel}` : 'Swarm'}
      className="swarm-tree"
      agents={agents.map((agent) => ({ id: agent.index, name: agent.role, task: agent.task, status: agent.status, activity: agent.activity, steps: agent.toolCalls, output: agent.output }))}
    />
  )
})

/* ----------------------------------------------------------- screenshots */

export function ToolImages({ images }: { images: string[] }): JSX.Element {
  return (
    <div className="tool-images">
      {images.map((path) => (
        <button key={path} className="tool-images__item" onClick={() => void window.api.app.showItem(path)} title={revealLabel()}>
          {/* fileUrl, not the path pasted after the scheme: C:\… is no URL. */}
          <img src={fileUrl(path)} alt="Screenshot" loading="lazy" />
        </button>
      ))}
    </div>
  )
}

/* ------------------------------------------------------------------ usage */

const compact = (n: number): string => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n))

/**
 * What a turn cost, with the cache share next to it — prompt caching is most
 * of the saving in a long agent turn, and this is where it becomes visible.
 */
export function UsageLine({ usage }: { usage: TokenUsage }): JSX.Element | null {
  const input = usage.input + usage.cacheRead + usage.cacheWrite
  if (input === 0 && usage.output === 0) return null
  const cached = input > 0 ? Math.round((usage.cacheRead / input) * 100) : 0
  return (
    <span className="usage-line" title={`${usage.input.toLocaleString()} uncached input · ${usage.cacheRead.toLocaleString()} cache reads · ${usage.cacheWrite.toLocaleString()} cache writes · ${usage.output.toLocaleString()} output`}>
      {compact(input)} in · {compact(usage.output)} out{cached > 0 ? ` · ${cached}% cached` : ''}
    </span>
  )
}
