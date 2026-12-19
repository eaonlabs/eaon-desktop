import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  Activity,
  Archive,
  Chrome,
  Code2,
  Gamepad2,
  ArrowLeft,
  Binary,
  Cable,
  AppWindow,
  AtSign,
  BarChart3,
  Users,
  Cpu,
  KeyRound,
  Plug,
  Server,
  Settings as SettingsIcon,
  ShieldCheck,
  Lock,
  Smartphone,
  Keyboard,
  Sun,
  Wand2, Gauge, Bot, Search, MousePointerClick } from '../icons'
import { AudioLines, Brain, Cloud, Network } from '../icons'
import { useShallow } from 'zustand/react/shallow'
import { useApp, useIsWork } from '../../state/store'
import { THEMES } from '../../lib/themes'
import { isMac } from '../../lib/platform'
import { SearchField } from '../ui'
import { SignInPrompt } from '../account/ToknAccount'
import { ErrorBoundary } from '../ErrorBoundary'
import { SettingsPageError } from '../CrashScreen'
import { AdeGlyph, WorkersGlyph } from '../ModeSwitch'
import { GeneralPage } from './pages/General'
import { AppearancePage } from './pages/Appearance'
import { ConfigurationPage } from './pages/Configuration'
import { ShortcutsPage } from './pages/Shortcuts'
import { ProvidersPage } from './pages/Providers'
import { VoicePage } from './pages/Voice'
import { ArchivedPage } from './pages/Archived'
import { MemoryPage } from './pages/Memory'
import { BrowserSettingsPage } from './pages/Misc'
import { ComputerUsePage } from './pages/ComputerUse'
import { AppControlPage } from './pages/AppControl'
import { PluginsSettingsPage } from './pages/Plugins'
import { LocalServerPage } from './pages/LocalServer'
import { RemoteDevicesPage } from './pages/RemoteDevices'
import { SystemMonitorPage } from './pages/SystemMonitor'
import { McpServersPage } from './pages/McpServers'
import { ConnectAppsPage } from './pages/ConnectApps'
import { CodeIndexPage } from './pages/CodeIndex'
import { BrowserControlPage } from './pages/BrowserControl'
import { EaonCodePage } from './pages/EaonCode'
import { AdePage } from './pages/Ade'
import { EnvironmentsPage } from './pages/Environments'
import { DiscordPage } from './pages/Discord'
import { UsagePage } from './pages/Usage'
import { UsageLimitsPage } from './pages/UsageLimits'
import { AgentProvidersPage } from './pages/AgentProviders'
import { AgentSwarmPage } from './pages/AgentSwarm'
import { AccountsPage } from './pages/Accounts'
import { WORKER_TABS, WorkersPage } from './pages/Workers'
import { EnginesPage } from './pages/Engines'
import { SecurityPage } from './pages/Security'
import type { PolicyFeature } from '@shared/enterprise'
import { matchesSearch } from '@shared/searchWords'
import { SETTINGS_ROWS, type SettingsRowEntry } from '@shared/settingsIndex'
import { findSettings, markWords, settingKey } from '@shared/settingsSearch'
import { revealSetting } from './revealSetting'
import { WindowTitle } from '../WindowTitle'
import { FadingBody } from '../FadingBody'

/** The nav's groups, top to bottom. */
const GROUP_ORDER = ['Personal', 'Agents', 'Models and tools', 'Usage', 'Advanced', 'Archived']

interface NavEntry {
  id: string
  label: string
  icon: ReactNode
  group: string
  /** A tab of another page: listed only when a search finds it. */
  parent?: string
}

const size = 16
const stroke = 1.9

/**
 * What people search for that isn't a page's name, so "dark mode" finds
 * Appearance and "api key" finds Model providers instead of a blank list.
 * Each word searched for has to begin a word in a page's name or its words,
 * in any order (shared/searchWords.ts). Keep these to what the page really has: a word that leads
 * to a page without it is worse than no match.
 */
