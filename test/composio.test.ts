import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  COMPOSIO_API,
  composioState,
  connectComposio,
  disconnectComposio,
  isComposioUrl,
  linkComposioApp,
  unlinkComposioApp,
  visibleConnections,
  type ComposioDeps,
  type ComposioSaved
} from '../src/main/composio'
import { mcpCatalogEntry } from '../src/shared/mcpCatalog'

/** Composio (main/composio.ts) against a fake of its REST API. */

interface Call {
  method: string
  path: string
  key: string | null
  body: unknown
}

type Route = (call: Call) => { status?: number; body?: unknown } | undefined

/** A fake Composio: `routes` answer in order; anything unanswered is a 404. */
function fake(routes: Route[]) {
  const calls: Call[] = []
  const http = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    assert.ok(url.startsWith(COMPOSIO_API), `only Composio is called: ${url}`)
    const call: Call = {
      method: init?.method ?? 'GET',
      path: url.slice(COMPOSIO_API.length),
      key: new Headers(init?.headers).get('x-api-key'),
      body: init?.body ? JSON.parse(String(init.body)) : undefined
    }
    calls.push(call)
    for (const route of routes) {
      const answer = route(call)
      if (answer) return new Response(answer.body === undefined ? '' : JSON.stringify(answer.body), { status: answer.status ?? 200 })
    }
    return new Response(JSON.stringify({ error: { message: 'Not found' } }), { status: 404 })
  }) as typeof fetch
  return { http, calls }
}

function deps(http: typeof fetch, key?: string, saved: ComposioSaved = {}): ComposioDeps & { vault: { key?: string }; saved: ComposioSaved } {
  const state = { vault: { key }, saved: { ...saved } }
  return {
    fetch: http,
    key: () => state.vault.key || undefined,
    setKey: (value) => (state.vault.key = value),
    load: () => state.saved,
    save: (next) => (state.saved = { ...next }),
    get vault() {
      return state.vault
    },
    get saved() {
      return state.saved
    }
  }
}

const SESSION = (n = 1) => ({ status: 201, body: { session_id: `trs_${n}`, mcp: { type: 'http', url: `https://backend.composio.dev/tool_router/trs_${n}/mcp` } } })
const on = (method: string, path: string | RegExp, answer: (call: Call) => { status?: number; body?: unknown }): Route => (call) =>
  call.method === method && (typeof path === 'string' ? call.path === path : path.test(call.path)) ? answer(call) : undefined

test('a key is checked by opening a session with it, and kept only then', async () => {
  const { http, calls } = fake([on('POST', '/tool_router/session', () => SESSION())])
  const d = deps(http)
  const url = await connectComposio(d, 'ak_good')
  assert.equal(url, 'https://backend.composio.dev/tool_router/trs_1/mcp')
  assert.equal(d.vault.key, 'ak_good')
  assert.equal(d.saved.sessionId, 'trs_1')
  assert.match(d.saved.userId ?? '', /^eaon-[0-9a-f-]{36}$/)
  assert.equal(calls[0].key, 'ak_good')
  const body = calls[0].body as Record<string, unknown>
  assert.equal(body.user_id, d.saved.userId)
  assert.deepEqual(body.manage_connections, { enable: true })
  assert.equal(body.instant, false, 'no pay-per-call instant accounts')
})

test('the Composio user stays the same across reconnects, so the accounts come back', async () => {
  const { http } = fake([on('POST', '/tool_router/session', () => SESSION())])
  const d = deps(http)
  await connectComposio(d, 'ak_1')
  const first = d.saved.userId
  await disconnectComposio(d)
  assert.equal(d.vault.key, '')
  assert.equal(d.saved.sessionId, undefined)
  await connectComposio(d, 'ak_2')
  assert.equal(d.saved.userId, first)
})

test('a refused key is not saved, and the error says where to get one', async () => {
  const { http } = fake([on('POST', '/tool_router/session', () => ({ status: 401, body: { error: { message: 'Invalid API key' } } }))])
  const d = deps(http)
  await assert.rejects(connectComposio(d, 'ak_bad'), /didn’t accept that API key.*dashboard\.composio\.dev/)
  assert.equal(d.vault.key, undefined)
  assert.equal(d.saved.sessionId, undefined)
})

