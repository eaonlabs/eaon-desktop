import { MCP_CATALOG } from '@shared/mcpCatalog'

/**
 * A plugin call in plain words, with the app it reached: "Searched Gmail",
 * "Drafted an email", "Added an event", instead of "Used 1 plugin tool".
 *
 * Plugin calls arrive in several shapes, all handled here:
 * - `use_plugin_tool` / `plugin_tools`, when there are many plugin tools and
 *   their schemas are looked up first (main/agent/pluginTools.ts);
 * - a plugin's tool offered directly, `server__tool`, or `mcp__server__tool`
 *   from Claude's engine;
 * - an aggregator's own tools (Composio, Rube…), whose slugs name the app
 *   (`GMAIL_FETCH_EMAILS`) and whose one "execute" call can run several.
 *
 * Words come from the tool's name: its app (a known prefix, else the plugin's
 * name), a verb and a noun. A name that says too little reads "Used Gmail".
 * Kept free of React so the test harness can run it.
 */

export interface PluginApp {
  name: string
  /** An asset name PluginLogo knows (app-logos or plugins), when the app has a mark. */
  logo?: string
}

export interface PluginPhrase {
  /** "Searched Gmail", "Sent" (a noun follows). */
  past: string
  /** "Searching Gmail", "Sending". */
  live: string
  /** What it acted on, counted: "an email", "2 emails". */
  noun?: string
  /** Words after the noun: "Marked an email *read*". */
  after?: string
}

export interface PluginStep {
  app: PluginApp | null
  phrase: PluginPhrase
  /** Only finding the tool (its list, its schema, a connection check): dropped from a line that also did something. */
  lookup: boolean
  /** The tool's own name, for its card: "GMAIL_FETCH_EMAILS". */
  tool: string
  /** Its main argument, when it has one worth showing: a search's query, a draft's subject. */
  detail: string
}

type AppInfo = PluginApp & { short?: string; kind?: 'mail' | 'chat' | 'calendar' }

/** Apps by a key of lower-case letters and digits; logos beyond these come from the plugin catalog. */
const APPS: Record<string, AppInfo> = {
  gmail: { name: 'Gmail', logo: 'gmail.svg', kind: 'mail' },
  googlemail: { name: 'Gmail', logo: 'gmail.svg', kind: 'mail' },
  outlook: { name: 'Outlook', kind: 'mail' },
  microsoftoutlook: { name: 'Outlook', kind: 'mail' },
  googlecalendar: { name: 'Google Calendar', logo: 'googlecalendar.png', short: 'Calendar', kind: 'calendar' },
  gcal: { name: 'Google Calendar', logo: 'googlecalendar.png', short: 'Calendar', kind: 'calendar' },
  applecalendar: { name: 'Calendar', logo: 'applecalendar.png', kind: 'calendar' },
  calendly: { name: 'Calendly', kind: 'calendar' },
  googledrive: { name: 'Google Drive', short: 'Drive' },
  googledocs: { name: 'Google Docs', short: 'Docs' },
  googlesheets: { name: 'Google Sheets', short: 'Sheets' },
  googlemaps: { name: 'Google Maps', logo: 'googlemaps.png', short: 'Maps' },
  slack: { name: 'Slack', kind: 'chat' },
  slackbot: { name: 'Slack', kind: 'chat' },
  discord: { name: 'Discord', kind: 'chat' },
  discordbot: { name: 'Discord', kind: 'chat' },
  microsoftteams: { name: 'Teams', kind: 'chat' },
  telegram: { name: 'Telegram', kind: 'chat' },
  whatsapp: { name: 'WhatsApp', kind: 'chat' },
  notion: { name: 'Notion' },
  github: { name: 'GitHub' },
  gitlab: { name: 'GitLab' },
  linear: { name: 'Linear' },
  jira: { name: 'Jira', logo: 'atlassian.svg' },
  confluence: { name: 'Confluence', logo: 'atlassian.svg' },
  asana: { name: 'Asana' },
  trello: { name: 'Trello' },
  todoist: { name: 'Todoist' },
  clickup: { name: 'ClickUp' },
  airtable: { name: 'Airtable' },
  hubspot: { name: 'HubSpot' },
  stripe: { name: 'Stripe' },
  dropbox: { name: 'Dropbox' },
  figma: { name: 'Figma' },
  zoom: { name: 'Zoom' },
  youtube: { name: 'YouTube' },
  spotify: { name: 'Spotify' },
  twitter: { name: 'X' },
  reddit: { name: 'Reddit' },
  supabase: { name: 'Supabase' },
  vercel: { name: 'Vercel' },
  sentry: { name: 'Sentry' }
}

