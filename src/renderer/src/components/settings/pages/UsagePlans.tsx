import { useEffect, useRef, useState, type JSX, type ReactNode } from 'react'
import { Check, CircleCheck, Copy, EyeOff, Eye, MoreHorizontal, Plus, RefreshCw, RotateCw } from 'lucide-react'
import { accountName, CLAUDE_LIMITS_NOTE, usageKey, type CliAccount, type CliTool, type UsageWindow } from '@shared/cliAccounts'
import { usageProvider } from '@shared/providerUsage'
import { useApp } from '../../../state/store'
import { useCliAccounts } from '../../../state/cliAccounts'
import { ensureLimits, refreshLimits, signedIn, useLimitsSources, type LimitsView } from '../../../state/limits'
import { ProviderMark } from '../../composer/ProviderMark'
import { useNow } from '../../LimitsCard'
import { MenuItem, Popover, useDisclosure } from '../../ui'

/**
 * Settings → Usage, the plans: every coding plan signed in on this computer,
 * an account to a card. Claude Code and Codex list each account Eaon knows
 * (Settings → Accounts adds more); the other providers show the one they're
 * signed in as. A card is the account and its plan, where it lives, a bar
 * for each limit with how much is used and when it resets, and which account
 * new agents get.
 */

const HIDE_EMAILS_KEY = 'eaon.usage.hideEmails'

const CLI_TOOLS: { tool: CliTool; provider: 'claude' | 'codex'; name: string; mark: string }[] = [
  { tool: 'claude', provider: 'claude', name: 'Claude Code', mark: 'anthropic' },
  { tool: 'codex', provider: 'codex', name: 'Codex', mark: 'codex' }
]

/** "c•••••@icloud.com", for screenshots. */
const masked = (text: string): string => text.replace(/^([^@\s])[^@\s]*(@.+)$/, (_m, first: string, domain: string) => `${first}•••••${domain}`)

