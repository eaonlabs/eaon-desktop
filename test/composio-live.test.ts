import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { COMPOSIO_API, appSession, composioClient, connectComposio, disconnectComposio, type ComposioDeps, type ComposioSaved } from '../src/main/composio'
import { MCP_CATALOG } from '../src/shared/mcpCatalog'

/**
 * Composio for real: needs COMPOSIO_API_KEY (a project API key) and skips
 * without it. Uses a throwaway Composio user and removes what it makes.
 */

const KEY = process.env.COMPOSIO_API_KEY ?? ''
const live = { skip: !KEY && 'set COMPOSIO_API_KEY to run against Composio' }

function memoryDeps(): ComposioDeps & { saved: () => ComposioSaved } {
  let key: string | undefined
  let saved: ComposioSaved = { userId: `eaon-live-test-${Date.now()}` }
  return { key: () => key, setKey: (v) => (key = v || undefined), load: () => saved, save: (s) => (saved = { ...s }), saved: () => saved }
}

async function mcpTools(url: string) {
  const client = new Client({ name: 'eaon-live-test', version: '1.0.0' })
  // The key in x-api-key, exactly as mcp.ts sends it for a Composio row.
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { 'x-api-key': KEY } } }))
  const { tools } = await client.listTools()
  await client.close()
  return tools
}

test('live: every app the catalog sends through Composio has Composio-managed sign-in', live, async () => {
  const entries = MCP_CATALOG.filter((e) => e.composio)
  const missing: string[] = []
  for (const entry of entries) {
    const res = await fetch(`${COMPOSIO_API}/toolkits/${entry.composio}`, { headers: { 'x-api-key': KEY } })
    const body = res.ok ? ((await res.json()) as { composio_managed_auth_schemes?: string[] }) : {}
    if ((body.composio_managed_auth_schemes ?? []).length === 0) missing.push(`${entry.id}→${entry.composio} (${res.status})`)
  }
  console.log(`${entries.length - missing.length}/${entries.length} catalog apps have Composio-managed sign-in`)
  assert.deepEqual(missing, [])
})

test('live: the any-app session, one app’s own session, and a sign-in link', live, async () => {
  const deps = memoryDeps()
  const anyUrl = await connectComposio(deps, KEY)
  const { sessionId, userId } = deps.saved()
  assert.ok(sessionId && userId)
  const api = composioClient(KEY)
  let appSessionId: string | undefined
  try {
    const any = (await mcpTools(anyUrl)).map((t) => t.name)
    console.log(`any-app session: ${any.join(', ')}`)
    assert.ok(any.includes('COMPOSIO_SEARCH_TOOLS') && any.includes('COMPOSIO_MANAGE_CONNECTIONS'))
    assert.ok(!any.includes('COMPOSIO_REMOTE_WORKBENCH') && !any.includes('COMPOSIO_REMOTE_BASH_TOOL'), 'no remote sandbox')

    // GitHub's own session, as connectComposioApp makes it (the user needn't be signed in to list tools).
    const preload = await api.importantTools('github')
    assert.ok(preload.length > 0)
    const app = await api.createSession(appSession(userId, 'github', preload))
    appSessionId = app.sessionId
    const tools = await mcpTools(app.mcpUrl)
    const direct = tools.filter((t) => t.name.startsWith('GITHUB_'))
    const readOnly = direct.filter((t) => t.annotations?.readOnlyHint === true)
    console.log(`github session: ${tools.length} tools, ${direct.length} direct (${readOnly.length} read-only), meta: ${tools.filter((t) => t.name.startsWith('COMPOSIO_')).map((t) => t.name).join(', ')}`)
    assert.equal(direct.length, preload.length, 'every important tool is offered directly')
    assert.ok(readOnly.length > 0 && readOnly.length < direct.length, 'reads and writes are told apart')
    assert.ok(!tools.some((t) => t.name === 'COMPOSIO_MANAGE_CONNECTIONS' || t.name.startsWith('COMPOSIO_REMOTE_')))

    // A Gmail sign-in link, made and never finished.
    const link = await api.link(sessionId, 'gmail')
    assert.match(link.redirectUrl, /^https:\/\//)
    await api.deleteAccount(link.accountId)
  } finally {
    if (appSessionId) await api.deleteSession(appSessionId).catch(() => {})
    await disconnectComposio(deps)
  }
})
