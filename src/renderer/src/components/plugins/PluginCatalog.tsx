import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, Check, ChevronDown, ChevronRight, ExternalLink, Plug, Plus, Search, TriangleAlert, X } from '../icons'
import { useApp } from '../../state/store'
import { MenuItem, Popover, Section, Switch, useDisclosure } from '../ui'
import { MCP_CATALOG, MCP_OAUTH_REDIRECT_URI, type McpCatalogEntry } from '@shared/mcpCatalog'
import type { McpServerStatus } from '@shared/types'
import { PluginLogo } from './PluginLogo'
import { pluginServerId, refreshServers, useConnectedPlugins, useMcpStatuses } from './usePlugins'
import { AppConnections } from './AppConnections'
import { COMPOSIO_PLUGIN_ID, EAON_CONNECT_URL } from '@shared/composio'
import type { McpServer } from '@shared/types'
import type { Worker } from '@shared/workers'
import { notify } from '../Notice'
import { useWorkers } from '../workers/workersStore'
import { macAppsFor, MacSection } from '../workers/MacApps'

/**
 * The built-in plugin catalog: each entry is a hosted MCP server the model can
 * call once it is connected. Connecting one writes an MCP server row (and, for
 * tokens and sign-ins, an encrypted vault entry), so from that point it is an
 * ordinary server — nothing here is a parallel tool system.
 *
 * One implementation, two places: the Plugins page, and the Connect apps
 * dialog (ConnectAppsDialog) that the Workers sidebar opens. Both lay it out
 * the same way: a search and kinds of app to narrow it, then what is
 * connected and what can be, two to a row, each with its own Connect. Apps
 * Composio covers (through Eaon Connect, or the user's own key) and apps that
 * sign in through the browser connect from that button; ones that need a token
 * or a client id open their details under the row.
 */

type Group = 'productivity' | 'communication' | 'design' | 'code' | 'business' | 'analytics' | 'research' | 'trading' | 'other'
/** `mac`: this Mac's own apps (Messages, Mail, Notes…), in a worker's dialog on a Mac. */
type Filter = 'all' | 'connected' | 'mac' | Group

const GROUP_LABEL: Record<Group, string> = {
  productivity: 'Productivity',
  communication: 'Communication',
  design: 'Design',
  code: 'Code',
  business: 'Business',
  analytics: 'Analytics',
  research: 'Docs and search',
  trading: 'Trading',
  other: 'Other'
}
/** Shown as chips; the rest sit under More. */
const CHIP_GROUPS: Group[] = ['productivity', 'communication', 'design', 'code', 'business', 'analytics']
const MORE_GROUPS: Group[] = ['research', 'trading', 'other']

const GROUPS: Record<Exclude<Group, 'trading' | 'other'>, string[]> = {
  productivity: ['googledrive', 'googledocs', 'googlesheets', 'googleslides', 'googletasks', 'googlecalendar', 'onedrive', 'excel', 'sharepoint', 'calendly', 'typeform', 'notion', 'clickup', 'trello', 'airtable', 'monday', 'asana', 'todoist', 'atlassian', 'zapier', 'dropbox', 'box', 'granola', 'fireflies'],
  communication: ['gmail', 'outlook', 'slack', 'microsoft-teams', 'zoom', 'googlemeet', 'discord', 'intercom', 'resend', 'klaviyo'],
  design: ['figma', 'canva', 'miro', 'lucid', 'webflow', 'wix', 'cloudinary', 'sanity'],
  code: [
    'github', 'gitlab', 'linear', 'shortcut', 'jam', 'vercel', 'netlify', 'render', 'railway', 'cloudflare', 'digitalocean',
    'supabase', 'neon', 'prisma', 'launchdarkly', 'semgrep', 'buildkite', 'postman', 'mapbox'
  ],
  business: ['salesforce', 'zendesk', 'mailchimp', 'stripe', 'paypal', 'square', 'mercury', 'ramp', 'hubspot', 'attio', 'close', 'semrush'],
  analytics: ['posthog', 'amplitude', 'mixpanel', 'datadog', 'honeycomb', 'sentry', 'pagerduty'],
  research: ['youtube', 'exa', 'apify', 'context7', 'deepwiki', 'huggingface', 'microsoft-learn', 'aws-knowledge', 'cloudflare-docs']
}
const GROUP_OF: Record<string, Group> = Object.fromEntries(
  Object.entries(GROUPS).flatMap(([group, ids]) => ids.map((id) => [id, group as Group]))
)
const groupOf = (entry: McpCatalogEntry): Group => (entry.category === 'trading' ? 'trading' : GROUP_OF[entry.id] ?? 'other')

const AUTH_LABEL: Record<McpCatalogEntry['authMode'], string> = {
  none: 'No sign-in',
  oauth: 'Sign in',
  pastedToken: 'API token',
  composio: 'Sign in with Composio'
}

