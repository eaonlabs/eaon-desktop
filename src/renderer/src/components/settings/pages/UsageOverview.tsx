import { useLayoutEffect, useMemo, useRef, useState, type JSX } from 'react'
import { tokenSplit, type UsageDay, type UsageModelRow, type UsageSpan, type UsageSummary, type UsageTool } from '@shared/usage'
import { ProviderMark } from '../../composer/ProviderMark'
import { Segmented } from '../../ui'
import { money, projectLabel, TOOL_COLOR, TOOL_LABEL, toolMark, toolOfProvider, tokens } from './usageTools'

/**
 * Settings → Usage, the token use: Eaon's own requests and the coding CLIs'
 * logs together, at API rates. What it would cost at full rate, and what it
 * did cost (pay-per-token keys only: a plan's use is covered by the plan),
 * by tool over the days as a chart, the token split, and the models and
 * projects it went to.
 */

type Metric = 'cost' | 'tokens'

const METRICS: { value: Metric; label: string }[] = [
  { value: 'cost', label: 'Cost' },
  { value: 'tokens', label: 'Tokens' }
]
const RANGES = [
  { value: '7', label: '7d' },
  { value: '30', label: '30d' },
  { value: '90', label: '90d' },
  { value: 'custom', label: 'Custom' }
]
const MODEL_ROWS = 8

/** The legend's logo: Claude's mark for Claude Code and Claude Desktop, as the plans above show it. */
const legendMark = (tool: UsageTool): string => (tool === 'claude-code' || tool === 'claude-desktop' ? 'anthropic' : toolMark(tool))

const dayLabel = (day: string): string => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
const percent = (part: number, whole: number): string => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : '0%')
const modelTokens = (m: UsageModelRow): number => m.input + m.output + m.cacheRead + m.cacheWrite + (m.cacheWrite1h ?? 0)

/** A day's value for one tool: its own share when the day is split by tool, else all of it is Eaon's. */
function dayValue(day: UsageDay, tool: UsageTool, metric: Metric): number {
  if (day.tools) {
    const share = day.tools[tool]
    return share ? (metric === 'cost' ? share.usd : share.tokens) : 0
  }
  if (tool !== 'eaon') return 0
  return metric === 'cost' ? day.costUsd + (day.planUsd ?? 0) : day.tokens
}

