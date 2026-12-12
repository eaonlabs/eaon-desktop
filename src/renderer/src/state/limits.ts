import { create } from 'zustand'
import { CLI_TOOL_NAME, accountName, liveWindow, usageKey, type CliAccount, type CliAccountsState, type CliTool } from '@shared/cliAccounts'
import {
  USAGE_PROVIDERS,
  ringTarget,
  usageProvider,
  type BankedResets,
  type ProviderTokens,
  type ProviderUsageState,
  type ProviderWindow,
  type UsageLine,
  type UsageProviderId
} from '@shared/providerUsage'
import { agoText, useCliAccounts } from './cliAccounts'

/**
 * Every coding tool's limits as one shape, for Settings → Usage & limits and
 * the ADE header's rings: Claude Code's and Codex's from the CLI accounts
 * (cliAccounts), the rest from main's provider readers (providerUsage).
 */

interface ProviderUsageStore {
  state: ProviderUsageState | null
  ensure: () => void
  refresh: () => Promise<void>
}

let listening = false

export const useProviderUsage = create<ProviderUsageStore>((set) => ({
  state: null,
  ensure: () => {
    if (listening) return
    listening = true
    window.api.providerUsage.onChanged((state) => set({ state }))
    void window.api.providerUsage.state().then((state) => set({ state }))
  },
  refresh: async () => {
    try {
      set({ state: await window.api.providerUsage.refresh() })
    } catch {
      /* The figures stay as they were. */
    }
  }
}))

export interface LimitsView {
  id: UsageProviderId
  name: string
  mark: string
  account: string | null
  plan: string | null
  status: 'ok' | 'signed-out' | 'unsupported' | 'error' | 'loading'
  windows: ProviderWindow[]
  lines: UsageLine[]
  note: string | null
  banked: BankedResets | null
  tokens: ProviderTokens | null
  /** When the figures were seen (ms): a window that reset since is unknown, and a pace from them would be stale. */
  asOf: number | null
  /** The ring it is drawn for (`claude`, `claude:<accountId>`), when it is a ring. */
  ring?: string
}

const CLI: Partial<Record<UsageProviderId, CliTool>> = { claude: 'claude', codex: 'codex' }

/**
 * One provider as the page and the rings show it, or null when it isn't
 * signed in on this computer. For Claude Code and Codex, `accountId` picks
 * one of their accounts; without it, the one in use.
 */
export function limitsView(
  id: UsageProviderId,
  cli: CliAccountsState | null,
  provider: ProviderUsageState | null,
  now: number,
  accountId: string | null = null
): LimitsView | null {
  const info = usageProvider(id)
  if (!info) return null
  const tokens = provider?.tokens[id] ?? null
  const tool = CLI[id]
  if (tool) {
    if (!cli || !cli.tools[tool].installed) return null
    const active = accountId ?? cli.tools[tool].active
    const account = cli.tools[tool].accounts.find((a) => a.id === active)
    if (accountId && !account) return null
    const usage = cli.usage[usageKey(tool, active)]
    const loading = cli.loading.includes(usageKey(tool, active))
    if (usage && !usage.ok && usage.reason === 'signed-out') return null
    return {
      id,
      name: info.name,
      mark: info.mark,
      account: account ? accountName(account) : null,
      plan: usage?.ok ? usage.plan : (account?.plan ?? null),
      status: usage?.ok ? 'ok' : !usage ? 'loading' : usage.reason === 'no-limits' || usage.reason === 'in-cli' ? 'unsupported' : loading ? 'loading' : 'error',
      windows: usage?.ok ? usage.windows.map((w) => liveWindow(w, now)) : [],
      lines: [],
      // Claude Code's own copy of its limits can be hours old: say when it last looked.
      note: usage && !usage.ok ? usage.message : usage?.ok && usage.asOf ? `As ${CLI_TOOL_NAME[tool]} last saw them, ${agoText(usage.asOf, now)}.` : null,
      banked: usage?.ok ? (usage.banked ?? null) : null,
      tokens,
      asOf: usage?.ok ? (usage.asOf ?? usage.at) : null
    }
  }
  const read = provider?.providers.find((p) => p.id === id)
  if (!read) return null
  return {
    id,
    name: info.name,
    mark: info.mark,
    account: read.account,
    plan: read.plan,
    status: read.status,
    windows: read.windows.map((w) => ({ ...w, ...liveWindow(w, now) })),
    lines: read.lines,
    note: read.note ?? null,
    banked: read.banked ?? null,
    tokens,
    asOf: null
  }
}

/** Every provider signed in on this computer, in Settings' order. */
export function signedIn(cli: CliAccountsState | null, provider: ProviderUsageState | null, now: number): LimitsView[] {
  return USAGE_PROVIDERS.map((p) => limitsView(p.id, cli, provider, now)).filter((v): v is LimitsView => v !== null)
}

/** Keeps both sources loaded and fresh while something on screen shows them. */
export function useLimitsSources(): { cli: CliAccountsState | null; provider: ProviderUsageState | null } {
  const cli = useCliAccounts((s) => s.state)
  const provider = useProviderUsage((s) => s.state)
  return { cli, provider }
}

export function ensureLimits(): void {
  useCliAccounts.getState().ensure()
  useProviderUsage.getState().ensure()
}

