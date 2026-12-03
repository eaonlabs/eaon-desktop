import { randomBytes, randomUUID } from 'node:crypto'
import { EAON_CONNECT_URL, type ComposioConnection } from '@shared/composio'

/**
 * Composio, two ways (see shared/composio.ts for what it is for):
 *
 * - Hosted, the default: Eaon Connect (connect.eaon.dev, cloud/connect) holds
 *   Eaon's Composio key; this install sends only its own device key, and the
 *   server keeps everything to this install's own Composio user. Nothing to
 *   set up: apps sign in with a click.
 * - Direct: the user's own Composio project key (the `composio` plugin), sent
 *   as `x-api-key` to Composio itself, for one Composio user per install
 *   (`eaon-<uuid>`, kept so reconnecting finds the same sign-ins).
 *
 * Either way a catalog plugin with a Composio toolkit is connected the same:
 * the user signs in through Composio in their browser, then Eaon opens a
 * session for that toolkit alone (its important tools offered directly, their
 * read-only hints reaching Eaon's approvals; Composio's search for the rest)
 * and the session's MCP URL becomes the plugin's server row.
 *
 * `fetch` and storage are injected, so tests run against fakes.
 */

export const COMPOSIO_API = 'https://backend.composio.dev/api/v3.1'
const TIMEOUT_MS = 20_000
const POLL_MS = 2_000
/** How long a sign-in in the browser may take before Eaon stops waiting. */
const LINK_TIMEOUT_MS = 10 * 60_000
/** Tools offered directly per app; the rest stay behind Composio's search. Eaon defers schemas past a dozen anyway. */
const MAX_PRELOAD = 60

export class ComposioError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    /** The app has no auth config at Composio, so there is nothing to sign in with. */
    readonly noAuthConfig = false
  ) {
    super(message)
  }
}

export type ComposioMode = 'hosted' | 'direct'

/** One app's session: the MCP URL behind its plugin row. */
export interface ComposioAppSession {
  toolkit: string
  sessionId: string
  mcpUrl: string
  /** Which backend made it (sessions from before hosting are direct). */
  mode?: ComposioMode
}

/** What Eaon keeps about Composio outside the vault (composio.json). Nothing secret. */
export interface ComposioSaved {
  /** Direct mode's Composio user. */
  userId?: string
  /** Direct mode's "any app" session, behind the `composio` plugin. */
  sessionId?: string
  mcpUrl?: string
  /** Hosted mode's session for sign-in links (no plugin row of its own). */
  hostedSessionId?: string
  /** Per-app sessions, by catalog plugin id. */
  apps?: Record<string, ComposioAppSession>
}

export interface ComposioDeps {
  fetch?: typeof fetch
  /** The user's own Composio project key from the vault, or undefined. */
  key: () => string | undefined
  setKey: (key: string) => void
  /** This install's Eaon Connect device key (made on first use), or undefined where hosting is off. */
  device?: () => string | undefined
  /** Eaon Connect's address (tests point it at a fake). */
  connectUrl?: string
  load: () => ComposioSaved
  save: (saved: ComposioSaved) => void
}

const hostOf = (value: string): string | null => {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' ? url.hostname : null
  } catch {
    return null
  }
}

/** A session's MCP URL is only trusted on Composio's own HTTPS hosts: the API key is sent with it. */
export function isComposioUrl(value: string): boolean {
  const host = hostOf(value)
  return host !== null && (host === 'composio.dev' || host.endsWith('.composio.dev'))
}

/** Eaon Connect's own address: the only place the device key is sent. */
export function isConnectUrl(value: string, base = EAON_CONNECT_URL): boolean {
  const host = hostOf(value)
  return host !== null && host === hostOf(base)
}

/**
 * What a server row reached through Composio sends: the user's own key, only
 * to Composio's hosts; the device key, only to Eaon Connect. Anything else
 * gets nothing.
 */
export function composioHeaders(url: string, key: string | undefined, device?: string, base = EAON_CONNECT_URL): Record<string, string> {
  if (key && isComposioUrl(url)) return { 'x-api-key': key }
  if (device && isConnectUrl(url, base)) return { authorization: `Bearer ${device}` }
  return {}
}