/** Servers that front many apps: the tool's own slug names the app, not the server. */
const AGGREGATORS = new Set(['composio', 'rube', 'zapier', 'pipedream', 'klavis', 'arcade', 'smithery', 'n8n', 'toolrouter', 'mcp'])

const key = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]/g, '')

/** A server's name without what hosts add to it: Claude's "claude_ai_Gmail", "gmail-mcp". */
const serverKey = (server: string): string => key(server.replace(/^claude[_ ]?ai[_ ]/i, '').replace(/[-_ ]?(mcp|server)$/i, ''))

function appFor(name: string): AppInfo {
  const k = key(name)
  const known = APPS[k]
  const listed = MCP_CATALOG.find((e) => key(e.id) === k || key(e.displayName) === k)
  if (known) return { ...known, logo: known.logo ?? listed?.logoAssetName }
  if (listed) return { name: listed.displayName, logo: listed.logoAssetName }
  // An unknown app by its own word, capitalised: "twilio" → "Twilio".
  const words = name.replace(/[_-]+/g, ' ').trim()
  return { name: words.charAt(0).toUpperCase() + words.slice(1) }
}

/** "GMAIL_FETCH_EMAILS", "searchThreads", "create-event" as lower-case words. */
const words = (name: string): string[] =>
  name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((w) => w.toLowerCase())

/** The app a slug starts with ("GOOGLECALENDAR_…", "google_calendar_…"), and the words after it. */
function leadingApp(tokens: string[]): { app: AppInfo; rest: string[] } | null {
  for (let n = Math.min(3, tokens.length - 1); n >= 1; n--) {
    const k = tokens.slice(0, n).join('')
    if (APPS[k]) return { app: appFor(k), rest: tokens.slice(n) }
  }
  return null
}

// ---------------------------------------------------------------- words

const NOUNS: Record<string, string> = {
  email: 'email', emails: 'email', mail: 'email', mails: 'email', inbox: 'email',
  message: 'message', messages: 'message', msg: 'message', thread: 'thread', threads: 'thread',
  conversation: 'conversation', conversations: 'conversation', draft: 'draft', drafts: 'draft',
  event: 'event', events: 'event', meeting: 'meeting', meetings: 'meeting', calendar: 'calendar', calendars: 'calendar',
  page: 'page', pages: 'page', block: 'page', blocks: 'page', database: 'database', databases: 'database',
  doc: 'doc', docs: 'doc', document: 'doc', documents: 'doc', file: 'file', files: 'file', folder: 'folder', folders: 'folder',
  sheet: 'spreadsheet', sheets: 'spreadsheet', spreadsheet: 'spreadsheet', spreadsheets: 'spreadsheet', row: 'row', rows: 'row',
  issue: 'issue', issues: 'issue', pr: 'pull request', prs: 'pull request', pull: 'pull request', pulls: 'pull request',
  repo: 'repo', repos: 'repo', repository: 'repo', repositories: 'repo', branch: 'branch', branches: 'branch',
  commit: 'commit', commits: 'commit', comment: 'comment', comments: 'comment',
  channel: 'channel', channels: 'channel', task: 'task', tasks: 'task', todo: 'task', todos: 'task',
  reminder: 'reminder', reminders: 'reminder', note: 'note', notes: 'note', contact: 'contact', contacts: 'contact',
  label: 'label', labels: 'label', project: 'project', projects: 'project', card: 'card', cards: 'card',
  ticket: 'ticket', tickets: 'ticket', deal: 'deal', deals: 'deal', invoice: 'invoice', invoices: 'invoice',
  customer: 'customer', customers: 'customer', payment: 'payment', payments: 'payment',
  post: 'post', posts: 'post', tweet: 'post', tweets: 'post', video: 'video', videos: 'video',
  playlist: 'playlist', playlists: 'playlist', track: 'song', tracks: 'song', song: 'song', songs: 'song',
  record: 'record', records: 'record', item: 'item', items: 'item', board: 'board', boards: 'board',
  profile: 'profile', me: 'profile', account: 'profile', attachment: 'attachment', attachments: 'attachment'
}
const PLURAL_TOKEN = (token: string, noun: string): boolean => token !== noun && token.endsWith('s') && !['inbox'].includes(token)

