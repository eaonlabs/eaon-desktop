import { randomUUID } from 'node:crypto'
import type { ComposioConnection } from '@shared/composio'

/**
 * Composio's REST API (docs.composio.dev, v3.1) and the sessions Eaon keeps
 * there. See shared/composio.ts for what this is for.
 *
 * - The project API key goes in an `x-api-key` header, to Composio only.
 * - Everything is done for one Composio user per install (`eaon-<uuid>`, made
 *   once and kept, so reconnecting finds the same signed-in apps).
 * - Connecting the key opens the "any app" session behind the `composio`
 *   plugin: every toolkit, found through Composio's search, with its
 *   connection tool so the agent can send the user a sign-in link.
 * - Each catalog plugin with a Composio toolkit (Gmail, GitHub…) is connected
 *   on its own: the user signs in through Composio in their browser, then Eaon
 *   opens a session for that toolkit alone, with its important tools offered
 *   directly (their read-only hints reach Eaon's approvals) and Composio's
 *   search and multi-execute for the rest. That session's MCP URL is the
 *   plugin's server row, so workers, switches and approvals treat it like any
 *   other plugin.
 *
 * `fetch` and storage are injected, so tests run against a fake Composio.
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

/** One app's session: the MCP URL behind its plugin row. */
export interface ComposioAppSession {
  toolkit: string
  sessionId: string
  mcpUrl: string
}

/** What Eaon keeps about Composio outside the vault (composio.json). Nothing secret. */
export interface ComposioSaved {
  userId?: string
  /** The "any app" session behind the `composio` plugin. */
  sessionId?: string
  mcpUrl?: string
  /** Per-app sessions, by catalog plugin id. */
  apps?: Record<string, ComposioAppSession>
}

export interface ComposioDeps {
  fetch?: typeof fetch
  /** The project API key from the vault, or undefined. */
  key: () => string | undefined
  setKey: (key: string) => void
  load: () => ComposioSaved
  save: (saved: ComposioSaved) => void
}

/** A session's MCP URL is only trusted on Composio's own HTTPS hosts: the API key is sent with it. */
export function isComposioUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && (url.hostname === 'composio.dev' || url.hostname.endsWith('.composio.dev'))
  } catch {
    return false
  }
}

/** What a server row reached through Composio sends: the key, and only to Composio's own hosts. */
export function composioHeaders(url: string, key: string | undefined): Record<string, string> {
  return key && isComposioUrl(url) ? { 'x-api-key': key } : {}
}

/** Composio's error bodies come as `{ error: { message } }` or `{ message }`. */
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

