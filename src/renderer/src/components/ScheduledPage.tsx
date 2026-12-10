import { useCallback, useEffect, useMemo, useState } from 'react'
import { CalendarClock, Plus, X } from './icons'
import { useShallow } from 'zustand/react/shallow'
import type { ScheduledTask, TaskRun } from '@shared/scheduler'
import { buildScheduleRows, type ScheduleRow } from '@shared/schedules'
import type { Worker } from '@shared/workers'
import { resolveSelection } from '@shared/modelSelection'
import { Card, Modal, Row, Section, Segmented, Switch } from './ui'
import { TopBar } from './TopBar'
import { revealChat, useApp } from '../state/store'
import { ScheduleList } from './scheduled/ScheduleList'
import { TaskCard } from './scheduled/TaskCard'
import { cleanError, TaskEditor } from './scheduled/TaskEditor'
import { ScheduledRuns } from './agentUi/ScheduledRuns'

/** How the page lays out what it shows: the list it always had, or a week board. */
type Layout = 'list' | 'week'
const LAYOUT_KEY = 'eaon.scheduledView'
/** The Automations view's board leaves workers out; one empty list keeps its memo steady. */
const NO_WORKERS: Worker[] = []

/** The layout picked last time. Storage can be unavailable (a locked-down profile); the list is the default then. */
function savedLayout(): Layout {
  try {
    return localStorage.getItem(LAYOUT_KEY) === 'week' ? 'week' : 'list'
  } catch {
    return 'list'
  }
}

/**
 * Scheduled tasks. The tasks themselves live in the main process
 * (`features/scheduler`), which runs them whether or not this page — or any
 * window — is open; the page only lists and edits them.
 */

/** Re-renders on an interval so "in 5 min" stays true while the page is open. */
function useNow(every: number): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), every)
    return () => clearInterval(timer)
  }, [every])
  return now
}

