import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Provider } from '@shared/types'
import { checkKeyShape } from '@shared/providers'
import { providerReadiness, resolveSelection } from '@shared/modelSelection'
import { clearProviderHealth, getProvider, noteProviderHealth, refreshModels, refreshProviderModels, removeProvider, updateProvider } from '../src/main/providers'
import { anthropicAdapter } from '../src/main/providers/adapters/anthropic'
import { ollamaAdapter } from '../src/main/providers/adapters/ollama'
import { openaiChatAdapter } from '../src/main/providers/adapters/openaiChat'
import { openaiResponsesAdapter } from '../src/main/providers/adapters/openaiResponses'
import { describeErrorBody, errorBodyCode, ProviderHttpError, type Adapter, type TurnRequest } from '../src/main/providers/adapters/types'
import { classifyProviderError, ProviderIssueError, redactSecrets } from '../src/main/providers/errors'
import { secrets } from '../src/main/secrets'
import { provider } from './helpers'

/*
 * Provider failures as typed, actionable issues (providers/errors.ts), the
 * "Needs attention" state they leave behind, and the last good model list
 * kept when a refresh fails. Every provider kind is driven against a fake
 * HTTP server; no real keys, no network.
 */

type Reply = { status: number; body: unknown; headers?: Record<string, string> }

/** A fake provider: `reply` decides each answer; the path and method are passed in. */
async function fakeServer(reply: (req: IncomingMessage) => Reply): Promise<{ url: string; close: () => void; hits: () => number }> {
  let hits = 0
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    req.resume()
    hits++
    const answer = reply(req)
    res.writeHead(answer.status, { 'Content-Type': 'application/json', ...answer.headers })
    res.end(typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body))
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () => {
      server.closeAllConnections()
      server.close()
    },
    hits: () => hits
  }
}

/** A port with nothing listening, for "connection refused". */
async function deadPort(): Promise<string> {
  const server = createServer()
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
  const port = (server.address() as AddressInfo).port
  await new Promise<void>((r) => server.close(() => r()))
  return `http://127.0.0.1:${port}`
}

const like = (extra: Partial<Provider> = {}): Pick<Provider, 'id' | 'name' | 'auth' | 'local' | 'baseUrl'> => ({
  id: 'openai',
  name: 'OpenAI',
  auth: 'key',
  local: false,
  baseUrl: 'https://api.openai.com/v1',
  ...extra
})

/* --------------------------------------------------------- the classifier */