/**
 * A ring picked for the sidebar whose coding CLI is on this computer but
 * signed out: shown dim, its card saying how to sign in, rather than gone
 * without a word. (limitsView leaves it out, so the Usage & limits page lists
 * only what is signed in.)
 */
export function signedOutView(id: UsageProviderId, cli: CliAccountsState | null, accountId: string | null = null): LimitsView | null {
  const info = usageProvider(id)
  const tool = CLI[id]
  if (!info || !tool || !cli?.tools[tool].installed) return null
  const account = cli.tools[tool].accounts.find((a) => a.id === (accountId ?? cli.tools[tool].active))
  if (!account) return null
  const usage = cli.usage[usageKey(tool, account.id)]
  if (!usage || usage.ok || usage.reason !== 'signed-out') return null
  return {
    id,
    name: info.name,
    mark: info.mark,
    account: accountId ? accountName(account) : null,
    plan: null,
    status: 'signed-out',
    windows: [],
    lines: [],
    note: account.dir
      ? 'Not signed in. Sign this account in again in Settings → Accounts to see its limits here.'
      : `Not signed in. Run \`${info.signIn}\` in a terminal to see ${info.name}’s limits here.`,
    banked: null,
    tokens: null,
    asOf: null
  }
}

/** One ring (`codex`, `claude:<accountId>`) as UsageRings draws it, or null when there's nothing to draw. */
export function ringView(ring: string, cli: CliAccountsState | null, provider: ProviderUsageState | null, now: number): LimitsView | null {
  const target = ringTarget(ring)
  if (!target) return null
  const view = limitsView(target.provider, cli, provider, now, target.account) ?? signedOutView(target.provider, cli, target.account)
  return view ? { ...view, ring } : null
}

/** The rings for `ids` as UsageRings draws them (at most two), from what has been read so far. */
export function ringViews(ids: string[], now = Date.now()): LimitsView[] {
  const cli = useCliAccounts.getState().state
  const provider = useProviderUsage.getState().state
  return ids
    .slice(0, 2)
    .map((id) => ringView(id, cli, provider, now))
    .filter((v): v is LimitsView => v !== null)
}

/** Something a ring can show, as the ring picker lists it. */
export interface RingChoice {
  ring: string
  name: string
  mark: string
  /** Which account and its plan, or that it follows the account in use. */
  detail: string | null
  /** One account of several, listed under its CLI's "account in use" row. */
  nested: boolean
}

const planWord = (plan: string | null): string | null => (plan ? plan.charAt(0).toUpperCase() + plan.slice(1) : null)

/**
 * Everything a ring can show, in Settings' order: each plan signed in on this
 * computer, and for Claude Code and Codex with more than one account, each
 * account on its own as well as whichever is in use. A provider already
 * picked stays listed, so it can be turned off.
 */
export function ringChoices(cli: CliAccountsState | null, provider: ProviderUsageState | null, chosen: string[], now: number): RingChoice[] {
  const out: RingChoice[] = []
  for (const info of USAGE_PROVIDERS) {
    if (info.kind !== 'plan') continue
    const tool = CLI[info.id]
    if (!tool) {
      const view = limitsView(info.id, cli, provider, now)
      if (!view && !chosen.includes(info.id)) continue
      const detail = [view?.account, planWord(view?.plan ?? null)].filter(Boolean).join(' · ')
      out.push({ ring: info.id, name: info.name, mark: info.mark, detail: detail || null, nested: false })
      continue
    }
    const tools = cli?.tools[tool]
    if (!cli || !tools?.installed) continue
    const describe = (account: CliAccount): string => {
      const usage = cli.usage[usageKey(tool, account.id)]
      const signedOut = usage !== undefined && !usage.ok && usage.reason === 'signed-out'
      return [accountName(account), signedOut ? 'signed out' : planWord(usage?.ok ? usage.plan : account.plan)].filter(Boolean).join(' · ')
    }
    const active = tools.accounts.find((a) => a.id === tools.active)
    if (tools.accounts.length <= 1) {
      out.push({ ring: info.id, name: info.name, mark: info.mark, detail: active ? describe(active) : null, nested: false })
      continue
    }
    out.push({ ring: info.id, name: info.name, mark: info.mark, detail: `Account in use${active ? ` · ${accountName(active)}` : ''}`, nested: false })
    for (const account of tools.accounts) out.push({ ring: `${info.id}:${account.id}`, name: info.name, mark: info.mark, detail: describe(account), nested: true })
  }
  return out
}

export async function refreshLimits(): Promise<void> {
  await Promise.all([useCliAccounts.getState().refresh({ all: true, force: true }), useProviderUsage.getState().refresh()])
}

/** "74M", "2B", "10.5M", "980K", "12". */
export function compactTokens(n: number): string {
  if (n >= 1e9) return `${trim(n / 1e9)}B`
  if (n >= 1e6) return `${trim(n / 1e6)}M`
  if (n >= 1e3) return `${trim(n / 1e3)}K`
  return String(Math.round(n))
}
const trim = (v: number): string => (v >= 100 ? Math.round(v).toString() : v >= 10 ? v.toFixed(1).replace(/\.0$/, '') : v.toFixed(1).replace(/\.0$/, ''))