export function UsageOverview({
  summary,
  span,
  onRange,
  extra
}: {
  summary: UsageSummary
  span: UsageSpan
  onRange: (value: string) => void
  /** Beside the range, such as the export button. */
  extra?: JSX.Element
}): JSX.Element {
  const [metric, setMetric] = useState<Metric>('cost')
  const { overview } = summary
  const atRate = overview.totals.costUsd + overview.totals.planUsd
  const tools = useMemo(
    () => summary.tools.filter((row) => row.requests > 0).sort((a, b) => (metric === 'cost' ? b.usd - a.usd : b.tokens - a.tokens) || b.tokens - a.tokens),
    [summary.tools, metric]
  )
  const whole = tools.reduce((sum, row) => sum + (metric === 'cost' ? row.usd : row.tokens), 0)
  const split = tokenSplit(overview.models)
  const shown = metric === 'cost' ? atRate : overview.totals.tokens

  return (
    <section className="usage-ov" aria-label="Token usage">
      <div className="usage-ov__head">
        <span className="usage-ov__title">Token usage</span>
        <span className="usage-ov__range">
          {dayLabel(summary.span.from)} – {dayLabel(summary.span.to)} · API-rate estimate from Eaon and your coding CLIs’ logs
        </span>
        <span className="usage-ov__controls">
          {extra}
          <Segmented value={metric} options={METRICS} onChange={setMetric} />
          <Segmented value={typeof span === 'number' ? String(span) : 'custom'} options={RANGES} onChange={onRange} />
        </span>
      </div>

      <div className="usage-ov__body">
        <div className="usage-ov__summary">
          <div className="usage-ov__total">
            {metric === 'cost' ? money(atRate) : tokens(shown)}
            {metric === 'cost' && overview.totals.planUsd > 0 && <span className="usage-ov__star">*</span>}
          </div>
          {metric === 'cost' ? (
            <>
              {overview.totals.planUsd > 0 && <div className="usage-ov__sub">* if it were all billed at full API rates</div>}
              <div className="usage-ov__paid">Cost to you: {money(overview.totals.costUsd)}</div>
            </>
          ) : (
            <div className="usage-ov__sub">input, cache and output tokens</div>
          )}
          <ul className="usage-ov__legend">
            {tools.map((row) => {
              const value = metric === 'cost' ? row.usd : row.tokens
              return (
                <li key={row.tool}>
                  <span className="usage-ov__swatch" style={{ background: TOOL_COLOR[row.tool] }} />
                  <ProviderMark providerId={legendMark(row.tool)} size={15} />
                  <span className="usage-ov__tool">{TOOL_LABEL[row.tool]}</span>
                  <span className="usage-ov__num">{metric === 'cost' ? money(value) : tokens(value)}</span>
                  <span className="usage-ov__share">{percent(value, whole)}</span>
                </li>
              )
            })}
          </ul>
        </div>
        <UsageChart days={summary.chart} tools={tools.map((row) => row.tool)} metric={metric} reading={summary.cliLogs.reading} />
      </div>

      <dl className="usage-ov__stats">
        <Stat label="Processed tokens" value={tokens(split.total)} />
        <Stat label="Cached input" value={tokens(split.cacheRead)} more={split.cacheHitRate === null ? undefined : `${Math.round(split.cacheHitRate * 100)}%`} />
        <Stat label="Uncached input" value={tokens(split.input)} />
        <Stat label="Output" value={tokens(split.output)} />
        <Stat
          label="Cache savings"
          value={money(overview.cacheSavingsUsd)}
          more={atRate > 0 && overview.cacheSavingsUsd > 0 ? `${((atRate + overview.cacheSavingsUsd) / atRate).toFixed(1)}x` : undefined}
          title="What cached input saved at API rates: without the cache, every one of those tokens would have been billed as new input."
        />
      </dl>

      <UsageTables models={overview.models} summary={summary} />
    </section>
  )
}

function Stat({ label, value, more, title }: { label: string; value: string; more?: string; title?: string }): JSX.Element {
  return (
    <div className="usage-ov__stat" title={title}>
      <dt>{label}</dt>
      <dd>
        {value}
        {more && <span> · {more}</span>}
      </dd>
    </div>
  )
}