/** Where the install's Eaon Connect device key is kept in the vault. */
export const COMPOSIO_DEVICE_SECRET = 'composio:device'

/** A new device key: random, and only ever sent to Eaon Connect. */
export const newDeviceKey = (): string => `eaonc1_${randomBytes(32).toString('base64url')}`

/** Composio's error bodies come as `{ error: { message } }` or `{ message }`; Eaon Connect's as `{ error }`. */
function errorMessage(body: unknown): string | undefined {
  if (!body || typeof body !== 'object') return undefined
  const b = body as { message?: unknown; error?: unknown }
  if (typeof b.message === 'string') return b.message
  if (typeof b.error === 'string') return b.error
  if (b.error && typeof b.error === 'object') {
    const e = b.error as { message?: unknown; suggested_fix?: unknown }
    if (typeof e.message === 'string') return typeof e.suggested_fix === 'string' ? `${e.message} ${e.suggested_fix}` : e.message
  }
  return undefined
}

/** The "any app" session: every toolkit, found by search, and the agent may ask the user to connect one. */
const anyAppSession = (userId: string): Record<string, unknown> => ({
  user_id: userId,
  manage_connections: { enable: true },
  // Composio's remote sandbox runs code with the user's connections; Eaon has its own tools for that.
  workbench: { enable: false },
  // Instant accounts are Composio's own, billed per call to the project's wallet; Eaon uses only the user's.
  instant: false
})

/** One app's session: that toolkit only, its important tools offered directly, connections handled by Eaon. */
export const appSession = (userId: string, toolkit: string, preload: string[]): Record<string, unknown> => ({
  user_id: userId,
  toolkits: { enable: [toolkit] },
  manage_connections: { enable: false },
  workbench: { enable: false },
  instant: false,
  ...(preload.length > 0 ? { preload: { tools: preload } } : {})
})

interface RawAccount {
  id?: string
  status?: string
  toolkit?: { slug?: string }
}

const toConnection = (raw: RawAccount | undefined): ComposioConnection | null =>
  raw?.id ? { id: raw.id, toolkit: String(raw.toolkit?.slug ?? '').toLowerCase(), status: String(raw.status ?? 'UNKNOWN').toUpperCase() } : null

