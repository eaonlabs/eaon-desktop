import { useCallback, useEffect, useRef, useState, type JSX } from 'react'
import { Download, ExternalLink, Loader2, LogOut, MoreHorizontal, RefreshCw } from 'lucide-react'
import { monthRange, type UsageBudget, type UsageBudgetState, type UsageSpan, type UsageSummary } from '@shared/usage'
import { useApp } from '../../../state/store'
import { Card, MenuItem, Popover, Row, Section, Segmented, Select, Switch, useDisclosure } from '../../ui'
import { notify } from '../../Notice'
import { ProviderMark } from '../../composer/ProviderMark'
import { UsageActivity } from './UsageActivity'
import { money, tokens } from './usageTools'
import { UsageOverview } from './UsageOverview'
import { UsagePlans } from './UsagePlans'
import { UsageTabs } from './UsageTabs'
import { UsageLimitsPage } from './UsageLimits'
import { SystemMonitorPage } from './SystemMonitor'
import { ToknMark } from '../../account/ToknAccount'
import { ToknCommand } from './ToknCommand'
import { ToolActivity } from '../../agentUi/ToolActivity'
import '../../../styles/usagePage.css'

/**
 * Settings → Usage: what Eaon's own model requests cost, day by day and model
 * by model, tracked with Tokn. Eaon counts on this computer from the start;
 * the numbers show here, and upload to the user's Tokn profile, once they
 * sign in with Tokn.
 */

const RANGE_KEY = 'eaon.usage.range'
const DAY = /^\d{4}-\d{2}-\d{2}$/

/** The range shown last time: a preset, or the two days picked by hand. Eaon's main process checks it again. */
function savedSpan(): UsageSpan {
  try {
    const raw = localStorage.getItem(RANGE_KEY) ?? ''
    if (raw.startsWith('{')) {
      const saved = JSON.parse(raw) as { from?: unknown; to?: unknown }
      if (typeof saved.from === 'string' && typeof saved.to === 'string' && DAY.test(saved.from) && DAY.test(saved.to)) return { from: saved.from, to: saved.to }
    }
    const value = Number(raw)
    return value === 7 || value === 90 ? value : 30
  } catch {
    return 30
  }
}