/** Nouns a "get" reads (rather than checks). */
const READABLE = new Set(['email', 'message', 'thread', 'conversation', 'draft', 'page', 'doc', 'file', 'issue', 'pull request', 'comment', 'note', 'post', 'attachment'])
/** Nouns a "create" adds (rather than creates). */
const ADDED = new Set(['event', 'meeting', 'task', 'reminder', 'comment', 'label', 'row', 'item', 'record', 'contact', 'note', 'card'])

const article = (noun: string): string => (/^[aeiou]/.test(noun) ? 'an' : 'a')
const plural = (noun: string): string =>
  noun === 'reply' ? 'replies' : /(s|sh|ch|x)$/.test(noun) ? `${noun}es` : noun.endsWith('y') && !/[aeiou]y$/.test(noun) ? `${noun.slice(0, -1)}ies` : `${noun}s`

/** The past and live forms of the verbs a phrase starts with. */
const LIVE: Record<string, string> = {
  Searched: 'Searching', Checked: 'Checking', Read: 'Reading', Sent: 'Sending', 'Replied to': 'Replying to',
  Forwarded: 'Forwarding', Drafted: 'Drafting', Added: 'Adding', Created: 'Creating', Uploaded: 'Uploading',
  Updated: 'Updating', Moved: 'Moving', Archived: 'Archiving', Trashed: 'Trashing', Deleted: 'Deleting',
  Cancelled: 'Cancelling', Marked: 'Marking', Starred: 'Starring', Labeled: 'Labeling', Shared: 'Sharing',
  Merged: 'Merging', Closed: 'Closing', Completed: 'Completing', Assigned: 'Assigning', Used: 'Using', 'Looked up': 'Looking up', Ran: 'Running'
}

/** Words after which a name says where, not what: SEND_MESSAGE_*TO*_CHANNEL. */
const PREPOSITIONS = new Set(['to', 'from', 'in', 'into', 'by', 'for', 'on', 'of', 'with', 'within', 'at'])

function phrase(past: string, rest = '', noun?: string, after?: string): PluginPhrase {
  const live = LIVE[past] ?? past
  return { past: rest ? `${past} ${rest}` : past, live: rest ? `${live} ${rest}` : live, noun, after }
}

