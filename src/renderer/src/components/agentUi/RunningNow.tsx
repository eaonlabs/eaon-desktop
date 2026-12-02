import { useRef, type JSX } from 'react'
import { ChevronDown, Square } from 'lucide-react'
import { useApp } from '../../state/store'
import { Popover, useDisclosure } from '../ui'
import { DotMatrix } from '../agent/Loaders'
import { openRun, useAgentRuns, type AgentRun } from './agentRuns'

/**
 * Every agent at work, from any screen: a quiet pill in the top bar ("2
 * running · 1 needs you") that opens into the list. Each row says what the
 * agent is doing; one waiting on you has Open, a running chat has Stop. The
 * pill isn't there while nothing runs.
 */
export function RunningNow(): JSX.Element | null {
  const runs = useAgentRuns()
  const anchor = useRef<HTMLButtonElement>(null)
  const list = useDisclosure()
  const needs = runs.filter((run) => run.state === 'needs').length
  const running = runs.length - needs
  if (runs.length === 0) return null
  const said = [running > 0 && `${running} running`, needs > 0 && `${needs} need${needs === 1 ? 's' : ''} you`].filter(Boolean).join(', ')
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className="running-now"
        data-open={list.open || undefined}
        aria-expanded={list.open}
        aria-label={`Agents at work: ${said}`}
        title="Agents at work"
        onClick={list.toggle}
      >
        {running > 0 && (
          <span className="running-now__part">
            <span className="running-now__dot" data-state="running" aria-hidden />
            {running} running
          </span>
        )}
        {running > 0 && needs > 0 && <span className="running-now__sep" aria-hidden />}
        {needs > 0 && (
          <span className="running-now__part">
            <span className="running-now__dot" data-state="needs" aria-hidden />
            {needs} need{needs === 1 ? 's' : ''} you
          </span>
        )}
        <ChevronDown size={13} strokeWidth={2} className="running-now__chev" aria-hidden />
      </button>
      <Popover anchor={anchor} open={list.open} onClose={list.close} placement="bottom-end" width={340} className="running-list">
        <div className="running-list__head">
          At work <span className="running-list__count">{runs.length}</span>
        </div>
        <div className="running-list__rows" role="list">
          {runs.map((run) => (
            <RunRow key={run.key} run={run} onOpen={list.close} />
          ))}
        </div>
      </Popover>
    </>
  )
}

function RunRow({ run, onOpen }: { run: AgentRun; onOpen: () => void }): JSX.Element {
  const stop = useApp((s) => s.stop)
  const open = (): void => {
    onOpen()
    openRun(run)
  }
  return (
    <div className="run-row" role="listitem" data-state={run.state}>
      <button type="button" className="run-row__main" onClick={open} title={`Open ${run.title}`}>
        <span className="run-row__icon" aria-hidden>
          {run.state === 'needs' ? <span className="run-row__ring" /> : <DotMatrix motion={run.kind === 'worker' ? 'orbit' : 'think'} size={13} />}
        </span>
        <span className="run-row__text">
          <span className="run-row__title">{run.title}</span>
          <span className="run-row__detail">{run.detail}</span>
        </span>
      </button>
      {run.state === 'needs' ? (
        <>
          <span className="run-row__badge">Needs you</span>
          <button type="button" className="btn btn--sm" onClick={open}>
            Open
          </button>
        </>
      ) : run.kind === 'chat' ? (
        <button type="button" className="icon-btn run-row__stop" aria-label={`Stop ${run.title}`} title="Stop" onClick={() => stop(run.id)}>
          <Square size={11} strokeWidth={2.4} fill="currentColor" />
        </button>
      ) : null}
    </div>
  )
}