test('classifier: every failure the brief lists is its own kind, with the fix as its action', () => {
  const key = like()
  const chatgpt = like({ id: 'chatgpt', name: 'ChatGPT', auth: 'oauth' })
  const ollama = like({ id: 'ollama', name: 'Ollama', local: true, baseUrl: 'http://127.0.0.1:11434/v1' })
  const fetchFailed = (code: string): Error => Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error(code), { code }) })
  const cases: [string, unknown, Pick<Provider, 'id' | 'name' | 'auth' | 'local' | 'baseUrl'>, string, string | null, RegExp][] = [
    ['expired OAuth', new ProviderHttpError(401, '401: token expired'), chatgpt, 'auth-expired', 'reconnect', /Your ChatGPT session expired\. Sign in again\./],
    ['expired refresh (our own flow)', new Error('Your ChatGPT sign-in has expired. Sign in again in Settings → Model providers.'), chatgpt, 'auth-expired', 'reconnect', /session expired/],
    ['revoked OAuth', Object.assign(new Error('ChatGPT sign-in failed (400): refresh_token_reused.'), { status: 400 }), chatgpt, 'auth-revoked', 'reconnect', /signed out of ChatGPT/],
    ['malformed or rejected key', new ProviderHttpError(401, '401: Incorrect API key provided: sk-abc***'), key, 'key-invalid', 'fix-key', /rejected the API key/],
    ['insufficient scope', new ProviderHttpError(403, '403: You have insufficient permissions for this operation. Missing scopes: api.model.read'), key, 'insufficient-scope', 'fix-key', /isn’t allowed to do this/],
    ['model the key may not use', new ProviderHttpError(403, '403: Project does not have access to model gpt-9'), key, 'insufficient-scope', 'choose-model', /isn’t allowed to use this model/],
    ['network unavailable', fetchFailed('ENOTFOUND'), key, 'network', 'retry', /Check your internet connection/],
    ['local runtime not running', fetchFailed('ECONNREFUSED'), ollama, 'network', 'retry', /Couldn’t reach Ollama at http:\/\/127\.0\.0\.1:11434\. Start it/],
    ['timeout', Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' }), key, 'timeout', 'retry', /didn’t answer in time/],
    ['provider outage', new ProviderHttpError(503, '503: Service Unavailable'), key, 'outage', 'retry', /having problems right now \(503\)/],
    ['overloaded (Anthropic 529)', new ProviderHttpError(529, '529: Overloaded'), key, 'outage', 'retry', /\(529\)/],
    ['region mismatch', new ProviderHttpError(403, '403: Country, region, or territory not supported'), key, 'region', 'choose-model', /isn’t available in your country or region/],
    ['Gemini location', new ProviderHttpError(400, '400: User location is not supported for the API use.'), key, 'region', 'choose-model', /country or region/],
    ['rate limit', new ProviderHttpError(429, '429: Rate limit reached for requests', 20_000), key, 'rate-limit', 'retry', /Try again in 20 s/],
    ['out of credit (a 429 that is really quota)', new ProviderHttpError(429, '429: You exceeded your current quota (insufficient_quota)'), key, 'quota', 'fix-key', /out of credit/],
    ['Anthropic credit', new ProviderHttpError(400, '400: Your credit balance is too low to access the Anthropic API.'), key, 'quota', 'fix-key', /out of credit/],
    ['plan usage limit', new ProviderHttpError(429, '429: usage_limit_reached'), chatgpt, 'quota', 'choose-model', /usage limit/],
    ['model gone', new ProviderHttpError(404, '404: The model `gpt-4-old` does not exist'), key, 'model-unavailable', 'choose-model', /doesn’t offer this model/],
    ['unknown', new Error('Something odd happened'), key, 'other', null, /Something odd happened/]
  ]
  for (const [label, error, who, kind, action, message] of cases) {
    const issue = classifyProviderError(error, who)
    assert.equal(issue.kind, kind, label)
    assert.equal(issue.action, action, label)
    assert.match(issue.message, message, label)
    assert.equal(issue.providerId, who.id, label)
  }
  // An expired sign-in is never "model unavailable" or "invalid API key".
  assert.equal(classifyProviderError(new ProviderHttpError(401, '401: model not found'), chatgpt).kind, 'auth-expired')
  // A listing 404 is a wrong address, not a missing model.
  assert.match(classifyProviderError(new ProviderHttpError(404, '404: Not Found'), key, 'listing').message, /base URL/)
  // Already classified: passed through.
  const known = { kind: 'no-models' as const, message: 'x', action: null }
  assert.equal(classifyProviderError(new ProviderIssueError(known), key), known)
})

test('classifier: the raw words are kept for "Copy details", with keys and tokens scrubbed', () => {
  const issue = classifyProviderError(new ProviderHttpError(401, '401: Incorrect API key provided: sk-proj-abcdefghijklmnop1234. Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghij'), like())
  assert.ok(issue.detail)
  assert.doesNotMatch(issue.detail!, /sk-proj-abcdef|eyJhbGci/)
  assert.doesNotMatch(issue.message, /sk-|401/)
  // Token-shaped values are joined at run time so none sits in the public source.
  const google = ['AIza', 'SyA1234567890abcdefghij'].join('')
  const url = redactSecrets(`https://x.test/v1?key=${google}&x=1`)
  assert.match(url, /^https:\/\/x\.test\/v1\?key=.*redacted.*&x=1$/)
  assert.ok(!url.includes('1234567890abcdefghij'))
  const keys = redactSecrets(`${['gsk', '0123456789abcdefghijklmnop'].join('_')} and ${google}klmnopqrstu`)
  assert.ok(!keys.includes('0123456789abcdefghij') && !keys.includes('1234567890abcdefghij'), keys)
})

