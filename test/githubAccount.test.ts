import { after, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setGatewayAppForTests } from '../src/main/gatewaySignature'
import { noteGithubAccountChanged, resetGithubPassForTests } from '../src/main/gatewayGithub'
import { githubAccount, githubSignInAvailable, signInToGithub, signOutOfGithub } from '../src/main/githubAccount'
import { ProviderHttpError } from '../src/main/providers/adapters/types'
import { classifyProviderError } from '../src/main/providers/errors'
import { providerFetch } from '../src/main/providers/safeFetch'
import type { ProviderAuthPrompt } from '@shared/providers'

/**
 * Eaon's own GitHub sign-in, for Eaon Lite models that ask who someone is on
 * GitHub when there's no GitHub CLI: GitHub's device flow gives Eaon a token,
 * which goes to the gateway's sign-in in place of the CLI's. A stand-in GitHub
 * and a stand-in gateway on this computer; nothing reaches either real one.
 */

const CLIENT_ID = 'Ov23-standin-client'
const EAON_TOKEN = 'gho_eaon_standin_token_0000000000'
const CLI_TOKEN = 'gho_cli_standin_token_00000000000'
const PASSES: Record<string, string> = { [EAON_TOKEN]: 'eaon_gh_eaon.pass', [CLI_TOKEN]: 'eaon_gh_cli.pass' }

/** What the stand-in GitHub says to the next poll: wait, then the token. */
let polls: string[] = []
let deviceAsked: URLSearchParams[] = []
/** Tokens the stand-in gateway's sign-in turns down (revoked on GitHub). */
const revoked = new Set<string>()
const seen: { path: string; pass: string; body: string }[] = []

const server = createServer((req, res) => {
  const chunks: Buffer[] = []
  req.on('data', (chunk: Buffer) => chunks.push(chunk))
  req.on('end', () => {
    const body = Buffer.concat(chunks).toString()
    const json = (status: number, payload: unknown): void => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(payload))
    }
    const path = req.url ?? ''
    // GitHub.
    if (path === '/github/login/device/code') {
      deviceAsked.push(new URLSearchParams(body))
      return json(200, { device_code: 'dc-1', user_code: 'WDJB-MJHT', verification_uri: `${web}/login/device`, interval: 1, expires_in: 900 })
    }
    if (path === '/github/login/oauth/access_token') {
      const next = polls.shift() ?? 'pending'
      if (next === 'token') return json(200, { access_token: EAON_TOKEN, token_type: 'bearer', scope: '' })
      return json(200, { error: next === 'pending' ? 'authorization_pending' : next })
    }
    if (path === '/github-api/user') return json(req.headers.authorization === `Bearer ${EAON_TOKEN}` ? 200 : 401, { login: 'octo', id: 7 })
    // The gateway.
    const pass = String(req.headers['x-eaon-github'] ?? '')
    seen.push({ path, pass, body })
    if (path === '/v1/eaon/github') {
      const token = (JSON.parse(body || '{}') as { token?: string }).token ?? ''
      if (!PASSES[token] || revoked.has(token)) return json(401, { error: { message: "GitHub didn't accept this sign-in.", code: 'github_token_invalid' } })
      return json(200, { pass: PASSES[token], expires_at: Math.floor(Date.now() / 1000) + 86_400, github: { id: 7, login: 'octo' }, starred: {} })
    }
    if (!Object.values(PASSES).includes(pass)) return json(403, { error: { message: 'Starred Only needs a GitHub account.', type: 'permission_error', param: null, code: 'github_required' } })
    json(200, { choices: [{ message: { content: 'hi' } }] })
  })
})
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
const web = `${origin}/github`
const base = `${origin}/v1`
process.env.EAON_FREE_GATEWAY_URL = base
process.env.EAON_GITHUB_WEB_URL = web
process.env.EAON_GITHUB_API_URL = `${origin}/github-api`

// A GitHub CLI that is signed in, with a token of its own; or none at all.
const bin = mkdtempSync(join(tmpdir(), 'eaon-gh-'))
const gh = join(bin, 'gh')
writeFileSync(gh, `#!/bin/sh\n[ "$1 $2" = "auth token" ] && echo ${CLI_TOKEN}\n`)
chmodSync(gh, 0o755)
const noGh = join(bin, 'missing-gh')

after(() => {
  server.close()
  rmSync(bin, { recursive: true, force: true })
  for (const name of ['EAON_FREE_GATEWAY_URL', 'EAON_GITHUB_WEB_URL', 'EAON_GITHUB_API_URL', 'EAON_GITHUB_CLIENT_ID', 'EAON_GH_BIN']) delete process.env[name]
})