/** The phrase for an app's call, from the words of its tool's name. */
function describe(app: AppInfo | null, tokens: string[]): PluginPhrase {
  const name = app?.name ?? ''
  const short = app?.short ?? name
  const has = (...w: string[]): boolean => w.some((x) => tokens.includes(x))
  // What it acted on is the last noun before a preposition: SEND_MESSAGE_TO_CHANNEL
  // sends a message, LIST_REPOSITORY_ISSUES lists issues.
  const prep = tokens.findIndex((t, i) => i > 0 && PREPOSITIONS.has(t))
  const head = prep > 0 ? tokens.slice(0, prep) : tokens
  let nounAt = -1
  for (let i = head.length - 1; i >= 0 && nounAt < 0; i--) if (NOUNS[head[i]] !== undefined) nounAt = i
  if (nounAt < 0) nounAt = tokens.findIndex((t) => NOUNS[t] !== undefined)
  let noun = nounAt >= 0 ? NOUNS[tokens[nounAt]] : undefined
  const many = (nounAt >= 0 && PLURAL_TOKEN(tokens[nounAt], noun!)) || has('history', 'all', 'recent')
  const mail = app?.kind === 'mail'
  const chat = app?.kind === 'chat'
  const calendar = app?.kind === 'calendar'
  // A mail app's messages, threads and drafts are emails; a chat app's threads are messages.
  if (mail && noun && ['message', 'thread', 'conversation', 'draft'].includes(noun)) noun = 'email'
  if (chat && noun && ['thread', 'conversation'].includes(noun)) noun = 'message'
  if (calendar && noun === 'meeting') noun = 'event'
  const main = mail ? 'email' : chat ? 'message' : calendar ? 'event' : undefined
  const searchApp = (): PluginPhrase =>
    calendar ? phrase('Checked', 'your calendar') : name ? phrase('Searched', short) : noun ? phrase('Searched', plural(noun)) : phrase('Searched')

  // Combinations a single verb would misread.
  if (has('draft', 'drafts') && has('send')) return phrase('Sent', '', main ?? 'message')
  if (has('draft', 'drafts') && has('list', 'fetch', 'get', 'search')) return phrase('Checked', 'your drafts')
  if (has('draft', 'compose') || (has('drafts', 'draft') && has('create', 'new', 'make', 'add', 'update'))) return phrase('Drafted', '', noun && noun !== 'draft' ? noun : main ?? 'message')
  if (has('mark') && has('read', 'unread', 'spam', 'important')) {
    const state = tokens.find((t) => ['read', 'unread', 'spam', 'important'].includes(t))!
    return phrase('Marked', '', noun ?? main ?? 'item', state === 'spam' || state === 'important' ? `as ${state}` : state)
  }
  if (has('trash')) return mail ? phrase('Trashed', '', 'email') : phrase('Deleted', '', noun ?? 'item')
  if (has('archive')) return phrase('Archived', '', noun ?? main ?? 'item')
  if (has('star', 'starred') && !has('list', 'get')) return phrase('Starred', '', noun ?? main ?? 'item')
  if ((has('free', 'freebusy', 'availability', 'busy') && calendar) || (has('free') && has('slot', 'slots'))) return phrase('Checked', 'your availability')
  if (has('quick') && has('add')) return phrase('Added', '', calendar ? 'event' : noun ?? 'item')
  if (has('label', 'labels') && (has('add', 'apply', 'modify', 'set', 'remove') || tokens[0] === 'label') && (mail || has('email', 'message', 'thread'))) return phrase('Labeled', '', 'email')
  if (has('reply', 'respond', 'replies')) return mail ? phrase('Replied to', '', 'email') : phrase('Sent', '', 'reply')
  if (has('forward')) return phrase('Forwarded', '', noun ?? main ?? 'message')

  const verb = tokens.find((t) => VERBS[t] !== undefined)
  switch (verb ? VERBS[verb] : undefined) {
    case 'search':
      return verb === 'list' && noun && noun !== main && noun !== 'email' && noun !== 'event' ? phrase('Checked', `your ${plural(noun)}`) : searchApp()
    case 'get':
      if (!noun || many) return noun && noun !== main && !(mail && noun === 'email') && !(calendar && noun === 'event') ? phrase('Checked', `your ${plural(noun)}`) : searchApp()
      if (noun === 'profile') return phrase('Checked', 'your account')
      return READABLE.has(noun) ? phrase('Read', '', noun) : phrase('Checked', '', noun)
    case 'send':
      return phrase('Sent', '', noun && noun !== 'draft' ? noun : main ?? 'message')
    case 'create':
      if (chat && (!noun || noun === 'message')) return phrase('Sent', '', 'message')
      if (calendar && !noun) return phrase('Added', '', 'event')
      if (!noun) return short ? phrase('Added', `to ${short}`) : phrase('Created', '', 'item')
      return phrase(ADDED.has(noun) ? 'Added' : 'Created', '', noun)
    case 'upload':
      return phrase('Uploaded', '', noun ?? 'file')
    case 'update':
      return noun ? phrase('Updated', '', noun) : short ? phrase('Updated', short) : phrase('Updated', '', 'item')
    case 'move':
      return phrase('Moved', '', noun ?? main ?? 'item')
    case 'delete':
      if (calendar && has('cancel')) return phrase('Cancelled', '', 'event')
      return phrase('Deleted', '', noun ?? main ?? 'item')
    case 'share':
      return phrase('Shared', '', noun ?? 'item')
    case 'merge':
      return phrase('Merged', '', 'pull request')
    case 'close':
      return verb === 'complete' ? phrase('Completed', '', noun ?? 'task') : phrase('Closed', '', noun ?? 'item')
    case 'assign':
      return phrase('Assigned', '', noun ?? 'item')
    case 'comment':
      return phrase('Added', '', 'comment')
    case 'invite':
      return phrase('Sent', '', 'invite')
    default:
      return phrase('Used', short || 'a plugin')
  }
}

