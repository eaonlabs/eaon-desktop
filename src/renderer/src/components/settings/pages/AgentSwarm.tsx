import { useCallback, useEffect, useMemo, useState, type JSX } from 'react'
import { Check, ExternalLink, KeyRound, Loader2, LogOut, Network, Sparkles } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import type { Provider } from '@shared/types'
import { checkKeyShape, isLastingIssue, type ProviderAuthStatus } from '@shared/providers'
import { providerReadiness } from '@shared/modelSelection'
import {
  SWARM_ACCOUNT_PROVIDERS,
  SWARM_CONCURRENCY_MAX,
  SWARM_CONCURRENCY_MIN,
  clampSwarmConcurrency,
  pickDefaultSwarmModel,
  swarmTargetSummary,
  type SwarmAccountSpec
} from '@shared/swarmAccounts'
import { useApp } from '../../../state/store'
import { BrandIcon } from '../../../icons/brand'
import { Card, Row, Section, Select, Switch } from '../../ui'
import './agent-swarm.css'

/**
 * Settings → Agent swarm: connect AI accounts to provide parallel AI agents
 * (for example, connecting an OpenAI / ChatGPT account to run a swarm of
 * GPT-6-Astra agents), choose which connected account and model powers Swarm
 * mode, and set how many agents run at once.
 */

const errorText = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

const isConnected = (provider: Provider | undefined): boolean => Boolean(provider && providerReadiness(provider).state === 'ready')

export function AgentSwarmPage(): JSX.Element {
  const { settings, providers, patchSettings, refreshProviders, openProviderSettings } = useApp(
    useShallow((s) => ({
      settings: s.settings,
      providers: s.providers,
      patchSettings: s.patchSettings,
      refreshProviders: s.refreshProviders,
      openProviderSettings: s.openProviderSettings
    }))
  )
  const [auth, setAuth] = useState<Record<string, ProviderAuthStatus>>({})

  useEffect(() => {
    void window.api.providerAuth.status().then((list) => setAuth(Object.fromEntries(list.map((s) => [s.providerId, s]))))
    void refreshProviders()
    return window.api.providerAuth.onStatus((status) => {
      setAuth((current) => ({ ...current, [status.providerId]: status }))
      if (status.state !== 'pending') void refreshProviders()
    })
  }, [refreshProviders])

  const byId = useMemo(() => new Map(providers.map((p) => [p.id, p])), [providers])
  const connectedProviders = useMemo(() => providers.filter((p) => providerReadiness(p).state === 'ready'), [providers])

  if (!settings) return <></>

  const work = settings.work
  const selectedProvider = work.subagentProviderId ? byId.get(work.subagentProviderId) ?? null : null
  const summary = swarmTargetSummary(work, providers)
  const concurrency = clampSwarmConcurrency(work.swarmConcurrency)

  const providerOptions = [
    { value: '', label: 'Same as current chat' },
    ...connectedProviders.map((p) => ({
      value: p.id,
      label: auth[p.id]?.account ? `${p.name} (${auth[p.id].account})` : p.name
    }))
  ]

  if (work.subagentProviderId && !connectedProviders.some((p) => p.id === work.subagentProviderId)) {
    const missing = byId.get(work.subagentProviderId)
    providerOptions.push({
      value: work.subagentProviderId,
      label: `${missing?.name ?? work.subagentProviderId} (not connected)`
    })
  }

  const modelOptions = selectedProvider
    ? selectedProvider.models.map((m) => ({ value: m.id, label: m.label || m.id }))
    : []

  const selectProvider = (providerId: string): void => {
    if (!providerId) {
      void patchSettings({ work: { ...work, subagentProviderId: null, subagentModelId: null } })
      return
    }
    const provider = byId.get(providerId)
    const defaultModel = provider ? pickDefaultSwarmModel(provider) : null
    void patchSettings({
      work: {
        ...work,
        subagentProviderId: providerId,
        subagentModelId: defaultModel?.id ?? null
      }
    })
  }

  const useProviderForSwarm = (provider: Provider): void => {
    const defaultModel = pickDefaultSwarmModel(provider)
    void patchSettings({
      work: {
        ...work,
        swarm: true,
        subagentProviderId: provider.id,
        subagentModelId: defaultModel?.id ?? null
      }
    })
  }

  const accountSpecs = SWARM_ACCOUNT_PROVIDERS.filter((spec) => byId.has(spec.providerId))

  return (
    <>
      <h1 className="settings__h1">Agent swarm</h1>
      <p className="settings__lede">
        Connect your AI accounts to power parallel AI agents. For example, connect your OpenAI or ChatGPT account to run a swarm of{' '}
        <strong>GPT-6-Astra</strong> agents alongside your main chat.
      </p>

      <Section label="Swarm configuration">
        <Card>
          <Row
            title="Enable Swarm mode"
            description="Let Eaon split complex tasks across 2–6 parallel sub-agents (scout, researcher, reviewer, tester, implementer)."
          >
            <Switch
              label="Enable Swarm mode"
              checked={work.swarm}
              onChange={(swarm) => void patchSettings({ work: { ...work, swarm } })}
            />
          </Row>

          <Row
            title="Account providing swarm agents"
            description={
              summary
                ? summary.ready
                  ? `Sub-agents currently run on ${summary.modelLabel}${summary.providerName ? ` via ${summary.providerName}` : ''}.`
                  : `${summary.providerName ?? 'Selected account'} is not connected yet — connect it below to run swarms.`
                : 'Uses the same connected account and model as your active chat.'
            }
          >
            <Select value={work.subagentProviderId ?? ''} onChange={selectProvider} options={providerOptions} />
          </Row>

          {selectedProvider && modelOptions.length > 0 && (
            <Row
              title="Swarm agent model"
              description={`The model each parallel sub-agent uses on ${selectedProvider.name}.`}
            >
              <Select
                value={work.subagentModelId ?? modelOptions[0]?.value ?? ''}
                onChange={(subagentModelId) => void patchSettings({ work: { ...work, subagentModelId } })}
                options={modelOptions}
              />
            </Row>
          )}

          <Row
            title="Parallel agents"
            description="Maximum number of sub-agents running at the same time in a swarm."
          >
            <Select
              value={String(concurrency)}
              onChange={(v) => void patchSettings({ work: { ...work, swarmConcurrency: clampSwarmConcurrency(Number(v)) } })}
              options={Array.from(
                { length: SWARM_CONCURRENCY_MAX - SWARM_CONCURRENCY_MIN + 1 },
                (_, idx) => SWARM_CONCURRENCY_MIN + idx
              ).map((n) => ({ value: String(n), label: `${n} agents` }))}
            />
          </Row>
        </Card>
      </Section>

      <Section label="Connect accounts for AI agents">
        <div className="swarm-accounts">
          {accountSpecs.map((spec) => {
            const provider = byId.get(spec.providerId)
            if (!provider) return null
            const activeForSwarm = work.subagentProviderId === provider.id
            return (
              <SwarmAccountCard
                key={spec.providerId}
                spec={spec}
                provider={provider}
                auth={auth[spec.providerId]}
                activeForSwarm={activeForSwarm}
                onUseForSwarm={() => useProviderForSwarm(provider)}
                onRefresh={refreshProviders}
                onOpenProvider={() => openProviderSettings(provider.id)}
              />
            )
          })}
        </div>
      </Section>
    </>
  )
}

