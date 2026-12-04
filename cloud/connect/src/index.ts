/**
 * connect.eaon.dev: Eaon's Composio, so people sign in to Gmail, Google
 * Calendar, GitHub and the rest with a click, without a Composio account or
 * key of their own (shared/composio.ts in the app).
 *
 * Eaon's Composio project key lives here, as a secret, and never reaches an
 * install. Each install makes a random device key once (`eaonc1_…`, kept in
 * its encrypted vault) and sends it as a bearer token. The Worker turns it
 * into that install's Composio user (an HMAC of the key under DEVICE_SALT),
 * and every call it forwards is for that user only:
 *
 * - sessions are created for the caller's user, with Eaon's settings (one app
 *   or every app, no remote sandbox, no pay-per-call instant accounts);
 * - a session is handed back as a token signed for the caller's user, so no
 *   one else can use, link through or delete it, and its MCP traffic is
 *   proxied here with the project key added;
 * - accounts are listed for the caller's user, and one is read or deleted
 *   only if it is in that list.
 *
 * Nothing is stored: the user and the session tokens are derived each time.
 * `handle` takes the upstream fetch so tests can stand in for Composio.
 */

export interface Env {
  COMPOSIO_API_KEY: string
  /** HMAC key: device key → Composio user, and the signature on session tokens. */
  DEVICE_SALT: string
  PUBLIC_URL: string
  /** Workers rate limiting, per Composio user. */
  LIMITER?: { limit(options: { key: string }): Promise<{ success: boolean }> }
}

const COMPOSIO = 'https://backend.composio.dev/api/v3.1'
const DEVICE_KEY = /^eaonc1_[A-Za-z0-9_-]{43}$/
const TOOLKIT = /^[a-z0-9_]{1,64}$/
const TOOL = /^[A-Z0-9_]{1,128}$/
const ACCOUNT = /^[A-Za-z0-9_-]{1,80}$/
const MAX_PRELOAD = 60
/** Request headers an MCP client sends that Composio needs; nothing else is passed on (the bearer token above all). */
const MCP_REQUEST_HEADERS = ['content-type', 'accept', 'mcp-session-id', 'mcp-protocol-version', 'last-event-id']
const MCP_RESPONSE_HEADERS = ['content-type', 'mcp-session-id', 'cache-control']

type Upstream = typeof fetch

const enc = new TextEncoder()

function b64url(bytes: ArrayBuffer | Uint8Array): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let s = ''
  for (const b of arr) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromB64url(text: string): string {
  const padded = text.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((text.length + 3) % 4)
  return atob(padded)
}

async function hmac(secret: string, message: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(message)))
}

function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })
const fail = (message: string, status: number): Response => json({ error: message }, status)

/** The caller's Composio user: stable for a device key, unguessable without it. */
export async function userFor(env: Env, deviceKey: string): Promise<string> {
  const digest = await hmac(env.DEVICE_SALT, `user:${deviceKey}`)
  return `eaon-${[...digest.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('')}`
}

/** Composio's session MCP address is only ever on its own HTTPS hosts. */
function isComposioUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && (url.hostname === 'composio.dev' || url.hostname.endsWith('.composio.dev'))
  } catch {
    return false
  }
}

interface SessionRef {
  /** Composio's session id. */
  s: string
  /** Its MCP address at Composio. */
  u: string
}

/** A session handed to its user: its id and address, signed for that user. */
export async function sessionToken(env: Env, userId: string, ref: SessionRef): Promise<string> {
  const payload = b64url(enc.encode(JSON.stringify(ref)))
  return `${payload}.${b64url(await hmac(env.DEVICE_SALT, `session:${userId}:${payload}`))}`
}

/** The session a token names, if it was signed for this user (and so made by them). */
export async function openSession(env: Env, userId: string, token: string): Promise<SessionRef | null> {
  const [payload, sig, extra] = token.split('.')
  if (!payload || !sig || extra !== undefined) return null
  const expected = b64url(await hmac(env.DEVICE_SALT, `session:${userId}:${payload}`))
  if (!sameText(sig, expected)) return null
  try {
    const ref = JSON.parse(fromB64url(payload)) as SessionRef
    return typeof ref.s === 'string' && typeof ref.u === 'string' && isComposioUrl(ref.u) ? ref : null
  } catch {
    return null
  }
}