export const KEYWORDS: Record<string, string> = {
  general:
    'custom instructions system prompt personalize speech to text dictation voice hold to talk push to talk microphone update updates beta stable version tabs tab order top bar chat ide workers ade launch login startup open on launch sleep prevent awake suggested prompts full access permissions approval approvals approve without asking tour take the tour what’s new whats new documentation docs help resources release notes license star github report issue bug other ai apps',
  appearance: `theme themes dark light mode system color colour font size text zoom accent icon app icon motion reduce contrast glass blur transparency transparent frosted translucent sidebar see-through see through wallpaper picture background tint ${THEMES.map((t) => t.name).join(' ')}`.toLowerCase(),
  configuration: 'web search search engine internet',
  shortcuts: 'keyboard hotkey hotkeys keys key bindings',
  usage: 'tokens cost spend limits tokn activity streak',
  'usage-limits': 'quota limit remaining reset codex claude cursor copilot grok opencode devin credits balance rings header meter sidebar footer foot tokens dollars today week chart',
  accounts: 'claude code codex sign in login plan limit limits switch account usage meter alerts',
  memory: 'remember remembers memories facts preferences personalize forget saved across chats',
  providers:
    'api key keys openai chatgpt anthropic claude gemini google openrouter ollama lm studio llama.cpp mlx vllm local server model models free event code hackathon workshop eaon event eaon lite sign in custom provider base url endpoint logo fallback speech to text voice dictation whisper transcribe',
  voice: 'voice chat call talk speak out loud worker grok voice xai openai realtime api key link voices speed language',
  engines: 'claude code codex copilot gemini cli agent engine sandbox subscription',
  'agent-providers': 'cli coding agents claude codex cursor opencode droid grok antigravity gemini copilot install update version picker order hide priority permissions full access yolo bypass skip permissions accept edits approve for me ask for approval',
  'agent-swarm': 'swarm subagents sub-agents parallel agents account model at once concurrency chatgpt openai claude copilot gemini openrouter',
  'computer-use': 'screen mouse keyboard accessibility screen recording permissions emergency stop screenshot',
  'app-control': 'app control accessibility tree apps windows buttons menus automate operate desktop apps eaon-apps ui automation at-spi agent desktop',
  payments: 'card purchase buy money spending limit',
  'browser-control': 'chrome extension browser',
  plugins: 'skills mcp extensions',
  'eaon-code': 'coding agent cli terminal binary path',
  ade: 'terminal theme shell worktree worktrees coding scenes hold to talk dictation voice push to talk sessions',
  environments: 'cloud environment environments vm vms virtual machine exe.dev exe ssh server remote hetzner digitalocean aws run sessions elsewhere sandbox container',
  workers: 'background agents',
  'chat-apps': 'telegram slack whatsapp discord imessage messages bot',
  email: 'agentmail inbox mail domain',
  discord: 'rich presence status activity',
  browser: 'homepage search engine tabs',
  mcp: 'model context protocol tools servers timeout',
  'connect-apps': 'import openclaw hermes cline apps claude plan claude code tools mcp',
  'code-index': 'embedding semantic search index repository goal goal mode continuations time limit token limit maximum tool steps rounds step limit stopped continue',
  'local-server': 'port api server openai compatible gateway key',
  'remote-devices': 'phone mobile remote web rc github',
  system: 'cpu memory ram gpu performance monitor',
  security: 'audit log policy enterprise organization verify integrity records',
  archived: 'archive restore deleted chats history archive all delete all search find open read'
}