/** "45m", "3h 5m", "1d 19h". */
export function untilText(at: number, now: number): string {
  const minutes = Math.max(0, Math.round((at - now) / 60_000))
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ${minutes % 60}m`
  return `${Math.floor(hours / 24)}d ${hours % 24}h`
}

/** "Session (5h)", "Weekly", "Weekly · Fable". */
function limitName(w: UsageWindow): string {
  if (w.id === 'session') return 'Session (5h)'
  if (w.id === 'week') return 'Weekly'
  const week = /^(.+?)\s+week$/i.exec(w.label)
  return week ? `Weekly · ${week[1]}` : w.label
}

/** Where an account's sign-in lives: its own folder, or the CLI's default. */
function whereText(tool: CliTool, account: CliAccount): string {
  if (!account.dir) return tool === 'claude' ? '~/.claude' : '~/.codex'
  const home = /^(\/Users\/[^/]+|\/home\/[^/]+|[A-Za-z]:\\Users\\[^\\]+)/.exec(account.dir)
  return home ? `~${account.dir.slice(home[1].length)}` : account.dir
}

export function UsagePlans(): JSX.Element {
  const { cli, provider } = useLimitsSources()
  const [refreshing, setRefreshing] = useState(false)
  const [hide, setHide] = useState(() => {
    try {
      return localStorage.getItem(HIDE_EMAILS_KEY) === '1'
    } catch {
      return false
    }
  })
  const now = useNow()

  useEffect(() => {
    ensureLimits()
    void useCliAccounts.getState().refresh({ all: true })
  }, [])

  const toggleHide = (): void => {
    setHide(!hide)
    try {
      localStorage.setItem(HIDE_EMAILS_KEY, hide ? '0' : '1')
    } catch {
      /* for this visit */
    }
  }
  const name = (text: string): string => (hide ? masked(text) : text)

  const clis = CLI_TOOLS.filter(({ tool }) => cli?.tools[tool].installed || (cli?.tools[tool].accounts.length ?? 0) > 1)
  const others = signedIn(cli, provider, now).filter((view) => view.id !== 'claude' && view.id !== 'codex')
  const reading = !cli || !provider || cli.loading.length > 0 || provider.loading

  return (
    <section className="usage-plans" aria-label="Plans">
      <div className="usage-plans__meta">
        <span>Plan limits, read from each provider · every 5 min</span>
        <button type="button" className="usage-plans__link" onClick={toggleHide}>
          {hide ? <Eye size={14} strokeWidth={1.9} /> : <EyeOff size={14} strokeWidth={1.9} />}
          {hide ? 'Show emails' : 'Hide emails'}
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label="Read the limits again"
          title="Read the limits again"
          disabled={refreshing}
          onClick={() => {
            setRefreshing(true)
            void refreshLimits().finally(() => setRefreshing(false))
          }}
        >
          <RefreshCw size={14} strokeWidth={1.9} className={refreshing || reading ? 'limits-spin' : undefined} />
        </button>
      </div>

      {clis.map(({ tool, provider: id, name: title, mark }) => {
        const tools = cli!.tools[tool]
        return (
          <div key={tool} className="usage-plan-group">
            <div className="usage-plan-group__head">
              <span className="usage-plan-group__name">
                <ProviderMark providerId={mark} size={15} />
                {title}
              </span>
              <AddAccount tool={tool} />
            </div>
            {tools.accounts.map((account) => (
              <CliAccountCard
                key={account.id}
                tool={tool}
                provider={id}
                account={account}
                active={tools.active === account.id}
                single={tools.accounts.length === 1}
                name={name}
                now={now}
              />
            ))}
          </div>
        )
      })}

      {others.map((view) => (
        <div key={view.id} className="usage-plan-group">
          <div className="usage-plan-group__head">
            <span className="usage-plan-group__name">
              <ProviderMark providerId={view.mark} size={15} />
              {view.name}
            </span>
          </div>
          <ProviderCard view={view} name={name} now={now} />
        </div>
      ))}

      {clis.length === 0 && others.length === 0 && (
        <p className="usage-plans__empty">
          {reading
            ? 'Reading your plans…'
            : 'No coding plan is signed in on this computer. Sign in to Claude Code, Codex, Cursor or another provider and its limits show here.'}
        </p>
      )}
    </section>
  )
}

/** Settings → Accounts runs the CLI's own sign-in and shows how it's going. */
function AddAccount({ tool }: { tool: CliTool }): JSX.Element {
  const setSettingsPage = useApp((s) => s.setSettingsPage)
  return (
    <button
      type="button"
      className="usage-plans__link"
      onClick={() => {
        void window.api.cliAccounts.add(tool)
        setSettingsPage('accounts')
      }}
    >
      <Plus size={14} strokeWidth={2} />
      Add account
    </button>
  )
}

function CliAccountCard({
  tool,
  provider,
  account,
  active,
  single,
  name,
  now
}: {
  tool: CliTool
  provider: 'claude' | 'codex'
  account: CliAccount
  active: boolean
  single: boolean
  name: (text: string) => string
  now: number
}): JSX.Element {
  const usage = useCliAccounts((s) => s.state?.usage[usageKey(tool, account.id)])
  const loading = useCliAccounts((s) => s.state?.loading.includes(usageKey(tool, account.id)) ?? false)
  const setSettingsPage = useApp((s) => s.setSettingsPage)
  const anchor = useRef<HTMLButtonElement>(null)
  const menu = useDisclosure()
  const plan = (usage?.ok ? usage.plan : null) ?? account.plan
  const signIn = usageProvider(provider)?.signIn ?? tool

  return (
    <div className="usage-plan">
      <div className="usage-plan__head">
        <span className="usage-plan__account">{name(account.email ?? accountName(account))}</span>
        {plan && <span className="usage-plan__badge">{plan}</span>}
        {usage && !usage.ok && usage.reason === 'signed-out' && <span className="usage-plan__badge usage-plan__badge--warn">Signed out</span>}
        <span className="usage-plan__where">{whereText(tool, account)}</span>
        <button ref={anchor} type="button" className="icon-btn usage-plan__more" aria-label={`${accountName(account)}: more`} data-open={menu.open || undefined} onClick={menu.toggle}>
          <MoreHorizontal size={15} strokeWidth={2} />
        </button>
        <Popover anchor={anchor} open={menu.open} onClose={menu.close} placement="bottom-end" width={230}>
          <div className="menu" role="menu">
            {!active && (
              <MenuItem
                icon={<CircleCheck size={15} strokeWidth={1.9} />}
                title="Make default for new agents"
                onClick={() => {
                  menu.close()
                  void window.api.cliAccounts.use(tool, account.id)
                }}
              />
            )}
            <MenuItem
              icon={<RotateCw size={15} strokeWidth={1.9} />}
              title="Read the limits again"
              onClick={() => {
                menu.close()
                void useCliAccounts.getState().refresh({ tool, all: true, force: true })
              }}
            />
            <MenuItem
              icon={<MoreHorizontal size={15} strokeWidth={1.9} />}
              title="Manage accounts"
              onClick={() => {
                menu.close()
                setSettingsPage('accounts')
              }}
            />
          </div>
        </Popover>
      </div>

      {usage?.ok && usage.windows.length > 0 ? (
        <div className="usage-plan__limits">
          {usage.windows.map((w) => (
            <LimitRow key={w.id} window={w} now={now} />
          ))}
        </div>
      ) : (
        <p className="usage-plan__note">
          {!usage || loading ? (
            'Reading…'
          ) : usage.ok ? (
            'No limits reported for this plan.'
          ) : usage.reason === 'signed-out' ? (
            <>
              Not signed in. Run <Command text={signIn} /> in a terminal.
            </>
          ) : usage.reason === 'no-limits' ? (
            'Signed in with an API key: billed by the token, with no plan limits.'
          ) : usage.reason === 'in-cli' ? (
            CLAUDE_LIMITS_NOTE
          ) : (
            'Couldn’t read the limits. Try again in a minute.'
          )}
        </p>
      )}

      {(!single || active) && (
        <div className="usage-plan__foot">
          {active ? (
            <span className="usage-plan__default">
              <CircleCheck size={14} strokeWidth={1.9} />
              Default for new agents
            </span>
          ) : (
            <button type="button" className="usage-plans__link" onClick={() => void window.api.cliAccounts.use(tool, account.id)}>
              Make default for new agents
            </button>
          )}
          {usage?.ok && usage.banked && usage.banked.available > 0 && (
            <span className="usage-plan__extra">
              {usage.banked.available} banked {usage.banked.available === 1 ? 'reset' : 'resets'}
            </span>
          )}
        </div>
      )}
    </div>
  )
}

function ProviderCard({ view, name, now }: { view: LimitsView; name: (text: string) => string; now: number }): JSX.Element {
  const signIn = usageProvider(view.id)?.signIn
  return (
    <div className="usage-plan">
      <div className="usage-plan__head">
        <span className="usage-plan__account">{name(view.account ?? view.name)}</span>
        {view.plan && <span className="usage-plan__badge">{view.plan}</span>}
        {view.status === 'signed-out' && <span className="usage-plan__badge usage-plan__badge--warn">Signed out</span>}
        {view.status === 'error' && <span className="usage-plan__badge usage-plan__badge--warn">Couldn’t read</span>}
      </div>
      {view.windows.length > 0 ? (
        <div className="usage-plan__limits">
          {view.windows.map((w) => (
            <LimitRow key={w.id} window={w} now={now} />
          ))}
        </div>
      ) : view.status === 'signed-out' && signIn && !/\s(in|to)\s/i.test(signIn) ? (
        <p className="usage-plan__note">
          Not signed in. Run <Command text={signIn} /> in a terminal.
        </p>
      ) : (
        <p className="usage-plan__note">{withCommands(view.note ?? (view.status === 'loading' ? 'Reading…' : 'No limits reported for this plan.'))}</p>
      )}
      {view.lines.length > 0 && (
        <div className="usage-plan__foot">
          {view.lines.map((line) => (
            <span key={line.label} className="usage-plan__extra" title={line.sub}>
              {line.label} {line.value}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

/** One limit: what it is, a bar of how much is used, the percentage, and when it resets. */
function LimitRow({ window: w, now }: { window: UsageWindow; now: number }): JSX.Element {
  const used = Math.max(0, Math.min(100, w.percent))
  const reset = w.resetsAt && w.resetsAt > now ? untilText(w.resetsAt, now) : null
  return (
    <div className="usage-limit" data-severity={w.reached ? 'critical' : w.severity}>
      <span className="usage-limit__name" title={w.detail}>
        {limitName(w)}
      </span>
      <span className="usage-limit__track" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(used)} aria-label={`${limitName(w)} used`}>
        <span className="usage-limit__fill" style={{ width: `${used}%` }} />
      </span>
      <span className="usage-limit__percent">{Math.round(used)}%</span>
      <span className="usage-limit__reset" title={w.resetsAt ? new Date(w.resetsAt).toLocaleString() : w.span}>
        {reset ? (
          <>
            <RotateCw size={11} strokeWidth={2} />
            {reset}
          </>
        ) : (
          w.span
        )}
      </span>
    </div>
  )
}

/** A provider's note with each `command` in it drawn as one to copy. */
function withCommands(note: string): ReactNode {
  const parts = note.split(/`([^`]+)`/)
  return parts.length === 1 ? note : parts.map((part, i) => (i % 2 ? <Command key={i} text={part} /> : part))
}

/** A command to run, with a button that copies it. */
function Command({ text }: { text: string }): JSX.Element {
  const [copied, setCopied] = useState(false)
  return (
    <span className="usage-command">
      <code>{text}</code>
      <button
        type="button"
        aria-label={`Copy ${text}`}
        title="Copy"
        onClick={() => {
          void navigator.clipboard.writeText(text).then(() => {
            setCopied(true)
            window.setTimeout(() => setCopied(false), 1400)
          })
        }}
      >
        {copied ? <Check size={12} strokeWidth={2.2} /> : <Copy size={12} strokeWidth={2} />}
      </button>
    </span>
  )
}