async function composio<T>(env: Env, upstream: Upstream, method: string, path: string, body?: unknown): Promise<{ status: number; data: T | null; error?: string }> {
  const res = await upstream(`${COMPOSIO}${path}`, {
    method,
    headers: { 'x-api-key': env.COMPOSIO_API_KEY, accept: 'application/json', ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body)
  })
  const text = await res.text()
  let data: unknown = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    /* not JSON */
  }
  if (res.ok) return { status: res.status, data: data as T }
  const e = (data as { error?: { message?: string } | string; message?: string } | null) ?? {}
  const message = typeof e.error === 'string' ? e.error : (e.error?.message ?? e.message ?? `Composio answered ${res.status}`)
  // Composio refusing Eaon's own key is Eaon's problem, not the caller's: never pass on a 401/403 as theirs.
  return { status: res.status === 401 || res.status === 403 ? 502 : res.status, data: null, error: message }
}

interface RawAccount {
  id?: string
  status?: string
  toolkit?: { slug?: string }
}

const account = (raw: RawAccount) => ({ id: String(raw.id ?? ''), toolkit: String(raw.toolkit?.slug ?? '').toLowerCase(), status: String(raw.status ?? 'UNKNOWN').toUpperCase() })

type Account = ReturnType<typeof account>
type Accounts = { ok: true; items: Account[] } | { ok: false; error: string; status: number }

/** The caller's accounts: Composio's list, filtered to their user by Composio itself. */
async function accountsOf(env: Env, upstream: Upstream, userId: string): Promise<Accounts> {
  const r = await composio<{ items?: RawAccount[] }>(env, upstream, 'GET', `/connected_accounts?user_ids=${encodeURIComponent(userId)}&limit=200&order_by=updated_at&order_direction=desc`)
  return r.data ? { ok: true, items: (r.data.items ?? []).filter((a) => a.id).map(account) } : { ok: false, error: r.error ?? 'Couldn’t read accounts', status: r.status }
}

/** The Composio session body for the caller: every app, or one app with its important tools offered directly. */
export function sessionBody(userId: string, toolkit: string | undefined, preload: string[]): Record<string, unknown> {
  const base = { user_id: userId, workbench: { enable: false }, instant: false }
  if (!toolkit) return { ...base, manage_connections: { enable: true } }
  return { ...base, toolkits: { enable: [toolkit] }, manage_connections: { enable: false }, ...(preload.length ? { preload: { tools: preload } } : {}) }
}