test('key shape: tidies what can be tidied, refuses what would only come back as a 401', () => {
  assert.deepEqual(checkKeyShape('openai', 'OpenAI', '  "sk-proj-abcdefgh1234"\n'), { key: 'sk-proj-abcdefgh1234', problem: null })
  assert.equal(checkKeyShape('openai', 'OpenAI', 'Bearer sk-proj-abcdefgh1234').key, 'sk-proj-abcdefgh1234')
  assert.match(checkKeyShape('openai', 'OpenAI', 'sk-proj-abc\ndefgh1234').problem!, /line break/)
  assert.match(checkKeyShape('openai', 'OpenAI', 'sk-12').problem!, /cut short/)
  assert.match(checkKeyShape('openai', 'OpenAI', 'sk-ant-api03-abcdefghijkl').problem!, /key for Anthropic, not OpenAI/)
  assert.match(checkKeyShape('anthropic', 'Anthropic', 'sk-or-v1-abcdefghijkl').problem!, /OpenRouter/)
  // Gateways take other labs' keys as they are.
  assert.equal(checkKeyShape('my-gateway', 'My gateway', 'sk-ant-api03-abcdefghijkl').problem, null)
  assert.equal(checkKeyShape('anthropic', 'Anthropic', 'sk-ant-api03-abcdefghijkl').problem, null)
})

/* --------------------------------------------- listings against fake servers */

/** A custom provider of `kind` pointed at `url`, with a key. */
function customAt(id: string, kind: Provider['kind'], url: string): void {
  updateProvider(id, { name: id, kind, baseUrl: kind === 'anthropic' ? url : `${url}/v1`, enabled: true })
  secrets.set(id, 'sk-test-0123456789')
}

const listings: Record<string, (ids: string[]) => unknown> = {
  'openai-compatible': (ids) => ({ object: 'list', data: ids.map((id) => ({ id, object: 'model' })) }),
  'openai-responses': (ids) => ({ object: 'list', data: ids.map((id) => ({ id, object: 'model' })) }),
  anthropic: (ids) => ({ data: ids.map((id) => ({ id, type: 'model', display_name: id, created_at: '2026-01-01T00:00:00Z' })), has_more: false, first_id: ids[0] ?? null, last_id: ids.at(-1) ?? null })
}

for (const kind of ['openai-compatible', 'openai-responses', 'anthropic'] as const) {
  test(`${kind}: a rejected key marks the provider, keeps its last list, and a good refresh clears it`, { timeout: 15_000 }, async () => {
    let mode: 'ok' | '401' | '503' | '429' | '403-region' = 'ok'
    let ids = ['alpha', 'beta']
    const fake = await fakeServer(() => {
      if (mode === '401') return { status: 401, body: { error: { message: 'Incorrect API key provided', type: 'invalid_request_error', code: 'invalid_api_key' } } }
      if (mode === '503') return { status: 503, body: { error: { message: 'Service Unavailable' } } }
      if (mode === '429') return { status: 429, body: { error: { message: 'Rate limit reached' } }, headers: { 'retry-after': '7' } }
      if (mode === '403-region') return { status: 403, body: { error: { message: 'Country, region, or territory not supported', code: 'unsupported_country_region_territory' } } }
      return { status: 200, body: listings[kind](ids) }
    })
    const id = `fake-${kind}`
    try {
      customAt(id, kind, fake.url)
      const listed = await refreshModels(id)
      assert.deepEqual(listed.map((m) => m.id).sort(), ['alpha', 'beta'])
      const fresh = getProvider(id)!
      assert.equal(fresh.models[0].source?.kind, 'provider-live')
      assert.ok(fresh.modelsListedAt)
      assert.equal(providerReadiness(fresh).state, 'ready')

      // 401: typed, marks the provider "Needs attention", keeps the last list as the kept copy.
      mode = '401'
      await assert.rejects(refreshModels(id), (error: unknown) => error instanceof ProviderIssueError && error.issue.kind === 'key-invalid' && error.issue.action === 'fix-key')
      const marked = getProvider(id)!
      assert.deepEqual(marked.models.map((m) => m.id).sort(), ['alpha', 'beta'])
      assert.equal(marked.models[0].source?.kind, 'cache')
      assert.equal(marked.modelsListedAt, fresh.modelsListedAt)
      const readiness = providerReadiness(marked)
      assert.equal(readiness.state, 'attention', 'stored credentials alone do not look connected after a failed check')
      assert.match(readiness.reason!, /rejected the API key/)
      // The Refresh button says which list is shown, never "Done".
      const refresh = await refreshProviderModels(id)
      assert.equal(refresh.ok, false)
      assert.equal(refresh.issue?.kind, 'key-invalid')
      assert.match(refresh.message, new RegExp(`^Couldn’t refresh ${id} — showing the list from just now\\. ${id} rejected the API key`))

      // Passing failures don't change the verdict either way.
      mode = '503'
      await assert.rejects(refreshModels(id), (error: unknown) => error instanceof ProviderIssueError && error.issue.kind === 'outage')
      mode = '429'
      await assert.rejects(refreshModels(id), (error: unknown) => error instanceof ProviderIssueError && error.issue.kind === 'rate-limit' && error.issue.retryAfterMs === 7000)
      assert.equal(providerReadiness(getProvider(id)!).state, 'attention')

      mode = '403-region'
      await assert.rejects(refreshModels(id), (error: unknown) => error instanceof ProviderIssueError && error.issue.kind === 'region')

      // Fixed: a listing that works clears it, and the button reports what changed.
      mode = 'ok'
      ids = ['alpha', 'beta', 'gamma']
      const fixed = await refreshProviderModels(id)
      assert.equal(fixed.ok, true)
      assert.deepEqual(fixed.added, ['gamma'])
      assert.equal(fixed.message, 'Updated just now · 1 new model: gamma.')
      assert.equal(providerReadiness(getProvider(id)!).state, 'ready')
      const again = await refreshProviderModels(id)
      assert.equal(again.message, 'No changes · checked just now.')
      ids = ['alpha', 'gamma']
      const gone = await refreshProviderModels(id)
      assert.deepEqual(gone.removed, ['beta'])
      assert.match(gone.message, /1 model no longer offered: beta/)
    } finally {
      fake.close()
      removeProvider(id)
    }
  })
}

