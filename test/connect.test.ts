import { test } from 'node:test'
import assert from 'node:assert/strict'
import { handle, openSession, sessionBody, sessionToken, userFor, type Env } from '../cloud/connect/src/index'
import {
  composioHeaders,
  connectComposioApp,
  disconnectComposioApp,
  hostedBackend,
  isConnectUrl,
  newDeviceKey,
  type ComposioDeps,
  type ComposioSaved
} from '../src/main/composio'

/**
 * Eaon Connect (cloud/connect) run in-process against a fake Composio, driven
 * by the app's own hosted backend: what one install can reach, and what it
 * can't.
 */

const BASE = 'https://connect.test'
const ENV: Env = { COMPOSIO_API_KEY: 'ak_eaon_project', DEVICE_SALT: 'salt-for-tests-0123456789abcdef', PUBLIC_URL: BASE }

interface UpCall {
  method: string
  url: string
  key: string | null
  auth: string | null
  body: unknown
}

/** A fake Composio holding accounts per user, as the real one does. */
function fakeComposio() {
  const calls: UpCall[] = []
  const accounts: { id: string; user: string; toolkit: string; status: string }[] = []
  let sessions = 0
  let nextAccount = 0
  const sessionUser = new Map<string, string>()
  const upstream = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input))
    const headers = new Headers(init?.headers)
    const raw = init?.body ? (typeof init.body === 'string' ? init.body : new TextDecoder().decode(init.body as ArrayBuffer)) : ''
    const body = raw ? JSON.parse(raw) : undefined
    calls.push({ method: init?.method ?? 'GET', url: url.href, key: headers.get('x-api-key'), auth: headers.get('authorization'), body })
    if (headers.get('x-api-key') !== ENV.COMPOSIO_API_KEY) return Response.json({ error: { message: 'Invalid API key' } }, { status: 401 })
    const path = url.pathname.replace('/api/v3.1', '')
    const method = init?.method ?? 'GET'
    if (method === 'POST' && path === '/tool_router/session') {
      const id = `trs_${++sessions}`
      sessionUser.set(id, body.user_id)
      return Response.json({ session_id: id, mcp: { type: 'http', url: `https://backend.composio.dev/tool_router/${id}/mcp` } }, { status: 201 })
    }
    const link = /^\/tool_router\/session\/([^/]+)\/link$/.exec(path)
    if (method === 'POST' && link) {
      const id = `ca_${++nextAccount}`
      accounts.push({ id, user: sessionUser.get(link[1])!, toolkit: body.toolkit, status: 'ACTIVE' })
      return Response.json({ redirect_url: `https://connect.composio.dev/link/lk_${id}`, connected_account_id: id }, { status: 201 })
    }
    if (method === 'DELETE' && /^\/tool_router\/session\//.test(path)) return Response.json({})
    if (method === 'GET' && path === '/connected_accounts') {
      const user = url.searchParams.get('user_ids')
      return Response.json({ items: accounts.filter((a) => a.user === user).map((a) => ({ id: a.id, status: a.status, toolkit: { slug: a.toolkit } })) })
    }
    const one = /^\/connected_accounts\/([^/]+)$/.exec(path)
    if (one && method === 'DELETE') {
      accounts.splice(accounts.findIndex((a) => a.id === one[1]), 1)
      return Response.json({ success: true })
    }
    if (method === 'GET' && path === '/tools') return Response.json({ items: [{ slug: 'GMAIL_FETCH_EMAILS', deprecated: { is_deprecated: false } }, { slug: 'GMAIL_SEND_EMAIL' }] })
    if (/^\/tool_router\/trs_\d+\/mcp$/.test(url.pathname)) {
      return new Response('{"jsonrpc":"2.0","id":1,"result":{}}', { headers: { 'content-type': 'application/json', 'mcp-session-id': 'm-1', 'set-cookie': 'x=1' } })
    }
    return Response.json({ error: { message: 'Not found' } }, { status: 404 })
  }) as typeof fetch
  return { upstream, calls, accounts }
}

/** The app's fetch, pointed at the Worker in-process. */
const worker = (upstream: typeof fetch, env: Env = ENV) =>
  (async (input: string | URL | Request, init?: RequestInit) => handle(new Request(String(input), init), env, upstream)) as typeof fetch

const req = (http: typeof fetch, path: string, device: string | null, init: RequestInit = {}) =>
  http(`${BASE}${path}`, { ...init, headers: { ...(device ? { authorization: `Bearer ${device}` } : {}), ...(init.headers as Record<string, string>) } })

function hostedDeps(http: typeof fetch, device: string): ComposioDeps & { saved: () => ComposioSaved } {
  let saved: ComposioSaved = {}
  return { fetch: http, key: () => undefined, setKey: () => {}, device: () => device, connectUrl: BASE, load: () => saved, save: (s) => (saved = { ...s }), saved: () => saved }
}

