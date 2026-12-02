import { useState, type JSX } from 'react'
import './eaonUi.css'

/**
 * Agent Tree: a lead agent and the sub-agents it started, as a branch per
 * sub-agent. The lead's line sums the swarm up (how many run, are done,
 * failed) beside a pip per agent; each branch names the agent in mono, says
 * what it is doing right now while it runs (lit as it works) or its task
 * otherwise, counts its steps, and opens to what it reported back.
 */

export type TreeAgentStatus = 'queued' | 'running' | 'done' | 'error'

export interface TreeAgent {
  id: string | number
  name: string
  task: string
  status: TreeAgentStatus
  /** What it is doing now, shown in place of the task while it runs. */
  activity?: string
  /** Tool calls it has made. */
  steps?: number
  /** What it reported back, or why it failed. */
  output?: string
}

export interface AgentTreeProps {
  agents: TreeAgent[]
  /** The agent that started them. */
  lead?: string
  className?: string
}

function Glyph({ status }: { status: TreeAgentStatus }): JSX.Element {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
      {status === 'queued' && <circle className="q" cx="8" cy="8" r="6" fill="none" strokeWidth="1.5" />}
      {status === 'running' && (
        <>
          <circle className="track" cx="8" cy="8" r="6" fill="none" strokeWidth="1.6" />
          <circle className="spin" cx="8" cy="8" r="6" fill="none" strokeWidth="1.6" strokeLinecap="round" strokeDasharray="9 29" />
        </>
      )}
      {status === 'done' && (
        <>
          <circle className="ok" cx="8" cy="8" r="7" />
          <path className="mark" d="M5 8.2 7 10.1 11 6" fill="none" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
      {status === 'error' && (
        <>
          <circle className="bad" cx="8" cy="8" r="7" />
          <path className="mark" d="M8 4.6v4.2M8 11.2v.2" fill="none" strokeWidth="1.7" strokeLinecap="round" />
        </>
      )}
    </svg>
  )
}

function summary(agents: TreeAgent[]): string {
  const count = (status: TreeAgentStatus): number => agents.filter((a) => a.status === status).length
  const parts = [`${agents.length} ${agents.length === 1 ? 'agent' : 'agents'}`]
  const running = count('running')
  const queued = count('queued')
  const done = count('done')
  const failed = count('error')
  if (running) parts.push(`${running} working`)
  if (queued) parts.push(`${queued} waiting`)
  if (done) parts.push(`${done} done`)
  if (failed) parts.push(`${failed} failed`)
  return parts.join(' · ')
}

function Branch({ agent }: { agent: TreeAgent }): JSX.Element {
  const [open, setOpen] = useState(false)
  const opens = Boolean(agent.output)
  const running = agent.status === 'running'
  const line = running && agent.activity ? agent.activity : agent.task
  return (
    <li className="eui-tree__node" data-status={agent.status}>
      <button
        type="button"
        className="eui-tree__row"
        data-static={!opens || undefined}
        aria-expanded={opens ? open : undefined}
        onClick={() => opens && setOpen(!open)}
        title={agent.task}
      >
        <span className="eui-tree__glyph">
          <Glyph status={agent.status} />
        </span>
        <span className="eui-sr">{agent.status === 'error' ? 'Failed' : agent.status === 'queued' ? 'Waiting' : agent.status === 'running' ? 'Working' : 'Done'}: </span>
        <span className="eui-tree__name">{agent.name}</span>
        <span className="eui-tree__task">
          <span className={running ? 'eui-working' : undefined}>{line}</span>
        </span>
        {(agent.steps ?? 0) > 0 && (
          <span className="eui-tree__steps">
            {agent.steps} {agent.steps === 1 ? 'step' : 'steps'}
          </span>
        )}
        {!opens && <span className="eui-tree__gap" aria-hidden />}
        {opens && (
          <svg className="eui-chev" width="14" height="14" viewBox="0 0 16 16" aria-hidden>
            <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </button>
      {opens && (
        <div className="eui-fold" data-open={open || undefined}>
          <div>
            <div className="eui-tree__out">{agent.output}</div>
          </div>
        </div>
      )}
    </li>
  )
}

export function AgentTree({ agents, lead = 'Lead agent', className }: AgentTreeProps): JSX.Element {
  return (
    <section className={['eui', 'eui-tree', className].filter(Boolean).join(' ')} aria-label={`${lead}: ${summary(agents)}`}>
      <header className="eui-tree__lead">
        <span className="eui-tree__hub" aria-hidden>
          <svg width="15" height="15" viewBox="0 0 16 16">
            <circle cx="8" cy="3.5" r="2" fill="currentColor" />
            <circle cx="3.5" cy="12.5" r="2" fill="currentColor" opacity="0.7" />
            <circle cx="12.5" cy="12.5" r="2" fill="currentColor" opacity="0.7" />
            <path d="M8 5.5v3M8 8.5 4 11M8 8.5l4 2.5" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
          </svg>
        </span>
        <span className="eui-tree__lead-text">
          <span className="eui-tree__lead-name">{lead}</span>
          <span className="eui-tree__summary" aria-live="polite">
            {summary(agents)}
          </span>
        </span>
        <span className="eui-tree__pips" aria-hidden>
          {agents.map((agent) => (
            <i key={agent.id} data-status={agent.status} />
          ))}
        </span>
      </header>
      <ul className="eui-tree__branches">
        {agents.map((agent) => (
          <Branch key={agent.id} agent={agent} />
        ))}
      </ul>
    </section>
  )
}