test('ollama: not running is "start it", never a generic failure; its last list stays', { timeout: 15_000 }, async () => {
  const fake = await fakeServer((req) =>
    req.url === '/api/tags'
      ? { status: 200, body: { models: [{ name: 'qwen3:8b' }] } }
      : { status: 200, body: { capabilities: ['completion', 'tools'], model_info: { 'qwen3.context_length': 40960 } } }
  )
  const before = getProvider('ollama')!.baseUrl
  try {
    updateProvider('ollama', { baseUrl: `${fake.url}/v1` })
    const models = await refreshModels('ollama')
    assert.equal(models[0].id, 'qwen3:8b')
    // Evidence from /api/show: tools yes, images no (not just "unknown").
    assert.equal(models[0].tools, true)
    assert.equal(models[0].vision, false)
    fake.close()
    updateProvider('ollama', { baseUrl: `${await deadPort()}/v1` })
    await assert.rejects(refreshModels('ollama'), (error: unknown) => error instanceof ProviderIssueError && error.issue.kind === 'network' && /Start it and try again/.test(error.issue.message))
    assert.equal(getProvider('ollama')!.models[0]?.id, 'qwen3:8b')
    // Not running is a passing state for a local runtime, not "Needs attention": it says
    // so (the setup's ✓ and the green dot did not), and a chosen model stays chosen.
    const readiness = providerReadiness(getProvider('ollama')!)
    assert.deepEqual([readiness.state, readiness.label], ['unavailable', 'Not running'])
    assert.equal(resolveSelection({ providerId: 'ollama', modelId: 'qwen3:8b' }, [getProvider('ollama')!]).status, 'selected')
  } finally {
    fake.close()
    updateProvider('ollama', { baseUrl: before })
  }
})

test('a plan listing that allows nothing is "no models", not the whole catalog', { timeout: 15_000 }, async () => {
  const fake = await fakeServer(() => ({ status: 200, body: { data: [] } }))
  const id = 'fake-empty'
  try {
    customAt(id, 'openai-compatible', fake.url)
    await refreshModels(id)
    const empty = getProvider(id)!
    assert.equal(empty.models.length, 0)
    assert.equal(empty.health?.issue?.kind, 'no-models')
    assert.equal(providerReadiness(empty).state, 'attention')
  } finally {
    fake.close()
    removeProvider(id)
  }
})

