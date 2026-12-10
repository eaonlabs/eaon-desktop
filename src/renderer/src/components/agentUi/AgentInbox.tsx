import { useEffect, useId, useMemo, useRef, useState, type JSX } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { Activity, ChevronDown, CircleCheck, Columns3, Hand, List, Search, TriangleAlert, Wrench } from '../icons'
import { resolveSelection } from '@shared/modelSelection'
import { MAIN_THREAD, relativeTime, threadKey, workerMood, type Worker, type WorkerExecution, type WorkerMood } from '@shared/workers'
import { useApp } from '../../state/store'
import { TopBar } from '../TopBar'
import { Segmented } from '../ui'
import { DotMatrix } from '../agent/Loaders'
import { approvalRisk } from '../agent/ApprovalCard'
import { WorkerFace } from '../workers/WorkerFace'
import { useAnswer } from '../workers/WorkerAutonomy'
import { errorText, useWorkers } from '../workers/workersStore'
import { buildInbox, elapsed, plainText, stepsBefore, workersToLoad, type InboxColumn, type InboxItem } from './inboxItems'
import '../../styles/agentUi/agentInbox.css'

/**
 * The Workers tab's Inbox: the whole team's work on one board. Needs you
 * holds every question and approval a worker is waiting on, Running every
 * thread at work now, and Done what finished in the last day (failures
 * included, with what went wrong). As a board the three sit side by side,
 * as a list they stack; both show the same items. A card opens its worker at
 * the thread it is about; an approval can be allowed or denied right on the
 * card, through the same answer the worker's own page sends.
 */

type Layout = 'board' | 'list'

const LAYOUT_KEY = 'eaon.workers.inboxLayout'

const COLUMNS: { id: InboxColumn; label: string; empty: string; icon: JSX.Element }[] = [
  { id: 'needs', label: 'Needs you', empty: 'Nothing is waiting on you.', icon: <Hand size={14} strokeWidth={2} /> },
  { id: 'running', label: 'Running', empty: 'No one is working right now.', icon: <Activity size={14} strokeWidth={2} /> },
  { id: 'done', label: 'Done', empty: 'Nothing finished in the last day.', icon: <CircleCheck size={14} strokeWidth={2} /> }
]

function readLayout(): Layout {
  try {
    return localStorage.getItem(LAYOUT_KEY) === 'list' ? 'list' : 'board'
  } catch {
    return 'board'
  }
}

