import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  COMPOSIO_API,
  appSession,
  composioHeaders,
  connectComposio,
  connectComposioApp,
  disconnectComposio,
  disconnectComposioApp,
  ensureComposioAccount,
  isComposioUrl,
  visibleConnections,
  type ComposioDeps,
  type ComposioSaved
} from '../src/main/composio'
import { MCP_CATALOG, mcpCatalogEntry } from '../src/shared/mcpCatalog'
import { repairMcpServers } from '../src/main/storeRepair'

/** Composio (main/composio.ts) against a fake of its REST API, and the catalog's Composio entries. */

interface Call {
  method: string
  path: string
  key: string | null
  body: Record<string, unknown> | undefined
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
const accounts = (items: unknown[]) => on('GET', /^\/connected_accounts\?/, () => ({ body: { items } }))

/* --------------------------------------------------------------- the key */

test('a key is checked by opening the any-app session with it, and kept only then', async () => {
  const { http, calls } = fake([on('POST', '/tool_router/session', () => SESSION())])
  const d = deps(http)
  const url = await connectComposio(d, 'ak_good')
  assert.equal(url, 'https://backend.composio.dev/tool_router/trs_1/mcp')
  assert.equal(d.vault.key, 'ak_good')
  assert.equal(d.saved.sessionId, 'trs_1')
  assert.match(d.saved.userId ?? '', /^eaon-[0-9a-f-]{36}$/)
  assert.equal(calls[0].key, 'ak_good')
  const body = calls[0].body!
  assert.equal(body.user_id, d.saved.userId)
  assert.deepEqual(body.manage_connections, { enable: true }, 'the agent can still connect an app with no row')
  assert.deepEqual(body.workbench, { enable: false }, 'no remote code sandbox')
  assert.equal(body.instant, false, 'no pay-per-call instant accounts')
  assert.equal(body.toolkits, undefined, 'every app')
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
})

test('the key is only ever sent to Composio’s own HTTPS hosts', () => {
  assert.deepEqual(composioHeaders('https://backend.composio.dev/tool_router/x/mcp', 'ak'), { 'x-api-key': 'ak' })
  assert.deepEqual(composioHeaders('https://evil.example/mcp', 'ak'), {})
  assert.deepEqual(composioHeaders('http://backend.composio.dev/x', 'ak'), {})
  assert.deepEqual(composioHeaders('https://composio.dev.evil.example/x', 'ak'), {})
  assert.deepEqual(composioHeaders('https://backend.composio.dev/x', undefined), {})
  assert.equal(isComposioUrl('not a url'), false)
})

/* --------------------------------------------------------------- one app */

const SAVED: ComposioSaved = { userId: 'eaon-u1', sessionId: 'trs_1', mcpUrl: 'https://backend.composio.dev/tool_router/trs_1/mcp' }

test('connecting Gmail: sign-in in the browser, then a session of its own with its important tools offered directly', async () => {
  const statuses = ['INITIATED', 'ACTIVE']
  const { http, calls } = fake([
    accounts([]),
    on('POST', '/tool_router/session/trs_1/link', () => ({ status: 201, body: { redirect_url: 'https://connect.composio.dev/link/lk_1', connected_account_id: 'ca_9' } })),
    on('GET', '/connected_accounts/ca_9', () => ({ body: { id: 'ca_9', status: statuses.shift(), toolkit: { slug: 'gmail' } } })),
    on('GET', /^\/tools\?toolkit_slug=gmail&important=true/, () => ({
      body: {
        items: [
          // As Composio sends them: `deprecated` is an object, not a flag (a truthy check once dropped every tool).
          { slug: 'GMAIL_FETCH_EMAILS', is_deprecated: false, deprecated: { displayName: 'Fetch emails', is_deprecated: false } },
          { slug: 'GMAIL_SEND_EMAIL', deprecated: { is_deprecated: false } },
          { slug: 'GMAIL_OLD', is_deprecated: true },
          { slug: 'GMAIL_OLDER', deprecated: { is_deprecated: true } }
        ]
      }
    })),
    on('POST', '/tool_router/session', () => SESSION(7))
  ])
  const d = deps(http, 'ak', SAVED)
  const opened: string[] = []
  const result = await connectComposioApp(d, 'gmail', 'gmail', { open: (url) => void opened.push(url), pollMs: 1 })
  assert.deepEqual(result, { ok: true, mcpUrl: 'https://backend.composio.dev/tool_router/trs_7/mcp', mode: 'direct' })
  assert.deepEqual(opened, ['https://connect.composio.dev/link/lk_1'])
  const body = calls.find((c) => c.method === 'POST' && c.path === '/tool_router/session')!.body
  assert.deepEqual(body, appSession('eaon-u1', 'gmail', ['GMAIL_FETCH_EMAILS', 'GMAIL_SEND_EMAIL']))
  assert.deepEqual(body!.toolkits, { enable: ['gmail'] }, 'that app only')
  assert.deepEqual(body!.manage_connections, { enable: false }, 'Eaon handles its connection')
  assert.deepEqual(body!.workbench, { enable: false })
  assert.equal(body!.instant, false)
  assert.deepEqual(d.saved.apps?.gmail, { toolkit: 'gmail', sessionId: 'trs_7', mcpUrl: 'https://backend.composio.dev/tool_router/trs_7/mcp', mode: 'direct' })
  assert.equal(d.saved.sessionId, 'trs_1', 'the any-app session is kept')
})

test('an app already signed in at Composio connects without opening the browser', async () => {
  const { http } = fake([
    accounts([{ id: 'ca_1', status: 'ACTIVE', toolkit: { slug: 'GITHUB' } }]),
    on('GET', /^\/tools\?/, () => ({ body: { items: [] } })),
    on('POST', '/tool_router/session', () => SESSION(3))
  ])
  const opened: string[] = []
  const result = await connectComposioApp(deps(http, 'ak', SAVED), 'github', 'github', { open: (url) => void opened.push(url) })
  assert.equal(result.ok, true)
  assert.equal(opened.length, 0)
})

test('a preload list Composio rejects is dropped, and the app still connects', async () => {
  const bodies: Record<string, unknown>[] = []
  const { http } = fake([
    accounts([{ id: 'ca_1', status: 'ACTIVE', toolkit: { slug: 'slack' } }]),
    on('GET', /^\/tools\?/, () => ({ body: { items: [{ slug: 'SLACK_RENAMED_TOOL' }] } })),
    on('POST', '/tool_router/session', (call) => {
      bodies.push(call.body!)
      return call.body!.preload ? { status: 400, body: { error: { message: 'Invalid tool slug' } } } : SESSION(4)
    })
  ])
  const result = await connectComposioApp(deps(http, 'ak', SAVED), 'slack', 'slack', { open: () => {} })
  assert.equal(result.ok, true)
  assert.equal(bodies.length, 2)
  assert.equal(bodies[1].preload, undefined)
})

test('reconnecting an app replaces its old session', async () => {
  const { http, calls } = fake([
    accounts([{ id: 'ca_1', status: 'ACTIVE', toolkit: { slug: 'notion' } }]),
    on('GET', /^\/tools\?/, () => ({ body: { items: [] } })),
    on('POST', '/tool_router/session', () => SESSION(9)),
    on('DELETE', '/tool_router/session/trs_old', () => ({ body: {} }))
  ])
  const d = deps(http, 'ak', { ...SAVED, apps: { notion: { toolkit: 'notion', sessionId: 'trs_old', mcpUrl: 'https://backend.composio.dev/o' } } })
  await connectComposioApp(d, 'notion', 'notion', { open: () => {} })
  assert.equal(d.saved.apps?.notion.sessionId, 'trs_9')
  await new Promise((resolve) => setTimeout(resolve, 5))
  assert.ok(calls.some((c) => c.method === 'DELETE' && c.path === '/tool_router/session/trs_old'))
})

test('Cancel stops waiting and removes the half-made account', async () => {
  const controller = new AbortController()
  const { http, calls } = fake([
    accounts([]),
    on('POST', '/tool_router/session/trs_1/link', () => ({ status: 201, body: { redirect_url: 'https://connect.composio.dev/link/lk_2', connected_account_id: 'ca_2' } })),
    on('GET', '/connected_accounts/ca_2', () => {
      controller.abort()
      return { body: { id: 'ca_2', status: 'INITIATED', toolkit: { slug: 'gmail' } } }
    }),
    on('DELETE', '/connected_accounts/ca_2', () => ({ body: { success: true } }))
  ])
  const result = await connectComposioApp(deps(http, 'ak', SAVED), 'gmail', 'gmail', { open: () => {}, signal: controller.signal, pollMs: 1 })
  assert.deepEqual(result, { ok: false, status: 'CANCELLED' })
  await new Promise((resolve) => setTimeout(resolve, 5))
  assert.ok(calls.some((c) => c.method === 'DELETE' && c.path === '/connected_accounts/ca_2'))
  assert.ok(!calls.some((c) => c.method === 'POST' && c.path === '/tool_router/session'), 'no session for an app that never signed in')
})

test('a sign-in that fails says so', async () => {
  const { http } = fake([
    accounts([]),
    on('POST', '/tool_router/session/trs_1/link', () => ({ status: 201, body: { redirect_url: 'https://connect.composio.dev/l', connected_account_id: 'ca_3' } })),
    on('GET', '/connected_accounts/ca_3', () => ({ body: { id: 'ca_3', status: 'FAILED', toolkit: { slug: 'gmail' } } }))
  ])
  const result = await ensureComposioAccount(deps(http, 'ak', SAVED), 'gmail', { open: () => {}, pollMs: 1 })
  assert.equal(result.ok, false)
  assert.equal(result.status, 'FAILED')
})

test('a lost any-app session is replaced once, then the sign-in link works', async () => {
  let links = 0
  const { http } = fake([
    accounts([]),
    on('POST', '/tool_router/session/trs_1/link', () => (links++, { status: 404, body: { error: { message: 'Session not found' } } })),
    on('POST', '/tool_router/session', () => SESSION(2)),
    on('POST', '/tool_router/session/trs_2/link', () => ({ status: 201, body: { redirect_url: 'https://connect.composio.dev/l', connected_account_id: 'ca_4' } })),
    on('GET', '/connected_accounts/ca_4', () => ({ body: { id: 'ca_4', status: 'ACTIVE', toolkit: { slug: 'gmail' } } }))
  ])
  const d = deps(http, 'ak', SAVED)
  assert.deepEqual(await ensureComposioAccount(d, 'gmail', { open: () => {}, pollMs: 1 }), { ok: true, status: 'ACTIVE' })
  assert.equal(links, 1)
  assert.equal(d.saved.sessionId, 'trs_2')
  assert.equal(d.saved.userId, 'eaon-u1', 'same user')
})

test('an app with no auth config at Composio gets an error the user can act on', async () => {
  const { http } = fake([accounts([]), on('POST', '/tool_router/session/trs_1/link', () => ({ status: 404, body: { error: { message: 'No auth config exists for the toolkit' } } }))])
  await assert.rejects(ensureComposioAccount(deps(http, 'ak', SAVED), 'someapp', { open: () => {} }), /no ready-made sign-in for “someapp”/)
})

test('without a key nothing is called', async () => {
  const { http, calls } = fake([])
  await assert.rejects(connectComposioApp(deps(http), 'gmail', 'gmail', { open: () => {} }), /Connect Composio first/)
  assert.equal(calls.length, 0)
})

test('disconnecting one app removes its session and its sign-in at Composio, and nothing else', async () => {
  const { http, calls } = fake([
    accounts([
      { id: 'ca_g', status: 'ACTIVE', toolkit: { slug: 'gmail' } },
      { id: 'ca_s', status: 'ACTIVE', toolkit: { slug: 'slack' } }
    ]),
    on('DELETE', /^\/tool_router\/session\//, () => ({ body: {} })),
    on('DELETE', /^\/connected_accounts\//, () => ({ body: { success: true } }))
  ])
  const d = deps(http, 'ak', {
    ...SAVED,
    apps: {
      gmail: { toolkit: 'gmail', sessionId: 'trs_g', mcpUrl: 'https://backend.composio.dev/g' },
      slack: { toolkit: 'slack', sessionId: 'trs_s', mcpUrl: 'https://backend.composio.dev/s' }
    }
  })
  await disconnectComposioApp(d, 'gmail', 'gmail')
  const deleted = calls.filter((c) => c.method === 'DELETE').map((c) => c.path)
  assert.deepEqual(deleted.sort(), ['/connected_accounts/ca_g', '/tool_router/session/trs_g'])
  assert.deepEqual(Object.keys(d.saved.apps ?? {}), ['slack'])
})

test('disconnecting Composio ends every session, keeps the user’s sign-ins, and names the apps to remove', async () => {
  const { http, calls } = fake([on('DELETE', /^\/tool_router\/session\//, () => ({ body: {} }))])
  const d = deps(http, 'ak', { ...SAVED, apps: { gmail: { toolkit: 'gmail', sessionId: 'trs_g', mcpUrl: 'https://backend.composio.dev/g' } } })
  assert.deepEqual(await disconnectComposio(d), ['gmail'])
  assert.deepEqual(calls.map((c) => `${c.method} ${c.path}`).sort(), ['DELETE /tool_router/session/trs_1', 'DELETE /tool_router/session/trs_g'])
  assert.equal(d.vault.key, '')
  assert.deepEqual(d.saved, { userId: 'eaon-u1' }, 'same Composio user next time, so the sign-ins come back')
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

/* --------------------------------------------------------------- the catalog */

test('the catalog: Composio-only apps, direct apps with a Composio route, and the rest left as they were', () => {
  const composio = mcpCatalogEntry('composio')!
  assert.equal(composio.tokenHeader, 'x-api-key')
  assert.equal(composio.sessionEndpoint, true)
  const only = MCP_CATALOG.filter((e) => e.authMode === 'composio')
  assert.ok(only.length >= 20)
  for (const entry of only) {
    assert.ok(entry.composio, `${entry.id} has a toolkit`)
    assert.ok(isComposioUrl(entry.endpoint), `${entry.id}'s endpoint is Composio's`)
  }
  assert.ok(['gmail', 'googlecalendar', 'outlook'].every((id) => mcpCatalogEntry(id)?.authMode === 'composio'))
  // Both routes: the vendor's own server is still there.
  for (const id of ['github', 'slack', 'notion', 'linear', 'stripe']) {
    const entry = mcpCatalogEntry(id)!
    assert.equal(entry.composio, id)
    assert.notEqual(entry.authMode, 'composio')
    assert.ok(!isComposioUrl(entry.endpoint))
  }
  // Brokers keep their own server and their trading rules; public docs need no sign-in at all.
  for (const entry of MCP_CATALOG.filter((e) => e.category === 'trading' || e.authMode === 'none')) assert.equal(entry.composio, undefined, entry.id)
  const slugs = MCP_CATALOG.filter((e) => e.composio).map((e) => e.composio)
  assert.equal(new Set(slugs).size, slugs.length, 'one plugin per toolkit')
})

test('a row’s `via` survives the store’s repair only as "composio"', () => {
  const row = { id: 'plugin-gmail', name: 'Gmail', transport: 'http', command: '', args: [], env: {}, url: 'https://backend.composio.dev/x', enabled: true, official: true, pluginId: 'gmail' }
  assert.equal(repairMcpServers([{ ...row, via: 'composio' }])?.value[0].via, 'composio')
  assert.equal(repairMcpServers([{ ...row, via: 'elsewhere' }])?.value[0].via, undefined)
})