test('health: lasting failures stick until a success, a new key or a sign-out clears them', () => {
  const id = 'health-probe'
  updateProvider(id, { name: 'Probe', kind: 'openai-compatible', baseUrl: 'https://probe.test/v1' })
  try {
    assert.equal(noteProviderHealth(id, { kind: 'network', message: 'offline', action: 'retry' }), false, 'passing failures are not recorded')
    assert.equal(noteProviderHealth(id, { kind: 'quota', message: 'Out of credit.', action: 'fix-key' }), true)
    assert.equal(noteProviderHealth(id, { kind: 'quota', message: 'Out of credit.', action: 'fix-key' }), false, 'the same verdict is not rewritten')
    assert.equal(getProvider(id)?.health?.ok, false)
    assert.equal(noteProviderHealth(id, null), true)
    assert.equal(getProvider(id)?.health?.ok, true)
    noteProviderHealth(id, { kind: 'key-invalid', message: 'Rejected.', action: 'fix-key' })
    clearProviderHealth(id)
    assert.equal(getProvider(id)?.health, undefined)
  } finally {
    removeProvider(id)
  }
})

/* ------------------------------------------- model requests, per adapter */

const request = (p: Provider): TurnRequest => ({
  provider: p,
  modelId: 'some-model',
  model: undefined,
  credentials: { apiKey: 'sk-test-0123456789' },
  system: 'sys',
  messages: [{ role: 'user', text: 'hi' }],
  tools: [],
  effort: 'medium',
  signal: new AbortController().signal,
  cacheKey: 'c',
  agentic: false,
  onText: () => {},
  onReasoning: () => {}
})

const adapters: [string, Adapter, (url: string) => Provider][] = [
  ['openai-chat', openaiChatAdapter, (url) => provider({ id: 'fake', name: 'Fake', baseUrl: `${url}/v1` })],
  ['openai-responses', openaiResponsesAdapter, (url) => provider({ id: 'fake', name: 'Fake', kind: 'openai-responses', baseUrl: `${url}/v1` })],
  ['anthropic', anthropicAdapter, (url) => provider({ id: 'fake', name: 'Fake', kind: 'anthropic', baseUrl: url })],
  ['ollama', ollamaAdapter, (url) => provider({ id: 'ollama', name: 'Ollama', kind: 'ollama', local: true, baseUrl: `${url}/v1` })]
]

for (const [name, adapter, make] of adapters) {
  test(`${name}: request failures classify the same way on every wire format`, { timeout: 20_000 }, async () => {
    let status = 401
    let body: unknown = { error: { message: 'Invalid API key', type: 'authentication_error' } }
    const fake = await fakeServer(() => ({ status, body }))
    try {
      const check = async (kind: string): Promise<void> => {
        const error = await adapter.turn(request(make(fake.url))).then(
          () => null,
          (e: unknown) => e
        )
        assert.ok(error, `${name} ${status} fails`)
        assert.equal(classifyProviderError(error, make(fake.url)).kind, kind, `${name} ${status} → ${kind}`)
      }
      // Local runtimes take no key; a 401 from them still isn't "model unavailable".
      if (name !== 'ollama') await check('key-invalid')
      status = 404
      body = { error: { message: 'model "some-model" not found', type: 'not_found_error' } }
      await check('model-unavailable')
      status = 500
      body = { error: { message: 'internal error' } }
      await check('outage')
    } finally {
      fake.close()
    }
  })
}