const cleanError = (err: unknown): string =>
  (err instanceof Error ? err.message : String(err)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

/** For one worker (its Connect dialog): whether it may use each app, set right on the app. */
interface UseSwitch {
  on: boolean
  disabled: boolean
  onChange: (on: boolean) => void
}

export function PluginCatalog({
  variant = 'page',
  onLeave,
  worker,
  initialFilter
}: {
  variant?: 'page' | 'dialog'
  onLeave?: () => void
  worker?: Worker
  /** The kind of app to open on: `mac` from a worker's Mac app chip. */
  initialFilter?: 'mac'
}): JSX.Element {
  const setView = useApp((s) => s.setView)
  const servers = useApp((s) => s.mcpServers)
  const saveWorker = useWorkers((s) => s.save)
  const connected = useConnectedPlugins()
  const statuses = useMcpStatuses()
  const [open, setOpen] = useState<string | null>(null)
  // Plugins whose sign-in asked for a hand-made OAuth app: their details open on that form.
  const [askClient, setAskClient] = useState<ReadonlySet<string>>(() => new Set())
  const [query, setQuery] = useState('')
  // This Mac's apps are a worker's to connect (workers/macApps.ts), on a Mac.
  const macHere = Boolean(worker) && document.body.dataset.platform === 'darwin'
  const [filter, setFilter] = useState<Filter>(initialFilter === 'mac' && macHere ? 'mac' : 'all')
  const moreAnchor = useRef<HTMLButtonElement>(null)
  const more = useDisclosure()

  const connectedIds = useMemo(() => new Set(connected.map((c) => c.entry.id)), [connected])
  const viaComposio = useMemo(() => new Set(connected.filter((c) => c.server.via === 'composio').map((c) => c.entry.id)), [connected])
  // Eaon Connect signs apps in through Eaon's own Composio; a user's own key does it through theirs.
  const composioOn = Boolean(EAON_CONNECT_URL) || connectedIds.has(COMPOSIO_PLUGIN_ID)
  const q = query.trim().toLowerCase()
  const matches = (entry: McpCatalogEntry): boolean =>
    (!q || entry.displayName.toLowerCase().includes(q) || entry.summary.toLowerCase().includes(q)) &&
    (filter === 'all' || filter === 'connected' || groupOf(entry) === filter)
  const mine = MCP_CATALOG.filter((entry) => connectedIds.has(entry.id) && matches(entry))
  const others = filter === 'connected' ? [] : MCP_CATALOG.filter((entry) => !connectedIds.has(entry.id) && matches(entry))
  const showMac = macHere && (filter === 'all' || filter === 'mac') && macAppsFor(q).length > 0
  const apps = others.filter((entry) => groupOf(entry) !== 'trading')
  // Brokers get their own group, last: a first look at the catalog shouldn't open on trading.
  const brokers = others.filter((entry) => groupOf(entry) === 'trading')
  const moreGroups = MORE_GROUPS.filter((g) => MCP_CATALOG.some((entry) => groupOf(entry) === g))
  const moreActive = (MORE_GROUPS as Filter[]).includes(filter)

  // For a worker: every app it is connected to, or only the ones switched on for it.
  const everything = !worker || worker.plugins === null
  const allowed = useMemo(() => new Set(worker?.plugins ?? []), [worker?.plugins])
  const setPlugins = (plugins: string[] | null): void => {
    if (!worker) return
    void saveWorker({ id: worker.id, name: worker.name, color: worker.color, personality: worker.personality, purpose: worker.purpose, plugins }).catch((e: unknown) =>
      notify(cleanError(e), 'error')
    )
  }
  const useFor = (server: McpServer | undefined): UseSwitch | undefined =>
    worker && server
      ? {
          on: server.enabled && (everything || allowed.has(server.id)),
          disabled: !server.enabled,
          onChange: (on) => {
            if (everything) setPlugins(on ? null : servers.filter((s) => s.enabled && s.id !== server.id).map((s) => s.id))
            else setPlugins(on ? [...allowed, server.id] : [...allowed].filter((id) => id !== server.id))
          }
        }
      : undefined
  const custom = worker ? servers.filter((s) => !s.pluginId && (!q || s.name.toLowerCase().includes(q)) && (filter === 'all' || filter === 'connected')) : []
  // Connected from here: the worker's at once, when it only uses the ones switched on.
  const [started, setStarted] = useState<ReadonlySet<string>>(() => new Set())
  const start = (id: string): void => setStarted((current) => (current.has(id) ? current : new Set(current).add(id)))
  useEffect(() => {
    if (!worker || worker.plugins === null) return
    const fresh = [...started].filter((id) => connectedIds.has(id)).map(pluginServerId).filter((serverId) => !worker.plugins!.includes(serverId))
    if (fresh.length === 0) return
    setStarted(new Set())
    setPlugins([...worker.plugins, ...fresh])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connectedIds, started, worker])

  // A filter that no longer has anything to show (the last one disconnected) goes back to everything.
  useEffect(() => {
    if (filter === 'connected' && connected.length === 0) setFilter('all')
  }, [filter, connected.length])

  const leave = (go: () => void): void => {
    onLeave?.()
    go()
  }
  const toggle = (id: string): void => {
    if (!connectedIds.has(id)) start(id)
    setOpen((current) => (current === id ? null : id))
  }
  // Another item's details (Composio's, for an app that needs it first), with everything in view.
  const openPlugin = (id: string): void => {
    setQuery('')
    setFilter('all')
    setOpen(id)
  }
  const needsClient = (id: string): void => {
    setAskClient((current) => new Set(current).add(id))
    setOpen(id)
  }

  // Two to a row; an item's details take the whole row under it (the grid
  // packs densely, so the item beside an open one stays beside it).
  let index = 0
  const grid = (entries: McpCatalogEntry[]): JSX.Element => (
    <div className="apps-grid">
      {entries.map((entry) => {
        const status = statuses.find((s) => s.serverId === pluginServerId(entry.id))
        const isConnected = connectedIds.has(entry.id)
        return (
          <Fragment key={entry.id}>
            <AppItem
              entry={entry}
              connected={isConnected}
              composioOn={composioOn}
              viaComposio={viaComposio.has(entry.id)}
              status={status}
              expanded={open === entry.id}
              order={index++}
              onToggle={() => toggle(entry.id)}
              onOpen={() => setOpen(entry.id)}
              onNeedsClient={() => needsClient(entry.id)}
              onOpenPlugin={openPlugin}
              onStart={() => start(entry.id)}
              use={useFor(connected.find((c) => c.entry.id === entry.id)?.server)}
              workerName={worker?.name}
            />
            {open === entry.id && (
              <div className="apps-panel" role="region" aria-label={`${entry.displayName} details`}>
                <div className="apps-panel__inner">
                  <PluginConnect
                    entry={entry}
                    connected={isConnected}
                    status={status}
                    composioOn={composioOn}
                    viaComposio={viaComposio.has(entry.id)}
                    onOpenPlugin={openPlugin}
                    askClient={askClient.has(entry.id)}
                    focus
                  />
                </div>
              </div>
            )}
          </Fragment>
        )
      })}
    </div>
  )

  const chip = (value: Filter, label: string): JSX.Element => (
    <button key={value} type="button" className="apps-chip" aria-pressed={filter === value} onClick={() => setFilter(value)}>
      {label}
    </button>
  )

  return (
    <div className="apps" data-variant={variant} data-worker={worker ? true : undefined}>
      {worker ? (
        <div className="apps-mode" role="radiogroup" aria-label={`Which apps ${worker.name} may use`}>
          <span className="apps-mode__label">{worker.name} can use</span>
          <span className="apps-mode__pills">
            <button type="button" role="radio" aria-checked={everything} className="apps-chip" aria-pressed={everything} onClick={() => setPlugins(null)}>
              Every app you connect
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={!everything}
              className="apps-chip"
              aria-pressed={!everything}
              onClick={() => setPlugins(servers.filter((s) => s.enabled).map((s) => s.id))}
            >
              Only the ones switched on
            </button>
          </span>
        </div>
      ) : (
      <header className="apps-head">
        {variant === 'page' ? (
          <h1 className="apps-head__title">Plugins</h1>
        ) : (
          // The dialog's real heading is its (hidden) title; this is the one people see.
          <div className="apps-head__title" aria-hidden="true">
            Connect apps
          </div>
        )}
        {connected.length > 0 && (
          <button
            type="button"
            className="apps-count"
            aria-pressed={filter === 'connected'}
            onClick={() => setFilter(filter === 'connected' ? 'all' : 'connected')}
            title={filter === 'connected' ? 'Show every app' : 'Show only what is connected'}
          >
            <span className="apps-count__logos" aria-hidden="true">
              {connected.slice(0, 3).map((c) => (
                <PluginLogo key={c.entry.id} logo={c.entry.logoAssetName} name={c.entry.displayName} size={16} look="bare" />
              ))}
            </span>
            {connected.length} connected
            <ChevronRight size={14} strokeWidth={2} />
          </button>
        )}
      </header>
      )}
      {variant === 'page' && (
        <p className="apps-lede">Connect outside services so models can read and act on your behalf, with your consent. Chat and Workers can use them.</p>
      )}

      <div className="apps-bar">
        <label className="apps-search">
          <Search size={16} strokeWidth={2} aria-hidden="true" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search ${MCP_CATALOG.length} apps`}
            aria-label="Search apps"
            spellCheck={false}
            autoFocus={variant === 'dialog'}
          />
          {query && (
            <button type="button" className="apps-search__clear" onClick={() => setQuery('')} aria-label="Clear search">
              <X size={13} strokeWidth={2.2} />
            </button>
          )}
        </label>
        <button type="button" className="apps-side" onClick={() => leave(() => setView('integrations'))} title="Add any MCP server by URL or command">
          <Plug size={15} strokeWidth={1.9} />
          <span>Custom server</span>
          <ArrowUpRight size={14} strokeWidth={2} />
        </button>
      </div>

      <div className="apps-chips" role="group" aria-label="Kinds of app">
        {chip('all', 'All')}
        {macHere && chip('mac', 'Mac')}
        {CHIP_GROUPS.map((g) => chip(g, GROUP_LABEL[g]))}
        {moreGroups.length > 0 && (
          <>
            <button ref={moreAnchor} type="button" className="apps-chip apps-chip--more" aria-pressed={moreActive} aria-expanded={more.open} onClick={more.toggle}>
              {moreActive ? GROUP_LABEL[filter as Group] : 'More'}
              <ChevronDown size={14} strokeWidth={2} />
            </button>
            <Popover anchor={moreAnchor} open={more.open} onClose={more.close} placement="bottom-start" width={180}>
              {moreGroups.map((g) => (
                <MenuItem
                  key={g}
                  title={GROUP_LABEL[g]}
                  checked={filter === g}
                  onClick={() => {
                    more.close()
                    setFilter(g)
                  }}
                />
              ))}
            </Popover>
          </>
        )}
      </div>

      {(mine.length > 0 || custom.length > 0) && (
        <section className="apps-section">
          <h3 className="apps-section__title">Connected</h3>
          {grid(mine)}
          {custom.length > 0 && (
            <div className="apps-grid apps-grid--custom">
              {custom.map((server, i) => (
                <ServerItem key={server.id} server={server} order={i} use={useFor(server)!} workerName={worker!.name} />
              ))}
            </div>
          )}
        </section>
      )}

      {showMac && worker && <MacSection worker={worker} query={q} />}

      {apps.length > 0 && (
        <section className="apps-section">
          <h3 className="apps-section__title">Apps</h3>
          {grid(apps)}
        </section>
      )}

      {brokers.length > 0 && (
        <section className="apps-section">
          <h3 className="apps-section__title">Brokers: let a worker trade for you</h3>
          {grid(brokers)}
        </section>
      )}

      {mine.length === 0 && custom.length === 0 && apps.length === 0 && brokers.length === 0 && !showMac && (
        <div className="apps-empty">
          {q ? `No apps match “${query.trim()}”` : filter === 'connected' ? 'Nothing is connected yet' : 'Every app here is connected'}
          {(q || filter !== 'all') && (
            <button
              type="button"
              className="apps-empty__reset"
              onClick={() => {
                setQuery('')
                setFilter('all')
              }}
            >
              Show every app
            </button>
          )}
        </div>
      )}

      {variant === 'page' && !q && filter === 'all' && <AppConnections />}

      {variant === 'page' && (
        <Section label="Custom servers">
          <div className="plugin-list">
            <div className="plugin-row">
              <div className="plugin-row__body">
                <div className="plugin-row__desc">Connect to any MCP server by URL or command. Servers that ask for a browser sign-in get one.</div>
              </div>
              <button className="btn btn--ghost btn--sm" onClick={() => setView('integrations')}>
                <Plus size={14} strokeWidth={2} />
                Add
              </button>
            </div>
          </div>
        </Section>
      )}
    </div>
  )
}

/** What a connected item says at its end, from the live connection. */
function describe(status: McpServerStatus | undefined): { tone: 'ok' | 'busy' | 'warn' | 'error'; text: string; title?: string } {
  switch (status?.state) {
    case 'ready':
      return { tone: 'ok', text: 'Connected', title: `${status.toolCount} tool${status.toolCount === 1 ? '' : 's'}` }
    case 'starting':
      return { tone: 'busy', text: 'Connecting…' }
    case 'needs-auth':
      return { tone: 'warn', text: 'Sign in again' }
    case 'error':
      return { tone: 'error', text: 'Can’t connect' }
    default:
      return { tone: 'busy', text: 'Paused' }
  }
}

/** Connect from the item itself: one click for public servers, the browser for sign-ins. */
function useQuickConnect(entry: McpCatalogEntry): {
  phase: 'idle' | 'busy' | 'waiting'
  error: string | null
  enable: () => Promise<void>
  signIn: (onNeedsClient: () => void) => Promise<void>
  viaComposio: () => Promise<void>
  cancel: () => void
} {
  const [phase, setPhase] = useState<'idle' | 'busy' | 'waiting'>('idle')
  const [error, setError] = useState<string | null>(null)
  const settle = async (): Promise<void> => {
    try {
      await refreshServers()
    } catch {
      /* the items keep what they had */
    } finally {
      setPhase('idle')
    }
  }
  const enable = async (): Promise<void> => {
    setError(null)
    setPhase('busy')
    try {
      await window.api.pluginAuth.enable(entry.id)
    } catch (err) {
      setError(cleanError(err))
    } finally {
      await settle()
    }
  }
  const signIn = async (onNeedsClient: () => void): Promise<void> => {
    setError(null)
    setPhase('waiting')
    try {
      const result = await window.api.pluginAuth.signIn({ pluginId: entry.id })
      if (result.needsClientId) onNeedsClient()
      // Cancelling is a choice, not a failure: nothing to report.
      else if (!result.ok && !/cancel/i.test(result.error ?? '')) setError(result.error ?? 'Sign-in failed')
    } catch (err) {
      const text = cleanError(err)
      if (!/cancel/i.test(text)) setError(text)
    } finally {
      await settle()
    }
  }
  // Through Composio: its sign-in opens in the browser and Eaon waits for it to come back ACTIVE.
  const [route, setRoute] = useState<'direct' | 'composio'>('direct')
  const viaComposio = async (): Promise<void> => {
    setError(null)
    setRoute('composio')
    setPhase('waiting')
    try {
      const result = await window.api.pluginAuth.connectComposio(entry.id)
      if (!result.ok && result.status !== 'CANCELLED') {
        setError(result.status === 'TIMED_OUT' ? 'The sign-in took too long. Try again when you’re ready.' : (result.error ?? 'The sign-in didn’t finish.'))
      }
    } catch (err) {
      setError(cleanError(err))
    } finally {
      await settle()
    }
  }
  const cancel = (): void =>
    void (route === 'composio' ? window.api.pluginAuth.cancelComposio(entry.id) : window.api.pluginAuth.cancelSignIn({ pluginId: entry.id }))
  return { phase, error, enable, signIn: async (onNeedsClient) => { setRoute('direct'); await signIn(onNeedsClient) }, viaComposio, cancel }
}

/** A server the person added themselves, in a worker's dialog: its name and whether the worker may use it. */
function ServerItem({ server, order, use, workerName }: { server: McpServer; order: number; use: UseSwitch; workerName: string }): JSX.Element {
  return (
    <div className="apps-item" data-connected style={{ ['--i' as string]: Math.min(order, 14) }}>
      <span className="apps-item__main">
        <PluginLogo name={server.name} size={36} />
        <span className="apps-item__text">
          <span className="apps-item__name">{server.name}</span>
          <span className="apps-item__desc">{server.enabled ? 'Your own server' : 'Your own server, switched off everywhere'}</span>
        </span>
      </span>
      <span className="apps-item__end">
        <Switch checked={use.on} disabled={use.disabled} onChange={use.onChange} label={`${workerName} may use ${server.name}`} />
      </span>
    </div>
  )
}

function AppItem({
  entry,
  connected,
  composioOn,
  viaComposio,
  status,
  expanded,
  order,
  onToggle,
  onOpen,
  onNeedsClient,
  onOpenPlugin,
  onStart,
  use,
  workerName
}: {
  entry: McpCatalogEntry
  connected: boolean
  composioOn: boolean
  viaComposio: boolean
  status: McpServerStatus | undefined
  expanded: boolean
  order: number
  onToggle: () => void
  onOpen: () => void
  onNeedsClient: () => void
  onOpenPlugin: (pluginId: string) => void
  /** The person set out to connect it (a worker's dialog makes it the worker's once it is). */
  onStart: () => void
  /** In a worker's dialog: whether the worker may use it, once it is connected. */
  use?: UseSwitch
  workerName?: string
}): JSX.Element {
  const quick = useQuickConnect(entry)
  // One click wherever it can be: Composio's sign-in for the apps it covers, the
  // browser for OAuth servers, nothing at all for public ones. A token, a
  // hand-made OAuth app, or Composio not set up yet open the details instead.
  const composioRoute = Boolean(entry.composio) && (composioOn || entry.authMode === 'composio')
  const needsComposio = entry.authMode === 'composio' && !composioOn
  const oneClick = !needsComposio && (composioRoute || entry.authMode === 'none' || (entry.authMode === 'oauth' && !entry.noDynamicRegistration))
  const connect = (): void => {
    onStart()
    if (needsComposio) onOpenPlugin(COMPOSIO_PLUGIN_ID)
    else if (composioRoute) void quick.viaComposio()
    else if (entry.authMode === 'none') void quick.enable()
    else if (oneClick) void quick.signIn(onNeedsClient)
    else onOpen()
  }

  let end: JSX.Element
  if (quick.phase === 'waiting') {
    end = (
      <>
        <button type="button" className="apps-cancel" onClick={quick.cancel}>
          Cancel
        </button>
        <span className="apps-btn" data-busy aria-live="polite">
          <span className="apps-shimmer">Connecting…</span>
        </span>
      </>
    )
  } else if (quick.phase === 'busy') {
    end = (
      <span className="apps-btn" data-busy aria-live="polite">
        <span className="apps-shimmer">Connecting…</span>
      </span>
    )
  } else if (connected && use) {
    const state = describe(status)
    end = (
      <>
        {state.tone !== 'ok' && (
          <span className="apps-state" data-tone={state.tone}>
            {state.text}
          </span>
        )}
        <Switch checked={use.on} disabled={use.disabled} onChange={use.onChange} label={`${workerName ?? 'This worker'} may use ${entry.displayName}`} />
      </>
    )
  } else if (connected) {
    const state = describe(status)
    end =
      state.tone === 'warn' && (viaComposio || entry.authMode === 'oauth') ? (
        <button type="button" className="apps-btn" onClick={() => void (viaComposio ? quick.viaComposio() : quick.signIn(onNeedsClient))}>
          Sign in again
        </button>
      ) : (
        <span className="apps-state" data-tone={state.tone} title={viaComposio ? `${state.title ?? state.text} · through Composio` : state.title}>
          {state.tone === 'ok' ? <Check size={14} strokeWidth={2.2} /> : state.tone === 'error' ? <TriangleAlert size={13} strokeWidth={2} /> : null}
          {state.text}
        </span>
      )
  } else {
    end = (
      <button type="button" className="apps-btn" onClick={connect} aria-expanded={oneClick ? undefined : expanded}>
        Connect
      </button>
    )
  }

  return (
    <div className="apps-item" data-open={expanded || undefined} data-connected={connected || undefined} style={{ ['--i' as string]: Math.min(order, 14) }}>
      <button type="button" className="apps-item__main" onClick={onToggle} aria-expanded={expanded} title={connected ? `${entry.displayName}: details and disconnect` : `${entry.displayName}: details`}>
        <PluginLogo logo={entry.logoAssetName} name={entry.displayName} size={36} look="bare" />
        <span className="apps-item__text">
          <span className="apps-item__name">{entry.displayName}</span>
          <span className="apps-item__desc" data-tone={quick.error ? 'error' : undefined}>
            {quick.error ?? entry.summary}
          </span>
        </span>
      </button>
      <span className="apps-item__end">{end}</span>
    </div>
  )
}

/**
 * The connect controls for one catalog entry — sign in, paste a token, or one
 * click — exactly as its catalog row shows them. Exported so the worker
 * editor can connect a broker in place without a second implementation.
 */
export function PluginConnect({
  entry,
  connected,
  status,
  hideNote = false,
  composioOn = false,
  viaComposio = false,
  onOpenPlugin,
  askClient = false,
  focus = false
}: {
  entry: McpCatalogEntry
  connected: boolean
  status: McpServerStatus | undefined
  /** The caller already says what the broker does. */
  hideNote?: boolean
  /** The Composio key is connected, so apps it covers sign in through it. */
  composioOn?: boolean
  /** This plugin's row reaches its app through Composio. */
  viaComposio?: boolean
  /** Opens another plugin's row (Composio's, for an app that needs it first). */
  onOpenPlugin?: (pluginId: string) => void
  /** A sign-in already asked for a hand-made OAuth app: start on that form. */
  askClient?: boolean
  /** Opened by the person to type into: the token field takes the focus. */
  focus?: boolean
}): JSX.Element {
  // The direct route stays one click away for apps that have one.
  const [direct, setDirect] = useState(false)
  const hasDirect = entry.authMode !== 'composio'
  const composioRoute = Boolean(entry.composio) && (viaComposio || (!connected && (entry.authMode === 'composio' || (composioOn && !direct))))

  let panel: JSX.Element
  if (entry.authMode === 'composio' && !composioOn && !viaComposio) panel = <NeedsComposio entry={entry} onOpenPlugin={onOpenPlugin} />
  else if (composioRoute) panel = <ComposioPanel entry={entry} connected={connected} status={status} />
  else if (entry.authMode === 'none') panel = <OpenPanel entry={entry} connected={connected} />
  else if (entry.authMode === 'oauth') panel = <OAuthPanel entry={entry} connected={connected} status={status} askClient={askClient} />
  else panel = <TokenPanel entry={entry} connected={connected} focus={focus} />

  return (
    <>
      {entry.tradingNote && !hideNote && <p className="plugin-row__hint plugin-row__trading">{entry.tradingNote}</p>}
      {panel}
      {connected && status?.state === 'error' && status.error && <ErrorNote text={status.error} />}
      {!connected && entry.composio && hasDirect && composioOn && (
        <button className="plugin-row__link" onClick={() => setDirect(!direct)}>
          {direct ? 'Sign in with Composio instead' : `Connect directly (${AUTH_LABEL[entry.authMode].toLowerCase()}) instead`}
        </button>
      )}
      {!connected && entry.composio && hasDirect && !composioOn && entry.id !== COMPOSIO_PLUGIN_ID && (
        <p className="plugin-row__note">
          Or connect Composio and sign in to {entry.displayName} with one click.
          {onOpenPlugin && (
            <button className="plugin-row__link" onClick={() => onOpenPlugin(COMPOSIO_PLUGIN_ID)}>
              Set up Composio
            </button>
          )}
        </p>
      )}
    </>
  )
}

/** An app reached only through Composio, before the Composio key is connected. */
function NeedsComposio({ entry, onOpenPlugin }: { entry: McpCatalogEntry; onOpenPlugin?: (pluginId: string) => void }): JSX.Element {
  return (
    <>
      <p className="plugin-row__hint">
        {entry.displayName} connects through Composio: paste one Composio key, then {entry.displayName} and the other apps here sign in with a click.
      </p>
      {onOpenPlugin && (
        <div className="plugin-row__actions">
          <button className="btn btn--primary" onClick={() => onOpenPlugin(COMPOSIO_PLUGIN_ID)}>
            Set up Composio
          </button>
        </div>
      )}
    </>
  )
}

/** Sign-in through Composio: its page opens in the browser, and Eaon waits for it. */
function ComposioPanel({
  entry,
  connected,
  status
}: {
  entry: McpCatalogEntry
  connected: boolean
  status: McpServerStatus | undefined
}): JSX.Element {
  const { busy, error, setError, run } = useAction()
  const [waiting, setWaiting] = useState(false)
  const working = connected && status?.state !== 'error' && status?.state !== 'needs-auth'

  const signIn = (): Promise<void> =>
    run(async () => {
      setWaiting(true)
      const result = await window.api.pluginAuth.connectComposio(entry.id)
      if (!result.ok && result.status !== 'CANCELLED') {
        setError(result.status === 'TIMED_OUT' ? 'The sign-in took too long. Try again when you’re ready.' : (result.error ?? 'The sign-in didn’t finish.'))
      }
    }).finally(() => setWaiting(false))

  return (
    <>
      <p className="plugin-row__hint">
        {working
          ? `Signed in through Composio. Disconnecting signs Eaon out of ${entry.displayName}.`
          : `Opens Composio’s sign-in for ${entry.displayName} in your browser. Nothing to copy or paste.`}
      </p>
      <div className="plugin-row__actions">
        {waiting ? (
          <>
            <button className="btn btn--primary" disabled>
              Finish signing in in your browser…
            </button>
            <button className="btn" onClick={() => void window.api.pluginAuth.cancelComposio(entry.id)}>
              Cancel
            </button>
          </>
        ) : (
          !working && (
            <button className="btn btn--primary" disabled={busy} onClick={() => void signIn()}>
              {connected ? 'Sign in again' : `Sign in to ${entry.displayName}`}
            </button>
          )
        )}
        {connected && !waiting && (
          <button className="btn" disabled={busy} onClick={() => void run(() => window.api.pluginAuth.disconnect(entry.id))}>
            Disconnect
          </button>
        )}
      </div>
      {error && <ErrorNote text={error} />}
    </>
  )
}

function ErrorNote({ text }: { text: string }): JSX.Element {
  return (
    <p className="plugin-row__note plugin-row__note--error">
      <TriangleAlert size={14} strokeWidth={1.9} />
      {text}
    </p>
  )
}

/** Runs an action with busy/error state; refreshes the server rows afterwards. */
function useAction(): {
  busy: boolean
  error: string | null
  setError: (e: string | null) => void
  run: (action: () => Promise<unknown>) => Promise<void>
} {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = async (action: () => Promise<unknown>): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (err) {
      setError(err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(err))
    } finally {
      // Busy ends even when the refresh itself fails; it used to stay on
      // "Connecting…" until the page was reloaded.
      try {
        await refreshServers()
      } catch {
        /* the rows keep what they had; the action's own error, if any, is shown */
      } finally {
        setBusy(false)
      }
    }
  }
  return { busy, error, setError, run }
}

function OpenPanel({ entry, connected }: { entry: McpCatalogEntry; connected: boolean }): JSX.Element {
  const { busy, error, run } = useAction()
  return (
    <>
      <p className="plugin-row__hint">No account needed — {entry.displayName} is public. Its tools become available in Chat and to Workers.</p>
      <div className="plugin-row__actions">
        {connected ? (
          <button className="btn" disabled={busy} onClick={() => void run(() => window.api.pluginAuth.disconnect(entry.id))}>
            Disconnect
          </button>
        ) : (
          <button className="btn btn--primary" disabled={busy} onClick={() => void run(() => window.api.pluginAuth.enable(entry.id))}>
            {busy ? 'Connecting…' : 'Connect'}
          </button>
        )}
      </div>
      {error && <ErrorNote text={error} />}
    </>
  )
}

function TokenPanel({ entry, connected, focus = false }: { entry: McpCatalogEntry; connected: boolean; focus?: boolean }): JSX.Element {
  const [token, setToken] = useState('')
  const { busy, error, run } = useAction()
  const submit = (value: string): Promise<void> =>
    run(async () => {
      await window.api.pluginAuth.connectToken(entry.id, value)
      setToken('')
    })

  return (
    <>
      <div className="plugin-row__form">
        {!connected && (
          <input aria-label={entry.tokenFieldPlaceholder || "Token"}
            className="input"
            type="password"
            value={token}
            spellCheck={false}
            placeholder={entry.tokenFieldPlaceholder}
            autoFocus={focus}
            onChange={(e) => setToken(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && token.trim() && void submit(token.trim())}
          />
        )}
        {connected ? (
          <button className="btn" disabled={busy} onClick={() => void submit('')}>
            Disconnect
          </button>
        ) : (
          <button className="btn" disabled={busy || !token.trim()} onClick={() => void submit(token.trim())}>
            {busy ? 'Connecting…' : 'Connect'}
          </button>
        )}
      </div>

      {entry.tokenHint && <p className="plugin-row__note">{entry.tokenHint}</p>}
      {error && <ErrorNote text={error} />}

      {entry.tokenCreationURL && !connected && (
        <button className="plugin-row__link" onClick={() => void window.api.app.openExternal(entry.tokenCreationURL!)}>
          Create a token
          <ExternalLink size={13} strokeWidth={1.9} />
        </button>
      )}
    </>
  )
}

function OAuthPanel({
  entry,
  connected,
  status,
  askClient: asked = false
}: {
  entry: McpCatalogEntry
  connected: boolean
  status: McpServerStatus | undefined
  askClient?: boolean
}): JSX.Element {
  const { busy, error, setError, run } = useAction()
  // Shown up front for vendors verified to have no self-registration, or
  // after a sign-in reports the server wants one.
  const [askClient, setAskClient] = useState(Boolean(entry.noDynamicRegistration) || asked)
  useEffect(() => {
    if (asked) setAskClient(true)
  }, [asked])
  const [clientId, setClientId] = useState('')
  const [clientSecret, setClientSecret] = useState('')
  const [waiting, setWaiting] = useState(false)

  useEffect(() => {
    if (!askClient) return
    void window.api.pluginAuth.clientId(entry.id).then((id) => id && setClientId((current) => current || id))
  }, [askClient, entry.id])

  const signedIn = connected && status?.state !== 'needs-auth'
  const needsSecret = entry.manualClientNeedsSecret === true
  const clientReady = !askClient || (clientId.trim() && (!needsSecret || clientSecret.trim()))

  const signIn = (): Promise<void> =>
    run(async () => {
      setWaiting(true)
      const result = await window.api.pluginAuth.signIn(
        { pluginId: entry.id },
        askClient ? { clientId: clientId.trim(), clientSecret: clientSecret.trim() || undefined } : undefined
      )
      if (result.needsClientId) setAskClient(true)
      if (!result.ok) setError(result.error ?? 'Sign-in failed')
      else setClientSecret('')
    }).finally(() => setWaiting(false))

  if (signedIn) {
    return (
      <>
        <p className="plugin-row__hint">
          Signed in through your browser. The token is kept encrypted on this computer and refreshed automatically.
        </p>
        <div className="plugin-row__actions">
          <button className="btn" disabled={busy} onClick={() => void run(() => window.api.pluginAuth.disconnect(entry.id))}>
            Disconnect
          </button>
        </div>
        {error && <ErrorNote text={error} />}
      </>
    )
  }

  return (
    <>
      {connected && status?.state === 'needs-auth' ? (
        <p className="plugin-row__hint">Your sign-in to {entry.displayName} has expired. Sign in again to keep using it.</p>
      ) : (
        <p className="plugin-row__hint">
          {askClient
            ? `${entry.displayName} doesn’t let apps register themselves, so you create one and paste its details here once.`
            : `Opens ${entry.displayName} in your browser to approve access. Nothing to copy or paste.`}
        </p>
      )}

      {askClient && (
        <>
          {entry.manualClientIdHint ? (
            <p className="plugin-row__hint">{entry.manualClientIdHint}</p>
          ) : (
            <p className="plugin-row__hint">
              Use the redirect URL <code>{MCP_OAUTH_REDIRECT_URI}</code>.
            </p>
          )}
          <div className={`plugin-row__fields ${needsSecret ? '' : 'plugin-row__fields--single'}`}>
            <input
              className="input"
              value={clientId}
              spellCheck={false}
              placeholder="Client ID"
              aria-label="Client ID"
              onChange={(e) => setClientId(e.target.value)}
            />
            {needsSecret && (
              <input
                className="input"
                type="password"
                value={clientSecret}
                spellCheck={false}
                placeholder="Client secret"
                aria-label="Client secret"
                onChange={(e) => setClientSecret(e.target.value)}
              />
            )}
          </div>
        </>
      )}

      <div className="plugin-row__actions">
        {waiting ? (
          <>
            <button className="btn btn--primary" disabled>
              Waiting for your browser…
            </button>
            <button className="btn" onClick={() => void window.api.pluginAuth.cancelSignIn({ pluginId: entry.id })}>
              Cancel
            </button>
          </>
        ) : (
          <button className="btn btn--primary" disabled={busy || !clientReady} onClick={() => void signIn()}>
            {connected ? 'Sign in again' : `Sign in to ${entry.displayName}`}
          </button>
        )}
        {connected && !waiting && (
          <button className="btn" onClick={() => void run(() => window.api.pluginAuth.disconnect(entry.id))}>
            Disconnect
          </button>
        )}
        {askClient && entry.manualClientIdSetupURL && (
          <button className="plugin-row__link" onClick={() => void window.api.app.openExternal(entry.manualClientIdSetupURL!)}>
            Create the app
            <ExternalLink size={13} strokeWidth={1.9} />
          </button>
        )}
      </div>
      {error && <ErrorNote text={error} />}
    </>
  )
}
