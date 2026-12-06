import type { ModelInfo, Provider, Settings } from './types'
import { providerReadiness } from './modelSelection'

/**
 * Connected AI accounts that can supply sub-agents for Swarm mode.
 *
 * Users can connect an account (such as OpenAI / ChatGPT to run a swarm of
 * GPT-6-Astra agents, Claude, GitHub Copilot, Gemini, or OpenRouter) and point
 * Swarm mode at that account and model independently of the lead chat model.
 */

export type SwarmAccountMethod = 'signin' | 'key'

export interface SwarmAccountSpec {
  /** Eaon provider id (from `main/providers/catalog.ts`). */
  providerId: string
  method: SwarmAccountMethod
  /** Short badge describing the flagship agent swarm this account unlocks. */
  agentHighlight: string
  /** One-line explanation shown on the Agent Swarm settings page. */
  blurb: string
}

export const SWARM_CONCURRENCY_MIN = 2
export const SWARM_CONCURRENCY_MAX = 6
export const SWARM_CONCURRENCY_DEFAULT = 4

export const SWARM_ACCOUNT_PROVIDERS: SwarmAccountSpec[] = [
  {
    providerId: 'chatgpt',
    method: 'signin',
    agentHighlight: 'GPT-6-Astra & GPT-5 agents',
    blurb: 'Connect your OpenAI / ChatGPT account via Sign in with ChatGPT to power a swarm of Astra and GPT agents.'
  },
  {
    providerId: 'openai-codex',
    method: 'signin',
    agentHighlight: 'GPT-6-Astra & Codex agents',
    blurb: 'Use your ChatGPT Plus or Pro plan through Codex sign-in to run parallel GPT-6-Astra coding agents.'
  },
  {
    providerId: 'openai',
    method: 'key',
    agentHighlight: 'GPT-6-Astra & OpenAI API agents',
    blurb: 'Connect an OpenAI API key to run high-throughput swarms of Astra and GPT models.'
  },
  {
    providerId: 'claude-agent',
    method: 'signin',
    agentHighlight: 'Claude Opus & Sonnet agents',
    blurb: 'Use your Claude subscription through Claude Code to run parallel Claude sub-agents.'
  },
  {
    providerId: 'anthropic',
    method: 'key',
    agentHighlight: 'Claude Opus & Sonnet API agents',
    blurb: 'Connect an Anthropic API key to spawn Claude sub-agents in parallel.'
  },
  {
    providerId: 'github-copilot',
    method: 'signin',
    agentHighlight: 'Multi-model Copilot agents',
    blurb: 'Connect your GitHub Copilot account to power swarms with GPT, Claude, and Gemini models.'
  },
  {
    providerId: 'gemini',
    method: 'key',
    agentHighlight: 'Gemini Pro & Flash agents',
    blurb: 'Connect a Google AI Studio key to run parallel Gemini agents.'
  },
  {
    providerId: 'openrouter',
    method: 'signin',
    agentHighlight: '100+ models from one account',
    blurb: 'Connect your OpenRouter account to mix and match frontier or fast models for your swarm.'
  },
  {
    providerId: 'xai',
    method: 'key',
    agentHighlight: 'Grok agents',
    blurb: 'Connect an xAI API key to run parallel Grok agents.'
  },
  {
    providerId: 'deepseek',
    method: 'key',
    agentHighlight: 'DeepSeek agents',
    blurb: 'Connect a DeepSeek API key for fast, low-cost parallel sub-agents.'
  },
  {
    providerId: 'huggingface',
    method: 'signin',
    agentHighlight: 'Open-weight agents',
    blurb: 'Connect your Hugging Face account to run swarms on open-weight inference providers.'
  },
  {
    providerId: 'poe',
    method: 'signin',
    agentHighlight: 'Multi-provider Poe agents',
    blurb: 'Connect your Poe account to power swarms across its hosted models.'
  }
]

/** Clamps swarm parallelism to the supported 2–6 range. */
export function clampSwarmConcurrency(value: number | null | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return SWARM_CONCURRENCY_DEFAULT
  return Math.max(SWARM_CONCURRENCY_MIN, Math.min(SWARM_CONCURRENCY_MAX, Math.round(value)))
}

const FLAGSHIP_ORDER = [/\bastra\b/i, /\bopus\b/i, /\bfable\b/i, /\bsonnet\b/i, /\bgpt-6\b/i, /\bgpt-5\b/i, /\bpro\b/i]

/**
 * Picks the best default agent model for a provider when the user connects an
 * account and enables it for Swarm mode (preferring GPT-6-Astra when present,
 * then other flagship tool-capable models).
 */