test('a rate limit from Eaon’s gateway says its own reason; a day’s limit says how to keep going, in hours', () => {
  const gateway = 'https://gateway.eaon.dev/v1'
  const lite = like({ id: 'eaon-gateway', name: 'Eaon Lite', auth: 'none', baseUrl: gateway })
  const event = like({ id: 'eaon-free', name: 'Eaon Event', auth: 'none', baseUrl: gateway })
  const refused = (message: string, retryAfterMs?: number): ProviderHttpError =>
    new ProviderHttpError(429, `429: ${message}`, retryAfterMs)

  // Eaon Lite's day, counted per network (by IP): in our words, since the
  // gateway's "a day per user" reads wrong at a venue. 65410 s is 18 h, not 1090 min.
  const daily = classifyProviderError(refused('Daily limit reached. This gateway allows 20 requests a day per user.', 65_410_000), lite)
  assert.equal(daily.kind, 'rate-limit')
  assert.equal(
    daily.message,
    'Eaon Lite’s free requests are used up on this network for now. Try again in 18 h, or redeem an event code in Settings → Model providers → Eaon Event, or choose another model.'
  )
  assert.equal(daily.action, 'choose-model', 'retrying won’t help for hours')
  assert.equal(daily.retryAfterMs, 65_410_000)
  assert.match(daily.detail ?? '', /Daily limit reached\. This gateway allows 20 requests a day per user\./, 'the gateway’s words stay for Copy details')
  // Without a Retry-After, the way out alone.
  assert.equal(
    classifyProviderError(refused('Daily limit reached. This gateway allows 20 requests a day per user.'), lite).message,
    'Eaon Lite’s free requests are used up on this network for now. To keep going, redeem an event code in Settings → Model providers → Eaon Event, or choose another model.'
  )

  // An event code's day: its reason already says when it starts over.
  const code = classifyProviderError(refused('You’ve used today’s 50 requests from the code "Hack". They start over at 00:00 UTC.', 30_000_000), event)
  assert.equal(code.message, 'You’ve used today’s 50 requests from the code "Hack". They start over at 00:00 UTC. To keep going now, choose another model.')

  // The JSON body works as well as the message.
  const json = classifyProviderError(new ProviderHttpError(429, JSON.stringify({ error: { message: 'You’ve used today’s 50 requests from the code "Hack". They start over at 00:00 UTC.', code: 'rate_limit_exceeded' } }), 7_200_000), event)
  assert.match(json.message, /^You’ve used today’s 50 requests from the code "Hack"\. They start over at 00:00 UTC\. To keep going now, choose another model\.$/)

  // A minute's limit stays a short wait, in the gateway's words.
  const minute = classifyProviderError(refused('Too many requests. This gateway allows 30 a minute per user; try again in 12s.', 12_000), lite)
  assert.equal(minute.message, 'Too many requests. This gateway allows 30 a minute per user; try again in 12s.')
  assert.equal(minute.action, 'retry')

  // A key the gateway's provider turned down is the gateway's to fix, not the
  // person's: Eaon Lite and Eaon Event say they're down for now, not "fix key".
  const upstream = new ProviderHttpError(401, '401: {"error":{"code":"authentication_error","message":"Invalid Anthropic API Key","type":"invalid_request_error","param":null}}')
  for (const own of [lite, event]) {
    const down = classifyProviderError(upstream, own)
    assert.equal(down.kind, 'outage', `${own.name}: a provider's refused key is an outage`)
    assert.equal(down.action, 'retry')
    assert.equal(down.message, `${own.name} is having problems right now. Try again in a few minutes.`)
  }
  // The gateway's own refusals still say what it wants.
  const gatewayKey = new ProviderHttpError(401, '401: {"error":{"message":"Invalid or missing gateway API key.","code":"invalid_api_key"}}')
  assert.equal(classifyProviderError(gatewayKey, lite).kind, 'key-invalid')
  const ended = new ProviderHttpError(401, '401: {"error":{"message":"The code \\"Falcon Hacks\\" ended on 2026-12-01.","code":"code_ended"}}')
  assert.notEqual(classifyProviderError(ended, event).kind, 'outage')
  // Anyone else's 401 is still the person's key.
  assert.equal(classifyProviderError(upstream, like()).kind, 'key-invalid')

  // Another provider's long wait is in hours too; a short one is as before.
  const other = like({ id: 'openai', name: 'OpenAI', auth: 'key', baseUrl: 'https://api.openai.com/v1' })
  assert.match(classifyProviderError(refused('Rate limit reached', 3 * 3_600_000), other).message, /^OpenAI is limiting how fast requests can be made\. Try again in 3 h\.$/)
  assert.match(classifyProviderError(refused('Rate limit reached', 20_000), other).message, /Try again in 20 s\./)
  assert.match(classifyProviderError(refused('Rate limit reached', 20 * 60_000), other).message, /Try again in 20 min\./)
})