test('no device key, a malformed one, or Eaon Connect not set up: nothing reaches Composio', async () => {
  const { upstream, calls } = fakeComposio()
  const http = worker(upstream)
  assert.equal((await req(http, '/v1/accounts', null)).status, 401)
  assert.equal((await req(http, '/v1/accounts', 'eaonc1_short')).status, 401)
  assert.equal((await handle(new Request(`${BASE}/v1/accounts`, { headers: { authorization: `Bearer ${newDeviceKey()}` } }), { ...ENV, COMPOSIO_API_KEY: '' }, upstream)).status, 503)
  assert.equal(calls.length, 0)
})

test('each device key is its own Composio user, stable and unguessable', async () => {
  const a = newDeviceKey()
  assert.match(a, /^eaonc1_[A-Za-z0-9_-]{43}$/)
  assert.equal(await userFor(ENV, a), await userFor(ENV, a))
  assert.notEqual(await userFor(ENV, a), await userFor(ENV, newDeviceKey()))
  assert.notEqual(await userFor(ENV, a), await userFor({ ...ENV, DEVICE_SALT: 'another salt' }, a))
  assert.match(await userFor(ENV, a), /^eaon-[0-9a-f]{32}$/)
})

test('a session token only opens for the user it was made for, and never points off composio.dev', async () => {
  const token = await sessionToken(ENV, 'eaon-a', { s: 'trs_1', u: 'https://backend.composio.dev/tool_router/trs_1/mcp' })
  assert.deepEqual(await openSession(ENV, 'eaon-a', token), { s: 'trs_1', u: 'https://backend.composio.dev/tool_router/trs_1/mcp' })
  assert.equal(await openSession(ENV, 'eaon-b', token), null)
  const [payload] = token.split('.')
  assert.equal(await openSession(ENV, 'eaon-a', `${payload}.forged`), null)
  const offsite = await sessionToken(ENV, 'eaon-a', { s: 'trs_1', u: 'https://evil.example/mcp' })
  assert.equal(await openSession(ENV, 'eaon-a', offsite), null)
})

test('the session body is Eaon’s: the caller’s user, no remote sandbox, no instant accounts', () => {
  assert.deepEqual(sessionBody('eaon-a', undefined, []), { user_id: 'eaon-a', workbench: { enable: false }, instant: false, manage_connections: { enable: true } })
  assert.deepEqual(sessionBody('eaon-a', 'gmail', ['GMAIL_FETCH_EMAILS']), {
    user_id: 'eaon-a',
    workbench: { enable: false },
    instant: false,
    toolkits: { enable: ['gmail'] },
    manage_connections: { enable: false },
    preload: { tools: ['GMAIL_FETCH_EMAILS'] }
  })
})

