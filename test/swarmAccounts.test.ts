import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Provider } from '../src/shared/types'
import { clampSwarmConcurrency, pickDefaultSwarmModel, resolveSwarmTarget, swarmTargetSummary } from '../src/shared/swarmAccounts'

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

const chatgpt = makeProvider({
  id: 'chatgpt',
  name: 'ChatGPT',
  models: [
    { id: 'gpt-6.1-sol', label: 'GPT-6.1-Sol', providerId: 'chatgpt', tools: true },
    { id: 'gpt-6-astra', label: 'GPT-6-Astra', providerId: 'chatgpt', tools: true }
  ]
})
const anthropic = makeProvider({
  id: 'anthropic',
  name: 'Anthropic',
  auth: 'key',
  models: [{ id: 'claude-sonnet-5', label: 'Claude Sonnet 5', providerId: 'anthropic', tools: true }]
})

test('the default swarm model is the chat’s own when the account has it, else the account’s first, never one picked by name', () => {
  assert.equal(pickDefaultSwarmModel(chatgpt, 'gpt-6-astra')?.id, 'gpt-6-astra')
  assert.equal(pickDefaultSwarmModel(chatgpt, 'claude-sonnet-5')?.id, 'gpt-6.1-sol')
  assert.equal(pickDefaultSwarmModel(chatgpt)?.id, 'gpt-6.1-sol')
  const noTools = makeProvider({
    id: 'x',
    name: 'X',
    models: [
      { id: 'plain', label: 'Plain', providerId: 'x', tools: false },
      { id: 'agentic', label: 'Agentic', providerId: 'x', tools: true }
    ]
  })
  assert.equal(pickDefaultSwarmModel(noTools)?.id, 'agentic')
})

test('a chosen account and model route sub-agents there, whatever the chat uses', () => {
  const resolved = resolveSwarmTarget({ subagentProviderId: 'chatgpt', subagentModelId: 'gpt-6-astra' }, [anthropic, chatgpt], 'anthropic', 'claude-sonnet-5')
  assert.equal(resolved.error, undefined)
  assert.equal(resolved.provider?.id, 'chatgpt')
  assert.equal(resolved.modelId, 'gpt-6-astra')
  assert.equal(resolved.modelLabel, 'GPT-6-Astra')
})

test('a chosen account with no chosen model uses the account’s default rather than the chat’s model from elsewhere', () => {
  const resolved = resolveSwarmTarget({ subagentProviderId: 'chatgpt', subagentModelId: null }, [anthropic, chatgpt], 'anthropic', 'claude-sonnet-5')
  assert.equal(resolved.provider?.id, 'chatgpt')
  assert.equal(resolved.modelId, 'gpt-6.1-sol')
})

test('an account that isn’t ready says why, in the readiness reason’s own words', () => {
  const signedOut = { ...chatgpt, hasKey: false, signedIn: false }
  const out = resolveSwarmTarget({ subagentProviderId: 'chatgpt', subagentModelId: 'gpt-6-astra' }, [signedOut], 'chatgpt', 'gpt-6-astra')
  assert.equal(out.provider, null)
  assert.match(out.error ?? '', /not signed in to ChatGPT/)

  // Switched off in Model providers: not "isn't connected", which a new sign-in wouldn't fix.
  const off = { ...chatgpt, enabled: false }
  const offOut = resolveSwarmTarget({ subagentProviderId: 'chatgpt', subagentModelId: null }, [off], 'chatgpt', 'gpt-6-astra')
  assert.equal(offOut.provider, null)
  assert.match(offOut.error ?? '', /turned off in Model providers/)
})

test('a chosen model the account no longer offers fails instead of quietly running on another', () => {
  const resolved = resolveSwarmTarget({ subagentProviderId: 'chatgpt', subagentModelId: 'gpt-5-retired' }, [chatgpt], 'chatgpt', 'gpt-6.1-sol')
  assert.equal(resolved.provider, null)
  assert.match(resolved.error ?? '', /no longer offers gpt-5-retired/)
})

test('only a model id, saved before accounts could be chosen, prefers a ready provider that has it', () => {
  const disconnectedOpenai = makeProvider({
    id: 'openai',
    name: 'OpenAI',
    auth: 'key',
    hasKey: false,
    models: [{ id: 'gpt-6-astra', label: 'GPT-6-Astra', providerId: 'openai', tools: true }]
  })
  const resolved = resolveSwarmTarget({ subagentProviderId: null, subagentModelId: 'gpt-6-astra' }, [disconnectedOpenai, chatgpt], 'openai', 'gpt-5')
  assert.equal(resolved.provider?.id, 'chatgpt')
  assert.equal(resolved.modelId, 'gpt-6-astra')
})

test('nothing chosen runs sub-agents on the chat’s own provider and model', () => {
  const resolved = resolveSwarmTarget({ subagentProviderId: null, subagentModelId: null }, [anthropic, chatgpt], 'anthropic', 'claude-sonnet-5')
  assert.equal(resolved.provider?.id, 'anthropic')
  assert.equal(resolved.modelId, 'claude-sonnet-5')
})

test('clampSwarmConcurrency keeps parallelism within 2..6', () => {
  assert.equal(clampSwarmConcurrency(undefined), 4)
  assert.equal(clampSwarmConcurrency(1), 2)
  assert.equal(clampSwarmConcurrency(6), 6)
  assert.equal(clampSwarmConcurrency(99), 6)
})

test('the Swarm chip names the model or account, and says why when the account isn’t ready', () => {
  assert.equal(swarmTargetSummary({ subagentProviderId: null, subagentModelId: null }, [chatgpt]), null)
  assert.deepEqual(swarmTargetSummary({ subagentProviderId: 'chatgpt', subagentModelId: 'gpt-6-astra' }, [chatgpt]), {
    label: 'GPT-6-Astra',
    providerName: 'ChatGPT',
    ready: true,
    reason: null
  })
  assert.equal(swarmTargetSummary({ subagentProviderId: 'chatgpt', subagentModelId: null }, [chatgpt])?.label, 'ChatGPT')

  const signedOut = swarmTargetSummary({ subagentProviderId: 'chatgpt', subagentModelId: null }, [{ ...chatgpt, hasKey: false, signedIn: false }])
  assert.equal(signedOut?.ready, false)
  assert.match(signedOut?.reason ?? '', /not signed in to ChatGPT/)

  const retired = swarmTargetSummary({ subagentProviderId: 'chatgpt', subagentModelId: 'gpt-5-retired' }, [chatgpt])
  assert.equal(retired?.ready, false)
  assert.match(retired?.reason ?? '', /no longer offers/)
})