test('a gateway model that asks for GitHub says what it wants: a star, a sign-in, an older account, its own day', () => {
  const lite = like({ id: 'eaon-gateway', name: 'Eaon Lite', auth: 'none', baseUrl: 'https://gateway.eaon.dev/v1' })
  const said = (status: number, code: string, message: string, retryAfterMs?: number): ProviderHttpError =>
    new ProviderHttpError(status, `${status}: ${JSON.stringify({ error: { message, type: 'permission_error', param: null, code } })}`, retryAfterMs)

  const star = classifyProviderError(said(403, 'star_required', 'Claude Sonnet 5.5 is for people who starred eaonlabs/eaon-desktop on GitHub. Star it, then try again.'), lite)
  assert.equal(star.action, 'star-repo')
  assert.equal(star.message, 'Claude Sonnet 5.5 is for people who starred eaonlabs/eaon-desktop on GitHub. Star it, then try again.')
  assert.equal(star.kind, 'other', 'one model asking for a star doesn’t mark all of Eaon Lite as needing attention')

  const signIn = classifyProviderError(said(403, 'github_required', 'Claude Sonnet 5.5 needs a GitHub account. Sign in to GitHub in Eaon, then try again.'), lite)
  assert.equal(signIn.action, 'retry')
  assert.match(signIn.message, /GitHub CLI \(gh auth login\)/)

  const young = classifyProviderError(said(403, 'github_account_too_new', 'Claude Sonnet 5.5 needs a GitHub account at least 30 days old.'), lite)
  assert.equal(young.action, 'choose-model')
  assert.equal(young.message, 'Claude Sonnet 5.5 needs a GitHub account at least 30 days old. Choose another model for now.')

  const blocked = classifyProviderError(said(403, 'github_blocked', "This GitHub account can't use Eaon's models."), lite)
  assert.equal(blocked.message, 'Your GitHub account can’t use Eaon Lite. Choose another model.')

  // A model's own day is its own, not "Eaon Lite's free requests on this network".
  const day = classifyProviderError(said(429, 'model_daily_limit', "You've used today's 40 requests for Claude Sonnet 5.5. More in 6 h.", 6 * 3_600_000), lite)
  assert.equal(day.kind, 'rate-limit')
  assert.equal(day.message, "You've used today's 40 requests for Claude Sonnet 5.5. More in 6 h. Choose another model to keep going.")
  assert.equal(day.retryAfterMs, 6 * 3_600_000)

  // Anyone else's 403 is as before.
  assert.equal(classifyProviderError(said(403, 'star_required', 'nope'), like()).action, 'fix-key')

  // As the adapters hand them on: the gateway's words alone, its code beside them (errorBodyCode).
  const body = (code: string, message: string): string => JSON.stringify({ error: { message, type: 'permission_error', param: null, code } })
  const asSent = (status: number, code: string, message: string): ProviderHttpError =>
    new ProviderHttpError(status, describeErrorBody(status, body(code, message)), undefined, errorBodyCode(body(code, message)))
  assert.equal(asSent(403, 'github_required', 'x').message, '403: x', 'the code isn’t in the words')
  assert.equal(classifyProviderError(asSent(403, 'star_required', 'Claude Sonnet 5.5 is for people who starred eaonlabs/eaon-desktop on GitHub.'), lite).action, 'star-repo')
  assert.match(classifyProviderError(asSent(403, 'github_required', 'Claude Sonnet 5.5 needs a GitHub account.'), lite).message, /needs your GitHub account/)
  assert.equal(classifyProviderError(asSent(403, 'github_account_too_new', 'Claude Sonnet 5.5 needs a GitHub account at least 30 days old.'), lite).action, 'choose-model')
  assert.equal(classifyProviderError(asSent(403, 'github_blocked', "This GitHub account can't use Eaon's models."), lite).message, 'Your GitHub account can’t use Eaon Lite. Choose another model.')
  assert.equal(classifyProviderError(asSent(429, 'model_daily_limit', "You've used today's 40 requests for Claude Sonnet 5.5."), lite).kind, 'rate-limit')
})
