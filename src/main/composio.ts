import { randomUUID } from 'node:crypto'
import type { ComposioConnection, ComposioState } from '@shared/composio'

/**
 * Composio's REST API (docs.composio.dev, v3.1) and the one session Eaon keeps
 * there. See shared/composio.ts for what this is for.
 *
 * - The project API key goes in an `x-api-key` header, to Composio only.
 * - Connecting the key creates a Tool Router session for this install's
 *   Composio user (`eaon-<uuid>`, made once and kept, so reconnecting finds
 *   the same accounts). The session's MCP URL becomes the `composio` plugin's
 *   server row; mcp.ts sends the key with it as the catalog entry says.
 * - An app is connected with the session's link endpoint: the user finishes
 *   Composio's sign-in in their browser while Eaon polls the new account
 *   until it is ACTIVE.
 *
 * `fetch` and storage are injected, so tests run against a fake Composio.
 */

export const COMPOSIO_API = 'https://backend.composio.dev/api/v3.1'
const TIMEOUT_MS = 20_000
const POLL_MS = 2_000
/** How long a sign-in in the browser may take before Eaon stops waiting. */
const LINK_TIMEOUT_MS = 10 * 60_000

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

/** What Eaon keeps about Composio outside the vault (composio.json). Nothing secret. */
export interface ComposioSaved {
  userId?: string
  sessionId?: string
  mcpUrl?: string
}

export interface ComposioDeps {
  fetch?: typeof fetch
  /** The project API key from the vault, or undefined. */
  key: () => string | undefined
  setKey: (key: string) => void
  load: () => ComposioSaved
  save: (saved: ComposioSaved) => void
}

/** The session's MCP URL is only trusted on Composio's own HTTPS hosts: the API key is sent with it. */
export function isComposioUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && (url.hostname === 'composio.dev' || url.hostname.endsWith('.composio.dev'))
  } catch {
    return false
  }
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
    /** A Tool Router session for `userId`: every toolkit, with the agent allowed to ask the user to connect one. */
    async createSession(userId: string): Promise<{ sessionId: string; mcpUrl: string }> {
      const body = await call<{ session_id?: string; mcp?: { url?: string } }>('POST', '/tool_router/session', {
        user_id: userId,
        manage_connections: { enable: true },
        // Instant accounts are Composio's own, billed per call to the project's wallet; Eaon uses only the user's.
        instant: false
      })
      const sessionId = body?.session_id
      const mcpUrl = body?.mcp?.url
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

    deleteAccount: (id: string): Promise<unknown> => call('DELETE', `/connected_accounts/${encodeURIComponent(id)}`)
  }
}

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
  if (!key) throw new ComposioError('Connect Composio first: paste a project API key on the Plugins page.')
  return key
}

/**
 * Checks a pasted key by opening this install's session with it, then keeps
 * both. Returns the MCP URL for the plugin's server row. A key Composio
 * refuses is never saved.
 */
export async function connectComposio(deps: ComposioDeps, key: string): Promise<string> {
  const userId = userIdOf(deps)
  const client = composioClient(key, deps.fetch)
  const { sessionId, mcpUrl } = await client.createSession(userId)
  const previous = deps.load()
  deps.setKey(key)
  deps.save({ ...previous, userId, sessionId, mcpUrl })
  // The session it replaces, if any, is no longer used by anything.
  if (previous.sessionId && previous.sessionId !== sessionId) void client.deleteSession(previous.sessionId).catch(() => {})
  return mcpUrl
}

/** Forgets the key and the session. The user's accounts stay at Composio, so reconnecting brings them back. */
export async function disconnectComposio(deps: ComposioDeps): Promise<void> {
  const key = deps.key()
  const saved = deps.load()
  if (key && saved.sessionId) await composioClient(key, deps.fetch).deleteSession(saved.sessionId).catch(() => {})
  deps.setKey('')
  deps.save({ userId: saved.userId })
}

/** The session, opening a new one if Composio has lost it (or none was kept). */
async function session(deps: ComposioDeps, key: string): Promise<{ sessionId: string; mcpUrl: string }> {
  const saved = deps.load()
  if (saved.sessionId && saved.mcpUrl) return { sessionId: saved.sessionId, mcpUrl: saved.mcpUrl }
  const fresh = await composioClient(key, deps.fetch).createSession(userIdOf(deps))
  deps.save({ ...deps.load(), ...fresh })
  return fresh
}

export async function composioState(deps: ComposioDeps): Promise<ComposioState> {
  const key = deps.key()
  if (!key) return { connected: false, connections: [] }
  try {
    const all = await composioClient(key, deps.fetch).accounts(userIdOf(deps))
    return { connected: true, connections: visibleConnections(all) }
  } catch (error) {
    return { connected: true, connections: [], error: error instanceof Error ? error.message : String(error) }
  }
}

export interface LinkOptions {
  /** Opens the sign-in link in the user's browser. */
  open: (url: string) => Promise<void> | void
  signal?: AbortSignal
  pollMs?: number
  timeoutMs?: number
}

/**
 * Connects one app: opens Composio's sign-in for it, then waits for the
 * account to become ACTIVE (or fail, or the user to give up). An app that is
 * already connected is left as it is.
 */
export async function linkComposioApp(deps: ComposioDeps, toolkit: string, options: LinkOptions): Promise<{ ok: boolean; status: string; error?: string }> {
  const key = requireKey(deps)
  const client = composioClient(key, deps.fetch)
  const existing = visibleConnections(await client.accounts(userIdOf(deps))).find((c) => c.toolkit === toolkit && c.status === 'ACTIVE')
  if (existing) return { ok: true, status: 'ACTIVE' }

  let link: { redirectUrl: string; accountId: string }
  try {
    link = await client.link((await session(deps, key)).sessionId, toolkit)
  } catch (error) {
    // A session Composio no longer knows: forget it and open a new one, once.
    if (!(error instanceof ComposioError) || error.status !== 404 || error.noAuthConfig) throw error
    deps.save({ userId: deps.load().userId })
    link = await client.link((await session(deps, key)).sessionId, toolkit)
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
    if (account.status === 'ACTIVE') return { ok: true, status: 'ACTIVE' }
    if (!PENDING.has(account.status)) return { ok: false, status: account.status, error: `The sign-in ended as ${account.status.toLowerCase()}.` }
  }
}

export async function unlinkComposioApp(deps: ComposioDeps, accountId: string): Promise<void> {
  await composioClient(requireKey(deps), deps.fetch).deleteAccount(accountId)
}
