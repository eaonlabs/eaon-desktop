import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Provider } from '../src/shared/types'
import {
  clampSwarmConcurrency,
  pickDefaultSwarmModel,
  resolveSwarmTarget,
  swarmTargetSummary
} from '../src/shared/swarmAccounts'

function makeProvider(overrides: Partial<Provider> & { id: string; name: string }): Provider {
  return {
    kind: 'openai-responses',
    baseUrl: 'https://api.openai.com/v1',
    enabled: true,
    builtIn: true,
    auth: 'oauth',
    hasKey: true,
    models: [],
    ...overrides
  }
}

test('pickDefaultSwarmModel prefers GPT-6-Astra when present on an OpenAI / ChatGPT account', () => {
  const chatgpt = makeProvider({
    id: 'chatgpt',
    name: 'ChatGPT',
    models: [
      { id: 'gpt-5-mini', label: 'GPT-5 Mini', providerId: 'chatgpt', tools: true },
      { id: 'gpt-6-astra', label: 'GPT-6-Astra', providerId: 'chatgpt', tools: true },
      { id: 'gpt-5.4', label: 'GPT-5.4', providerId: 'chatgpt', tools: true }
    ]
  })
  const picked = pickDefaultSwarmModel(chatgpt)
  assert.equal(picked?.id, 'gpt-6-astra')
  assert.equal(picked?.label, 'GPT-6-Astra')
})

test('resolveSwarmTarget routes sub-agents to the connected OpenAI account and GPT-6-Astra', () => {
  const anthropic = makeProvider({
    id: 'anthropic',
    name: 'Anthropic',
    auth: 'key',
    hasKey: true,
    models: [{ id: 'claude-sonnet-5', label: 'Claude Sonnet 5', providerId: 'anthropic', tools: true }]
  })
  const chatgpt = makeProvider({
    id: 'chatgpt',
    name: 'ChatGPT',
    auth: 'oauth',
    hasKey: true,
    models: [{ id: 'gpt-6-astra', label: 'GPT-6-Astra', providerId: 'chatgpt', tools: true }]
  })

  const resolved = resolveSwarmTarget(
    { subagentProviderId: 'chatgpt', subagentModelId: 'gpt-6-astra' },
    [anthropic, chatgpt],
    'anthropic',
    'claude-sonnet-5'
  )
  assert.equal(resolved.error, undefined)
  assert.equal(resolved.provider?.id, 'chatgpt')
  assert.equal(resolved.modelId, 'gpt-6-astra')
  assert.equal(resolved.modelLabel, 'GPT-6-Astra')
})

test('resolveSwarmTarget returns an actionable error when the selected swarm account is disconnected', () => {
  const chatgpt = makeProvider({
    id: 'chatgpt',
    name: 'ChatGPT',
    auth: 'oauth',
    hasKey: false,
    models: [{ id: 'gpt-6-astra', label: 'GPT-6-Astra', providerId: 'chatgpt', tools: true }]
  })

  const resolved = resolveSwarmTarget(
    { subagentProviderId: 'chatgpt', subagentModelId: 'gpt-6-astra' },
    [chatgpt],
    'chatgpt',
    'gpt-6-astra'
  )
  assert.equal(resolved.provider, null)
  assert.match(resolved.error ?? '', /Connect your ChatGPT account/i)
})

test('resolveSwarmTarget prefers a connected provider when only subagentModelId is set', () => {
  const disconnectedOpenai = makeProvider({
    id: 'openai',
    name: 'OpenAI',
    auth: 'key',
    hasKey: false,
    models: [{ id: 'gpt-6-astra', label: 'GPT-6-Astra', providerId: 'openai', tools: true }]
  })
  const connectedChatgpt = makeProvider({
    id: 'chatgpt',
    name: 'ChatGPT',
    auth: 'oauth',
    hasKey: true,
    models: [{ id: 'gpt-6-astra', label: 'GPT-6-Astra', providerId: 'chatgpt', tools: true }]
  })

  const resolved = resolveSwarmTarget(
    { subagentProviderId: null, subagentModelId: 'gpt-6-astra' },
    [disconnectedOpenai, connectedChatgpt],
    'openai',
    'gpt-5'
  )
  assert.equal(resolved.provider?.id, 'chatgpt')
  assert.equal(resolved.modelId, 'gpt-6-astra')
})

test('clampSwarmConcurrency keeps parallelism within 2..6', () => {
  assert.equal(clampSwarmConcurrency(undefined), 4)
  assert.equal(clampSwarmConcurrency(1), 2)
  assert.equal(clampSwarmConcurrency(6), 6)
  assert.equal(clampSwarmConcurrency(99), 6)
})

test('swarmTargetSummary reports model label and readiness for Composer chip', () => {
  const chatgpt = makeProvider({
    id: 'chatgpt',
    name: 'ChatGPT',
    auth: 'oauth',
    hasKey: true,
    models: [{ id: 'gpt-6-astra', label: 'GPT-6-Astra', providerId: 'chatgpt', tools: true }]
  })

  assert.equal(swarmTargetSummary({ subagentProviderId: null, subagentModelId: null }, [chatgpt]), null)
  const summary = swarmTargetSummary({ subagentProviderId: 'chatgpt', subagentModelId: 'gpt-6-astra' }, [chatgpt])
  assert.deepEqual(summary, { modelLabel: 'GPT-6-Astra', providerName: 'ChatGPT', ready: true })
})