/** One JSON call with a timeout; errors become ComposioError with the service's own message. */
async function request<T>(http: typeof fetch, url: string, method: string, headers: Record<string, string>, body: unknown, who: string): Promise<T> {
  let res: Response
  try {
    res = await http(url, {
      method,
      headers: { ...headers, accept: 'application/json', ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    })
  } catch (error) {
    throw new ComposioError(`Couldn’t reach ${who}: ${error instanceof Error ? error.message : String(error)}`)
  }
  const text = await res.text()
  let parsed: unknown = undefined
  try {
    parsed = text ? JSON.parse(text) : undefined
  } catch {
    /* not JSON */
  }
  if (res.ok) return parsed as T
  const message = errorMessage(parsed) ?? `${who} answered ${res.status}`
  throw new ComposioError(message, res.status)
}

/** Composio's REST API with the user's own project key. */
export function composioClient(key: string, http: typeof fetch = fetch) {
  const call = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
    try {
      return await request<T>(http, `${COMPOSIO_API}${path}`, method, { 'x-api-key': key }, body, 'Composio')
    } catch (error) {
      if (error instanceof ComposioError && error.status === 401) {
        throw new ComposioError('Composio didn’t accept that API key. Copy a project API key from dashboard.composio.dev → API Keys.', 401)
      }
      throw error
    }
  }

  return {
    /** A Tool Router session with `body`'s settings; its MCP URL must be on composio.dev. */
    async createSession(body: Record<string, unknown>): Promise<{ sessionId: string; mcpUrl: string }> {
      const answer = await call<{ session_id?: string; mcp?: { url?: string } }>('POST', '/tool_router/session', body)
      const sessionId = answer?.session_id
      const mcpUrl = answer?.mcp?.url
      if (!sessionId || !mcpUrl) throw new ComposioError('Composio made a session but sent no MCP address for it.')
      if (!isComposioUrl(mcpUrl)) throw new ComposioError(`Composio’s session address isn’t on composio.dev (${hostOf(mcpUrl) ?? 'not HTTPS'}), so Eaon won’t send your key there.`)
      return { sessionId, mcpUrl }
    },
    deleteSession: (sessionId: string): Promise<unknown> => call('DELETE', `/tool_router/session/${encodeURIComponent(sessionId)}`),
    async link(sessionId: string, toolkit: string): Promise<{ redirectUrl: string; accountId: string }> {
      const body = await call<{ redirect_url?: string; connected_account_id?: string }>('POST', `/tool_router/session/${encodeURIComponent(sessionId)}/link`, { toolkit })
      return checkedLink(body?.redirect_url, body?.connected_account_id)
    },
    async account(id: string): Promise<ComposioConnection> {
      return toConnection(await call<RawAccount>('GET', `/connected_accounts/${encodeURIComponent(id)}`)) ?? { id, toolkit: '', status: 'UNKNOWN' }
    },
    async accounts(userId: string): Promise<ComposioConnection[]> {
      const body = await call<{ items?: RawAccount[] }>('GET', `/connected_accounts?user_ids=${encodeURIComponent(userId)}&limit=200&order_by=updated_at&order_direction=desc`)
      return (body?.items ?? []).map(toConnection).filter((c): c is ComposioConnection => c !== null)
    },
    deleteAccount: (id: string): Promise<unknown> => call('DELETE', `/connected_accounts/${encodeURIComponent(id)}`),
    /** The toolkit's tools Composio marks important, to offer directly. */
    async importantTools(toolkit: string): Promise<string[]> {
      // `deprecated` is an object (display name, versions) carrying its own `is_deprecated`, not a flag.
      const body = await call<{ items?: { slug?: string; is_deprecated?: boolean; deprecated?: { is_deprecated?: boolean } }[] }>(
        'GET',
        `/tools?toolkit_slug=${encodeURIComponent(toolkit)}&important=true&limit=${MAX_PRELOAD}&toolkit_versions=latest`
      )
      return (body?.items ?? [])
        .filter((tool) => tool.slug && tool.is_deprecated !== true && tool.deprecated?.is_deprecated !== true)
        .map((tool) => tool.slug as string)
        .slice(0, MAX_PRELOAD)
    }
  }
}