export function AgentInbox(): JSX.Element {
  const { workers, executions, threads, now, ready, select } = useWorkers(
    useShallow((s) => ({ workers: s.workers, executions: s.executions, threads: s.threads, now: s.now, ready: s.ready, select: s.select }))
  )
  const [layout, setLayout] = useState<Layout>(readLayout)
  const chooseLayout = (next: Layout): void => {
    setLayout(next)
    try {
      localStorage.setItem(LAYOUT_KEY, next)
    } catch {
      /* private storage: the choice lasts until the page closes */
    }
  }

  const history = useRunHistory(workers, now)
  const columns = useMemo(() => buildInbox({ workers, executions, threads, now }), [workers, executions, threads, now])
  useRunningThreads(columns.running)
  const moods = useMemo(() => new Map(workers.map((w) => [w.id, workerMood(w, now)])), [workers, now])

  return (
    <div className="page inbox-page">
      <TopBar
        variant="page__bar"
        left={
          <nav className="inbox-crumbs" aria-label="Where you are">
            <button type="button" className="inbox-crumbs__link" onClick={() => select(null)} title="Back to the team">
              Workers
            </button>
            <span className="inbox-crumbs__sep" aria-hidden>
              /
            </span>
            <span className="inbox-crumbs__here" aria-current="page">
              Inbox
            </span>
          </nav>
        }
        right={
          <Segmented
            value={layout}
            onChange={chooseLayout}
            options={[
              {
                value: 'board',
                label: (
                  <span className="inbox-switch__opt">
                    <Columns3 size={13} strokeWidth={2} aria-hidden />
                    Board
                  </span>
                )
              },
              {
                value: 'list',
                label: (
                  <span className="inbox-switch__opt">
                    <List size={13} strokeWidth={2} aria-hidden />
                    List
                  </span>
                )
              }
            ]}
          />
        }
      />
      <div className="page__scroll scroll">
        <div className="inbox" data-layout={layout}>
          {!ready ? (
            <div className="inbox__loading">
              <DotMatrix motion="scan" size={14} /> Loading your team…
            </div>
          ) : (
            COLUMNS.map((column, index) => (
              <InboxSection
                key={column.id}
                column={column}
                items={columns[column.id]}
                layout={layout}
                moods={moods}
                now={now}
                index={index}
                note={column.id === 'done' ? <HistoryNote history={history} /> : null}
              />
            ))
          )}
        </div>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ loading */

interface HistoryState {
  /** Workers whose runs are on their way. */
  loading: string[]
  /** Workers whose runs couldn't be fetched, with why. */
  failed: { id: string; name: string; error: string }[]
  retry: () => void
}

/**
 * Fetches the run receipts the board reads (see workersToLoad), once per
 * worker: after that, the store's execution pushes keep each list current.
 * A worker whose history the Activity panel already loaded isn't fetched
 * again.
 */
function useRunHistory(workers: Worker[], now: number): HistoryState {
  const loadExecutions = useWorkers((s) => s.loadExecutions)
  const loaded = useWorkers(useShallow((s) => Object.keys(s.executions)))
  const asked = useRef(new Set<string>())
  const [loading, setLoading] = useState<string[]>([])
  const [failed, setFailed] = useState<{ id: string; error: string }[]>([])
  const [attempt, setAttempt] = useState(0)
  const wanted = workersToLoad(workers, now).filter((id) => !loaded.includes(id))
  const key = wanted.join(',')

  // Each load settles its own state whenever it lands: a load is asked for
  // once (StrictMode's second run of this effect skips it), so gating its
  // result on the run that started it would leave it loading for good.
  useEffect(() => {
    for (const id of wanted) {
      if (asked.current.has(id)) continue
      asked.current.add(id)
      setLoading((ids) => [...ids, id])
      loadExecutions(id)
        .then(() => setFailed((list) => list.filter((f) => f.id !== id)))
        .catch((error: unknown) => {
          // Forgotten, so Try again asks for it afresh.
          asked.current.delete(id)
          setFailed((list) => [...list.filter((f) => f.id !== id), { id, error: errorText(error) }])
        })
        .finally(() => setLoading((ids) => ids.filter((x) => x !== id)))
    }
    // `wanted` is keyed by its ids; `attempt` re-runs it for Try again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt, loadExecutions])

  const names = new Map(workers.map((w) => [w.id, w.name]))
  return {
    loading,
    failed: failed.filter((f) => names.has(f.id)).map((f) => ({ ...f, name: names.get(f.id)! })),
    retry: () => {
      setFailed([])
      setAttempt((n) => n + 1)
    }
  }
}

/**
 * Loads the transcript of each running thread not loaded yet, so its card can
 * count the tool calls in the reply being written and keep counting as the
 * stream arrives. At most WORKER_CONCURRENCY threads run at once, so this is
 * a handful of loads, each made once.
 */
function useRunningThreads(running: InboxItem[]): void {
  const threads = useWorkers((s) => s.threads)
  const loadThread = useWorkers((s) => s.loadThread)
  const asked = useRef(new Set<string>())
  const missing = running.map((item) => threadKey(item.workerId, item.threadId)).filter((key) => !threads[key])
  const key = missing.join(',')
  useEffect(() => {
    for (const item of running) {
      const id = threadKey(item.workerId, item.threadId)
      if (threads[id] || asked.current.has(id)) continue
      asked.current.add(id)
      // A thread that can't be loaded just shows no counts; the card is still right without them.
      loadThread(item.workerId, item.threadId).catch(() => asked.current.delete(id))
    }
    // Keyed by the threads still missing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, loadThread])
}

function HistoryNote({ history }: { history: HistoryState }): JSX.Element | null {
  if (history.failed.length > 0) {
    const names = history.failed.map((f) => f.name).join(', ')
    return (
      <div className="inbox-note" role="alert">
        <span title={history.failed.map((f) => `${f.name}: ${f.error}`).join('\n')}>Couldn’t load the runs of {names}.</span>
        <button type="button" className="btn btn--sm" onClick={history.retry}>
          Try again
        </button>
      </div>
    )
  }
  if (history.loading.length > 0) {
    return (
      <div className="inbox-note">
        <DotMatrix motion="scan" size={12} /> Loading recent runs…
      </div>
    )
  }
  return null
}

/* ------------------------------------------------------------------ columns */

function InboxSection({
  column,
  items,
  layout,
  moods,
  now,
  index,
  note
}: {
  column: (typeof COLUMNS)[number]
  items: InboxItem[]
  layout: Layout
  moods: Map<string, WorkerMood>
  now: number
  index: number
  note: JSX.Element | null
}): JSX.Element {
  const headId = useId()
  // The oldest question opens with its details showing: it is the one to deal with first.
  const firstAsk = column.id === 'needs' ? items[0]?.key : undefined
  return (
    <section className="inbox-col" data-column={column.id} aria-labelledby={headId} style={{ ['--i' as string]: index }}>
      <h2 id={headId} className="inbox-col__head">
        <span className="inbox-col__icon" aria-hidden>
          {column.icon}
        </span>
        <span className="inbox-col__label">{column.label}</span>
        <span className="inbox-col__count" data-some={items.length > 0 || undefined} aria-label={`${items.length} item${items.length === 1 ? '' : 's'}`}>
          {items.length}
        </span>
      </h2>
      {note}
      {items.length === 0 ? (
        <p className="inbox-col__empty">{column.empty}</p>
      ) : (
        <ul className="inbox-col__items">
          {items.map((item) => (
            <li key={item.key}>
              <InboxCard item={item} layout={layout} mood={moods.get(item.workerId) ?? 'neutral'} now={now} defaultOpen={item.key === firstAsk} />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/* ------------------------------------------------------------------ cards */

/** Opens the item's worker at the thread it is about. */
function openItem(item: Pick<InboxItem, 'workerId' | 'threadId'>): void {
  const store = useWorkers.getState()
  store.select(item.workerId)
  store.selectThread(item.workerId, item.threadId)
}

function InboxCard({ item, layout, mood, now, defaultOpen }: { item: InboxItem; layout: Layout; mood: WorkerMood; now: number; defaultOpen: boolean }): JSX.Element {
  const [expanded, setExpanded] = useState(defaultOpen)
  const detailId = useId()
  const detail = plainText(item.detail)
  return (
    <article className="inbox-card" data-tone={item.tone} data-layout={layout} data-open={(item.ask && expanded) || undefined}>
      <div className="inbox-card__top">
        <button type="button" className="inbox-card__main" onClick={() => openItem(item)} title={`Open ${item.title}`}>
          <span className="inbox-card__mark" aria-hidden>
            <WorkerFace color={item.color} shape={item.shape} mood={mood} size={layout === 'list' ? 22 : 20} attention={item.tone === 'needs'} />
          </span>
          <span className="inbox-card__text">
            <span className="inbox-card__title-row">
              <span className="inbox-card__title">{item.title}</span>
              {item.title !== item.workerName && <span className="inbox-card__who">{item.workerName}</span>}
            </span>
            <span className="inbox-card__detail" title={detail}>
              {detail}
            </span>
          </span>
        </button>
        {item.ask && (
          <button
            type="button"
            className="icon-btn inbox-card__more"
            aria-expanded={expanded}
            aria-controls={detailId}
            aria-label={expanded ? 'Hide the details' : 'Show the details'}
            title={expanded ? 'Hide the details' : 'Show the details'}
            onClick={() => setExpanded(!expanded)}
          >
            <ChevronDown size={15} strokeWidth={2} />
          </button>
        )}
      </div>
      <div className="inbox-card__foot">
        <StatusLine item={item} now={now} />
        <Counts item={item} />
      </div>
      {item.ask && expanded && <AskDetail id={detailId} item={item} now={now} />}
    </article>
  )
}

/** The line under a card: how long it has waited or run, or how it ended. */
function StatusLine({ item, now }: { item: InboxItem; now: number }): JSX.Element {
  switch (item.tone) {
    case 'needs':
      return (
        <span className="inbox-status" data-tone="needs">
          <TriangleAlert size={12} strokeWidth={2.2} aria-hidden />
          <span>Waiting for you</span>
          {item.since !== null && (
            <>
              <span aria-hidden>·</span>
              <Elapsed since={item.since} />
            </>
          )}
        </span>
      )
    case 'running':
      return (
        <span className="inbox-status" data-tone="running">
          <DotMatrix motion="think" size={12} />
          {item.since !== null ? <Elapsed since={item.since} /> : <span>Running</span>}
        </span>
      )
    default: {
      const ended = item.endedAt !== null ? relativeTime(item.endedAt, now) : null
      const runs = item.runs > 1 ? `${item.runs} runs in the last day` : null
      const label = item.tone === 'done' ? null : item.tone === 'stopped' ? 'Stopped' : item.execution?.state === 'interrupted' ? 'Interrupted' : 'Failed'
      return (
        <span className="inbox-status" data-tone={item.tone}>
          <span className="inbox-status__dot" aria-hidden />
          {label && <span className="inbox-status__label">{label}</span>}
          {item.tookMs !== null && <span title="How long it ran">{elapsed(item.tookMs)}</span>}
          {[ended, runs].filter(Boolean).map((part) => (
            <span key={part} className="inbox-status__meta">
              <span aria-hidden>· </span>
              {part}
            </span>
          ))}
        </span>
      )
    }
  }
}

/** Searches and tool calls in the reply, when it is loaded; tokens for a finished run. */
function Counts({ item }: { item: InboxItem }): JSX.Element | null {
  const parts: JSX.Element[] = []
  if (item.counts && item.counts.searches > 0) {
    parts.push(
      <span key="s" className="inbox-count" title="Searches in this reply">
        <Search size={11} strokeWidth={2.2} aria-hidden />
        {item.counts.searches} {item.counts.searches === 1 ? 'search' : 'searches'}
      </span>
    )
  }
  if (item.counts && item.counts.calls > 0) {
    parts.push(
      <span key="c" className="inbox-count" title="Tool calls in this reply">
        <Wrench size={11} strokeWidth={2.2} aria-hidden />
        {item.counts.calls} tool {item.counts.calls === 1 ? 'call' : 'calls'}
      </span>
    )
  }
  if (item.tokens !== null) {
    const plan = item.execution?.billing === 'plan'
    parts.push(
      <span key="t" className="inbox-count" title={plan ? 'Tokens the run used, counted against your plan' : 'Tokens the run used'}>
        {item.tokens >= 1000 ? `${Math.round(item.tokens / 100) / 10}k` : item.tokens} tokens
      </span>
    )
  }
  return parts.length > 0 ? <span className="inbox-card__counts">{parts}</span> : null
}

/* ------------------------------------------------------------------ a question, opened */

const STATE_WORD: Record<WorkerExecution['state'], string> = {
  queued: 'Queued',
  running: 'Running',
  completed: 'Done',
  failed: 'Failed',
  cancelled: 'Stopped',
  interrupted: 'Interrupted',
  missed: 'Skipped'
}

/**
 * A question's details: the model its thread runs on, the runs that led up
 * to it, and what to do about it. An approval is allowed or denied here with
 * the worker page's own answer (useAnswer), so it lets exactly that call
 * through once, as it does there; anything else is answered in the thread,
 * where the worker's question card has its choices and a box for your own.
 */
function AskDetail({ id, item, now }: { id: string; item: InboxItem; now: number }): JSX.Element {
  const ask = item.ask!
  const worker = useWorkers((s) => s.workers.find((w) => w.id === item.workerId))
  const runs = useWorkers((s) => s.executions[item.workerId])
  const providers = useApp((s) => s.providers)
  const steps = stepsBefore(runs, item.threadId)
  const model = modelLabel(worker, item.threadId, steps, providers)
  const approve = ask.approve
  const name = approve ? (approve.tool.split('.').pop() ?? approve.tool) : null
  const risky = approve && name ? approvalRisk(name, approve.input) === 'high' : false

  return (
    <div id={id} className="inbox-detail">
      <dl className="inbox-detail__facts">
        <div>
          <dt>Model</dt>
          <dd>{model}</dd>
        </div>
        {approve && (
          <div>
            <dt>Wants to</dt>
            <dd title={approve.tool}>{approve.summary || name}</dd>
          </div>
        )}
      </dl>
      {/* In the order they happened: the question used to sit last, under runs that came after it. */}
      <ol className="inbox-timeline" aria-label="Its last steps">
        {[...steps.map((run) => ({ at: run.endedAt ?? run.startedAt ?? run.queuedAt, run })), { at: ask.at, run: null }]
          .sort((a, b) => a.at - b.at)
          .map(({ at, run }) =>
            run ? (
              <li key={run.id} className="inbox-timeline__step" data-state={run.state}>
                <span className="inbox-timeline__dot" aria-hidden />
                <span className="inbox-timeline__text">
                  {run.trigger.label} · {STATE_WORD[run.state]}
                </span>
                <time className="inbox-timeline__time">{relativeTime(at, now)}</time>
              </li>
            ) : (
              <li key="asked" className="inbox-timeline__step" data-state="asked">
                <span className="inbox-timeline__dot" aria-hidden />
                <span className="inbox-timeline__text">{approve ? 'Asked for your OK' : 'Asked you'}</span>
                <time className="inbox-timeline__time">{relativeTime(at, now)}</time>
              </li>
            )
          )}
      </ol>
      {worker && approve ? <ApproveActions worker={worker} item={item} risky={risky} /> : <AnswerAction item={item} />}
    </div>
  )
}

function ApproveActions({ worker, item, risky }: { worker: Worker; item: InboxItem; risky: boolean }): JSX.Element {
  const [busy, answer, error] = useAnswer(worker, item.ask!)
  return (
    <>
      {risky && <p className="inbox-detail__warn">This can’t be undone. Open the thread to see the exact call first.</p>}
      <div className="inbox-detail__actions">
        <button type="button" className="btn btn--sm btn--ghost" onClick={() => openItem(item)}>
          Open thread
        </button>
        <span className="inbox-detail__spacer" />
        <button type="button" className="btn btn--sm" disabled={busy} onClick={() => void answer({ approved: false })}>
          Deny
        </button>
        <button type="button" className="btn btn--sm btn--primary" disabled={busy} title="Lets exactly this call through, once" onClick={() => void answer({ approved: true })}>
          Allow
        </button>
      </div>
      {error && (
        <p className="inbox-detail__error" role="alert">
          {error}
        </p>
      )}
    </>
  )
}

function AnswerAction({ item }: { item: InboxItem }): JSX.Element {
  return (
    <div className="inbox-detail__actions">
      <span className="inbox-detail__hint">{(item.ask?.options.length ?? 0) > 0 ? `${item.ask!.options.length} choices, or your own answer` : 'Wants an answer in words'}</span>
      <span className="inbox-detail__spacer" />
      <button type="button" className="btn btn--sm btn--primary" onClick={() => openItem(item)}>
        Answer
      </button>
    </div>
  )
}

/**
 * The model the question's thread ran on last, as its receipt recorded it;
 * else the one pinned to the thread or the worker; else the app's own.
 */
function modelLabel(worker: Worker | undefined, threadId: string, steps: WorkerExecution[], providers: ReturnType<typeof useApp.getState>['providers']): string {
  const last = [...steps].reverse().find((run) => run.modelId)
  const pinned = threadId === MAIN_THREAD ? worker?.model : (worker?.threads.find((t) => t.id === threadId)?.model ?? worker?.model)
  const choice = last?.modelId ? { providerId: last.providerId, modelId: last.modelId } : (pinned ?? null)
  if (!choice?.modelId) return 'Your selected model'
  const resolved = resolveSelection(choice, providers)
  return resolved.model?.label ?? resolved.wanted?.label ?? choice.modelId
}

/* ------------------------------------------------------------------ the ticking timer */

// One interval for every timer on the board, running only while one is on screen.
const tickers = new Set<() => void>()
let ticking: ReturnType<typeof setInterval> | null = null

function useSecondTick(): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const tick = (): void => setNow(Date.now())
    tickers.add(tick)
    ticking ??= setInterval(() => tickers.forEach((t) => t()), 1000)
    return () => {
      tickers.delete(tick)
      if (tickers.size === 0 && ticking !== null) {
        clearInterval(ticking)
        ticking = null
      }
    }
  }, [])
  return now
}

/** "6m 14s" since `since`, counting up each second. */
function Elapsed({ since }: { since: number }): JSX.Element {
  const now = useSecondTick()
  return (
    <time className="inbox-elapsed" dateTime={new Date(since).toISOString()} title={`Since ${new Date(since).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`}>
      {elapsed(now - since)}
    </time>
  )
}