function UsageTables({ models, summary }: { models: UsageModelRow[]; summary: UsageSummary }): JSX.Element | null {
  const [all, setAll] = useState(false)
  if (models.length === 0) return null
  const usd = (m: UsageModelRow): number => m.costUsd ?? 0
  const total = models.reduce((sum, m) => sum + usd(m), 0)
  const totalTokens = models.reduce((sum, m) => sum + modelTokens(m), 0)
  const rows = all ? models : models.slice(0, MODEL_ROWS)
  const projects = summary.projects.filter((row) => row.kind === 'folder')
  const top = Math.max(...projects.map((row) => row.costUsd + row.planUsd), 0)

  return (
    <div className="usage-ov__tables" data-single={projects.length === 0 || undefined}>
      <table className="usage-ov__table">
        <thead>
          <tr>
            <th>Model</th>
            <th>Cost</th>
            <th>Share</th>
            <th>Tokens</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((m) => {
            const tool = toolOfProvider(m.providerId)
            return (
              <tr key={`${m.providerId} ${m.modelId}`}>
                <td>
                  <span className="usage-ov__model" title={`${TOOL_LABEL[tool]} · ${m.modelId}`}>
                    <span className="usage-ov__dot" style={{ background: TOOL_COLOR[tool] }} />
                    {m.modelId}
                  </span>
                </td>
                <td title={m.billing === 'plan' ? 'Covered by a plan: what it would cost at API rates' : undefined}>
                  {m.local ? 'Free' : m.costUsd === null ? '–' : `${m.billing === 'plan' ? '~' : ''}${money(m.costUsd)}`}
                </td>
                <td>{percent(usd(m), total)}</td>
                <td>{tokens(modelTokens(m))}</td>
              </tr>
            )
          })}
        </tbody>
        <tfoot>
          {models.length > MODEL_ROWS && (
            <tr>
              <td colSpan={4}>
                <button type="button" className="usage-plans__link" onClick={() => setAll(!all)}>
                  {all ? 'Show fewer' : `Show all ${models.length}`}
                </button>
              </td>
            </tr>
          )}
          <tr className="usage-ov__total-row">
            <td>Total</td>
            <td>{money(total)}</td>
            <td>100%</td>
            <td>{tokens(totalTokens)}</td>
          </tr>
        </tfoot>
      </table>

      {projects.length > 0 && (
        <div className="usage-ov__projects">
          <div className="usage-ov__projects-head">
            <span>Project</span>
            <span title="Eaon’s own chats and tasks; the coding CLIs’ logs don’t say which folder they ran in">in Eaon · Cost</span>
          </div>
          {projects.slice(0, 10).map((row) => {
            const label = projectLabel(row)
            const value = row.costUsd + row.planUsd
            return (
              <div key={row.path} className="usage-ov__project" title={label.title}>
                <span className="usage-ov__project-name">{label.name}</span>
                <span className="usage-ov__project-tokens">{tokens(row.tokens)}</span>
                <span className="usage-ov__project-cost">{money(value)}</span>
                <span className="usage-ov__project-bar" style={{ width: `${top > 0 ? Math.max(2, (value / top) * 100) : 2}%` }} />
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ chart */

const H = 220
const PAD = { top: 10, right: 6, bottom: 26, left: 58 }

/** A round step that splits `max` into about three: 1, 2, 2.5 or 5 of a power of ten. */
function niceStep(max: number): number {
  if (max <= 0) return 1
  const raw = max / 3
  const power = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((n) => n * power).find((n) => n >= raw) ?? raw
  return step
}

/** A smooth line through the points that never overshoots them (monotone cubic), so a quiet day stays at zero. */
function smoothPath(points: [number, number][]): string {
  if (points.length === 0) return ''
  if (points.length < 3) return points.map(([x, y], i) => `${i ? 'L' : 'M'}${x},${y}`).join(' ')
  const n = points.length
  const slope: number[] = []
  for (let i = 0; i < n - 1; i++) slope.push((points[i + 1][1] - points[i][1]) / (points[i + 1][0] - points[i][0]))
  const tangent = points.map((_, i) => {
    if (i === 0) return slope[0]
    if (i === n - 1) return slope[n - 2]
    return slope[i - 1] * slope[i] <= 0 ? 0 : (slope[i - 1] + slope[i]) / 2
  })
  let d = `M${points[0][0]},${points[0][1]}`
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = points[i]
    const [x1, y1] = points[i + 1]
    const dx = (x1 - x0) / 3
    d += ` C${x0 + dx},${y0 + tangent[i] * dx} ${x1 - dx},${y1 - tangent[i + 1] * dx} ${x1},${y1}`
  }
  return d
}

function UsageChart({ days, tools, metric, reading }: { days: UsageDay[]; tools: UsageTool[]; metric: Metric; reading: boolean }): JSX.Element {
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(600)
  const [hover, setHover] = useState<number | null>(null)

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const measure = (): void => setWidth(Math.max(240, el.clientWidth))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const format = metric === 'cost' ? money : tokens
  const series = tools.length > 0 ? tools : (['eaon'] as UsageTool[])
  const values = series.map((tool) => days.map((day) => dayValue(day, tool, metric)))
  const max = Math.max(0, ...values.flat())
  const step = niceStep(max)
  const ticks = max > 0 ? Math.max(1, Math.ceil(max / step)) : 3
  const top = step * ticks
  const plotW = width - PAD.left - PAD.right
  const plotH = H - PAD.top - PAD.bottom
  const x = (i: number): number => PAD.left + (days.length > 1 ? (i / (days.length - 1)) * plotW : plotW / 2)
  const y = (v: number): number => PAD.top + plotH * (1 - (top > 0 ? v / top : 0))
  const base = y(0)
  const labelled = days.length > 2 ? [0, Math.floor((days.length - 1) / 2), days.length - 1] : days.map((_, i) => i)

  const pick = (clientX: number): void => {
    const rect = box.current?.getBoundingClientRect()
    if (!rect || days.length === 0) return
    const at = Math.round(((clientX - rect.left - PAD.left) / plotW) * (days.length - 1))
    setHover(Math.max(0, Math.min(days.length - 1, at)))
  }
  const tipLeft = hover === null ? 0 : x(hover)
  const tipOnLeft = tipLeft > width - 220

  return (
    <div ref={box} className="usage-ov__chart" onMouseMove={(e) => pick(e.clientX)} onMouseLeave={() => setHover(null)}>
      <svg width={width} height={H} role="img" aria-label={`${metric === 'cost' ? 'Cost' : 'Tokens'} by day, by tool`}>
        {Array.from({ length: ticks + 1 }, (_, i) => {
          const v = step * i
          return (
            <g key={i}>
              <line className="usage-ov__grid" x1={PAD.left} x2={width - PAD.right} y1={y(v)} y2={y(v)} />
              <text className="usage-ov__axis" x={PAD.left - 10} y={y(v) + 4} textAnchor="end">
                {format(v)}
              </text>
            </g>
          )
        })}
        {labelled.map((i) => (
          <text key={i} className="usage-ov__axis" x={x(i)} y={H - 6} textAnchor={i === 0 ? 'start' : i === days.length - 1 ? 'end' : 'middle'}>
            {dayLabel(days[i].day)}
          </text>
        ))}
        {/* Smallest on top, so a quiet tool's line isn't hidden under a busy one's fill. */}
        {series.map((tool, s) => {
          const points = values[s].map((v, i) => [x(i), y(v)] as [number, number])
          const line = smoothPath(points)
          return (
            <g key={tool}>
              <path d={`${line} L${x(days.length - 1)},${base} L${x(0)},${base} Z`} fill={TOOL_COLOR[tool]} fillOpacity={0.1} />
              <path d={line} fill="none" stroke={TOOL_COLOR[tool]} strokeWidth={1.8} strokeLinejoin="round" />
            </g>
          )
        })}
        {hover !== null && (
          <g>
            <line className="usage-ov__cursor" x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={base} />
            {series.map((tool, s) => (
              <circle key={tool} cx={x(hover)} cy={y(values[s][hover])} r={3.5} fill={TOOL_COLOR[tool]} />
            ))}
          </g>
        )}
      </svg>
      {max === 0 && <div className="usage-ov__empty">{reading ? 'Reading your coding CLIs’ logs…' : 'Nothing used in these days yet'}</div>}
      {hover !== null && max > 0 && (
        <div className="usage-ov__tip" style={{ left: tipOnLeft ? tipLeft - 14 : tipLeft + 14, transform: tipOnLeft ? 'translateX(-100%)' : undefined }}>
          <div className="usage-ov__tip-day">{dayLabel(days[hover].day)}</div>
          {series.map((tool, s) => (
            <div key={tool} className="usage-ov__tip-row">
              <span className="usage-ov__swatch" style={{ background: TOOL_COLOR[tool] }} />
              <span>{TOOL_LABEL[tool]}</span>
              <span className="usage-ov__num">{format(values[s][hover])}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