export function composioClient(key: string, http: typeof fetch = fetch) {
  const call = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
    let res: Response
    try {
      res = await http(`${COMPOSIO_API}${path}`, {
        method,
        headers: { 'x-api-key': key, accept: 'application/json', ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS)
      })
    } catch (error) {
      throw new ComposioError(`Couldn’t reach Composio: ${error instanceof Error ? error.message : String(error)}`)
    }
    const text = await res.text()
    let parsed: unknown = undefined
    try {
      parsed = text ? JSON.parse(text) : undefined
    } catch {
      /* not JSON */
    }
    if (res.status === 401 || res.status === 403) {
      throw new ComposioError(
        res.status === 401 ? 'Composio didn’t accept that API key. Copy a project API key from dashboard.composio.dev → API Keys.' : (errorMessage(parsed) ?? 'Composio refused that request for this key.'),
        res.status
      )
    }
    if (!res.ok) throw new ComposioError(errorMessage(parsed) ?? `Composio answered ${res.status}`, res.status)
    return parsed as T
  }

  return {
    /** A Tool Router session with `body`'s settings; its MCP URL must be on composio.dev. */
    async createSession(body: Record<string, unknown>): Promise<{ sessionId: string; mcpUrl: string }> {
      const answer = await call<{ session_id?: string; mcp?: { url?: string } }>('POST', '/tool_router/session', body)
      const sessionId = answer?.session_id
      const mcpUrl = answer?.mcp?.url
      if (!sessionId || !mcpUrl) throw new ComposioError('Composio made a session but sent no MCP address for it.')
      if (!isComposioUrl(mcpUrl)) throw new ComposioError(`Composio’s session address isn’t on composio.dev (${new URL(mcpUrl).host}), so Eaon won’t send your key there.`)
      return { sessionId, mcpUrl }
    },

    deleteSession: (sessionId: string): Promise<unknown> => call('DELETE', `/tool_router/session/${encodeURIComponent(sessionId)}`),

    /** A sign-in link for one app, and the account it will become. */
    async link(sessionId: string, toolkit: string): Promise<{ redirectUrl: string; accountId: string }> {
      let body: { redirect_url?: string; connected_account_id?: string }
      try {
        body = await call('POST', `/tool_router/session/${encodeURIComponent(sessionId)}/link`, { toolkit })
      } catch (error) {
        // A 404 is either this app having no auth config, or the session being gone; only the first is the user's to fix.
        if (error instanceof ComposioError && error.status === 404 && /auth.?config|toolkit/i.test(error.message)) {
          throw new ComposioError(`Composio has no ready-made sign-in for “${toolkit}”. Add an auth config for it at dashboard.composio.dev → Auth Configs, then try again.`, 404, true)
        }
        throw error
      }
      const redirectUrl = body?.redirect_url
      const accountId = body?.connected_account_id
      if (!redirectUrl || !accountId || !/^https:\/\//.test(redirectUrl)) throw new ComposioError('Composio sent no sign-in link.')
      return { redirectUrl, accountId }
    },

    async account(id: string): Promise<ComposioConnection> {
      const body = await call<RawAccount>('GET', `/connected_accounts/${encodeURIComponent(id)}`)
      return toConnection(body) ?? { id, toolkit: '', status: 'UNKNOWN' }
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

type Client = ReturnType<typeof composioClient>

interface RawAccount {
  id?: string
  status?: string
  toolkit?: { slug?: string }
}

const toConnection = (raw: RawAccount | undefined): ComposioConnection | null =>
  raw?.id ? { id: raw.id, toolkit: String(raw.toolkit?.slug ?? '').toLowerCase(), status: String(raw.status ?? 'UNKNOWN').toUpperCase() } : null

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

/* ------------------------------------------------------------- the service */

function userIdOf(deps: ComposioDeps): string {
  const saved = deps.load()
  if (saved.userId) return saved.userId
  const userId = `eaon-${randomUUID()}`
  deps.save({ ...saved, userId })
  return userId
}

function requireKey(deps: ComposioDeps): string {
  const key = deps.key()
  if (!key) throw new ComposioError('Connect Composio first: paste a project API key in its row on the Plugins page.')
  return key
}

/**
 * Checks a pasted key by opening the "any app" session with it, then keeps
 * both. Returns that session's MCP URL. A key Composio refuses is never saved.
 */
export async function connectComposio(deps: ComposioDeps, key: string): Promise<string> {
  const userId = userIdOf(deps)
  const client = composioClient(key, deps.fetch)
  const { sessionId, mcpUrl } = await client.createSession(anyAppSession(userId))
  const previous = deps.load()
  deps.setKey(key)
  deps.save({ ...previous, userId, sessionId, mcpUrl })
  // The session it replaces, if any, is no longer used by anything.
  if (previous.sessionId && previous.sessionId !== sessionId) void client.deleteSession(previous.sessionId).catch(() => {})
  return mcpUrl
}

/**
 * Forgets the key and every session made with it, and returns the plugin ids
 * that were connected through Composio, for their rows to be removed. The
 * user's signed-in apps stay at Composio, so reconnecting needs no new sign-in.
 */
export async function disconnectComposio(deps: ComposioDeps): Promise<string[]> {
  const key = deps.key()
  const saved = deps.load()
  const apps = saved.apps ?? {}
  if (key) {
    const client = composioClient(key, deps.fetch)
    const sessions = [saved.sessionId, ...Object.values(apps).map((app) => app.sessionId)].filter((id): id is string => Boolean(id))
    await Promise.all(sessions.map((id) => client.deleteSession(id).catch(() => {})))
  }
  deps.setKey('')
  deps.save({ userId: saved.userId })
  return Object.keys(apps)
}

/** The "any app" session, opening a new one if none is kept. */
async function anySession(deps: ComposioDeps, client: Client): Promise<string> {
  const saved = deps.load()
  if (saved.sessionId && saved.mcpUrl) return saved.sessionId
  const fresh = await client.createSession(anyAppSession(userIdOf(deps)))
  deps.save({ ...deps.load(), ...fresh })
  return fresh.sessionId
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
export async function ensureComposioAccount(deps: ComposioDeps, toolkit: string, options: LinkOptions): Promise<AccountResult> {
  const key = requireKey(deps)
  const client = composioClient(key, deps.fetch)
  const existing = visibleConnections(await client.accounts(userIdOf(deps))).find((c) => c.toolkit === toolkit && c.status === 'ACTIVE')
  if (existing) return { ok: true, status: 'ACTIVE' } as const

  let link: { redirectUrl: string; accountId: string }
  try {
    link = await client.link(await anySession(deps, client), toolkit)
  } catch (error) {
    // A session Composio no longer knows: forget it and open a new one, once.
    if (!(error instanceof ComposioError) || error.status !== 404 || error.noAuthConfig) throw error
    const saved = deps.load()
    deps.save({ ...saved, sessionId: undefined, mcpUrl: undefined })
    link = await client.link(await anySession(deps, client), toolkit)
  }

  await options.open(link.redirectUrl)
  const pollMs = options.pollMs ?? POLL_MS
  const deadline = Date.now() + (options.timeoutMs ?? LINK_TIMEOUT_MS)
  const abandon = (status: string): { ok: false; status: string } => {
    // The half-made account would otherwise sit INITIATED at Composio until it expires.
    void client.deleteAccount(link.accountId).catch(() => {})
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
      account = await client.account(link.accountId)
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
export type AppConnectResult = { ok: true; mcpUrl: string } | { ok: false; status: string; error?: string }

/**
 * Connects one catalog plugin through Composio: signs the app in if it isn't
 * yet, then opens its own session and returns that session's MCP URL.
 */
export async function connectComposioApp(deps: ComposioDeps, pluginId: string, toolkit: string, options: LinkOptions): Promise<AppConnectResult> {
  const signedIn = await ensureComposioAccount(deps, toolkit, options)
  if (!signedIn.ok) return signedIn
  const client = composioClient(requireKey(deps), deps.fetch)
  const userId = userIdOf(deps)
  const preload = await client.importantTools(toolkit).catch(() => [])
  let session: { sessionId: string; mcpUrl: string }
  try {
    session = await client.createSession(appSession(userId, toolkit, preload))
  } catch (error) {
    // A tool Composio has since renamed or retired fails the whole list; the app works without preloading.
    if (!(error instanceof ComposioError) || error.status !== 400 || preload.length === 0) throw error
    session = await client.createSession(appSession(userId, toolkit, []))
  }
  const saved = deps.load()
  const previous = saved.apps?.[pluginId]
  deps.save({ ...saved, apps: { ...saved.apps, [pluginId]: { toolkit, ...session } } })
  if (previous && previous.sessionId !== session.sessionId) void client.deleteSession(previous.sessionId).catch(() => {})
  return { ok: true, mcpUrl: session.mcpUrl }
}

/**
 * Disconnects one plugin connected through Composio: its session goes, and so
 * does the user's sign-in for that app at Composio, so Eaon no longer reaches
 * it. Other apps are untouched.
 */
export async function disconnectComposioApp(deps: ComposioDeps, pluginId: string, toolkit: string): Promise<void> {
  const saved = deps.load()
  const app = saved.apps?.[pluginId]
  const rest = { ...saved.apps }
  delete rest[pluginId]
  deps.save({ ...saved, apps: rest })
  const key = deps.key()
  if (!key) return
  const client = composioClient(key, deps.fetch)
  if (app) await client.deleteSession(app.sessionId).catch(() => {})
  // Another plugin on the same toolkit (none today) would keep the account.
  if (Object.values(rest).some((other) => other.toolkit === toolkit)) return
  const accounts = (await client.accounts(userIdOf(deps))).filter((account) => account.toolkit === toolkit)
  await Promise.all(accounts.map((account) => client.deleteAccount(account.id)))
}
