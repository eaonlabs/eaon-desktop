import { memo, useMemo, useState, type JSX } from 'react'
import { Bot, Brain, Check, ChevronRight, Eye, FolderSearch, Globe, Hammer, MonitorSmartphone, Puzzle, Search, SquarePen, Terminal, Wrench } from '../icons'
import type { ChatToolPart, TodoItem } from '@shared/types'
import { Markdown } from '../agent/Markdown'
import { describeToolPart, ToolCall } from '../agent/ToolCall'
import { CommandTransit } from '../agent/StepCards'
import { isGitHubCommand } from '../agent/githubLink'
import { Octicon } from '../pullRequests/octicons'
import { DiffStat } from '../chatCode/diff/DiffCard'
import { AgentPlan } from '../ui/eaon/AgentPlan'
import { PluginLogo } from '../plugins/PluginLogo'
import { liveStep, runLines, stepKind, stepSummary, thoughtLine, thoughtRest, type StepCall, type StepKind } from './workLog'
import { pluginSteps, type PluginApp } from './pluginSteps'

/**
 * A reply's work, line by line: each run of calls as one quiet line of what
 * it did, opening into the calls themselves, and each thought as a line of
 * its own. While a run is going its line says what it is doing now.
 */

const ICON: Record<StepKind | 'mixed', typeof Eye> = {
  read: Eye,
  list: FolderSearch,
  search: Search,
  web: Globe,
  page: Globe,
  edit: SquarePen,
  command: Terminal,
  skill: Puzzle,
  browser: Globe,
  computer: MonitorSmartphone,
  agent: Bot,
  other: Wrench,
  mixed: Hammer
}

const gh = (part: ChatToolPart): boolean => part.name === 'run_command' && isGitHubCommand(part.input.command)

const toCall = (part: ChatToolPart): StepCall => {
  const described = describeToolPart(part)
  return { name: part.name, status: part.status, target: described.detail, label: described.label, plugin: pluginSteps(part.name, part.input) }
}

/** The apps a run of plugin calls used, as their logos: two at most, the second tucked behind the first. */
function AppLogos({ apps }: { apps: PluginApp[] }): JSX.Element {
  return (
    <span className="wl-row__icon wl-row__apps" aria-hidden>
      {apps.slice(0, 2).map((app) => (
        <PluginLogo key={app.name} logo={app.logo} name={app.name} size={18} />
      ))}
    </span>
  )
}