test('end to end: an install connects Gmail with no key of its own, and its MCP goes through Eaon Connect', async () => {
  const { upstream, calls } = fakeComposio()
  const http = worker(upstream)
  const device = newDeviceKey()
  const deps = hostedDeps(http, device)
  const opened: string[] = []
  const result = await connectComposioApp(deps, 'gmail', 'gmail', { open: (url) => void opened.push(url), pollMs: 1 })
  assert.equal(result.ok, true)
  assert.ok(result.ok && isConnectUrl(result.mcpUrl, BASE) && result.mode === 'hosted')
  assert.equal(opened.length, 1)
  assert.match(opened[0], /^https:\/\/connect\.composio\.dev\//)
  // Everything Composio saw carried Eaon's key and the caller's own user, never the device key.
  const user = await userFor(ENV, device)
  assert.ok(calls.every((c) => c.key === ENV.COMPOSIO_API_KEY && c.auth === null))
  for (const c of calls.filter((c) => c.method === 'POST' && c.url.endsWith('/tool_router/session'))) assert.equal((c.body as { user_id: string }).user_id, user)
  const appBody = calls.filter((c) => c.url.endsWith('/tool_router/session')).pop()!.body as Record<string, unknown>
  assert.deepEqual(appBody.preload, { tools: ['GMAIL_FETCH_EMAILS', 'GMAIL_SEND_EMAIL'] })
  assert.equal(deps.saved().apps?.gmail.mode, 'hosted')

  // The MCP traffic: proxied to Composio with Eaon's key; the bearer and cookies don't cross.
  assert.ok(result.ok)
  const headers = composioHeaders(result.mcpUrl, undefined, device, BASE)
  assert.deepEqual(headers, { authorization: `Bearer ${device}` })
  const mcp = await http(result.mcpUrl, { method: 'POST', headers: { ...headers, 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-06-18' }, body: '{"jsonrpc":"2.0","id":1,"method":"initialize"}' })
  assert.equal(mcp.status, 200)
  assert.equal(mcp.headers.get('mcp-session-id'), 'm-1')
  assert.equal(mcp.headers.get('set-cookie'), null)
  const mcpCall = calls[calls.length - 1]
  assert.match(mcpCall.url, /^https:\/\/backend\.composio\.dev\/tool_router\/trs_\d+\/mcp$/)
  assert.equal(mcpCall.key, ENV.COMPOSIO_API_KEY)
  assert.equal(mcpCall.auth, null)
})

test('an app already signed in through Eaon Connect connects again without the browser', async () => {
  const { upstream } = fakeComposio()
  const http = worker(upstream)
  const device = newDeviceKey()
  await connectComposioApp(hostedDeps(http, device), 'gmail', 'gmail', { open: () => {}, pollMs: 1 })
  const opened: string[] = []
  const again = await connectComposioApp(hostedDeps(http, device), 'gmail', 'gmail', { open: (url) => void opened.push(url), pollMs: 1 })
  assert.equal(again.ok, true)
  assert.equal(opened.length, 0)
})

test('one install can’t use, link through, delete or read another’s sessions and accounts', async () => {
  const { upstream, accounts } = fakeComposio()
  const http = worker(upstream)
  const alice = newDeviceKey()
  const bob = newDeviceKey()
  const result = await connectComposioApp(hostedDeps(http, alice), 'gmail', 'gmail', { open: () => {}, pollMs: 1 })
  assert.ok(result.ok)
  const token = result.mcpUrl.split('/v1/mcp/')[1]
  const aliceAccount = accounts[0].id

  // Bob holding Alice's session token gets nowhere.
  assert.equal((await req(http, `/v1/mcp/${token}`, bob, { method: 'POST', body: '{}' })).status, 404)
  assert.equal((await req(http, `/v1/session/${token}/link`, bob, { method: 'POST', body: '{"toolkit":"gmail"}' })).status, 404)
  assert.equal((await req(http, `/v1/session/${token}`, bob, { method: 'DELETE' })).status, 404)
  // Nor with Alice's account id.
  assert.equal((await req(http, `/v1/accounts/${aliceAccount}`, bob)).status, 404)
  assert.equal((await req(http, `/v1/accounts/${aliceAccount}`, bob, { method: 'DELETE' })).status, 404)
  assert.deepEqual(await (await req(http, '/v1/accounts', bob)).json(), { items: [] })
  assert.equal(accounts.length, 1, 'Alice’s sign-in is still there')

  // Alice sees and removes her own.
  assert.deepEqual(await (await req(http, `/v1/accounts/${aliceAccount}`, alice)).json(), { id: aliceAccount, toolkit: 'gmail', status: 'ACTIVE' })
  await disconnectComposioApp(hostedDeps(http, alice), 'gmail', 'gmail')
  assert.equal(accounts.length, 0)
})

test('Composio refusing Eaon’s key reads as Eaon’s fault (502), never as the caller’s 401', async () => {
  const { upstream } = fakeComposio()
  const http = worker(upstream, { ...ENV, COMPOSIO_API_KEY: 'ak_revoked' })
  const res = await req(http, '/v1/accounts', newDeviceKey())
  assert.equal(res.status, 502)
})

test('inputs are checked before Composio sees them', async () => {
  const { upstream, calls } = fakeComposio()
  const http = worker(upstream)
  const d = newDeviceKey()
  assert.equal((await req(http, '/v1/session', d, { method: 'POST', body: '{"toolkit":"../admin"}' })).status, 400)
  assert.equal((await req(http, '/v1/session', d, { method: 'POST', body: JSON.stringify({ toolkit: 'gmail', preload: ['x y'] }) })).status, 400)
  assert.equal((await req(http, '/v1/session', d, { method: 'POST', body: JSON.stringify({ toolkit: 'gmail', preload: Array(61).fill('A') }) })).status, 400)
  assert.equal((await req(http, '/v1/tools/important?toolkit=GMAIL!', d)).status, 400)
  assert.equal((await req(http, '/v1/accounts/..%2F..', d)).status, 400)
  assert.equal(calls.length, 0)
})

test('the rate limit is per install', async () => {
  const { upstream } = fakeComposio()
  const seen: string[] = []
  const limited: Env = { ...ENV, LIMITER: { limit: async ({ key }) => (seen.push(key), { success: seen.length <= 1 }) } }
  const http = worker(upstream, limited)
  const d = newDeviceKey()
  assert.equal((await req(http, '/v1/accounts', d)).status, 200)
  assert.equal((await req(http, '/v1/accounts', d)).status, 429)
  assert.deepEqual(new Set(seen), new Set([await userFor(ENV, d)]))
})

test('hosted mode: the app sends its device key only to Eaon Connect', () => {
  const d = newDeviceKey()
  assert.deepEqual(composioHeaders('https://connect.eaon.dev/v1/mcp/x', undefined, d), { authorization: `Bearer ${d}` })
  assert.deepEqual(composioHeaders('https://evil.example/v1/mcp/x', undefined, d), {})
  assert.deepEqual(composioHeaders('http://connect.eaon.dev/v1/mcp/x', undefined, d), {})
  assert.deepEqual(composioHeaders('https://backend.composio.dev/x', undefined, d), {}, 'the device key never goes to Composio')
  assert.equal(hostedBackend(d).mode, 'hosted')
})