type Verb = 'search' | 'get' | 'send' | 'create' | 'upload' | 'update' | 'move' | 'delete' | 'share' | 'merge' | 'close' | 'assign' | 'comment' | 'invite'
const VERBS: Record<string, Verb> = {
  search: 'search', find: 'search', query: 'search', list: 'search', lookup: 'search', filter: 'search', browse: 'search', scan: 'search',
  fetch: 'get', get: 'get', read: 'get', retrieve: 'get', view: 'get', show: 'get', open: 'get', download: 'get', describe: 'get', check: 'get', load: 'get',
  send: 'send', post: 'send', publish: 'send', notify: 'send',
  create: 'create', add: 'create', insert: 'create', new: 'create', make: 'create', schedule: 'create', book: 'create', start: 'create',
  upload: 'upload', attach: 'upload',
  update: 'update', edit: 'update', patch: 'update', modify: 'update', set: 'update', change: 'update', rename: 'update', append: 'update', write: 'update', replace: 'update', upsert: 'update',
  move: 'move', copy: 'move',
  delete: 'delete', remove: 'delete', cancel: 'delete', clear: 'delete', destroy: 'delete',
  share: 'share', merge: 'merge', close: 'close', resolve: 'close', complete: 'close', assign: 'assign', comment: 'comment', invite: 'invite'
}

// ---------------------------------------------------------------- calls

/** Tool names an aggregator uses to find tools, check sign-ins and run several at once. */
const isLookupTool = (tokens: string[]): boolean =>
  (tokens.includes('tools') || tokens.includes('tool') || tokens.includes('schema') || tokens.includes('schemas')) &&
  !tokens.includes('execute') && !tokens.includes('multi') && !tokens.includes('run')
const isConnectionTool = (tokens: string[]): boolean => tokens.some((t) => t === 'connection' || t === 'connections' || t === 'connect' || t === 'auth')
const isExecuteTool = (tokens: string[]): boolean => tokens.includes('execute') || (tokens.includes('multi') && tokens.includes('tool'))

const str = (value: unknown): string => (typeof value === 'string' ? value : '')

/** Arguments that arrive as a JSON string as often as an object. */
function argsOf(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>
    } catch {
      // Not JSON: no arguments worth reading.
    }
  }
  return {}
}