beforeEach(() => {
  setGatewayAppForTests(null)
  resetGithubPassForTests()
  signOutOfGithub()
  process.env.EAON_GITHUB_CLIENT_ID = CLIENT_ID
  process.env.EAON_GH_BIN = noGh
  polls = []
  deviceAsked = []
  revoked.clear()
  seen.length = 0
})

const chat = (): Promise<Response> => providerFetch(`${base}/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"model":"starred-only"}' })

async function signIn(): Promise<{ login: string; prompts: ProviderAuthPrompt[] }> {
  const prompts: ProviderAuthPrompt[] = []
  polls = ['pending', 'token']
  const { login } = await signInToGithub((prompt) => prompts.push(prompt), new AbortController().signal)
  return { login, prompts }
}

test('signing in: a code to type on GitHub, no scopes asked for, and the account kept', { timeout: 20_000 }, async () => {
  const { login, prompts } = await signIn()
  assert.equal(login, 'octo')
  assert.deepEqual(prompts, [{ url: `${web}/login/device`, code: 'WDJB-MJHT', message: 'Enter this code on GitHub to sign in to Eaon.' }])
  assert.equal(deviceAsked[0].get('client_id'), CLIENT_ID)
  assert.equal(deviceAsked[0].get('scope'), null, 'public information only: no scope')
  assert.deepEqual(githubAccount(), { login: 'octo' })
  signOutOfGithub()
  assert.equal(githubAccount(), null)
})

test('without a GitHub CLI, a model that asks for GitHub gets Eaon’s own sign-in, and its token goes to the sign-in only', { timeout: 20_000 }, async () => {
  // Nobody signed in yet: the refusal comes back as it is, with nothing sent.
  const refused = await chat()
  assert.equal(refused.status, 403)
  assert.deepEqual(seen.map((r) => r.path), ['/v1/chat/completions'])

  await signIn()
  noteGithubAccountChanged()
  seen.length = 0
  assert.equal((await chat()).status, 200)
  assert.deepEqual(seen.map((r) => [r.path, r.pass]), [['/v1/chat/completions', ''], ['/v1/eaon/github', ''], ['/v1/chat/completions', PASSES[EAON_TOKEN]]])
  assert.ok(seen.filter((r) => r.path !== '/v1/eaon/github').every((r) => !r.body.includes(EAON_TOKEN) && !r.pass.includes(EAON_TOKEN)))
})

test('Eaon’s own sign-in comes before the GitHub CLI’s, which still works without it', { timeout: 20_000 }, async () => {
  process.env.EAON_GH_BIN = gh
  assert.equal((await chat()).status, 200)
  assert.match(seen.find((r) => r.path === '/v1/eaon/github')!.body, new RegExp(CLI_TOKEN), 'the CLI’s token, with no Eaon sign-in')

  await signIn()
  noteGithubAccountChanged()
  seen.length = 0
  assert.equal((await chat()).status, 200)
  assert.match(seen.find((r) => r.path === '/v1/eaon/github')!.body, new RegExp(EAON_TOKEN), 'then Eaon’s own')
})

test('a token GitHub no longer takes is forgotten, and signing out drops the pass', { timeout: 20_000 }, async () => {
  await signIn()
  revoked.add(EAON_TOKEN)
  assert.equal((await chat()).status, 403)
  assert.equal(githubAccount(), null, 'revoked on GitHub: signed out here too')

  revoked.clear()
  await signIn()
  noteGithubAccountChanged()
  assert.equal((await chat()).status, 200)
  signOutOfGithub()
  noteGithubAccountChanged()
  seen.length = 0
  assert.equal((await chat()).status, 403)
  assert.equal(seen[0].pass, '', 'no pass after signing out')
})

test('a sign-in declined on GitHub says so and keeps nothing', { timeout: 20_000 }, async () => {
  polls = ['access_denied']
  await assert.rejects(signInToGithub(() => {}, new AbortController().signal), /declined/)
  assert.equal(githubAccount(), null)
})

test('without a registered GitHub app there is no sign-in to offer, and the refusal points to the GitHub CLI', () => {
  const lite = { id: 'eaon-gateway', name: 'Eaon Lite', auth: 'none' as const, local: false, baseUrl: 'https://gateway.eaon.dev/v1' }
  const refusal = new ProviderHttpError(403, `403: ${JSON.stringify({ error: { message: 'Starred Only needs a GitHub account.', type: 'permission_error', param: null, code: 'github_required' } })}`)
  const offered = classifyProviderError(refusal, lite)
  assert.equal(offered.action, 'github-sign-in')
  assert.match(offered.message, /Sign in with GitHub, then try again/)

  process.env.EAON_GITHUB_CLIENT_ID = ''
  assert.equal(githubSignInAvailable(), false)
  const fallback = classifyProviderError(refusal, lite)
  assert.equal(fallback.action, 'retry')
  assert.match(fallback.message, /GitHub CLI \(gh auth login\)/)
})
