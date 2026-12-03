import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { COMPOSIO_API, composioClient, composioState, connectComposio, disconnectComposio, type ComposioDeps, type ComposioSaved } from '../src/main/composio'
import { COMPOSIO_APPS } from '../src/shared/composio'

/**
 * Composio for real: needs COMPOSIO_API_KEY (a project API key) and skips
 * without it. It opens a session for a throwaway user, connects to that
 * session's MCP server the way mcp.ts does, checks every app the Plugins page
 * offers exists at Composio with a ready-made sign-in, makes a Gmail sign-in
 * link without finishing it, and removes what it made.
 */

const KEY = process.env.COMPOSIO_API_KEY ?? ''
const live = { skip: !KEY && 'set COMPOSIO_API_KEY to run against Composio' }

function memoryDeps(): ComposioDeps & { saved: () => ComposioSaved } {
  let key: string | undefined
  let saved: ComposioSaved = { userId: `eaon-live-test-${Date.now()}` }
  return { key: () => key, setKey: (v) => (key = v || undefined), load: () => saved, save: (s) => (saved = { ...s }), saved: () => saved }
}

test('live: a session, its MCP tools, the apps on offer, and a Gmail sign-in link', live, async () => {
  const deps = memoryDeps()
  const mcpUrl = await connectComposio(deps, KEY)
  const { sessionId, userId } = deps.saved()
  assert.ok(sessionId && userId)
  try {
    // The MCP server, with the key in x-api-key exactly as mcp.ts sends a catalog token.
    const client = new Client({ name: 'eaon-live-test', version: '1.0.0' })
    await client.connect(new StreamableHTTPClientTransport(new URL(mcpUrl), { requestInit: { headers: { 'x-api-key': KEY } } }))
    const { tools } = await client.listTools()
    await client.close()
    const names = tools.map((t) => t.name)
    console.log(`MCP tools (${names.length}): ${names.join(', ')}`)
    assert.ok(names.length > 0)

    // Every app the Plugins page lists is a real toolkit with Composio-managed sign-in.
    for (const app of COMPOSIO_APPS) {
      const res = await fetch(`${COMPOSIO_API}/toolkits/${app.slug}`, { headers: { 'x-api-key': KEY } })
      assert.equal(res.status, 200, `${app.slug}: toolkit lookup answered ${res.status}`)
      const body = (await res.json()) as { slug?: string; composio_managed_auth_schemes?: string[]; name?: string }
      console.log(`${app.slug}: ${body.name} · managed auth ${JSON.stringify(body.composio_managed_auth_schemes)}`)
      assert.ok((body.composio_managed_auth_schemes ?? []).length > 0, `${app.slug} has no Composio-managed sign-in`)
    }

    // The accounts list for this user (nothing connected yet) and a Gmail link, never opened.
    assert.deepEqual(await composioState(deps), { connected: true, connections: [] })
    const api = composioClient(KEY)
    const link = await api.link(sessionId, 'gmail')
    assert.match(link.redirectUrl, /^https:\/\//)
    const account = await api.account(link.accountId)
    console.log(`gmail link host ${new URL(link.redirectUrl).host}; account ${account.status}`)
    assert.ok(['INITIALIZING', 'INITIATED'].includes(account.status))
    await api.deleteAccount(link.accountId)
  } finally {
    await disconnectComposio(deps)
  }
})