export function ScheduledPage(): JSX.Element {
  const providers = useApp((s) => s.providers)
  const [tasks, setTasks] = useState<ScheduledTask[] | null>(null)
  const [editing, setEditing] = useState<ScheduledTask | null>(null)
  const [editorOpen, setEditorOpen] = useState(false)
  const [deleting, setDeleting] = useState<ScheduledTask | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Automations as cards, or every schedule (automations and what workers run on a clock) in one list.
  const [view, setView] = useState<'automations' | 'all'>('automations')
  // Either view as a list or as a week board; remembered across visits.
  const [layout, setLayout] = useState<Layout>(savedLayout)
  const chooseLayout = useCallback((next: Layout) => {
    setLayout(next)
    try {
      localStorage.setItem(LAYOUT_KEY, next)
    } catch {
      // Not remembered this time; the switch still works for this visit.
    }
  }, [])
  const [workers, setWorkers] = useState<Worker[]>([])
  const now = useNow(30_000)
  const [background, setBackground] = useState<{ supported: boolean; enabled: boolean } | null>(null)
  const isMac = navigator.platform.startsWith('Mac')

  useEffect(() => {
    void window.api.app.background().then(setBackground)
  }, [])

  useEffect(() => {
    let live = true
    void window.api.scheduler.list().then((list) => live && setTasks(list))
    const off = window.api.scheduler.onTasks(setTasks)
    return () => {
      live = false
      off()
    }
  }, [])

  useEffect(() => {
    if (view !== 'all') return
    let live = true
    void window.api.workers.list().then((list) => live && setWorkers(list ?? []), () => {})
    const off = window.api.workers.onChanged((list) => live && setWorkers(list))
    return () => {
      live = false
      off()
    }
  }, [view])

  const scheduleRows = useMemo(() => (view === 'all' && tasks ? buildScheduleRows(tasks, workers, now) : []), [view, tasks, workers, now])

  // Newest first, and stable: ordering by next run would make a card jump
  // away from the pointer the moment it starts running.
  const sorted = useMemo(() => (tasks ? [...tasks].sort((a, b) => b.createdAt - a.createdAt) : []), [tasks])

  const attempt = useCallback((action: () => Promise<unknown>): void => {
    setError(null)
    action().catch((e) => setError(cleanError(e)))
  }, [])

  const openEditor = useCallback((task: ScheduledTask | null) => {
    setEditing(task)
    setEditorOpen(true)
  }, [])
  // A card on the week board opens its automation in the same editor the list's Edit does.
  const openAutomation = useCallback(
    (taskId: string) => {
      const task = tasks?.find((t) => t.id === taskId)
      if (task) openEditor(task)
    },
    [tasks, openEditor]
  )
  const onToggle = useCallback(
    (task: ScheduledTask, enabled: boolean) => attempt(() => window.api.scheduler.setEnabled(task.id, enabled)),
    [attempt]
  )
  const onRunNow = useCallback((task: ScheduledTask) => attempt(() => window.api.scheduler.runNow(task.id)), [attempt])
  const onRetry = useCallback((task: ScheduledTask, run: TaskRun) => attempt(() => window.api.scheduler.retry(task.id, run.id)), [attempt])
  const onStop = useCallback((task: ScheduledTask) => attempt(() => window.api.scheduler.cancel(task.id)), [attempt])
  const onOpenChat = useCallback((chatId: string) => revealChat(chatId), [])
  const onPauseRow = useCallback(
    (row: ScheduleRow, paused: boolean) =>
      attempt(() =>
        row.kind === 'automation' && row.automationId
          ? window.api.scheduler.setEnabled(row.automationId, !paused)
          : window.api.workers.setRoutinePaused(row.workerId!, row.routineId!, paused)
      ),
    [attempt]
  )
  const onStopRow = useCallback(
    (row: ScheduleRow) => attempt(() => (row.kind === 'watch' && row.watchId ? window.api.workers.removeWatch(row.workerId!, row.watchId) : window.api.workers.stopWakeup(row.workerId!, row.threadId))),
    [attempt]
  )

  // The same resolution the run itself uses (shared/modelSelection): a pinned
  // model that can't run says so here, before its next slot fails.
  const modelLabel = (task: ScheduledTask): string | null => {
    if (!task.model) return null
    const resolved = resolveSelection(task.model, providers)
    if (resolved.model) return resolved.model.label
    return `${resolved.wanted?.label ?? task.model.modelId} (unavailable: ${resolved.reason ?? 'not offered now'})`
  }

  return (
    <div className="page">
      <TopBar
        variant="page__bar"
        right={
          <button className="btn btn--primary" onClick={() => openEditor(null)}>
            <Plus size={14} strokeWidth={2} />
            New automation
          </button>
        }
      />

      <div className="page__scroll scroll">
        <div className={`page__inner page__inner--sched${layout === 'week' ? ' page__inner--sched-week' : ''}`}>
          <h1 className="page__title">{view === 'all' ? 'All schedules' : 'Automations'}</h1>
          <p className="page__subtitle">
            {view === 'all'
              ? 'Everything that runs on a clock, soonest first: your automations, and the routines, wake-ups and watches your workers run on their own. Pause one here; it carries on from its next slot when you resume it.'
              : 'Prompts that run on their own while Eaon is running: daily, weekly, every few minutes, once, or on a cron schedule. Each run lands in Chat as a new chat. What your workers run and watch on their own is under All schedules.'}
          </p>
          {/* What to show, then how: the week board shows whichever of the two is picked. */}
          <div className="sched-view sr-view-switch">
            <Segmented
              value={view}
              options={[
                { value: 'automations', label: 'Automations' },
                { value: 'all', label: 'All schedules' }
              ]}
              onChange={setView}
            />
            <Segmented
              value={layout}
              options={[
                { value: 'list', label: 'List' },
                { value: 'week', label: 'Week' }
              ]}
              onChange={chooseLayout}
            />
          </div>

          {error && (
            <div className="sched-alert" role="alert">
              <span>{error}</span>
              <button className="icon-btn" aria-label="Dismiss" onClick={() => setError(null)}>
                <X size={14} strokeWidth={2} />
              </button>
            </div>
          )}

          {view === 'all' ? (
            tasks === null ? null : scheduleRows.length === 0 ? (
              <Section>
                <Card>
                  <Row title="Nothing is scheduled" description="Automations, and the routines, wake-ups and watches your workers set, show up here with when they run next." />
                </Card>
              </Section>
            ) : layout === 'week' ? (
              <ScheduledRuns tasks={tasks} workers={workers} now={now} onOpenAutomation={openAutomation} />
            ) : (
              <ScheduleList rows={scheduleRows} now={now} onPause={onPauseRow} onStop={onStopRow} />
            )
          ) : tasks === null ? null : sorted.length === 0 ? (
            <Section>
              <Card>
                <Row
                  title="No automations yet"
                  description="Run a prompt every morning, every few hours, on weekdays, once at a set time, or on any cron schedule."
                >
                  <button className="btn" onClick={() => openEditor(null)}>
                    <CalendarClock size={14} strokeWidth={1.9} />
                    Create
                  </button>
                </Row>
              </Card>
            </Section>
          ) : layout === 'week' ? (
            <ScheduledRuns tasks={tasks} workers={NO_WORKERS} now={now} onOpenAutomation={openAutomation} />
          ) : (
            <div className="sched-list">
              {sorted.map((task) => (
                <TaskCard
                  key={task.id}
                  task={task}
                  now={now}
                  modelLabel={modelLabel(task)}
                  onEdit={openEditor}
                  onDelete={setDeleting}
                  onToggle={onToggle}
                  onRunNow={onRunNow}
                  onRetry={onRetry}
                  onStop={onStop}
                  onOpenChat={onOpenChat}
                  onError={setError}
                />
              ))}
            </div>
          )}

          {background?.supported && (
            <Section label="Background">
              <Card>
                <Row
                  title="Keep running in the background"
                  description={
                    isMac
                      ? 'Starts Eaon when you log in, without opening a window, so schedules keep running after a restart. Quitting Eaon stops them.'
                      : 'Starts Eaon when you sign in, and keeps it in the notification area when you close the window, so schedules keep running. Quit from that icon to stop them.'
                  }
                >
                  <Switch
                    label="Keep running in the background"
                    checked={background.enabled}
                    onChange={(enabled) => attempt(() => window.api.app.setBackground(enabled).then(setBackground))}
                  />
                </Row>
              </Card>
            </Section>
          )}
        </div>
      </div>

      <TaskEditor open={editorOpen} task={editing} onClose={() => setEditorOpen(false)} />

      <Modal
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={`Delete “${deleting?.name ?? ''}”?`}
        actions={
          <>
            <button className="btn btn--ghost" onClick={() => setDeleting(null)}>
              Cancel
            </button>
            <button
              className="btn btn--danger"
              onClick={() => {
                const task = deleting
                setDeleting(null)
                if (task) attempt(() => window.api.scheduler.remove(task.id))
              }}
            >
              Delete
            </button>
          </>
        }
      >
        It stops running. Chats from its earlier runs stay in the sidebar.
      </Modal>
    </div>
  )
}
