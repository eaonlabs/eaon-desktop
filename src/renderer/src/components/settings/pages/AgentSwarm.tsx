import { PageHeader } from '../PageHeader'
import { useEffect, useMemo, useState, type JSX } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type { Provider } from '@shared/types'
import type { ProviderAuthStatus } from '@shared/providers'
import { findModel, providerReadiness } from '@shared/modelSelection'
import {
  SWARM_ACCOUNT_PROVIDERS,
  SWARM_CONCURRENCY_MAX,
  SWARM_CONCURRENCY_MIN,
  clampSwarmConcurrency,
  pickDefaultSwarmModel,
  swarmModels,
  swarmTargetSummary
} from '@shared/swarmAccounts'
import { useApp } from '../../../state/store'
import { BrandIcon } from '../../../icons/brand'
import { Card, Row, Section, Select, Switch } from '../../ui'
import { ROW_LOGO } from './Providers'

/**
 * Settings → Agent swarm: whether Swarm is on, which connected account and
 * model its sub-agents run on, and how many work at once. Accounts are
 * connected in Settings → Model providers, so signing in and keys live in one
 * place; this page sends you there.
 */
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
  // Which account each sign-in is, so two ChatGPT accounts can be told apart.
  const [auth, setAuth] = useState<Record<string, ProviderAuthStatus>>({})

  useEffect(() => {
    void window.api.providerAuth.status().then((list) => setAuth(Object.fromEntries(list.map((s) => [s.providerId, s]))))
    void refreshProviders()
  }, [refreshProviders])

  const ready = useMemo(() => providers.filter((p) => providerReadiness(p).state === 'ready'), [providers])

  if (!settings) return <></>

  const work = settings.work
  const chosen = work.subagentProviderId ? providers.find((p) => p.id === work.subagentProviderId) ?? null : null
  const summary = swarmTargetSummary(work, providers)
  const accountName = (p: Provider): string => (auth[p.id]?.account ? `${p.name} (${auth[p.id].account})` : p.name)

  const accountOptions = [{ value: '', label: 'Same as the chat' }, ...ready.map((p) => ({ value: p.id, label: accountName(p) }))]
  if (work.subagentProviderId && !ready.some((p) => p.id === work.subagentProviderId)) {
    accountOptions.push({ value: work.subagentProviderId, label: `${chosen?.name ?? work.subagentProviderId} (not ready)` })
  }

  const fallback = chosen ? pickDefaultSwarmModel(chosen) : null
  const modelOptions = chosen
    ? [{ value: '', label: 'Same as the chat' }, ...swarmModels(chosen).map((m) => ({ value: m.id, label: m.label || m.id }))]
    : []
  if (chosen && work.subagentModelId && !findModel(chosen.models, work.subagentModelId)) {
    modelOptions.push({ value: work.subagentModelId, label: `${work.subagentModelId} (no longer offered)` })
  }

  const accountDescription = !chosen
    ? work.subagentProviderId
      ? (summary?.reason ?? 'The account Swarm is set to isn’t in Eaon any more.')
      : 'Sub-agents use the chat’s own account and model.'
    : summary && !summary.ready
      ? `${summary.reason} Fix it below, or choose another account.`
      : `Sub-agents run on ${chosen.name}, whatever the chat uses.`

  // Suggested accounts that Eaon offers, the ready ones first.
  const accounts = SWARM_ACCOUNT_PROVIDERS.map((id) => providers.find((p) => p.id === id))
    .filter((p): p is Provider => Boolean(p))
    .sort((a, b) => Number(providerReadiness(b).state === 'ready') - Number(providerReadiness(a).state === 'ready'))

  return (
    <>
      <PageHeader title="Agent swarm" lede={<>
        Swarm lets Eaon split a big task across sub-agents that work in parallel. They can run on a different account from the chat, such as your ChatGPT plan while the chat uses an API key.
      </>} />

      <Section>
        <Card>
          <Row title="Swarm" description="Let Eaon split a big task across sub-agents: a scout, researchers, reviewers, testers and implementers.">
            <Switch label="Swarm" checked={work.swarm} onChange={(swarm) => void patchSettings({ work: { swarm } })} />
          </Row>
          <Row title="Account" description={accountDescription}>
            <Select
              value={work.subagentProviderId ?? ''}
              onChange={(id) => void patchSettings({ work: { subagentProviderId: id || null, subagentModelId: null } })}
              options={accountOptions}
            />
          </Row>
          {chosen && modelOptions.length > 1 && (
            <Row
              title="Model"
              description={
                fallback
                  ? `“Same as the chat” uses the chat’s model when ${chosen.name} has it, and ${fallback.label || fallback.id} when it doesn’t.`
                  : `The model each sub-agent uses on ${chosen.name}.`
              }
            >
              <Select
                value={work.subagentModelId ?? ''}
                onChange={(id) => void patchSettings({ work: { subagentModelId: id || null } })}
                options={modelOptions}
              />
            </Row>
          )}
          <Row title="Sub-agents at once" description="More finish sooner, and use up a plan’s limits or an API budget faster.">
            <Select
              value={String(clampSwarmConcurrency(work.swarmConcurrency))}
              onChange={(v) => void patchSettings({ work: { swarmConcurrency: clampSwarmConcurrency(Number(v)) } })}
              options={Array.from({ length: SWARM_CONCURRENCY_MAX - SWARM_CONCURRENCY_MIN + 1 }, (_, i) => String(SWARM_CONCURRENCY_MIN + i)).map((n) => ({
                value: n,
                label: n
              }))}
            />
          </Row>
        </Card>
      </Section>

      <Section label="Accounts">
        <Card>
          {accounts.map((provider) => {
            const readiness = providerReadiness(provider)
            const isReady = readiness.state === 'ready'
            const inUse = work.subagentProviderId === provider.id
            return (
              <div className="row" key={provider.id}>
                <BrandIcon id={provider.id} name={provider.name} size={ROW_LOGO} />
                <div className="row__body">
                  <div className="row__title">{provider.name}</div>
                  <div className="row__desc">{isReady ? (auth[provider.id]?.account ?? 'Connected') : readiness.reason}</div>
                </div>
                <div className="row__trail">
                  {isReady && inUse ? (
                    <span className="bx-status" data-state="on">
                      <span className="bx-status__dot" aria-hidden="true" />
                      Swarm uses this
                    </span>
                  ) : isReady ? (
                    <button
                      className="btn btn--sm"
                      onClick={() => void patchSettings({ work: { swarm: true, subagentProviderId: provider.id, subagentModelId: null } })}
                    >
                      Use for Swarm
                    </button>
                  ) : (
                    <button className="btn btn--sm" title="Opens Settings → Model providers" onClick={() => openProviderSettings(provider.id)}>
                      Set up
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </Card>
      </Section>
    </>
  )
}
