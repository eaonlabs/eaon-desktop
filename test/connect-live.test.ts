import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { handle, type Env } from '../cloud/connect/src/index'
import { composioHeaders, hostedBackend, newDeviceKey } from '../src/main/composio'

/**
 * Eaon Connect's code (cloud/connect) in-process against the real Composio:
 * needs COMPOSIO_API_KEY and skips without it. A fresh install, no key of its
 * own: it opens sessions, makes a sign-in link and talks MCP through the
 * Worker's proxy. Everything it makes is removed.
 */

const KEY = process.env.COMPOSIO_API_KEY ?? ''
const live = { skip: !KEY && 'set COMPOSIO_API_KEY to run against Composio' }
const BASE = 'https://connect.test'

test('live: a fresh install, no key of its own, through Eaon Connect to Composio', live, async () => {
  const env: Env = { COMPOSIO_API_KEY: KEY, DEVICE_SALT: `live-test-${Date.now()}`, PUBLIC_URL: BASE }
  const viaWorker = (async (input: string | URL | Request, init?: RequestInit) => handle(new Request(String(input), init), env)) as typeof fetch
  const device = newDeviceKey()
  const backend = hostedBackend(device, viaWorker, BASE)
  const made: string[] = []
  try {
    assert.deepEqual(await backend.accounts(), [], 'a new install has nothing signed in')

    // A sign-in link for Gmail, made through the Worker and never finished.
    const linkSession = await backend.createSession()
    made.push(linkSession.sessionId)
    const link = await backend.link(linkSession.sessionId, 'gmail')
    assert.match(link.redirectUrl, /^https:\/\//)
    const pending = await backend.account(link.accountId)
    console.log(`gmail link: ${new URL(link.redirectUrl).host}, account ${pending.status} (${pending.toolkit})`)
    assert.equal(pending.toolkit, 'gmail')
    await backend.deleteAccount(link.accountId)

    // GitHub's own session, its tools offered directly, and MCP through the proxy.
    const preload = await backend.importantTools('github')
    assert.ok(preload.length > 0)
    const app = await backend.createSession('github', preload)
    made.push(app.sessionId)
    const client = new Client({ name: 'eaon-connect-live', version: '1.0.0' })
    await client.connect(
      new StreamableHTTPClientTransport(new URL(app.mcpUrl), { requestInit: { headers: composioHeaders(app.mcpUrl, undefined, device, BASE) }, fetch: viaWorker })
    )
    const { tools } = await client.listTools()
    await client.close()
    const direct = tools.filter((t) => t.name.startsWith('GITHUB_'))
    console.log(`github through the proxy: ${tools.length} tools, ${direct.length} direct, ${direct.filter((t) => t.annotations?.readOnlyHint).length} read-only`)
    assert.equal(direct.length, preload.length)

    // Another install can't touch it.
    const other = hostedBackend(newDeviceKey(), viaWorker, BASE)
    await assert.rejects(other.deleteSession(app.sessionId), /Not your session/)
  } finally {
    await Promise.all(made.map((id) => backend.deleteSession(id).catch(() => {})))
  }
})