const NAV: NavEntry[] = [
  { id: 'general', label: 'General', icon: <SettingsIcon size={size} strokeWidth={stroke} />, group: 'Personal' },
  { id: 'appearance', label: 'Appearance', icon: <Sun size={size} strokeWidth={stroke} />, group: 'Personal' },
  { id: 'configuration', label: 'Configuration', icon: <ShieldCheck size={size} strokeWidth={stroke} />, group: 'Agents' },
  { id: 'shortcuts', label: 'Keyboard shortcuts', icon: <Keyboard size={size} strokeWidth={stroke} />, group: 'Personal' },
  { id: 'usage', label: 'Usage', icon: <BarChart3 size={size} strokeWidth={stroke} />, group: 'Usage' },
  { id: 'usage-limits', label: 'Plan rings', icon: <Gauge size={size} strokeWidth={stroke} />, group: 'Usage', parent: 'usage' },
  { id: 'accounts', label: 'Accounts', icon: <Users size={size} strokeWidth={stroke} />, group: 'Personal' },
  { id: 'memory', label: 'Memory', icon: <Brain size={size} strokeWidth={stroke} />, group: 'Personal' },

  { id: 'providers', label: 'Model providers', icon: <KeyRound size={size} strokeWidth={stroke} />, group: 'Models and tools' },
  { id: 'voice', label: 'Voice', icon: <AudioLines size={size} strokeWidth={stroke} />, group: 'Models and tools' },
  { id: 'agent-providers', label: 'Agent providers', icon: <Bot size={size} strokeWidth={stroke} />, group: 'Agents' },
  { id: 'agent-swarm', label: 'Agent swarm', icon: <Network size={size} strokeWidth={stroke} />, group: 'Agents' },
  { id: 'engines', label: 'Agent engines', icon: <Cpu size={size} strokeWidth={stroke} />, group: 'Agents' },
  { id: 'computer-use', label: 'Computer use', icon: <Wand2 size={size} strokeWidth={stroke} />, group: 'Agents' },
  { id: 'app-control', label: 'App control', icon: <MousePointerClick size={size} strokeWidth={stroke} />, group: 'Agents' },
  { id: 'browser-control', label: 'Browser control', icon: <Chrome size={size} strokeWidth={stroke} />, group: 'Agents' },
  { id: 'plugins', label: 'Plugins', icon: <AtSign size={size} strokeWidth={stroke} />, group: 'Models and tools' },
  { id: 'eaon-code', label: 'Eaon Code', icon: <Code2 size={size} strokeWidth={stroke} />, group: 'Agents' },
  { id: 'ade', label: 'ADE', icon: <AdeGlyph size={size} strokeWidth={stroke} />, group: 'Agents' },
  { id: 'environments', label: 'Environments', icon: <Cloud size={size} strokeWidth={stroke} />, group: 'Agents' },
  { id: 'workers', label: 'Workers', icon: <WorkersGlyph size={size} strokeWidth={stroke} />, group: 'Agents' },
  ...WORKER_TABS.map((tab) => ({ id: tab.id, label: tab.label, icon: <tab.icon size={size} strokeWidth={stroke} />, group: 'Agents', parent: 'workers' })),
  { id: 'discord', label: 'Discord', icon: <Gamepad2 size={size} strokeWidth={stroke} />, group: 'Models and tools' },
  { id: 'browser', label: 'Browser', icon: <AppWindow size={size} strokeWidth={stroke} />, group: 'Agents' },
  { id: 'mcp', label: 'MCP Servers', icon: <Plug size={size} strokeWidth={stroke} />, group: 'Models and tools' },
  { id: 'connect-apps', label: 'Connect apps', icon: <Cable size={size} strokeWidth={stroke} />, group: 'Models and tools' },
  { id: 'code-index', label: 'Code index', icon: <Binary size={size} strokeWidth={stroke} />, group: 'Models and tools' },

  { id: 'local-server', label: 'Local API Server', icon: <Server size={size} strokeWidth={stroke} />, group: 'Advanced' },
  { id: 'remote-devices', label: 'Remote devices', icon: <Smartphone size={size} strokeWidth={stroke} />, group: 'Advanced' },
  { id: 'system', label: 'Machine resources', icon: <Activity size={size} strokeWidth={stroke} />, group: 'Usage', parent: 'usage' },
  { id: 'security', label: 'Security', icon: <Lock size={size} strokeWidth={stroke} />, group: 'Advanced' },

  { id: 'archived', label: 'Archived chats', icon: <Archive size={size} strokeWidth={stroke} />, group: 'Archived' }
]

