import type { ModelInfo, Provider, Settings } from './types'
import { findModel, providerReadiness } from './modelSelection'

/**
 * Which account and model Swarm's sub-agents run on, chosen apart from the
 * lead chat's in Settings → Agent swarm. Accounts are connected in Settings →
 * Model providers; this only picks among them.
 */

export const SWARM_CONCURRENCY_MIN = 2
export const SWARM_CONCURRENCY_MAX = 6
export const SWARM_CONCURRENCY_DEFAULT = 4

/**
 * The accounts Settings → Agent swarm suggests, in this order. Any other
 * connected provider can still be picked from its account menu.
 */
export const SWARM_ACCOUNT_PROVIDERS: string[] = [
  'chatgpt',
  'openai-codex',
  'openai',
  'claude-agent',
  'anthropic',
  'github-copilot',
  'gemini',
  'openrouter',
  'xai',
  'deepseek',
  'huggingface',
  'poe'
]

/** Clamps swarm parallelism to the supported 2–6 range. */
export function clampSwarmConcurrency(value: number | null | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return SWARM_CONCURRENCY_DEFAULT
  return Math.max(SWARM_CONCURRENCY_MIN, Math.min(SWARM_CONCURRENCY_MAX, Math.round(value)))
}

/** An account's models a sub-agent can work with: those that take tools, or all of them if none says. */
export function swarmModels(provider: Provider): ModelInfo[] {
  const toolCapable = provider.models.filter((m) => m.tools !== false)
  return toolCapable.length > 0 ? toolCapable : provider.models
}

/**
 * The model sub-agents get on an account when no model was chosen: the chat's
 * own model if the account has it, else the model Eaon picks first for that
 * account. Never a pricier one picked by name: up to six of these run at once.
 */
export function pickDefaultSwarmModel(provider: Provider, preferModelId?: string | null): ModelInfo | null {
  const pool = swarmModels(provider)
  const preferred = preferModelId ? findModel(pool, preferModelId) : undefined
  return preferred ?? pool[0] ?? null
}

export interface SwarmTargetResolution {
  provider: Provider | null
  modelId: string
  modelLabel: string
  error?: string
}

/**
 * Which provider and model a swarm sub-agent runs on.
 *
 * 1. `work.subagentProviderId` set: that account, which must be ready. With
 *    `work.subagentModelId` too, that model, which the account must still
 *    offer: like a chat's own choice, it is never swapped for another model.
 *    Without one, `pickDefaultSwarmModel`.
 * 2. Only `work.subagentModelId` (set before accounts could be chosen): a
 *    ready provider that offers it, else any that does.
 * 3. Neither: the lead chat's own provider and model.
 */
export function resolveSwarmTarget(
  work: Pick<Settings['work'], 'subagentProviderId' | 'subagentModelId'>,
  providers: Provider[],
  fallbackProviderId: string,
  fallbackModelId: string
): SwarmTargetResolution {
  const explicitProviderId = work.subagentProviderId ?? null
  const explicitModelId = work.subagentModelId ?? null

  if (explicitProviderId) {
    const provider = providers.find((p) => p.id === explicitProviderId) ?? null
    const failed = (error: string): SwarmTargetResolution => ({
      provider: null,
      modelId: explicitModelId || fallbackModelId,
      modelLabel: explicitModelId || fallbackModelId,
      error
    })
    if (!provider) return failed(`Swarm is set to an account that isn’t in Eaon any more. Choose another in Settings → Agent swarm.`)
    const readiness = providerReadiness(provider)
    if (readiness.state !== 'ready') {
      return failed(`${readiness.reason ?? `${provider.name} isn’t ready.`} Swarm runs on ${provider.name}, chosen in Settings → Agent swarm.`)
    }
    if (explicitModelId) {
      const model = findModel(provider.models, explicitModelId)
      if (!model) return failed(`${provider.name} no longer offers ${explicitModelId}. Choose another model in Settings → Agent swarm.`)
      return { provider, modelId: model.id, modelLabel: model.label || model.id }
    }
    const model = pickDefaultSwarmModel(provider, fallbackModelId)
    if (!model) return failed(`${provider.name} has no models yet. Refresh it in Settings → Model providers.`)
    return { provider, modelId: model.id, modelLabel: model.label || model.id }
  }

  if (explicitModelId) {
    const readyMatch = providers.find((p) => providerReadiness(p).state === 'ready' && p.models.some((m) => m.id === explicitModelId))
    const anyMatch = readyMatch ?? providers.find((p) => p.models.some((m) => m.id === explicitModelId))
    if (anyMatch) {
      const model = anyMatch.models.find((m) => m.id === explicitModelId)
      return { provider: anyMatch, modelId: explicitModelId, modelLabel: model?.label ?? explicitModelId }
    }
  }

  const fallbackProvider = providers.find((p) => p.id === fallbackProviderId) ?? null
  const fallbackModel = fallbackProvider?.models.find((m) => m.id === fallbackModelId)
  return {
    provider: fallbackProvider,
    modelId: fallbackModelId,
    modelLabel: fallbackModel?.label ?? fallbackModelId,
    error: fallbackProvider ? undefined : 'No provider for the sub-agent model.'
  }
}

/**
 * What the Composer's Swarm chip says when Swarm has its own account: the
 * chosen model, or the account's name when the model follows the chat; and,
 * when the account isn't ready, why. Null when Swarm follows the chat.
 */
export function swarmTargetSummary(
  work: Pick<Settings['work'], 'subagentProviderId' | 'subagentModelId'> | undefined,
  providers: Provider[]
): { label: string; providerName: string | null; ready: boolean; reason: string | null } | null {
  if (!work?.subagentProviderId && !work?.subagentModelId) return null
  const provider = work.subagentProviderId
    ? providers.find((p) => p.id === work.subagentProviderId)
    : providers.find((p) => providerReadiness(p).state === 'ready' && p.models.some((m) => m.id === work.subagentModelId)) ??
      providers.find((p) => p.models.some((m) => m.id === work.subagentModelId))
  const model = work.subagentModelId && provider ? findModel(provider.models, work.subagentModelId) : undefined
  const label = model?.label || work.subagentModelId || provider?.name || ''
  if (!label) return null
  const readiness = provider ? providerReadiness(provider) : null
  const missingModel = Boolean(provider && work.subagentModelId && !model)
  const ready = readiness?.state === 'ready' && !missingModel
  return {
    label,
    providerName: provider?.name ?? null,
    ready,
    reason: ready
      ? null
      : !provider
        ? 'The account Swarm is set to isn’t in Eaon any more.'
        : readiness?.state !== 'ready'
          ? readiness?.reason ?? `${provider.name} isn’t ready.`
          : `${provider.name} no longer offers ${work.subagentModelId}.`
  }
}