/** The argument a call's card shows beside what it did. */
const DETAIL_KEYS = ['query', 'q', 'search', 'search_query', 'subject', 'summary', 'title', 'name', 'text', 'recipient_email', 'to', 'channel']
function detailOf(args: Record<string, unknown>): string {
  for (const k of DETAIL_KEYS) {
    const v = args[k]
    const s = typeof v === 'string' ? v : Array.isArray(v) && v.every((x) => typeof x === 'string') ? v.join(', ') : ''
    if (s.trim()) return s.trim().replace(/\s+/g, ' ').slice(0, 80)
  }
  return ''
}

/** A tool of a server: its app, its phrase and whether it was only a lookup. */
function stepFor(server: string, tool: string, args: Record<string, unknown>): PluginStep[] {
  const tokens = words(tool)
  const sKey = serverKey(server)
  const aggregator = !sKey || AGGREGATORS.has(sKey)
  const lead = leadingApp(tokens)
  // An aggregator's (or no server's) slug names its app; a lone app server is that app.
  let app: AppInfo | null = lead?.app ?? (aggregator ? null : appFor(server.replace(/^claude[_ ]?ai[_ ]/i, '').replace(/[-_ ]?(mcp|server)$/i, '')))
  let rest = lead ? lead.rest : tokens
  if (!lead && aggregator && tokens.length > 1 && VERBS[tokens[0]] === undefined) {
    // GMAIL_… is caught above; an app this file doesn't know still leads its slug ("TWILIO_SEND_SMS").
    app = appFor(tokens[0])
    rest = tokens.slice(1)
  }
  // An aggregator's own tools: run several, find tools, check a sign-in.
  if (aggregator || ['composio', 'rube'].includes(tokens[0])) {
    if (isExecuteTool(tokens)) {
      const list = Array.isArray(args.tools) ? args.tools : Array.isArray(args.actions) ? args.actions : []
      const steps = list.flatMap((entry) => {
        const e = (entry ?? {}) as Record<string, unknown>
        const slug = str(e.tool_slug) || str(e.slug) || str(e.tool) || str(e.name) || str(e.action)
        return slug ? stepFor('', slug, argsOf(e.arguments ?? e.args ?? e.input)) : []
      })
      if (steps.length > 0) return steps
    }
    if (isLookupTool(tokens) || isConnectionTool(tokens)) {
      const slugs = [args.tool_slugs, args.toolkits, args.toolkit, args.apps, args.app_name, args.app].flatMap((v) => (Array.isArray(v) ? v : [v])).map(str).filter(Boolean)
      const target = slugs.length > 0 ? leadingApp(words(slugs[0]))?.app ?? appFor(words(slugs[0])[0] ?? slugs[0]) : null
      const connection = isConnectionTool(tokens)
      return [
        {
          app: target,
          phrase: connection ? phrase('Checked', target ? `${target.short ?? target.name} access` : 'your connections') : phrase('Looked up', target ? `${target.short ?? target.name} tools` : 'tools'),
          lookup: true,
          tool,
          detail: ''
        }
      ]
    }
  }
  return [{ app, phrase: describe(app, rest), lookup: false, tool, detail: detailOf(args) }]
}

/** "Server/tool", "server__tool" or a bare tool name, as its server and tool. */
function splitName(name: string): { server: string; tool: string } {
  const slash = name.indexOf('/')
  if (slash > 0) return { server: name.slice(0, slash), tool: name.slice(slash + 1) }
  const under = name.indexOf('__')
  if (under > 0) return { server: name.slice(0, under), tool: name.slice(under + 2) }
  return { server: '', tool: name }
}

/**
 * The steps a call made, when it is a plugin call; null for every other
 * call. Most calls are one step; an aggregator's "execute" can be several.
 */