/** Only meaningful when a project folder is open, which is an Eaon Work
    concept — Browser drives `BrowserPanel` (Eaon Work only, see App.tsx) and
    Code index powers `codebase_search` over that folder. */
const WORK_ONLY_PAGES = new Set(['browser', 'code-index'])

/** Pages laid out in columns (a chart beside its legend, tables side by side): a wider column than the rest. */
const WIDE_PAGES = new Set(['usage'])

/** Pages for surfaces an organization's policy can turn off; hidden when it does. */
const POLICY_PAGES: Record<string, PolicyFeature> = {
  'remote-devices': 'remoteAccess',
  'local-server': 'localApiServer',
  'computer-use': 'computerUse',
  'app-control': 'computerUse',
  payments: 'payments',
  'chat-apps': 'channels',
  email: 'email',
  'browser-control': 'browserUse',
  discord: 'discordPresence'
}

/** The page a tab belongs to, for the tabs that are part of a page. */
const PARENT: Record<string, string> = Object.fromEntries(NAV.filter((entry) => entry.parent).map((entry) => [entry.id, entry.parent!]))

const PAGES: Record<string, (props: { blocked: ReadonlySet<string> }) => JSX.Element> = {
  general: GeneralPage,
  appearance: AppearancePage,
  configuration: ConfigurationPage,
  shortcuts: ShortcutsPage,
  usage: UsagePage,
  'usage-limits': UsageLimitsPage,
  accounts: AccountsPage,
  memory: MemoryPage,
  providers: ProvidersPage,
  voice: VoicePage,
  engines: EnginesPage,
  'agent-providers': AgentProvidersPage,
  'agent-swarm': AgentSwarmPage,
  'computer-use': ComputerUsePage,
  'app-control': AppControlPage,
  'browser-control': BrowserControlPage,
  'eaon-code': EaonCodePage,
  ade: AdePage,
  environments: EnvironmentsPage,
  discord: DiscordPage,
  workers: WorkersPage,
  plugins: PluginsSettingsPage,
  browser: BrowserSettingsPage,
  mcp: McpServersPage,
  'connect-apps': ConnectAppsPage,
  'code-index': CodeIndexPage,
  'local-server': LocalServerPage,
  'remote-devices': RemoteDevicesPage,
  system: SystemMonitorPage,
  security: SecurityPage,
  archived: ArchivedPage
}