test('a session address off composio.dev is refused: the key would be sent there', async () => {
  const { http } = fake([on('POST', '/tool_router/session', () => ({ status: 201, body: { session_id: 's', mcp: { url: 'https://evil.example/mcp' } } }))])
  const d = deps(http)
  await assert.rejects(connectComposio(d, 'ak_good'), /won’t send your key/)
  assert.equal(d.vault.key, undefined)
  assert.equal(isComposioUrl('https://backend.composio.dev/x'), true)
  assert.equal(isComposioUrl('http://backend.composio.dev/x'), false)
  assert.equal(isComposioUrl('https://composio.dev.evil.example/x'), false)
})

test('connections shown: one per app, the working one, never an unfinished link', () => {
  const shown = visibleConnections([
    { id: 'a', toolkit: 'gmail', status: 'EXPIRED' },
    { id: 'b', toolkit: 'gmail', status: 'ACTIVE' },
    { id: 'c', toolkit: 'slack', status: 'INITIATED' },
    { id: 'd', toolkit: 'notion', status: 'FAILED' }
  ])
  assert.deepEqual(
    shown.map((c) => `${c.toolkit}:${c.status}`),
    ['gmail:ACTIVE', 'notion:FAILED']
  )
})

test('state reads the accounts for this install’s user only', async () => {
  const { http, calls } = fake([
    on('GET', /^\/connected_accounts\?/, () => ({ body: { items: [{ id: 'ca_1', status: 'ACTIVE', toolkit: { slug: 'GMAIL' } }] } }))
  ])
  const d = deps(http, 'ak', { userId: 'eaon-u1', sessionId: 's', mcpUrl: 'https://backend.composio.dev/m' })
  const state = await composioState(d)
  assert.deepEqual(state, { connected: true, connections: [{ id: 'ca_1', toolkit: 'gmail', status: 'ACTIVE' }] })
  assert.match(calls[0].path, /user_ids=eaon-u1/)
  assert.deepEqual(await composioState(deps(http)), { connected: false, connections: [] })
})

const SAVED: ComposioSaved = { userId: 'eaon-u1', sessionId: 'trs_1', mcpUrl: 'https://backend.composio.dev/tool_router/trs_1/mcp' }

test('connecting Gmail opens Composio’s sign-in and waits until the account is active', async () => {
  const statuses = ['INITIATED', 'INITIATED', 'ACTIVE']
  const { http, calls } = fake([
    on('GET', /^\/connected_accounts\?/, () => ({ body: { items: [] } })),
    on('POST', '/tool_router/session/trs_1/link', () => ({ status: 201, body: { redirect_url: 'https://connect.composio.dev/link/lk_1', connected_account_id: 'ca_9' } })),
    on('GET', '/connected_accounts/ca_9', () => ({ body: { id: 'ca_9', status: statuses.shift(), toolkit: { slug: 'gmail' } } }))
  ])
  const opened: string[] = []
  const result = await linkComposioApp(deps(http, 'ak', SAVED), 'gmail', { open: (url) => void opened.push(url), pollMs: 1 })
  assert.deepEqual(result, { ok: true, status: 'ACTIVE' })
  assert.deepEqual(opened, ['https://connect.composio.dev/link/lk_1'])
  assert.deepEqual((calls.find((c) => c.path.endsWith('/link'))?.body as { toolkit: string }).toolkit, 'gmail')
})

test('an app that is already connected is left alone', async () => {
  const { http, calls } = fake([on('GET', /^\/connected_accounts\?/, () => ({ body: { items: [{ id: 'ca_1', status: 'ACTIVE', toolkit: { slug: 'gmail' } }] } }))])
  const opened: string[] = []
  assert.deepEqual(await linkComposioApp(deps(http, 'ak', SAVED), 'gmail', { open: (url) => void opened.push(url) }), { ok: true, status: 'ACTIVE' })
  assert.equal(opened.length, 0)
  assert.ok(!calls.some((c) => c.path.endsWith('/link')))
})