async function readJson(request: Request): Promise<Record<string, unknown>> {
  try {
    const body = await request.json()
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

export async function handle(request: Request, env: Env, upstream: Upstream = fetch): Promise<Response> {
  const url = new URL(request.url)
  const path = url.pathname.replace(/\/+$/, '')
  if (path === '' || path === '/') return json({ service: 'Eaon Connect', docs: 'https://eaon.dev/docs' })
  if (!path.startsWith('/v1/')) return fail('Not found', 404)
  if (!env.COMPOSIO_API_KEY || !env.DEVICE_SALT) return fail('Eaon Connect isn’t set up', 503)

  const deviceKey = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!DEVICE_KEY.test(deviceKey)) return fail('A device key is required', 401)
  const userId = await userFor(env, deviceKey)
  if (env.LIMITER && !(await env.LIMITER.limit({ key: userId })).success) return fail('Too many requests; try again in a minute', 429)

  const parts = path.split('/').slice(2) // after "/v1"
  const [first, second, third] = parts

  // MCP: the caller's own session, with Eaon's key added.
  if (first === 'mcp' && second && parts.length === 2) {
    const ref = await openSession(env, userId, second)
    if (!ref) return fail('Not your session', 404)
    const headers = new Headers({ 'x-api-key': env.COMPOSIO_API_KEY })
    for (const name of MCP_REQUEST_HEADERS) {
      const value = request.headers.get(name)
      if (value) headers.set(name, value)
    }
    const res = await upstream(ref.u, {
      method: request.method,
      headers,
      body: request.method === 'GET' || request.method === 'HEAD' ? undefined : await request.arrayBuffer()
    })
    const out = new Headers({ 'cache-control': 'no-store' })
    for (const name of MCP_RESPONSE_HEADERS) {
      const value = res.headers.get(name)
      if (value) out.set(name, value)
    }
    return new Response(res.body, { status: res.status === 401 || res.status === 403 ? 502 : res.status, headers: out })
  }

  if (first === 'session' && parts.length === 1 && request.method === 'POST') {
    const body = await readJson(request)
    const toolkit = body.toolkit === undefined ? undefined : String(body.toolkit)
    if (toolkit !== undefined && !TOOLKIT.test(toolkit)) return fail('Unknown app', 400)
    const preload = Array.isArray(body.preload) ? body.preload.map(String) : []
    if (preload.length > MAX_PRELOAD || preload.some((tool) => !TOOL.test(tool))) return fail('Bad tool list', 400)
    const r = await composio<{ session_id?: string; mcp?: { url?: string } }>(env, upstream, 'POST', '/tool_router/session', sessionBody(userId, toolkit, preload))
    if (!r.data) return fail(r.error ?? 'Couldn’t open a session', r.status)
    const s = r.data.session_id
    const u = r.data.mcp?.url
    if (!s || !u || !isComposioUrl(u)) return fail('Composio sent no session address', 502)
    const token = await sessionToken(env, userId, { s, u })
    return json({ session: token, mcpUrl: `${env.PUBLIC_URL}/v1/mcp/${token}` }, 201)
  }

  if (first === 'session' && second) {
    const ref = await openSession(env, userId, second)
    if (!ref) return fail('Not your session', 404)
    if (parts.length === 2 && request.method === 'DELETE') {
      const r = await composio(env, upstream, 'DELETE', `/tool_router/session/${encodeURIComponent(ref.s)}`)
      return r.error && r.status !== 404 ? fail(r.error, r.status) : json({ ok: true })
    }
    if (third === 'link' && parts.length === 3 && request.method === 'POST') {
      const toolkit = String((await readJson(request)).toolkit ?? '')
      if (!TOOLKIT.test(toolkit)) return fail('Unknown app', 400)
      const r = await composio<{ redirect_url?: string; connected_account_id?: string }>(env, upstream, 'POST', `/tool_router/session/${encodeURIComponent(ref.s)}/link`, { toolkit })
      if (!r.data) return fail(r.error ?? 'Couldn’t start the sign-in', r.status)
      return json({ redirectUrl: r.data.redirect_url, accountId: r.data.connected_account_id }, 201)
    }
  }

  if (first === 'accounts' && parts.length === 1 && request.method === 'GET') {
    const r = await accountsOf(env, upstream, userId)
    return r.ok ? json({ items: r.items }) : fail(r.error, r.status)
  }

  if (first === 'accounts' && second && parts.length === 2) {
    if (!ACCOUNT.test(second)) return fail('Unknown account', 400)
    // Only the caller's own: it must be in their list.
    const mine = await accountsOf(env, upstream, userId)
    if (!mine.ok) return fail(mine.error, mine.status)
    const found = mine.items.find((a) => a.id === second)
    if (!found) return fail('Not your account', 404)
    if (request.method === 'GET') return json(found)
    if (request.method === 'DELETE') {
      const r = await composio(env, upstream, 'DELETE', `/connected_accounts/${encodeURIComponent(second)}`)
      return r.error ? fail(r.error, r.status) : json({ ok: true })
    }
  }

  if (first === 'tools' && second === 'important' && parts.length === 2 && request.method === 'GET') {
    const toolkit = url.searchParams.get('toolkit') ?? ''
    if (!TOOLKIT.test(toolkit)) return fail('Unknown app', 400)
    const r = await composio<{ items?: { slug?: string; is_deprecated?: boolean; deprecated?: { is_deprecated?: boolean } }[] }>(
      env,
      upstream,
      'GET',
      `/tools?toolkit_slug=${encodeURIComponent(toolkit)}&important=true&limit=${MAX_PRELOAD}&toolkit_versions=latest`
    )
    if (!r.data) return fail(r.error ?? 'Couldn’t read tools', r.status)
    const tools = (r.data.items ?? [])
      .filter((t) => t.slug && t.is_deprecated !== true && t.deprecated?.is_deprecated !== true)
      .map((t) => t.slug as string)
    return json({ tools })
  }

  return fail('Not found', 404)
}

export default {
  fetch: (request: Request, env: Env): Promise<Response> => handle(request, env)
}