export function pickDefaultSwarmModel(provider: Provider): ModelInfo | null {
  if (!provider.models.length) return null
  const toolCapable = provider.models.filter((m) => m.tools !== false)
  const pool = toolCapable.length > 0 ? toolCapable : provider.models
  for (const pattern of FLAGSHIP_ORDER) {
    const match = pool.find((m) => pattern.test(m.id) || pattern.test(m.label))
    if (match) return match
  }
  return pool[0] ?? null
}

export interface SwarmTargetResolution {
  provider: Provider | null
  modelId: string
  modelLabel: string
  error?: string
}

/**
 * Resolves which connected provider and model a swarm sub-agent should run on.
 *
 * Priority:
 * 1. Explicit `work.subagentProviderId`: uses that connected account and
 *    `work.subagentModelId` (or its flagship agent model if unset). Fails with
 *    an actionable message if that account is disconnected.
 * 2. Legacy `work.subagentModelId` without a provider id: prefers a connected
 *    (`ready`) provider that offers the model before falling back to any match.
 * 3. Neither set: uses the lead chat's own provider and model.
 */
export function resolveSwarmTarget(
  work: Pick<Settings['work'], 'subagentProviderId' | 'subagentModelId'>,
  providers: Provider[],
  fallbackProviderId: string,
  fallbackModelId: string
): SwarmTargetResolution {
  const byId = new Map(providers.map((p) => [p.id, p]))
  const explicitProviderId = work.subagentProviderId ?? null
  const explicitModelId = work.subagentModelId ?? null

  if (explicitProviderId) {
    const provider = byId.get(explicitProviderId) ?? null
    if (!provider) {
      return {
        provider: null,
        modelId: explicitModelId || fallbackModelId,
        modelLabel: explicitModelId || fallbackModelId,
        error: `Swarm provider "${explicitProviderId}" was not found. Pick a connected account in Settings → Agent swarm.`
      }
    }
    const readiness = providerReadiness(provider)
    if (readiness.state !== 'ready') {
      return {
        provider: null,
        modelId: explicitModelId || fallbackModelId,
        modelLabel: explicitModelId || fallbackModelId,
        error: `${provider.name} isn’t connected yet. Connect your ${provider.name} account in Settings → Agent swarm.`
      }
    }
    const matched = explicitModelId ? provider.models.find((m) => m.id === explicitModelId) : null
    const chosen = matched ?? pickDefaultSwarmModel(provider)
    const modelId = chosen?.id ?? explicitModelId ?? fallbackModelId
    const modelLabel = chosen?.label ?? modelId
    return { provider, modelId, modelLabel }
  }

  if (explicitModelId) {
    const readyMatch = providers.find((p) => providerReadiness(p).state === 'ready' && p.models.some((m) => m.id === explicitModelId))
    const anyMatch = readyMatch ?? providers.find((p) => p.models.some((m) => m.id === explicitModelId))
    if (anyMatch) {
      const model = anyMatch.models.find((m) => m.id === explicitModelId)
      return { provider: anyMatch, modelId: explicitModelId, modelLabel: model?.label ?? explicitModelId }
    }
  }

  const fallbackProvider = byId.get(fallbackProviderId) ?? null
  const fallbackModel = fallbackProvider?.models.find((m) => m.id === fallbackModelId)
  return {
    provider: fallbackProvider,
    modelId: fallbackModelId,
    modelLabel: fallbackModel?.label ?? fallbackModelId,
    error: fallbackProvider ? undefined : 'No provider for the sub-agent model.'
  }
}

/**
 * Short label for the active swarm configuration (e.g. "GPT-6-Astra" or
 * "GPT-6-Astra · ChatGPT"), or null when Swarm follows the chat's own model.
 */
export function swarmTargetSummary(
  work: Pick<Settings['work'], 'subagentProviderId' | 'subagentModelId'> | undefined,
  providers: Provider[]
): { modelLabel: string; providerName: string | null; ready: boolean } | null {
  if (!work?.subagentProviderId && !work?.subagentModelId) return null
  const provider = work.subagentProviderId
    ? providers.find((p) => p.id === work.subagentProviderId)
    : providers.find((p) => providerReadiness(p).state === 'ready' && p.models.some((m) => m.id === work.subagentModelId)) ??
      providers.find((p) => p.models.some((m) => m.id === work.subagentModelId))
  const model =
    (work.subagentModelId ? provider?.models.find((m) => m.id === work.subagentModelId) : null) ??
    (provider ? pickDefaultSwarmModel(provider) : null)
  const modelLabel = model?.label ?? work.subagentModelId ?? provider?.name ?? ''
  if (!modelLabel) return null
  return {
    modelLabel,
    providerName: provider?.name ?? null,
    ready: Boolean(provider && providerReadiness(provider).state === 'ready')
  }
}