function checkedLink(redirectUrl: string | undefined, accountId: string | undefined): { redirectUrl: string; accountId: string } {
  if (!redirectUrl || !accountId || !/^https:\/\//.test(redirectUrl)) throw new ComposioError('Composio sent no sign-in link.')
  return { redirectUrl, accountId }
}

/* ------------------------------------------------------------- backends */

/** What the service needs from either backend; the Composio user is the backend's business. */
export interface ComposioBackend {
  mode: ComposioMode
  /** One app's session, or (no toolkit) one for sign-in links. */
  createSession(toolkit?: string, preload?: string[]): Promise<{ sessionId: string; mcpUrl: string }>
  deleteSession(sessionId: string): Promise<unknown>
  link(sessionId: string, toolkit: string): Promise<{ redirectUrl: string; accountId: string }>
  account(id: string): Promise<ComposioConnection>
  accounts(): Promise<ComposioConnection[]>
  deleteAccount(id: string): Promise<unknown>
  importantTools(toolkit: string): Promise<string[]>
}

/** "No auth config" 404s are the user's to fix; other 404s on a link mean the session is gone. */
function linkError(error: unknown, toolkit: string): never {
  if (error instanceof ComposioError && error.status === 404 && /auth.?config|toolkit/i.test(error.message)) {
    throw new ComposioError(`Composio has no ready-made sign-in for “${toolkit}” yet.`, 404, true)
  }
  throw error
}

export function directBackend(key: string, userId: string, http: typeof fetch = fetch): ComposioBackend {
  const client = composioClient(key, http)
  return {
    mode: 'direct',
    createSession: (toolkit, preload = []) => client.createSession(toolkit ? appSession(userId, toolkit, preload) : anyAppSession(userId)),
    deleteSession: (id) => client.deleteSession(id),
    link: (id, toolkit) => client.link(id, toolkit).catch((error) => linkError(error, toolkit)),
    account: (id) => client.account(id),
    accounts: () => client.accounts(userId),
    deleteAccount: (id) => client.deleteAccount(id),
    importantTools: (toolkit) => client.importantTools(toolkit)
  }
}

/** Eaon Connect answers accounts flat (`toolkit: "gmail"`), not in Composio's nested shape. */
interface FlatAccount {
  id?: string
  toolkit?: string
  status?: string
}
const fromFlat = (raw: FlatAccount | undefined): ComposioConnection | null =>
  raw?.id ? { id: raw.id, toolkit: String(raw.toolkit ?? '').toLowerCase(), status: String(raw.status ?? 'UNKNOWN').toUpperCase() } : null

/** Eaon Connect (cloud/connect): the same calls, for this install's own Composio user, with only its device key. */
export function hostedBackend(device: string, http: typeof fetch = fetch, base = EAON_CONNECT_URL): ComposioBackend {
  const call = <T>(method: string, path: string, body?: unknown): Promise<T> =>
    request<T>(http, `${base}${path}`, method, { authorization: `Bearer ${device}` }, body, 'Eaon Connect')
  return {
    mode: 'hosted',
    async createSession(toolkit, preload = []) {
      const body = await call<{ session?: string; mcpUrl?: string }>('POST', '/v1/session', toolkit ? { toolkit, preload } : {})
      if (!body?.session || !body.mcpUrl || !isConnectUrl(body.mcpUrl, base)) throw new ComposioError('Eaon Connect sent no session address.')
      return { sessionId: body.session, mcpUrl: body.mcpUrl }
    },
    deleteSession: (id) => call('DELETE', `/v1/session/${encodeURIComponent(id)}`),
    async link(id, toolkit) {
      const body = await call<{ redirectUrl?: string; accountId?: string }>('POST', `/v1/session/${encodeURIComponent(id)}/link`, { toolkit }).catch((error) => linkError(error, toolkit))
      return checkedLink(body?.redirectUrl, body?.accountId)
    },
    account: async (id) => fromFlat(await call<FlatAccount>('GET', `/v1/accounts/${encodeURIComponent(id)}`)) ?? { id, toolkit: '', status: 'UNKNOWN' },
    accounts: async () => ((await call<{ items?: FlatAccount[] }>('GET', '/v1/accounts'))?.items ?? []).map(fromFlat).filter((c): c is ComposioConnection => c !== null),
    deleteAccount: (id) => call('DELETE', `/v1/accounts/${encodeURIComponent(id)}`),
    importantTools: async (toolkit) => ((await call<{ tools?: string[] }>('GET', `/v1/tools/important?toolkit=${encodeURIComponent(toolkit)}`))?.tools ?? []).slice(0, MAX_PRELOAD)
  }
}

/* ------------------------------------------------------------- the service */

/** Still waiting on the user: a link that was opened but not finished. */
const PENDING = new Set(['INITIALIZING', 'INITIATED'])

/**
 * The connections worth showing: one per app, the working one if there is
 * one. Links opened and never finished stay INITIATED at Composio until they
 * expire, and are left out.
 */
export function visibleConnections(all: ComposioConnection[]): ComposioConnection[] {
  const byToolkit = new Map<string, ComposioConnection>()
  for (const connection of all) {
    if (PENDING.has(connection.status) || !connection.toolkit) continue
    const seen = byToolkit.get(connection.toolkit)
    if (!seen || (seen.status !== 'ACTIVE' && connection.status === 'ACTIVE')) byToolkit.set(connection.toolkit, connection)
  }
  return [...byToolkit.values()]
}

function userIdOf(deps: ComposioDeps): string {
  const saved = deps.load()
  if (saved.userId) return saved.userId
  const userId = `eaon-${randomUUID()}`
  deps.save({ ...saved, userId })
  return userId
}

/** The backend a mode uses, if it can be used now. */
function backendFor(deps: ComposioDeps, mode: ComposioMode): ComposioBackend | null {
  if (mode === 'direct') {
    const key = deps.key()
    return key ? directBackend(key, userIdOf(deps), deps.fetch) : null
  }
  const device = deps.device?.()
  return device ? hostedBackend(device, deps.fetch, deps.connectUrl) : null
}

/** The backend new connections use: the user's own Composio project if they connected one, else Eaon Connect. */
export function activeBackend(deps: ComposioDeps): ComposioBackend {
  const backend = backendFor(deps, deps.key() ? 'direct' : 'hosted')
  if (!backend) throw new ComposioError('Connect Composio first: paste a project API key in its row on the Plugins page.')
  return backend
}

/**
 * Checks a pasted key (the user's own Composio project) by opening the "any
 * app" session with it, then keeps both. Returns that session's MCP URL. A
 * key Composio refuses is never saved.
 */
export async function connectComposio(deps: ComposioDeps, key: string): Promise<string> {
  const userId = userIdOf(deps)
  const backend = directBackend(key, userId, deps.fetch)
  const { sessionId, mcpUrl } = await backend.createSession()
  const previous = deps.load()
  deps.setKey(key)
  deps.save({ ...previous, userId, sessionId, mcpUrl })
  // The session it replaces, if any, is no longer used by anything.
  if (previous.sessionId && previous.sessionId !== sessionId) void backend.deleteSession(previous.sessionId).catch(() => {})
  return mcpUrl
}

/**
 * Forgets the user's own key and every session made with it, and returns the
 * plugin ids connected that way, for their rows to be removed. Apps connected
 * through Eaon Connect are untouched; the sign-ins at the user's Composio
 * project stay, so reconnecting needs no new sign-in.
 */
export async function disconnectComposio(deps: ComposioDeps): Promise<string[]> {
  const saved = deps.load()
  const direct = Object.entries(saved.apps ?? {}).filter(([, app]) => (app.mode ?? 'direct') === 'direct')
  const backend = backendFor(deps, 'direct')
  if (backend) {
    const sessions = [saved.sessionId, ...direct.map(([, app]) => app.sessionId)].filter((id): id is string => Boolean(id))
    await Promise.all(sessions.map((id) => backend.deleteSession(id).catch(() => {})))
  }
  deps.setKey('')
  const hosted = Object.fromEntries(Object.entries(saved.apps ?? {}).filter(([, app]) => app.mode === 'hosted'))
  deps.save({
    userId: saved.userId,
    ...(saved.hostedSessionId ? { hostedSessionId: saved.hostedSessionId } : {}),
    ...(Object.keys(hosted).length ? { apps: hosted } : {})
  })
  return direct.map(([pluginId]) => pluginId)
}

/** The session sign-in links are made on, opening one if none is kept. */
async function linkSession(deps: ComposioDeps, backend: ComposioBackend): Promise<string> {
  const saved = deps.load()
  const kept = backend.mode === 'direct' ? saved.sessionId : saved.hostedSessionId
  if (kept) return kept
  const fresh = await backend.createSession()
  deps.save(backend.mode === 'direct' ? { ...deps.load(), sessionId: fresh.sessionId, mcpUrl: fresh.mcpUrl } : { ...deps.load(), hostedSessionId: fresh.sessionId })
  return fresh.sessionId
}

function forgetLinkSession(deps: ComposioDeps, mode: ComposioMode): void {
  const saved = deps.load()
  deps.save(mode === 'direct' ? { ...saved, sessionId: undefined, mcpUrl: undefined } : { ...saved, hostedSessionId: undefined })
}

export interface LinkOptions {
  /** Opens the sign-in link in the user's browser. */
  open: (url: string) => Promise<void> | void
  signal?: AbortSignal
  pollMs?: number
  timeoutMs?: number
}

/** Whether an app's account at Composio is signed in, and if not, how the attempt ended. */
export type AccountResult = { ok: true; status: 'ACTIVE' } | { ok: false; status: string; error?: string }

/**
 * Makes sure the user has a working account for `toolkit` at Composio: one
 * already signed in is used as it is; otherwise Composio's sign-in opens in
 * the browser and Eaon waits for the account to become ACTIVE (or fail, or the
 * user to give up).
 */
export async function ensureComposioAccount(deps: ComposioDeps, toolkit: string, options: LinkOptions, backend = activeBackend(deps)): Promise<AccountResult> {
  const existing = visibleConnections(await backend.accounts()).find((c) => c.toolkit === toolkit && c.status === 'ACTIVE')
  if (existing) return { ok: true, status: 'ACTIVE' } as const

  let link: { redirectUrl: string; accountId: string }
  try {
    link = await backend.link(await linkSession(deps, backend), toolkit)
  } catch (error) {
    // A session the service no longer knows: forget it and open a new one, once.
    if (!(error instanceof ComposioError) || error.status !== 404 || error.noAuthConfig) throw error
    forgetLinkSession(deps, backend.mode)
    link = await backend.link(await linkSession(deps, backend), toolkit)
  }

  await options.open(link.redirectUrl)
  const pollMs = options.pollMs ?? POLL_MS
  const deadline = Date.now() + (options.timeoutMs ?? LINK_TIMEOUT_MS)
  const abandon = (status: string): { ok: false; status: string } => {
    // The half-made account would otherwise sit INITIATED at Composio until it expires.
    void backend.deleteAccount(link.accountId).catch(() => {})
    return { ok: false, status }
  }
  for (;;) {
    if (options.signal?.aborted) return abandon('CANCELLED')
    if (Date.now() > deadline) return abandon('TIMED_OUT')
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, pollMs)
      options.signal?.addEventListener('abort', () => (clearTimeout(timer), resolve()), { once: true })
    })
    if (options.signal?.aborted) return abandon('CANCELLED')
    let account: ComposioConnection
    try {
      account = await backend.account(link.accountId)
    } catch (error) {
      // One failed read is not the end of a sign-in; a refused key is.
      if (error instanceof ComposioError && (error.status === 401 || error.status === 403)) throw error
      continue
    }
    if (account.status === 'ACTIVE') return { ok: true, status: 'ACTIVE' } as const
    if (!PENDING.has(account.status)) return { ok: false, status: account.status, error: `The sign-in ended as ${account.status.toLowerCase()}.` }
  }
}