function SwarmAccountCard({
  spec,
  provider,
  auth,
  activeForSwarm,
  onUseForSwarm,
  onRefresh,
  onOpenProvider
}: {
  spec: SwarmAccountSpec
  provider: Provider
  auth: ProviderAuthStatus | undefined
  activeForSwarm: boolean
  onUseForSwarm: () => void
  onRefresh: () => Promise<void>
  onOpenProvider: () => void
}): JSX.Element {
  const connected = isConnected(provider)
  const pending = auth?.state === 'pending'
  const [busy, setBusy] = useState(false)
  const [keyOpen, setKeyOpen] = useState(false)
  const [key, setKey] = useState('')
  const [error, setError] = useState<string | null>(null)

  const defaultModel = useMemo(() => pickDefaultSwarmModel(provider), [provider])

  const run = useCallback(
    async (task: () => Promise<void>) => {
      setBusy(true)
      setError(null)
      try {
        await task()
        await onRefresh()
      } catch (e) {
        setError(errorText(e))
      } finally {
        setBusy(false)
      }
    },
    [onRefresh]
  )

  const signIn = (): Promise<void> =>
    run(async () => {
      const result = await window.api.providerAuth.signIn(provider.id)
      if (result.state === 'error') throw new Error(result.error ?? 'Sign-in did not complete.')
    })

  const signOut = (): Promise<void> =>
    run(async () => {
      await window.api.providerAuth.signOut(provider.id)
    })

  const saveKey = (): Promise<void> =>
    run(async () => {
      const shape = checkKeyShape(provider.id, provider.name, key)
      if (shape.problem) throw new Error(shape.problem)
      await window.api.keys.set(provider.id, shape.key)
      if (!provider.enabled) await window.api.providers.update(provider.id, { enabled: true })
      const listed = await window.api.providers.refresh(provider.id).catch(() => null)
      if (listed?.issue && isLastingIssue(listed.issue.kind)) throw new Error(listed.issue.message)
      setKey('')
      setKeyOpen(false)
    })

  return (
    <div className="swarm-card" data-connected={connected || undefined} data-active={activeForSwarm || undefined}>
      <div className="swarm-card__top">
        <div className="swarm-card__id">
          <span className="swarm-card__logo">
            <BrandIcon id={provider.id} size={20} />
          </span>
          <div className="swarm-card__titles">
            <div className="swarm-card__name-row">
              <span className="swarm-card__name">{provider.name}</span>
              <span className="swarm-card__pill">
                <Sparkles size={11} strokeWidth={2} />
                {spec.agentHighlight}
              </span>
            </div>
            <p className="swarm-card__blurb">{spec.blurb}</p>
          </div>
        </div>

        <div className="swarm-card__actions">
          {connected ? (
            <>
              <span className="swarm-card__status">
                <Check size={13} strokeWidth={2.4} />
                {auth?.account ? auth.account : 'Connected'}
              </span>
              {activeForSwarm ? (
                <span className="swarm-card__active-badge">
                  <Network size={12} strokeWidth={2.2} />
                  Active swarm
                </span>
              ) : (
                <button className="btn btn--primary btn--sm" disabled={busy} onClick={onUseForSwarm}>
                  <Network size={13} strokeWidth={2} />
                  Use {defaultModel ? defaultModel.label : 'for swarm'}
                </button>
              )}
              {spec.method === 'signin' && auth?.signedIn && (
                <button className="btn btn--ghost btn--sm" disabled={busy} onClick={() => void signOut()} title={`Sign out of ${provider.name}`}>
                  <LogOut size={13} strokeWidth={2} />
                </button>
              )}
            </>
          ) : pending ? (
            <button className="btn btn--ghost btn--sm" onClick={() => void window.api.providerAuth.cancel(provider.id)}>
              <Loader2 size={13} className="spin" />
              Cancel
            </button>
          ) : spec.method === 'signin' ? (
            auth?.needsClientId ? (
              <button className="btn btn--ghost btn--sm" onClick={onOpenProvider}>
                Set up in Providers
              </button>
            ) : (
              <button className="btn btn--primary btn--sm" disabled={busy} onClick={() => void signIn()}>
                {busy ? <Loader2 size={13} className="spin" /> : <ExternalLink size={13} strokeWidth={2} />}
                Connect account
              </button>
            )
          ) : (
            <button className="btn btn--primary btn--sm" disabled={busy} onClick={() => setKeyOpen((v) => !v)}>
              <KeyRound size={13} strokeWidth={2} />
              {keyOpen ? 'Close' : 'Connect with key'}
            </button>
          )}
        </div>
      </div>

      {pending && auth?.prompt && (
        <div className="swarm-card__prompt">
          <span>{auth.prompt.message ?? 'Finish signing in in your browser.'}</span>
          {auth.prompt.code && <code className="swarm-card__code">{auth.prompt.code}</code>}
          <a href={auth.prompt.url} target="_blank" rel="noreferrer" className="swarm-card__link">
            Open sign-in page <ExternalLink size={12} />
          </a>
        </div>
      )}

      {keyOpen && !connected && (
        <form
          className="swarm-card__keyform"
          onSubmit={(e) => {
            e.preventDefault()
            void saveKey()
          }}
        >
          <input
            type="password"
            className="input"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder={`Paste your ${provider.name} API key`}
            autoFocus
          />
          <button type="submit" className="btn btn--primary btn--sm" disabled={busy || !key.trim()}>
            {busy ? <Loader2 size={13} className="spin" /> : 'Save & connect'}
          </button>
          {provider.keyUrl && (
            <a href={provider.keyUrl} target="_blank" rel="noreferrer" className="swarm-card__link">
              Get key <ExternalLink size={12} />
            </a>
          )}
        </form>
      )}

      {connected && provider.models.length > 0 && (
        <div className="swarm-card__models">
          <span className="swarm-card__models-label">Available agents:</span>
          {provider.models.slice(0, 5).map((m) => (
            <span key={m.id} className="swarm-card__model-tag">
              {m.label || m.id}
            </span>
          ))}
          {provider.models.length > 5 && <span className="swarm-card__model-more">+{provider.models.length - 5} more</span>}
        </div>
      )}

      {error && <p className="swarm-card__error">{error}</p>}
    </div>
  )
}
