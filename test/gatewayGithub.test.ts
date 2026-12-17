import { after, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setGatewayAppForTests } from '../src/main/gatewaySignature'
import { githubLinkUrl, noteStarChanged, resetGithubPassForTests } from '../src/main/gatewayGithub'
import { providerFetch } from '../src/main/providers/safeFetch'

/**
 * A gateway model that asks for GitHub (gateway.eaon.dev → Models → Who can use
 * it): Eaon signs in with the GitHub CLI's token once, keeps the pass the
 * gateway gives back, and tries again. A stand-in gateway and a stand-in
 * GitHub CLI on this computer; nothing reaches GitHub or the real gateway.
 */

const TOKEN = 'gho_standin_token_000000000000'
const PASS = 'eaon_gh_standin.pass'
let starred = true
/** What GitHub said at the last sign-in: like the gateway, the stand-in checks stars then, not on every request. */
let starredAtSignIn = false
const seen: { path: string; pass: string; body: string }[] = []

const server = createServer((req, res) => {
  const chunks: Buffer[] = []
  req.on('data', (chunk: Buffer) => chunks.push(chunk))
  req.on('end', () => {
    const body = Buffer.concat(chunks).toString()
    const pass = String(req.headers['x-eaon-github'] ?? '')
    seen.push({ path: req.url ?? '', pass, body })
    const json = (status: number, payload: unknown): void => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(payload))
    }
    if (req.url === '/v1/eaon/github') {
      const token = (JSON.parse(body || '{}') as { token?: string }).token
      if (token !== TOKEN) return json(401, { error: { message: "GitHub didn't accept this sign-in.", code: 'github_token_invalid' } })
      starredAtSignIn = starred
      return json(200, { pass: PASS, expires_at: Math.floor(Date.now() / 1000) + 86_400, github: { id: 7, login: 'octo' }, starred: { 'eaonlabs/eaon-desktop': starred } })
    }
    if (pass !== PASS) return json(403, { error: { message: 'Starred Only needs a GitHub account.', type: 'permission_error', param: null, code: 'github_required' } })
    if (!starredAtSignIn) return json(403, { error: { message: 'Starred Only is for people who starred eaonlabs/eaon-desktop on GitHub.', type: 'permission_error', param: null, code: 'star_required' } })
    json(200, { choices: [{ message: { content: 'hi' } }] })
  })
})
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`
process.env.EAON_FREE_GATEWAY_URL = base

// A GitHub CLI that is signed in: `gh auth token` prints the token.
const bin = mkdtempSync(join(tmpdir(), 'eaon-gh-'))
const gh = join(bin, 'gh')
writeFileSync(gh, `#!/bin/sh\n[ "$1 $2" = "auth token" ] && echo ${TOKEN}\n`)
chmodSync(gh, 0o755)

after(() => {
  server.close()
  rmSync(bin, { recursive: true, force: true })
  delete process.env.EAON_FREE_GATEWAY_URL
  delete process.env.EAON_GH_BIN
})

beforeEach(() => {
  setGatewayAppForTests(null)
  resetGithubPassForTests()
  process.env.EAON_GH_BIN = gh
  starred = true
  starredAtSignIn = false
  seen.length = 0
})

const chat = (): Promise<Response> => providerFetch(`${base}/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"model":"starred-only"}' })

test('where the gateway signs people in: beside its /v1 routes', () => {
  assert.equal(githubLinkUrl('https://gateway.eaon.dev/v1/chat/completions'), 'https://gateway.eaon.dev/v1/eaon/github')
  assert.equal(githubLinkUrl('http://127.0.0.1:9/base/v1/models'), 'http://127.0.0.1:9/base/v1/eaon/github')
  assert.equal(githubLinkUrl('https://example.com/other'), null)
})

test('a model that asks for GitHub: Eaon signs in once with the GitHub CLI, then the pass goes along', async () => {
  const first = await chat()
  assert.equal(first.status, 200)
  assert.deepEqual(seen.map((r) => [r.path, r.pass]), [['/v1/chat/completions', ''], ['/v1/eaon/github', ''], ['/v1/chat/completions', PASS]])
  // The token went to the sign-in only.
  assert.ok(seen.filter((r) => r.path !== '/v1/eaon/github').every((r) => !r.body.includes(TOKEN) && !r.pass.includes(TOKEN)))
  seen.length = 0
  assert.equal((await chat()).status, 200)
  assert.deepEqual(seen.map((r) => [r.path, r.pass]), [['/v1/chat/completions', PASS]], 'the next request carries the pass at once')
})

test('without a GitHub CLI, the refusal comes back as it is, with nothing sent', async () => {
  process.env.EAON_GH_BIN = join(bin, 'missing-gh')
  const response = await chat()
  assert.equal(response.status, 403)
  assert.match(await response.text(), /github_required/)
  assert.deepEqual(seen.map((r) => r.path), ['/v1/chat/completions'])
})

test('a star asked for: no new sign-in on every request, but one right after starring', async () => {
  starred = false
  const refused = await chat()
  assert.equal(refused.status, 403)
  assert.match(await refused.text(), /star_required/)
  seen.length = 0
  // Asked again a moment later, nothing new to learn: no sign-in.
  assert.equal((await chat()).status, 403)
  assert.deepEqual(seen.map((r) => r.path), ['/v1/chat/completions'])
  // Starred through the app: the next request signs in again and gets through.
  starred = true
  noteStarChanged()
  seen.length = 0
  assert.equal((await chat()).status, 200)
  assert.deepEqual(seen.map((r) => r.path), ['/v1/chat/completions', '/v1/eaon/github', '/v1/chat/completions'])
})

test('requests waiting on a sign-in share one', async () => {
  const answers = await Promise.all([chat(), chat(), chat()])
  assert.deepEqual(answers.map((r) => r.status), [200, 200, 200])
  assert.equal(seen.filter((r) => r.path === '/v1/eaon/github').length, 1)
})