test('Cancel stops waiting and removes the half-made account', async () => {
  const controller = new AbortController()
  const { http, calls } = fake([
    on('GET', /^\/connected_accounts\?/, () => ({ body: { items: [] } })),
    on('POST', '/tool_router/session/trs_1/link', () => ({ status: 201, body: { redirect_url: 'https://connect.composio.dev/link/lk_2', connected_account_id: 'ca_2' } })),
    on('GET', '/connected_accounts/ca_2', () => {
      controller.abort()
      return { body: { id: 'ca_2', status: 'INITIATED', toolkit: { slug: 'gmail' } } }
    }),
    on('DELETE', '/connected_accounts/ca_2', () => ({ body: { success: true } }))
  ])
  const result = await linkComposioApp(deps(http, 'ak', SAVED), 'gmail', { open: () => {}, signal: controller.signal, pollMs: 1 })
  assert.deepEqual(result, { ok: false, status: 'CANCELLED' })
  await new Promise((resolve) => setTimeout(resolve, 5))
  assert.ok(calls.some((c) => c.method === 'DELETE' && c.path === '/connected_accounts/ca_2'))
})

test('a sign-in that fails says so', async () => {
  const { http } = fake([
    on('GET', /^\/connected_accounts\?/, () => ({ body: { items: [] } })),
    on('POST', '/tool_router/session/trs_1/link', () => ({ status: 201, body: { redirect_url: 'https://connect.composio.dev/l', connected_account_id: 'ca_3' } })),
    on('GET', '/connected_accounts/ca_3', () => ({ body: { id: 'ca_3', status: 'FAILED', toolkit: { slug: 'gmail' } } }))
  ])
  const result = await linkComposioApp(deps(http, 'ak', SAVED), 'gmail', { open: () => {}, pollMs: 1 })
  assert.equal(result.ok, false)
  assert.equal(result.status, 'FAILED')
})

test('a session Composio lost is replaced once, then the link works', async () => {
  let links = 0
  const { http } = fake([
    on('GET', /^\/connected_accounts\?/, () => ({ body: { items: [] } })),
    on('POST', '/tool_router/session/trs_1/link', () => (links++, { status: 404, body: { error: { message: 'Session not found' } } })),
    on('POST', '/tool_router/session', () => SESSION(2)),
    on('POST', '/tool_router/session/trs_2/link', () => ({ status: 201, body: { redirect_url: 'https://connect.composio.dev/l', connected_account_id: 'ca_4' } })),
    on('GET', '/connected_accounts/ca_4', () => ({ body: { id: 'ca_4', status: 'ACTIVE', toolkit: { slug: 'gmail' } } }))
  ])
  const d = deps(http, 'ak', SAVED)
  assert.deepEqual(await linkComposioApp(d, 'gmail', { open: () => {}, pollMs: 1 }), { ok: true, status: 'ACTIVE' })
  assert.equal(links, 1)
  assert.equal(d.saved.sessionId, 'trs_2')
  assert.equal(d.saved.userId, 'eaon-u1', 'same user')
})

test('an app with no auth config at Composio gets an error the user can act on', async () => {
  const { http } = fake([
    on('GET', /^\/connected_accounts\?/, () => ({ body: { items: [] } })),
    on('POST', '/tool_router/session/trs_1/link', () => ({ status: 404, body: { error: { message: 'No auth config exists for the toolkit' } } }))
  ])
  await assert.rejects(linkComposioApp(deps(http, 'ak', SAVED), 'someapp', { open: () => {} }), /no ready-made sign-in.*Auth Configs/)
})

test('without a key nothing is called', async () => {
  const { http, calls } = fake([])
  await assert.rejects(linkComposioApp(deps(http), 'gmail', { open: () => {} }), /Connect Composio first/)
  await assert.rejects(unlinkComposioApp(deps(http), 'ca_1'), /Connect Composio first/)
  assert.equal(calls.length, 0)
})

test('the catalog entry sends the key as x-api-key and takes its address from the session', () => {
  const entry = mcpCatalogEntry('composio')
  assert.ok(entry)
  assert.equal(entry.authMode, 'pastedToken')
  assert.equal(entry.tokenHeader, 'x-api-key')
  assert.equal(entry.sessionEndpoint, true)
  assert.ok(isComposioUrl(entry.endpoint))
})
