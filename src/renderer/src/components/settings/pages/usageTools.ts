import type { UsageDay, UsageProjectRow, UsageTool } from '@shared/usage'

/** Eaon and the coding CLIs as Settings → Usage names and orders them. */

export const TOOL_LABEL: Record<UsageTool, string> = {
  eaon: 'Eaon',
  'claude-code': 'Claude Code',
  'claude-desktop': 'Claude Desktop',
  codex: 'Codex',
  cursor: 'Cursor',
  'gemini-cli': 'Gemini CLI',
  grok: 'Grok Build',
  'qwen-code': 'Qwen Code',
  'copilot-cli': 'GitHub Copilot CLI',
  opencode: 'opencode',
  amp: 'Amp',
  droid: 'Droid',
  'kimi-cli': 'Kimi CLI',
  pi: 'pi'
}
/** Bottom to top in a bar, and the legend's order. */
export const TOOL_ORDER: UsageTool[] = [
  'eaon',
  'claude-code',
  'claude-desktop',
  'codex',
  'cursor',
  'gemini-cli',
  'grok',
  'qwen-code',
  'copilot-cli',
  'opencode',
  'amp',
  'droid',
  'kimi-cli',
  'pi'
]

/** Each tool's colour in the chart and the legend: the tool's own where it has one. */
export const TOOL_COLOR: Record<UsageTool, string> = {
  eaon: '#9b87f5',
  'claude-code': '#d97757',
  'claude-desktop': '#e8a87c',
  codex: '#4c9ffe',
  cursor: '#a1a1aa',
  'gemini-cli': '#34a853',
  grok: '#e4e4e7',
  'qwen-code': '#7c6cf2',
  'copilot-cli': '#a371f7',
  opencode: '#f0b429',
  amp: '#f97316',
  droid: '#ec4899',
  'kimi-cli': '#22d3ee',
  // pi's own blue, from its logo.
  pi: '#4d9abf'
}

/** The tool a model row's use came from: a CLI's rows have `cli:<tool>` as their provider. */
export function toolOfProvider(providerId: string): UsageTool {
  const tool = providerId.startsWith('cli:') ? (providerId.slice(4) as UsageTool) : null
  return tool && tool in TOOL_LABEL ? tool : 'eaon'
}

export const money = (usd: number): string => {
  if (usd === 0) return '$0'
  if (usd < 0.01) return '<$0.01'
  if (usd >= 10_000) return `$${(usd / 1000).toFixed(1)}k`
  if (usd >= 100) return `$${Math.round(usd).toLocaleString()}`
  return `$${usd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

export const tokens = (n: number): string => {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)}B`
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`
  return String(Math.round(n))
}

/** The logo a tool goes by (ProviderMark's ids). */
export const toolMark = (tool: UsageTool): string => (tool === 'eaon' ? 'eaon' : `cli:${tool}`)

/** A day's split by tool, as the readouts show it: "Eaon $1.20 · Claude Code ≈ $40". */
export function toolSplit(day: UsageDay, money: (usd: number) => string, tokens: (n: number) => string): string | null {
  const parts = TOOL_ORDER.flatMap((tool) => {
    const share = day.tools?.[tool]
    if (!share || share.requests === 0) return []
    const figure = share.usd > 0 ? `${tool === 'eaon' ? '' : '≈ '}${money(share.usd)}` : `${tokens(share.tokens)} tokens`
    return [`${TOOL_LABEL[tool]} ${figure}`]
  })
  return parts.length > 1 || (parts.length === 1 && !day.tools?.eaon) ? parts.join(' · ') : null
}

/** A project row's name and, for a folder, its full path (for the tooltip). */
export function projectLabel(row: Pick<UsageProjectRow, 'kind' | 'path'>): { name: string; title: string | undefined } {
  if (row.kind === 'none') return { name: 'No project folder', title: 'Chats and tasks that ran without a project folder.' }
  if (row.kind === 'unattributed') {
    return { name: 'Unattributed', title: 'Requests from before Eaon noted project folders, and ones made outside a chat or a task, such as a chat’s title.' }
  }
  const parts = row.path.split(/[\\/]+/).filter(Boolean)
  return { name: parts.at(-1) ?? row.path, title: row.path }
}