export function pluginSteps(name: string, input: Record<string, unknown>): PluginStep[] | null {
  if (name === 'use_plugin_tool') {
    const { server, tool } = splitName(str(input.name))
    return tool ? stepFor(server, tool, argsOf(input.arguments)) : null
  }
  if (name === 'plugin_tools') {
    const wanted = str(input.name)
    const { server, tool } = splitName(wanted)
    const looked = wanted ? stepFor(server, tool, {})[0]?.app ?? null : str(input.plugin) ? appFor(str(input.plugin)) : null
    const label = looked ? `${looked.name} tools` : 'your plugins'
    return [{ app: looked, phrase: phrase('Looked up', label), lookup: true, tool: tool || 'plugin_tools', detail: '' }]
  }
  // Claude's engine names an MCP tool mcp__server__tool; Eaon's own server is the agent's built-in tools.
  if (name.startsWith('mcp__')) {
    const [, server = '', ...tool] = name.split('__')
    if (server === 'eaon' || tool.length === 0) return null
    return stepFor(server, tool.join('__'), input)
  }
  if (/^[a-z0-9_-]+__./i.test(name)) {
    const { server, tool } = splitName(name)
    return stepFor(server, tool, input)
  }
  return null
}

/** A plugin step's words for n of it: "Searched Gmail 2 times", "Sent 2 emails". */
export function renderPhrase(p: PluginPhrase, n: number): string {
  if (!p.noun) return n === 1 ? p.past : `${p.past} ${n} times`
  const counted = n === 1 ? `${article(p.noun)} ${p.noun}` : `${n} ${plural(p.noun)}`
  return [p.past, counted, p.after].filter(Boolean).join(' ')
}

/** A plugin step's words while it runs: "Searching Gmail", "Drafting an email". */
export function livePhrase(p: PluginPhrase): string {
  return p.noun ? [p.live, `${article(p.noun)} ${p.noun}`, p.after].filter(Boolean).join(' ') : p.live
}

export interface PluginLineCall {
  status: 'preparing' | 'running' | 'done' | 'error' | 'denied'
  plugin: PluginStep[]
}

/**
 * A run of plugin calls as one line: what it did, two things at most ("Searched
 * Gmail and drafted an email"), lookups left off when it did anything else,
 * and the apps it used for the line's logos.
 */
export function pluginLine(calls: PluginLineCall[]): { text: string; apps: PluginApp[] } {
  const succeeded = calls.filter((c) => c.status !== 'error' && c.status !== 'denied')
  const steps = (succeeded.length > 0 ? succeeded : calls).flatMap((c) => c.plugin)
  const acted = steps.filter((s) => !s.lookup)
  const shown = acted.length > 0 ? acted : steps
  const apps: PluginApp[] = []
  for (const s of shown) if (s.app && !apps.some((a) => a.name === s.app!.name)) apps.push({ name: s.app.name, logo: s.app.logo })
  if (succeeded.length === 0) {
    const first = shown[0]
    return { text: first?.app ? `Tried to use ${first.app.name}` : 'Tried to use a plugin', apps }
  }
  const groups: { phrase: PluginPhrase; n: number }[] = []
  for (const s of shown) {
    const same = groups.find((g) => g.phrase.past === s.phrase.past && g.phrase.noun === s.phrase.noun && g.phrase.after === s.phrase.after)
    if (same) same.n++
    else groups.push({ phrase: s.phrase, n: 1 })
  }
  const clauses = groups.slice(0, 2).map((g) => renderPhrase(g.phrase, g.n))
  const others = groups.slice(2).reduce((sum, g) => sum + g.n, 0)
  if (others > 0) clauses.push(`${others} other ${others === 1 ? 'step' : 'steps'}`)
  const lower = clauses.map((c, i) => (i === 0 ? c : c.charAt(0).toLowerCase() + c.slice(1)))
  const text = lower.length > 2 ? `${lower.slice(0, -1).join(', ')} and ${lower[lower.length - 1]}` : lower.join(' and ')
  return { text, apps }
}