/** How connecting one app through Composio ended; `mcpUrl` is its plugin row's address when it worked. */
export type AppConnectResult = { ok: true; mcpUrl: string; mode: ComposioMode } | { ok: false; status: string; error?: string }

/**
 * Connects one catalog plugin through Composio: signs the app in if it isn't
 * yet, then opens its own session and returns that session's MCP URL.
 */
export async function connectComposioApp(deps: ComposioDeps, pluginId: string, toolkit: string, options: LinkOptions): Promise<AppConnectResult> {
  const backend = activeBackend(deps)
  const signedIn = await ensureComposioAccount(deps, toolkit, options, backend)
  if (!signedIn.ok) return signedIn
  const preload = await backend.importantTools(toolkit).catch(() => [])
  let session: { sessionId: string; mcpUrl: string }
  try {
    session = await backend.createSession(toolkit, preload)
  } catch (error) {
    // A tool Composio has since renamed or retired fails the whole list; the app works without preloading.
    if (!(error instanceof ComposioError) || error.status !== 400 || preload.length === 0) throw error
    session = await backend.createSession(toolkit, [])
  }
  const saved = deps.load()
  const previous = saved.apps?.[pluginId]
  deps.save({ ...saved, apps: { ...saved.apps, [pluginId]: { toolkit, ...session, mode: backend.mode } } })
  if (previous && previous.sessionId !== session.sessionId) {
    const old = backendFor(deps, previous.mode ?? 'direct')
    if (old) void old.deleteSession(previous.sessionId).catch(() => {})
  }
  return { ok: true, mcpUrl: session.mcpUrl, mode: backend.mode }
}

/**
 * Disconnects one plugin connected through Composio: its session goes, and so
 * does the user's sign-in for that app, so Eaon no longer reaches it. Other
 * apps are untouched.
 */
export async function disconnectComposioApp(deps: ComposioDeps, pluginId: string, toolkit: string): Promise<void> {
  const saved = deps.load()
  const app = saved.apps?.[pluginId]
  const rest = { ...saved.apps }
  delete rest[pluginId]
  deps.save({ ...saved, apps: rest })
  const backend = backendFor(deps, app?.mode ?? (deps.key() ? 'direct' : 'hosted'))
  if (!backend) return
  if (app) await backend.deleteSession(app.sessionId).catch(() => {})
  // Another plugin on the same toolkit and backend (none today) would keep the account.
  if (Object.values(rest).some((other) => other.toolkit === toolkit && (other.mode ?? 'direct') === backend.mode)) return
  const accounts = (await backend.accounts()).filter((account) => account.toolkit === toolkit)
  await Promise.all(accounts.map((account) => backend.deleteAccount(account.id)))
}