export function SettingsShell(): JSX.Element {
  const { settingsPage, setSettingsPage, setView } = useApp(
    useShallow((s) => ({ settingsPage: s.settingsPage, setSettingsPage: s.setSettingsPage, setView: s.setView }))
  )
  const isWork = useIsWork()
  const [query, setQuery] = useState('')
  // A narrow window's icon rail opened into the whole panel, to search (settings.css).
  const [expanded, setExpanded] = useState(false)
  const nav = useRef<HTMLElement>(null)
  const collapse = (): void => {
    setExpanded(false)
    setQuery('')
  }
  useEffect(() => {
    if (!expanded) return
    nav.current?.querySelector<HTMLInputElement>('.settings__search input')?.focus()
    const onDown = (event: PointerEvent): void => {
      if (!nav.current?.contains(event.target as Node)) collapse()
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') collapse()
    }
    window.addEventListener('pointerdown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [expanded])

  // A page can be open from before Eaon Work was last disabled; send it
  // somewhere real rather than rendering a page with no matching nav item.
  useEffect(() => {
    if (!isWork && WORK_ONLY_PAGES.has(settingsPage)) setSettingsPage('general')
  }, [isWork, settingsPage, setSettingsPage])

  // Features the organization's policy turned off (enterprise:status).
  const [blocked, setBlocked] = useState<Set<string>>(() => new Set())
  useEffect(() => {
    void window.api.enterprise
      .status()
      .then(({ policy }) => {
        const features = policy.policy?.features ?? {}
        setBlocked(new Set(Object.entries(POLICY_PAGES).filter(([, feature]) => features[feature] === false).map(([page]) => page)))
      })
      .catch(() => undefined)
  }, [])
  useEffect(() => {
    if (blocked.has(settingsPage)) setSettingsPage('security')
  }, [blocked, settingsPage, setSettingsPage])

  const visibleNav = useMemo(
    () => NAV.filter((entry) => (isWork || !WORK_ONLY_PAGES.has(entry.id)) && !blocked.has(entry.id)),
    [isWork, blocked]
  )

  // A page's tabs are only listed when a search finds them; otherwise the page stands for them.
  const entries = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q ? visibleNav.filter((entry) => matchesSearch(q, `${entry.label} ${KEYWORDS[entry.id] ?? ''}`)) : visibleNav.filter((entry) => !entry.parent)
  }, [query, visibleNav])

  // Single settings a search finds, listed under the pages it found (shared/settingsSearch.ts).
  // A macOS-only setting isn't on the page elsewhere, so it isn't found there either.
  const hits = useMemo(() => {
    const label = new Map(visibleNav.map((entry) => [entry.id, entry.label]))
    return findSettings(query, isMac ? SETTINGS_ROWS : SETTINGS_ROWS.filter((row) => !row.macOnly), (page) => label.get(page))
  }, [query, visibleNav])

  // A setting picked from them: its page opens, and the setting is brought into view there (revealSetting.ts).
  const [reveal, setReveal] = useState<SettingsRowEntry | null>(null)
  const body = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!reveal || !body.current) return
    return revealSetting(body.current, reveal)
  }, [reveal])
  const openSetting = (row: SettingsRowEntry): void => {
    setSettingsPage(row.page)
    // A new object each time, so picking the same setting again lights it again.
    setReveal({ ...row })
    if (expanded) collapse()
  }

  // Search's keys: Enter opens the first result, the arrows walk the list and back up to the field.
  const onSearchKeys = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (!query.trim() || !['Enter', 'ArrowDown', 'ArrowUp'].includes(event.key)) return
    const field = nav.current?.querySelector<HTMLInputElement>('.settings__search input')
    const results = [...(nav.current?.querySelectorAll<HTMLButtonElement>('.settings__nav-body button') ?? [])]
    const at = results.indexOf(document.activeElement as HTMLButtonElement)
    if (event.key === 'Enter') {
      if (event.target !== field) return
      results[0]?.click()
    } else if (event.key === 'ArrowDown') {
      results[Math.min(at + 1, results.length - 1)]?.focus()
    } else if (at <= 0) {
      field?.focus()
    } else {
      results[at - 1]?.focus()
    }
    event.preventDefault()
  }

  // The open tab's own row when a search lists it, otherwise its page's.
  const current = entries.some((entry) => entry.id === settingsPage) ? settingsPage : (PARENT[settingsPage] ?? settingsPage)

  const groups = useMemo(() => {
    const map = new Map<string, NavEntry[]>()
    for (const entry of entries) {
      const list = map.get(entry.group) ?? []
      list.push(entry)
      map.set(entry.group, list)
    }
    return [...map.entries()].sort(([a], [b]) => GROUP_ORDER.indexOf(a) - GROUP_ORDER.indexOf(b))
  }, [entries])

  // A tab is drawn by its page, which stays in place (no replayed entrance) while its tabs change.
  const page = PARENT[settingsPage] ?? settingsPage
  const Page = PAGES[page] ?? GeneralPage
  const scroll = useRef<HTMLDivElement>(null)

  // Each settings page starts at the top rather than inheriting the last scroll.
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0
  }, [settingsPage])

  return (
    <div className="settings">
      <nav ref={nav} className="settings__nav" data-expanded={expanded || undefined}>
        <div className="settings__nav-panel" onKeyDown={onSearchKeys}>
        <div className="settings__nav-top">
          <WindowTitle />
        </div>
        <button className="settings__back" onClick={() => setView('chat')} aria-label="Back to app" title="Back to app">
          <ArrowLeft size={16} strokeWidth={1.9} />
          <span>Back to app</span>
        </button>
        {/* Signed out: Tokn's sign-in, first thing in Settings. Signed in, the account is under Usage. */}
        <SignInPrompt />
        <button className="settings__search-btn" onClick={() => setExpanded(true)} aria-label="Search settings" title="Search settings">
          <Search size={16} strokeWidth={1.9} />
        </button>
        <div className="settings__search">
          <SearchField value={query} onChange={setQuery} placeholder="Search settings..." variant="sm" />
        </div>
        <FadingBody className="settings__nav-body">
          {groups.length === 0 && hits.length === 0 && <div className="settings__no-match">No settings match “{query.trim()}”.</div>}
          {groups.map(([group, items]) => (
            <div key={group}>
              <div className="settings__group">{group}</div>
              {items.map((entry) => (
                <button
                  key={entry.id}
                  className="nav-item"
                  data-active={entry.id === current || undefined}
                  aria-current={entry.id === current ? 'page' : undefined}
                  aria-label={entry.parent ? `${entry.label}, in ${NAV.find((e) => e.id === entry.parent)?.label}` : entry.label}
                  title={entry.label}
                  onClick={() => {
                    setSettingsPage(entry.id)
                    if (expanded) collapse()
                  }}
                >
                  <span className="nav-item__icon">{entry.icon}</span>
                  <span className="nav-item__label">{entry.label}</span>
                  {entry.parent && <span className="nav-item__where">{NAV.find((e) => e.id === entry.parent)?.label}</span>}
                </button>
              ))}
            </div>
          ))}
          {hits.length > 0 && (
            <div className="settings__hits">
              <div className="settings__group">Settings</div>
              {hits.map((row) => (
                <SettingHit key={settingKey(row)} row={row} query={query} onOpen={() => openSetting(row)} />
              ))}
            </div>
          )}
        </FadingBody>
        </div>
      </nav>

      <div ref={body} className="settings__body">
        <div className="settings__titlebar" />
        {/* One page failing shows an error in its place; the navigation, and every other page, keep working. */}
        {page === 'providers' ? (
          <div key={page} className="settings__full settings__page">
            <PageBoundary page={page}>
              <Page blocked={blocked} />
            </PageBoundary>
          </div>
        ) : (
          <div ref={scroll} className="settings__scroll scroll">
            <div key={page} className={`settings__inner settings__page${WIDE_PAGES.has(page) ? ' settings__inner--wide' : ''}`}>
              <PageBoundary page={page}>
                <Page blocked={blocked} />
              </PageBoundary>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

/**
 * One setting a search found: its name, with the words searched for marked,
 * and under it the page and heading it is on. Its description is the tooltip.
 */
function SettingHit({ row, query, onOpen }: { row: SettingsRowEntry; query: string; onOpen: () => void }): JSX.Element {
  const entry = NAV.find((e) => e.id === row.page)
  const parent = entry?.parent ? NAV.find((e) => e.id === entry.parent)?.label : undefined
  const where = [parent, entry?.label].filter(Boolean).join(' › ')
  return (
    <button
      className="nav-item settings__hit"
      title={row.description ? `${row.title}: ${row.description}` : row.title}
      aria-label={`${row.title}, in ${where}${row.section ? `, ${row.section}` : ''}`}
      onClick={onOpen}
    >
      <span className="nav-item__icon">{entry?.icon}</span>
      <span className="settings__hit-text">
        <span className="settings__hit-title">
          {markWords(row.title, query).map((part, i) => (part.hit ? <mark key={i}>{part.text}</mark> : part.text))}
        </span>
        <span className="settings__hit-where">
          {where}
          {row.section && row.section !== entry?.label ? ` · ${row.section}` : ''}
        </span>
      </span>
    </button>
  )
}

/** Around one Settings page, so a page that can't be drawn shows an error in its own place. */
function PageBoundary({ page, children }: { page: string; children: ReactNode }): JSX.Element {
  return (
    <ErrorBoundary resetKey={page} area={`settings: ${page}`} fallback={(error, retry) => <SettingsPageError error={error} retry={retry} />}>
      {children}
    </ErrorBoundary>
  )
}
