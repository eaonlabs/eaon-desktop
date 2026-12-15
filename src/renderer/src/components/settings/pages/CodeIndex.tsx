import { PageHeader } from '../PageHeader'
import { useEffect, useState } from 'react'
import { RefreshCw, Trash2 } from '../../icons'
import { useShallow } from 'zustand/react/shallow'
import { codeFolder, useApp } from '../../../state/store'
import { Card, Row, Section, Select, Switch } from '../../ui'

type EmbeddingModel = { providerId: string; modelId: string; label: string; dimensions: number }

/**
 * Controls for the local codebase index that powers Eaon Work's
 * `codebase_search`. The important thing this page communicates is that the
 * index still works *without* an embedding model — it just drops to keyword
 * matching — because Anthropic-only users have no embeddings endpoint at all.
 */
export function CodeIndexPage(): JSX.Element {
  const { settings, patchSettings, indexStatus, reindex } = useApp(
    useShallow((s) => ({
      settings: s.settings,
      patchSettings: s.patchSettings,
      indexStatus: s.indexStatus,
      reindex: s.reindex
    }))
  )
  const [models, setModels] = useState<EmbeddingModel[]>([])
  const [state, setState] = useState('')

  // The project of the chat behind Settings.
  const cwd = useApp((s) => codeFolder(s))

  useEffect(() => {
    void window.api.codeIndex.embeddingModels().then((result) => {
      setModels(result.models)
      setState(result.state)
    })
  }, [settings])

  if (!settings) return <></>
  const config = settings.codeIndex

  const selected = config.embeddingModelId ? `${config.embeddingProviderId}:${config.embeddingModelId}` : ''

  const options = [
    { value: '', label: 'None — keyword search only' },
    ...models.map((model) => ({ value: `${model.providerId}:${model.modelId}`, label: model.label }))
  ]

  const chooseModel = (value: string): void => {
    // Split at the first colon only: model ids have their own (`nomic-embed-text:latest`,
    // a download's `<model>:<quant>`), and `split(':')` dropped everything after it.
    const at = value.indexOf(':')
    const [embeddingProviderId, embeddingModelId] = value ? [value.slice(0, at), value.slice(at + 1)] : [null, null]
    void patchSettings({ codeIndex: { ...config, embeddingProviderId, embeddingModelId } })
  }

  const busy = indexStatus?.state === 'indexing'

  return (
    <>
      <PageHeader title="Code index" lede={<>
        Eaon indexes the project a chat codes in so it can search code by meaning, not just by keyword. The index is
        built and stored entirely on this machine.
      </>} />

      <Section label="Status">
        <Card>
          <Row
            title="Project folder"
            description={cwd ?? 'No project open. Open one under Projects in Chat, or pick one with Work in a project under the message box.'}
          />
          <Row
            title="Index"
            description={
              busy
                ? (indexStatus?.phase ?? 'Working…')
                : indexStatus?.state === 'error'
                  ? (indexStatus.error ?? 'Indexing failed.')
                  : indexStatus?.state === 'ready'
                    ? `${indexStatus.files.toLocaleString()} files · ${indexStatus.chunks.toLocaleString()} chunks · ${
                        indexStatus.embedded ? 'semantic search' : 'keyword search'
                      }${indexStatus.truncated ? ' · truncated at the size limit' : ''}`
                    : 'Not built yet.'
            }
          >
            <button className="btn" disabled={!cwd || busy} onClick={() => void reindex(true)}>
              <RefreshCw size={14} strokeWidth={1.9} className={busy ? 'spinner' : undefined} />
              {busy ? 'Indexing…' : indexStatus?.state === 'ready' ? 'Rebuild' : 'Build'}
            </button>
            <button
              className="btn btn--ghost"
              disabled={!cwd || busy}
              onClick={() => {
                if (cwd) void window.api.codeIndex.clear(cwd)
              }}
            >
              <Trash2 size={14} strokeWidth={1.9} />
              Clear
            </button>
          </Row>
          <Row
            title="Index automatically"
            description="Refresh the index when a project folder is opened. Only changed files are re-processed."
          >
            <Switch
              label="Index automatically"
              checked={config.autoIndex}
              onChange={(autoIndex) => void patchSettings({ codeIndex: { ...config, autoIndex } })}
            />
          </Row>
        </Card>
      </Section>

      <Section label="Semantic search">
        <Card>
          <Row
            title="Embedding model"
            description="Used to turn code into vectors so search understands intent. Chunks of changed files are sent to this provider; nothing else leaves your machine."
          >
            <Select width={260} value={selected} onChange={chooseModel} options={options} />
          </Row>
        </Card>
        <div className="kv">{state}</div>
      </Section>

      <Section label="Agent">
        <Card>
          <Row
            title="Maximum tool steps"
            description="How many times the agent may search, read, edit or run commands within a single reply. With no limit it keeps going until it’s done, and stops only when it’s going round in circles."
          >
            <Select
              width={140}
              value={String(config.maxToolRounds)}
              onChange={(value) => void patchSettings({ codeIndex: { ...config, maxToolRounds: Number(value) } })}
              options={[
                { value: '0', label: 'No limit' },
                { value: '40', label: '40' },
                { value: '100', label: '100' },
                { value: '250', label: '250' },
                { value: '500', label: '500' }
              ]}
            />
          </Row>
          <Row
            title="Goal: times to keep going"
            description="How many times goal mode may send the agent back to work in one reply before it pauses."
          >
            <Select
              width={140}
              value={String(settings.work.goalMaxIterations)}
              onChange={(value) => void patchSettings({ work: { ...settings.work, goalMaxIterations: Number(value) } })}
              options={['4', '8', '16', '32'].map((value) => ({ value, label: value }))}
            />
          </Row>
          <Row title="Goal: time limit" description="Goal mode pauses once one reply has been working this long.">
            <Select
              width={140}
              value={String(settings.work.goalMaxMinutes)}
              onChange={(value) => void patchSettings({ work: { ...settings.work, goalMaxMinutes: Number(value) } })}
              options={[
                { value: '15', label: '15 minutes' },
                { value: '30', label: '30 minutes' },
                { value: '60', label: '1 hour' },
                { value: '180', label: '3 hours' },
                { value: '0', label: 'No limit' }
              ]}
            />
          </Row>
          <Row
            title="Goal: token limit"
            description="Goal mode pauses once one reply has used this many tokens, counting what is sent and received."
          >
            <Select
              width={140}
              value={String(settings.work.goalMaxTokens)}
              onChange={(value) => void patchSettings({ work: { ...settings.work, goalMaxTokens: Number(value) } })}
              options={[
                { value: '500000', label: '500K' },
                { value: '2000000', label: '2M' },
                { value: '5000000', label: '5M' },
                { value: '0', label: 'No limit' }
              ]}
            />
          </Row>
        </Card>
      </Section>
    </>
  )
}