/** A run of calls: "Changed 2 files and ran 1 command +100 −6", opening into each call's own row. */
export const ToolRun = memo(function ToolRun({ parts }: { parts: ChatToolPart[] }): JSX.Element {
  const [open, setOpen] = useState(false)
  const calls = useMemo(() => parts.map(toCall), [parts])
  const summary = useMemo(() => stepSummary(calls), [calls])
  const lines = useMemo(() => runLines(parts), [parts])
  let at = -1
  for (let i = calls.length - 1; i >= 0 && at < 0; i--) if (calls[i].status === 'running' || calls[i].status === 'preparing') at = i
  const running: StepCall | null = at < 0 ? null : calls[at]
  const Icon = ICON[running ? stepKind(running.name) : summary.kind]
  // Commands that worked on GitHub (`gh pr create`) show its mark, as its links in the reply do.
  // Only when they all did: one `gh api` among curl and grep put GitHub's logo on the lot.
  const github = running ? gh(parts[at]) : summary.kind === 'command' && parts.every((p) => p.name !== 'run_command' || gh(p))
  const label = running ? liveStep(running) : summary.text
  // A plugin call shows its app's logo: the one running now, or every app the finished run used.
  const runningApp = running?.plugin?.find((s) => !s.lookup && s.app)?.app ?? running?.plugin?.find((s) => s.app)?.app
  const apps: PluginApp[] = running ? (runningApp ? [runningApp] : []) : summary.apps
  // Plugin calls with no app to show (looking the plugins up) get the plugin mark, not a wrench.
  const plugged = running ? Boolean(running.plugin?.length) : calls.every((c) => c.plugin && c.plugin.length > 0)
  // The run's latest command: one carrying something (an install, a download) shows its trip under
  // the folded line, so it is followed without opening the steps; open, its own card shows it.
  const command = useMemo(() => [...parts].reverse().find((p) => p.name === 'run_command') ?? null, [parts])
  return (
    <div className="wl" data-open={open || undefined}>
      <button type="button" className="wl-row" aria-expanded={open} onClick={() => setOpen(!open)} title={open ? 'Hide the steps' : 'Show the steps'}>
        {apps.length > 0 ? (
          <AppLogos apps={apps} />
        ) : (
          <span className="wl-row__icon" aria-hidden>
            {github ? <Octicon name="mark-github" size={15} /> : plugged ? <Puzzle size={16} strokeWidth={1.8} /> : <Icon size={16} strokeWidth={1.8} />}
          </span>
        )}
        <span className={`wl-row__label${running ? ' step-shimmer' : ''}`}>{label}</span>
        {!running && <DiffStat added={lines.added} removed={lines.removed} className="wl-row__stat" />}
        {!running && summary.failed > 0 && <span className="wl-row__failed">{summary.failed} failed</span>}
        {/* Stopped by you or refused by the run's rules: not a failure, and not red. */}
        {!running && summary.skipped > 0 && (
          <span className="wl-row__failed" data-skipped title="Held back by the safety rules or by you. Open the steps to see why.">
            {summary.skipped} held back
          </span>
        )}
        {/* All of it went through: a quiet tick says so, as nothing else on the line does. */}
        {!running && summary.failed === 0 && summary.skipped === 0 && <Check size={14} strokeWidth={2.2} className="wl-row__done" aria-label="Done" />}
        <ChevronRight size={14} strokeWidth={2} className="wl-row__chev" aria-hidden />
      </button>
      {!open && <CommandTransit part={command} />}
      {open && (
        <div className="wl__calls">
          {parts.map((part) => (
            <ToolCall key={part.id} part={part} />
          ))}
        </div>
      )}
    </div>
  )
})

/**
 * A thought: its line (the summary's title, or its first sentence) in full,
 * opening into the reasoning. The one being written now says Thinking.
 */
export const ThoughtRow = memo(function ThoughtRow({ text, live }: { text: string; live: boolean }): JSX.Element {
  const [open, setOpen] = useState(false)
  const line = useMemo(() => thoughtLine(text), [text])
  const more = text.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim().length > line.length + 2
  if (live) {
    return (
      <div className="wl wl--thought">
        <div className="wl-row" data-static>
          <span className="wl-row__icon" aria-hidden>
            <Brain size={16} strokeWidth={1.8} />
          </span>
          <span className="wl-row__label step-shimmer">Thinking</span>
        </div>
      </div>
    )
  }
  return (
    <div className="wl wl--thought" data-open={open || undefined}>
      <button
        type="button"
        className="wl-row wl-row--wrap"
        aria-expanded={more ? open : undefined}
        data-static={!more || undefined}
        onClick={() => more && setOpen(!open)}
      >
        <span className="wl-row__icon" aria-hidden>
          <Brain size={16} strokeWidth={1.8} />
        </span>
        <span className="wl-row__label">{line || 'Thought'}</span>
        {more && <ChevronRight size={14} strokeWidth={2} className="wl-row__chev" aria-hidden />}
      </button>
      {open && (
        <div className="wl__thought">
          <Markdown text={thoughtRest(text)} />
        </div>
      )}
    </div>
  )
})

/**
 * A reply's plan once it is no longer pinned above the composer (all its
 * steps done, or a later reply came): one line, opening into the steps.
 */
export const PlanRow = memo(function PlanRow({ todos }: { todos: TodoItem[] }): JSX.Element {
  // The plan a finished reply worked through, as Eaon's Agent Plan, folded to its line.
  return <AgentPlan steps={todos} className="wl-plan" />
})