const dayLabel = (day: string, long = false): string =>
  new Date(`${day}T12:00:00`).toLocaleDateString(undefined, long ? { weekday: 'short', month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric' })

function ago(iso: string | null): string {
  if (!iso) return 'not yet'
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

function useUsage(span: UsageSpan): { summary: UsageSummary | null; error: string | null; retry: () => void } {
  // A custom range is a new object on every render; what it says is the key.
  const key = JSON.stringify(span)
  const [summary, setSummary] = useState<UsageSummary | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Only the latest request's answer is kept: switching range quickly could
  // otherwise show the older range's figures if that request finished last.
  const latest = useRef(0)
  const load = useCallback(() => {
    const id = ++latest.current
    window.api.usage.summary(JSON.parse(key) as UsageSpan).then(
      (next) => {
        if (id !== latest.current) return
        setSummary(next)
        setError(null)
      },
      (e: unknown) => {
        if (id !== latest.current) return
        setError((e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
      }
    )
  }, [key])
  useEffect(() => {
    load()
    const stop = window.api.usage.onChanged(load)
    // "Synced 3 min ago" moves on its own.
    const tick = window.setInterval(load, 60_000)
    return () => {
      stop()
      window.clearInterval(tick)
    }
  }, [load])
  return { summary, error, retry: load }
}

/**
 * Settings → Usage and the pages under it: Machine resources (System
 * Monitor's page) is its second tab, and the plan rings' options open from
 * its gear.
 */
export function UsagePage(): JSX.Element {
  const page = useApp((s) => s.settingsPage)
  if (page === 'system') {
    return (
      <div className="usage-page">
        <UsageTabs current="system" />
        <div className="usage-narrow">
          <SystemMonitorPage />
        </div>
      </div>
    )
  }
  if (page === 'usage-limits') {
    return (
      <div className="usage-narrow">
        <UsageLimitsPage />
      </div>
    )
  }
  return <TokenUsage />
}

function TokenUsage(): JSX.Element {
  const [span, setSpan] = useState<UsageSpan>(savedSpan)
  const { summary, error, retry } = useUsage(span)

  const setRange = (next: UsageSpan): void => {
    setSpan(next)
    try {
      localStorage.setItem(RANGE_KEY, typeof next === 'number' ? String(next) : JSON.stringify(next))
    } catch {
      /* the default is fine */
    }
  }
  const pickRange = (value: string): void => {
    // Custom starts from this month so far, or from the days last picked.
    if (value === 'custom') setRange(typeof span === 'number' ? monthRange('this') : span)
    else setRange(Number(value) as 7 | 30 | 90)
  }

  return (
    <div className="usage-page">
      <UsageTabs current="usage" />
      {summary?.account && <ToknCard summary={summary} />}
      <UsagePlans />
      {!summary && error ? (
        <Card>
          <Row title="Couldn’t load your usage" description={error}>
            <button className="btn" onClick={retry}>
              Try again
            </button>
          </Row>
        </Card>
      ) : !summary ? null : summary.account ? (
        <SignedIn summary={summary} span={span} onRange={pickRange} onSpan={setRange} />
      ) : (
        <SignedOut summary={summary} />
      )}
      {summary && <ToknCommand signedIn={Boolean(summary.account)} />}
    </div>
  )
}

/**
 * Signed in: the Tokn profile this computer publishes to, its place on the
 * board, and the sync, in one line, with the profile a click away.
 */
function ToknCard({ summary }: { summary: UsageSummary }): JSX.Element {
  const account = summary.account!
  const { sync } = summary
  const syncing = sync.state === 'syncing'
  const anchor = useRef<HTMLButtonElement>(null)
  const menu = useDisclosure()
  return (
    <div className="usage-tokn">
      <ToknMark size={30} />
      <div className="usage-tokn__body">
        <div className="usage-tokn__title">
          {sync.rank ? (
            <>
              <strong>#{sync.rank.toLocaleString()}</strong> on the Tokn board
            </>
          ) : (
            <>
              <strong>@{account.handle}</strong> on Tokn
            </>
          )}
        </div>
        <div className="usage-tokn__sub">
          {tokens(summary.overview.totals.tokens)} tokens in the last {summary.range} days. Publishing as <b>@{account.handle}</b>
          {' · '}
          {sync.state === 'error' ? `couldn’t sync: ${sync.error}` : syncing ? 'syncing…' : `synced ${ago(sync.at)}`}
        </div>
      </div>
      <button className="btn" onClick={() => void window.api.usage.openProfile('profile')}>
        View on Tokn <ExternalLink size={12} strokeWidth={2} />
      </button>
      <button ref={anchor} type="button" className="icon-btn" aria-label="Tokn: more" data-open={menu.open || undefined} onClick={menu.toggle}>
        <MoreHorizontal size={15} strokeWidth={2} />
      </button>
      <Popover anchor={anchor} open={menu.open} onClose={menu.close} placement="bottom-end" width={200}>
        <div className="menu" role="menu">
          <MenuItem
            icon={syncing ? <Loader2 size={15} className="spinner" /> : <RefreshCw size={15} strokeWidth={1.9} />}
            title="Sync now"
            disabled={syncing}
            onClick={() => {
              menu.close()
              void window.api.usage.sync()
            }}
          />
          <MenuItem
            icon={<LogOut size={15} strokeWidth={1.9} />}
            title="Sign out of Tokn"
            onClick={() => {
              menu.close()
              void window.api.usage.signOut()
            }}
          />
        </div>
      </Popover>
    </div>
  )
}

function SignedOut({ summary }: { summary: UsageSummary }): JSX.Element {
  const pending = summary.signIn.state === 'pending'
  const [paste, setPaste] = useState('')
  const [showPaste, setShowPaste] = useState(false)

  useEffect(() => {
    if (!pending) {
      setShowPaste(false)
      return
    }
    // Most sign-ins come straight back; the paste box is only for when the browser can't reach Eaon.
    const timer = window.setTimeout(() => setShowPaste(true), 20_000)
    return () => window.clearTimeout(timer)
  }, [pending])

  return (
    <>
      <Section>
        <div className="usage-hero">
          <ToknMark size={44} />
          <div className="usage-hero__text">
            <div className="usage-hero__title">Sign in with Tokn</div>
            <p className="usage-hero__body">
              Tokn tracks what AI coding costs across your tools, and your Tokn account is your Eaon account. Signing in shows
              your Eaon usage here and keeps your profile on toknhq.com up to date, with Claude Code, Codex and your other coding
              CLIs counted too (turn that off below). Daily totals only, never your prompts or code.
            </p>
            <div className="usage-hero__actions">
              {pending ? (
                <>
                  <button className="btn" onClick={() => void window.api.usage.cancelSignIn()}>
                    <Loader2 size={14} className="spinner" /> Waiting for Tokn… Cancel
                  </button>
                  {summary.signIn.url && (
                    <button className="btn btn--ghost" onClick={() => void window.api.app.openExternal(summary.signIn.url!)}>
                      Open the page again <ExternalLink size={12} strokeWidth={2} />
                    </button>
                  )}
                </>
              ) : (
                <button className="btn btn--primary usage-hero__signin" onClick={() => void window.api.usage.signIn()}>
                  <ToknMark size={16} /> Sign in with Tokn
                </button>
              )}
              {!pending && (
                <button className="btn btn--ghost" onClick={() => void window.api.app.openExternal('https://toknhq.com')}>
                  What’s Tokn? <ExternalLink size={12} strokeWidth={2} />
                </button>
              )}
            </div>
            {pending && (
              <p className="usage-hero__hint">
                Approve Eaon on toknhq.com in your browser. New to Tokn? Create an account there: Tokn walks you through setup,
                then brings you back to connect Eaon. This page updates by itself.
              </p>
            )}
            {pending && showPaste && (
              <div className="usage-paste">
                <input aria-label="Address the browser ended on"
                  className="input"
                  placeholder="Browser didn’t come back? Paste the address it ended on"
                  value={paste}
                  onChange={(e) => setPaste(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && paste.trim() && void window.api.usage.submitCode(paste.trim())}
                  spellCheck={false}
                />
                <button className="btn btn--sm" disabled={!paste.trim()} onClick={() => void window.api.usage.submitCode(paste.trim())}>
                  Continue
                </button>
              </div>
            )}
            {summary.signIn.state === 'error' && <p className="usage-error">{summary.signIn.error}</p>}
          </div>
        </div>
      </Section>

      {summary.totals.requests > 0 && (
        <p className="usage-counted">
          Eaon has counted {summary.totals.requests.toLocaleString()} {summary.totals.requests === 1 ? 'request' : 'requests'}{' '}
          {rangeText(summary)}. They show up here once you sign in.
        </p>
      )}

      {/* Counted from the chats on this computer, so it needs no Tokn account. */}
      <ToolActivity />

      <BudgetSection />

      <WhatIsSent />
    </>
  )
}

/** "in the last 30 days", or "from Oct 9 to Nov 7" for a range picked by hand. */
function rangeText(summary: UsageSummary): string {
  return summary.span.custom ? `from ${dayLabel(summary.span.from)} to ${dayLabel(summary.span.to)}` : `in the last ${summary.range} days`
}

function WhatIsSent(): JSX.Element {
  const clis = useApp((s) => s.settings?.toknCli.sync ?? false)
  return (
    <Section label="What Tokn gets">
      <Card>
        <Row
          title="Daily totals per model"
          description="Requests, tokens and the estimated cost, one line per model per day. Never your prompts, Eaon’s replies, code or file names."
        />
        <Row
          title="Only Eaon’s own requests"
          description="Requests other apps make through Eaon (Connect apps, the Local API Server) count as those apps, not as Eaon."
        />
        <Row
          title="Daily agent counts"
          description="How many agent runs Eaon made each day, how long they worked and the longest one. Never what they worked on."
        />
        {clis && (
          <Row
            title="The coding CLIs’ daily totals"
            description="From Claude Code, Claude Desktop, Codex, Copilot CLI and opencode’s own logs, through the tokn command: tokens and cost per model per day. Never prompts, code, file or project names."
          />
        )}
        <Row title="Nothing from models on this computer" description="Local models are free, so their requests and tokens stay here and are never uploaded." />
      </Card>
    </Section>
  )
}

function SignedIn({
  summary,
  span,
  onRange,
  onSpan
}: {
  summary: UsageSummary
  span: UsageSpan
  onRange: (value: string) => void
  onSpan: (span: UsageSpan) => void
}): JSX.Element {
  const custom = summary.span.custom
  const label = custom ? `${dayLabel(summary.span.from)} – ${dayLabel(summary.span.to)}` : `${summary.range} days`

  return (
    <>
      <UsageOverview summary={summary} span={span} onRange={onRange} extra={<ExportCsv span={span} />} />
      {typeof span !== 'number' && <CustomRange span={span} onChange={onSpan} />}
      <ToolActivity />

      <Section label="Activity">
        <UsageActivity
          days={summary.calendar}
          activity={summary.activity}
          agents={summary.agents}
          priced={summary.priced}
          range={summary.range}
          rangeText={custom ? label : undefined}
          money={money}
          tokens={tokens}
          fromTokn={summary.activityFrom.source === 'tokn'}
        />
      </Section>

      <BudgetSection />

      <p className="usage-footnote">
        Costs are at Tokn’s published API rates{summary.priced ? '' : ' (loading)'}. Cost to you is what keys billed by the token spent;
        use through a plan (Claude, ChatGPT, Copilot, coding plans) is covered by the plan and counts at what it would cost at those
        rates. Claude Code, Codex and the other coding CLIs are read from their own logs on this computer. Only Eaon’s own use is
        uploaded to Tokn; the tokn command counts the CLIs there itself.
        {summary.totals.unpricedRequests > 0 &&
          ` ${summary.totals.unpricedRequests.toLocaleString()} ${summary.totals.unpricedRequests === 1 ? 'request was' : 'requests were'} to models Tokn has no price for yet.`}
      </p>
      <CursorImportNote imported={summary.cliLogs.cursorImported} />
    </>
  )
}

/**
 * Cursor keeps no token counts on this computer, so its usage comes from the
 * CSV its dashboard exports. Importing a newer export adds only what's new.
 */
function CursorImportNote({ imported }: { imported: number }): JSX.Element {
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const pick = async (): Promise<void> => {
    setBusy(true)
    try {
      const result = await window.api.usage.importCursor()
      if (result) {
        setNote(
          result.error ??
            (result.added > 0
              ? `Added ${result.added.toLocaleString()} ${result.added === 1 ? 'request' : 'requests'}.`
              : 'Nothing new: every request in it was already imported.')
        )
      }
    } catch (error) {
      setNote(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }
  return (
    <p className="usage-footnote usage-cursor">
      <ProviderMark providerId="cli:cursor" name="Cursor" size={14} />
      <span>
        {imported > 0
          ? `${imported.toLocaleString()} Cursor ${imported === 1 ? 'request' : 'requests'} imported.`
          : 'Cursor keeps no usage on this computer: export it from cursor.com/dashboard → Usage → Export CSV.'}
        {note ? ` ${note}` : ''}
      </span>
      <button type="button" className="btn btn--ghost usage-cursor__import" disabled={busy} onClick={() => void pick()}>
        {busy ? 'Importing…' : imported > 0 ? 'Import a newer export…' : 'Import CSV…'}
      </button>
    </p>
  )
}

/** Saves what is on the page for this range as a CSV, where the person chooses. */
function ExportCsv({ span }: { span: UsageSpan }): JSX.Element {
  const [busy, setBusy] = useState(false)
  const save = async (): Promise<void> => {
    setBusy(true)
    try {
      const saved = await window.api.usage.exportCsv(span)
      if (saved) notify(`Saved usage to ${saved.path}`)
    } catch (e) {
      notify(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <button
      type="button"
      className="btn btn--ghost"
      disabled={busy}
      title="Daily use and the tool, model, source and project tables for this range, as one CSV"
      onClick={() => void save()}
    >
      <Download size={13} strokeWidth={2} /> Export CSV
    </button>
  )
}

const todayDay = (): string => {
  const now = new Date()
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

/** The two days of a custom range, and this month and last month in one click. Eaon keeps about 400 days. */
function CustomRange({ span, onChange }: { span: { from: string; to: string }; onChange: (span: UsageSpan) => void }): JSX.Element {
  const max = todayDay()
  const oldest = (() => {
    const at = new Date()
    at.setDate(at.getDate() - 399)
    const pad = (n: number): string => String(n).padStart(2, '0')
    return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`
  })()
  const change = (edge: 'from' | 'to', value: string): void => {
    // A cleared or half-typed date reads as empty: keep the last good one.
    if (!DAY.test(value)) return
    const next = { ...span, [edge]: value }
    // The other end follows rather than leaving an empty range.
    if (next.from > next.to) next[edge === 'from' ? 'to' : 'from'] = value
    onChange(next)
  }
  return (
    <div className="usage-range">
      <label>
        From
        <input type="date" className="input" value={span.from} min={oldest} max={max} onChange={(e) => change('from', e.target.value)} />
      </label>
      <label>
        To
        <input type="date" className="input" value={span.to} min={oldest} max={max} onChange={(e) => change('to', e.target.value)} />
      </label>
      <button type="button" className="btn btn--ghost btn--sm" onClick={() => onChange(monthRange('this'))}>
        This month
      </button>
      <button type="button" className="btn btn--ghost btn--sm" onClick={() => onChange(monthRange('last'))}>
        Last month
      </button>
    </div>
  )
}

/** The range split by project folder. Eaon began noting folders in this version; see the footnote. */
const UNIT_DEFAULT: Record<UsageBudget['unit'], number> = { usd: 50, tokens: 10_000_000 }
const WARN_OPTIONS = [50, 70, 80, 90, 95].map((n) => ({ value: String(n), label: `${n}%` }))

/**
 * A monthly budget for pay-per-token models: Eaon warns at a percent of it
 * and, if asked, stops sending pay-per-token requests at the limit, saying so
 * in the chat or app that asked. Estimates at Tokn’s rates, never a provider’s
 * own limit.
 */
function BudgetSection(): JSX.Element | null {
  const [state, setState] = useState<UsageBudgetState | null>(null)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    const load = (): void => void window.api.usage.budget().then((next) => alive && setState(next), () => {})
    load()
    const stop = window.api.usage.onChanged(load)
    return () => {
      alive = false
      stop()
    }
  }, [])
  const { unit, limit } = state?.budget ?? { unit: 'usd' as const, limit: 0 }
  // The saved limit is what the field shows; typing is a draft until Enter or leaving it.
  useEffect(() => setDraft(unit === 'usd' ? String(limit) : String(limit / 1e6)), [unit, limit])
  if (!state) return null

  const { budget } = state
  const save = (patch: Partial<UsageBudget>): void => {
    void window.api.usage.setBudget(patch).then(setState, (e: unknown) => setError(e instanceof Error ? e.message : String(e)))
  }
  const commit = (): void => {
    const value = Number(draft.trim())
    if (!Number.isFinite(value) || value <= 0) {
      setError(budget.unit === 'usd' ? 'Enter a dollar amount above zero.' : 'Enter a number of million tokens above zero.')
      setDraft(budget.unit === 'usd' ? String(budget.limit) : String(budget.limit / 1e6))
      return
    }
    setError(null)
    const next = budget.unit === 'usd' ? Math.round(value * 100) / 100 : Math.round(value * 1e6)
    if (next !== budget.limit) save({ limit: next })
  }
  const amount = (n: number): string => (budget.unit === 'usd' ? money(n) : `${tokens(n)} tokens`)
  const month = new Date(`${state.month}-15T12:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })

  return (
    <Section label="Monthly budget">
      <Card>
        <Row
          title="Budget for pay-per-token models"
          description="Counts what you spend through your own API keys each calendar month. Plans, models on this computer and Eaon Lite never count."
        >
          <Switch label="Budget for pay-per-token models" checked={budget.enabled} onChange={(on) => save({ enabled: on })} />
        </Row>
        {budget.enabled && (
          <>
            <div className="usage-meter" data-level={state.level}>
              <div className="usage-meter__bar" role="progressbar" aria-label="Budget used this month" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round(state.percent))}>
                <div style={{ width: `${Math.min(100, state.percent)}%` }} />
              </div>
              <div className="usage-meter__text">
                <strong>{amount(state.spent)}</strong> of {amount(budget.limit)} in {month} · {Math.floor(state.percent)}%
                {state.blocked && ' · pay-per-token requests are stopped'}
                {state.level === 'over' && !state.blocked && ' · over the limit, requests still go through'}
                {state.level === 'warn' && ' · past the warning'}
              </div>
            </div>
            <Row title="Count in" description={budget.unit === 'usd' ? 'Dollars, at Tokn’s published API rates.' : 'Every token sent or received on a pay-per-token model.'}>
              <Segmented
                value={budget.unit}
                options={[
                  { value: 'usd', label: 'Dollars' },
                  { value: 'tokens', label: 'Tokens' }
                ]}
                onChange={(next) => next !== budget.unit && save({ unit: next, limit: UNIT_DEFAULT[next] })}
              />
            </Row>
            <Row
              title="Monthly limit"
              description={
                error ? (
                  <span className="field-error" role="alert">
                    {error}
                  </span>
                ) : budget.unit === 'usd' ? (
                  'In dollars. It starts over on the first of each month.'
                ) : (
                  'In millions of tokens. It starts over on the first of each month.'
                )
              }
            >
              <input
                className="input"
                style={{ width: 120 }}
                type="number"
                min={0}
                step={budget.unit === 'usd' ? 1 : 1}
                aria-label="Monthly limit"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={commit}
                onKeyDown={(e) => e.key === 'Enter' && commit()}
              />
            </Row>
            <Row title="Warn at" description="A notification when this month’s use reaches this share of the limit, and another at the limit. Once each.">
              <Select
                value={String(budget.warnAt)}
                options={WARN_OPTIONS.some((o) => o.value === String(budget.warnAt)) ? WARN_OPTIONS : [...WARN_OPTIONS, { value: String(budget.warnAt), label: `${budget.warnAt}%` }]}
                width={96}
                onChange={(value) => save({ warnAt: Number(value) })}
              />
            </Row>
            <Row
              title="At the limit"
              description={
                budget.hardCap
                  ? 'Eaon stops sending requests to models you pay per token and says why, in the chat or the app that asked. Models on a plan or on this computer keep working.'
                  : 'Only warn: requests keep going.'
              }
            >
              <Segmented
                value={budget.hardCap ? 'stop' : 'warn'}
                options={[
                  { value: 'warn', label: 'Only warn' },
                  { value: 'stop', label: 'Stop requests' }
                ]}
                onChange={(next) => save({ hardCap: next === 'stop' })}
              />
            </Row>
          </>
        )}
      </Card>
      {budget.enabled && (
        <p className="usage-footnote">
          An estimate from what Eaon counted, at Tokn’s published rates: a provider’s own bill can differ, and a request already
          running when the limit is reached finishes, so use can pass it a little. It includes other apps that use your keys
          through the Local API Server. Runs on Codex or Claude with an API key are counted but can’t be stopped here.
          {!state.priced && budget.unit === 'usd' && ' Tokn’s prices haven’t loaded yet, so the dollar figure reads low until they do.'}
          {state.uncounted > 0 &&
            ` ${state.uncounted.toLocaleString()} ${state.uncounted === 1 ? 'request' : 'requests'} this month had no price or no token counts and ${state.uncounted === 1 ? 'isn’t' : 'aren’t'} in the figure.`}
        </p>
      )}
    </Section>
  )
}
