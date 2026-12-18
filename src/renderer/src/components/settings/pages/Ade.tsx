import { PageHeader } from '../PageHeader'
import { useEffect, useMemo, useState, type JSX } from 'react'
import { Download, FolderSearch, Loader2 } from '../../icons'
import { useShallow } from 'zustand/react/shallow'
import { setTabShown, useApp } from '../../../state/store'
import { shownTabs } from '@shared/tabs'
import { useAdeSessions } from '../../code/sessionsStore'
import { AgentMark } from '../../code/terminal/TerminalWorkspace'
import { Card, Row, Section, Segmented, Select, Switch } from '../../ui'
import { useLocalSpeech } from '../../../lib/localSpeech'
import { LOCAL_SPEECH_ID, LOCAL_SPEECH_MODELS, SPEECH_PROVIDERS, localSpeechModel } from '@shared/speech'
import { useTerminals } from '../../code/terminal/terminalStore'
import { DEFAULT_THEME_ID, TERMINAL_THEMES, type TerminalTheme } from '../../code/terminal/themes'
import { appTheme } from '../../code/terminal/registry'
import { ageLabel, folderName, homeRelative, type AdeImportCandidate } from '@shared/adeSessions'
import { HoldToTalkRows } from './HoldToTalk'
import { AUTO_SLEEP_CHOICES, autoSleepLabel } from '@shared/adeSleep'
import { WorktreeCopySection } from './AdeWorktreeCopy'
import { cleanMergedWorktrees } from '../../code/mergedCleanup'
import { cleanedNotice } from '@shared/adeCleanup'
import { importedLine, useAgentAppsImport } from '../../AgentAppsImport'
import { ImportSources } from '../../ImportSources'

const clean = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')


/**
 * From other apps: the sessions and project scripts Conductor, Orca,
 * Paradev (Superset), Claude Squad, T3 Code, Synara and Crystal have on
 * this computer, picked and brought in (components/AgentAppsImport.tsx).
 */
function OtherApps({ onOpen }: { onOpen: () => void }): JSX.Element {
  const state = useAgentAppsImport()
  const { apps, count, working, done, error } = state
  return (
    <Section label="From other apps">
      <Card>
        <Row
          title="Bring your sessions over"
          description="Your sessions and their chats from Conductor, Orca, Paradev, Claude Squad, T3 Code, Synara and Crystal, picked up where you left off. Nothing in those apps changes."
        >
          <button type="button" className="btn btn--sm" onClick={state.rescan} disabled={apps === null || working}>
            {apps === null ? <Loader2 size={13} strokeWidth={2} className="spinner" /> : <FolderSearch size={13} strokeWidth={1.9} />}
            {apps === null ? 'Looking…' : 'Look again'}
          </button>
        </Row>
        <div className="ade-apps">
          <ImportSources work={state} />
        </div>
        {error && (
          <div className="row">
            <div className="row__body">
              <div className="row__desc ade-import__error" role="alert">
                {error}
              </div>
            </div>
          </div>
        )}
        {(state.total > 0 || done) && (
          <div className="ade-import__foot ade-apps__foot">
            {done && (
              <span className="ade-import__done" role="status">
                {importedLine(done)}
                {done.sessions > 0 && (
                  <button type="button" className="ade-import__toggle" onClick={onOpen}>
                    Open the ADE
                  </button>
                )}
              </span>
            )}
            <button type="button" className="btn btn--primary btn--sm" disabled={count === 0 || working} onClick={() => void state.run()}>
              <Download size={13} strokeWidth={2} />
              {working ? 'Importing…' : 'Import'}
            </button>
          </div>
        )}
      </Card>
    </Section>
  )
}

/**
 * Settings → ADE: bringing in the sessions Claude Code and Codex already have
 * on this computer, and where new sessions' worktrees go.
 */
export function AdePage(): JSX.Element {
  const [root, setRoot] = useState<{ path: string; home: string } | null>(null)
  const tidy = (path: string): string => homeRelative(path, root?.home)
  const [scan, setScan] = useState<'idle' | 'looking' | 'done'>('idle')
  const [found, setFound] = useState<AdeImportCandidate[]>([])
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const [importing, setImporting] = useState(false)
  const [imported, setImported] = useState<number | null>(null)

  useEffect(() => {
    void window.api.ade.worktreesRoot().then(setRoot, () => setRoot(null))
  }, [])

  const look = async (): Promise<void> => {
    setScan('looking')
    setError(null)
    setImported(null)
    try {
      const list = await window.api.ade.importScan()
      setFound(list)
      // Everything not already in the ADE starts ticked: importing is the point of looking.
      setPicked(new Set(list.filter((c) => !c.already).map((c) => c.cwd)))
      setScan('done')
    } catch (e) {
      setError(clean(e))
      setScan('idle')
    }
  }

  const choosable = useMemo(() => found.filter((c) => !c.already), [found])

  const doImport = async (): Promise<void> => {
    setImporting(true)
    setError(null)
    try {
      const folders = choosable.filter((c) => picked.has(c.cwd)).map((c) => ({ cwd: c.cwd, at: c.conversations[0]?.touched ?? Date.now() }))
      const made = await window.api.ade.import(folders)
      setImported(made.length)
      await useAdeSessions.getState().load()
      if (made.length > 0) setTabShown('ade', true)
      setFound((list) => list.map((c) => (picked.has(c.cwd) ? { ...c, already: true } : c)))
      setPicked(new Set())
    } catch (e) {
      setError(clean(e))
    } finally {
      setImporting(false)
    }
  }

  const openAde = (): void => {
    const app = useApp.getState()
    const ade = app.workspaces.find((w) => w.kind === 'code')
    if (ade) app.setWorkspace(ade.id)
    app.setView('chat')
  }

  const now = Date.now()
  const count = choosable.filter((c) => picked.has(c.cwd)).length

  return (
    <>
      <PageHeader title="ADE" lede={<>Sessions in the ADE: a piece of work in a project, on a branch of its own, with the coding agents working on it.</>} />

      <AdeTabSection />
      <LookSection />
      <AgentTerminalsSection />

      <Section label="Import sessions">
        <Card>
          <Row
            title="Bring back ADE sessions"
            description="Finds the Claude Code and Codex conversations that ran in the ADE’s own terminals and adds a session for each folder they ran in. Sessions you removed, and conversations from anywhere else, are left out. Nothing in Claude Code or Codex changes."
          >
            <button type="button" className="btn btn--sm" onClick={() => void look()} disabled={scan === 'looking'}>
              {scan === 'looking' ? <Loader2 size={13} strokeWidth={2} className="spinner" /> : <FolderSearch size={13} strokeWidth={1.9} />}
              {scan === 'looking' ? 'Looking…' : scan === 'done' ? 'Look again' : 'Find sessions'}
            </button>
          </Row>
          {error && (
            <div className="row">
              <div className="row__body">
                <div className="row__desc ade-import__error" role="alert">
                  {error}
                </div>
              </div>
            </div>
          )}
          {scan === 'done' && found.length === 0 && (
            <div className="row">
              <div className="row__body">
                <div className="row__desc">Nothing to bring back: every Claude Code or Codex conversation that ran in the ADE is in a session already, or its folder is gone or was removed.</div>
              </div>
            </div>
          )}
          {found.length > 0 && (
            <div className="ade-import" role="group" aria-label="Folders with conversations">
              <div className="ade-import__bar">
                <span>
                  {found.length} {found.length === 1 ? 'folder' : 'folders'} · {found.reduce((n, c) => n + c.conversations.length, 0)} conversations
                </span>
                {choosable.length > 0 && (
                  <button
                    type="button"
                    className="ade-import__toggle"
                    onClick={() => setPicked(count === choosable.length ? new Set() : new Set(choosable.map((c) => c.cwd)))}
                  >
                    {count === choosable.length ? 'Select none' : 'Select all'}
                  </button>
                )}
              </div>
              <ul className="ade-import__list">
                {found.map((candidate) => {
                  const claude = candidate.conversations.filter((c) => c.agent === 'claude').length
                  const codex = candidate.conversations.filter((c) => c.agent === 'codex').length
                  const latest = candidate.conversations[0]
                  return (
                    <li key={candidate.cwd}>
                      <label className="ade-import__item" data-already={candidate.already || undefined}>
                        <input
                          type="checkbox"
                          disabled={candidate.already}
                          checked={candidate.already || picked.has(candidate.cwd)}
                          onChange={(e) =>
                            setPicked((set) => {
                              const next = new Set(set)
                              if (e.target.checked) next.add(candidate.cwd)
                              else next.delete(candidate.cwd)
                              return next
                            })
                          }
                        />
                        <span className="ade-import__text">
                          <span className="ade-import__name">
                            {folderName(candidate.cwd)}
                            {candidate.project !== candidate.cwd && <span className="ade-import__in"> in {folderName(candidate.project)}</span>}
                          </span>
                          <span className="ade-import__meta">
                            {tidy(candidate.cwd)}
                            {candidate.branch ? ` · ${candidate.branch}` : ''}
                          </span>
                          {latest && <span className="ade-import__latest">{latest.title}</span>}
                        </span>
                        <span className="ade-import__counts">
                          {claude > 0 && (
                            <span title={`${claude} Claude Code`}>
                              <AgentMark agent="claude" size={13} />
                              {claude}
                            </span>
                          )}
                          {codex > 0 && (
                            <span title={`${codex} Codex`}>
                              <AgentMark agent="codex" size={13} />
                              {codex}
                            </span>
                          )}
                          <span className="ade-import__age">{candidate.already ? 'In the ADE' : latest ? ageLabel(latest.touched, now) : ''}</span>
                        </span>
                      </label>
                    </li>
                  )
                })}
              </ul>
              <div className="ade-import__foot">
                {imported !== null && (
                  <span className="ade-import__done" role="status">
                    {imported === 0 ? 'Nothing new to import.' : `Imported ${imported} ${imported === 1 ? 'session' : 'sessions'}.`}
                    {imported > 0 && (
                      <button type="button" className="ade-import__toggle" onClick={openAde}>
                        Open the ADE
                      </button>
                    )}
                  </span>
                )}
                <button type="button" className="btn btn--primary btn--sm" disabled={count === 0 || importing} onClick={() => void doImport()}>
                  {importing ? 'Importing…' : count === 0 ? 'Import' : `Import ${count} ${count === 1 ? 'session' : 'sessions'}`}
                </button>
              </div>
            </div>
          )}
        </Card>
      </Section>

      <OtherApps onOpen={openAde} />

      <Section label="New sessions">
        <Card>
          <Row
            title="Worktrees"
            description={`A new session in a git project gets a branch of its own, checked out in its own folder${root ? ` under ${tidy(root.path)}` : ''}, so agents in different sessions never edit the same files. Your project folder isn’t touched.`}
          />
        </Card>
      </Section>

      <CleanupSection />
      <SleepSection />
      <WorktreeCopySection />
      <DictationSection />
      <TerminalThemeSection />
    </>
  )
}

/**
 * Merged worktrees cleaned up (shared/adeCleanup.ts): on, a session whose pull
 * request merged loses the worktree Eaon made for it, every few minutes.
 * Clean up now does it at once and says what it found.
 */
function CleanupSection(): JSX.Element {
  const on = useApp((s) => s.settings?.ade.cleanMergedWorktrees ?? false)
  const patchSettings = useApp((s) => s.patchSettings)
  const [state, setState] = useState<{ busy: true } | { busy: false; said: string } | null>(null)
  const now = async (): Promise<void> => {
    setState({ busy: true })
    try {
      const done = await cleanMergedWorktrees()
      setState({ busy: false, said: done.length > 0 ? cleanedNotice(done) : 'No merged worktrees to clean up right now.' })
    } catch (error) {
      setState({ busy: false, said: clean(error) })
    }
  }
  return (
    <Section label="Cleanup">
      <Card>
        <Row
          title="Clean up merged worktrees"
          description="When a session’s pull request is merged, Eaon removes the worktree it made for that session and takes the session off the list. Its branch stays, and so do its agents’ conversations. Never the session that’s open, one with an agent working or a terminal busy in the last 10 minutes, or a worktree with changes or commits that weren’t merged."
        >
          <Switch label="Clean up merged worktrees" checked={on} onChange={(next) => void patchSettings({ ade: { cleanMergedWorktrees: next } })} />
        </Row>
        {on && (
          <Row title="Clean up now" description={state && !state.busy ? state.said : 'Checks every session’s pull request now instead of waiting for the next look, every 10 minutes.'}>
            <button type="button" className="btn btn--sm" onClick={() => void now()} disabled={state?.busy === true}>
              {state?.busy && <Loader2 size={13} strokeWidth={2} className="spinner" />}
              Clean up now
            </button>
          </Row>
        )}
      </Card>
    </Section>
  )
}

/**
 * Sessions asleep (shared/adeSleep.ts): what a session left running costs, and
 * when Eaon puts one to sleep on its own. A session's menu in the sidebar
 * puts it (or every other one) to sleep by hand.
 */
/**
 * The ADE's tab, an option like the others (shared/tabs.ts): on or off here,
 * as in Settings → General → Tabs. Everything in it stays either way.
 */
function AdeTabSection(): JSX.Element {
  const tabs = useApp((s) => s.settings?.general.tabs)
  const shown = shownTabs(tabs)
  const on = shown.includes('ade')
  const last = on && shown.length === 1
  return (
    <Section label="Tab">
      <Card>
        <Row
          title="Show the ADE tab"
          description="The ADE as one of the tabs at the top of the sidebar. Your sessions and terminals stay either way, and issues and reviews still open in it."
        >
          <span title={last ? 'One tab stays' : undefined}>
            <Switch label="Show the ADE tab" checked={on} disabled={last} onChange={(next) => setTabShown('ade', next)} />
          </span>
        </Row>
      </Card>
    </Section>
  )
}

/** How the terminals are drawn: squared (the default) or as rounded cards; and whether closing a busy one asks first. */
function LookSection(): JSX.Element {
  const look = useApp((s) => s.settings?.ade.look ?? 'rounded')
  const engine = useApp((s) => s.settings?.ade.engine ?? 'xterm')
  const confirmClose = useApp((s) => s.settings?.ade.confirmClose ?? true)
  const agentRow = useApp((s) => s.settings?.ade.agentRow ?? false)
  const progressCards = useApp((s) => s.settings?.ade.progressCards ?? true)
  const patchSettings = useApp((s) => s.patchSettings)
  return (
    <Section label="Look">
      <Card>
        <Row title="Terminals" description="Squared: one panel of flat terminals split by thin lines, with your agents in a row above them. Rounded: rounded cards with a title bar, as before.">
          <Segmented
            value={look}
            options={[
              { value: 'squared', label: 'Squared' },
              { value: 'rounded', label: 'Rounded' }
            ]}
            onChange={(next) => void patchSettings({ ade: { look: next } })}
          />
        </Row>
        <Row
          title="Terminal engine"
          description="Ghostty runs your terminals on Ghostty's own terminal core. It draws only when something changes, and a full terminal uses about half the memory, keeping about 5,000 lines of scrollback where xterm.js keeps 10,000. New terminals use it straight away; open ones switch when Eaon next starts."
        >
          <Segmented
            value={engine}
            options={[
              { value: 'xterm', label: 'xterm.js' },
              { value: 'ghostty', label: 'Ghostty (beta)' }
            ]}
            onChange={(next) => void patchSettings({ ade: { engine: next } })}
          />
        </Row>
        <Row
          title="Row of agents"
          description="Your installed coding agents in a row over the terminals, each opened with one click. Off, New terminal in the top bar opens them instead."
        >
          <Switch label="Row of agents" checked={agentRow} onChange={(next) => void patchSettings({ ade: { agentRow: next } })} />
        </Row>
        <Row
          title="Ask before closing a busy terminal"
          description="When an agent or another program is still running in a terminal, closing it asks first, since closing ends it. A shell at its prompt closes straight away."
        >
          <Switch label="Ask before closing a busy terminal" checked={confirmClose} onChange={(next) => void patchSettings({ ade: { confirmClose: next } })} />
        </Row>
        <Row
          title="Progress cards"
          description="While a command carries something, like an install, a clone or a download, a card over its terminal shows from where to where, how far it has got and how long is left."
        >
          <Switch label="Progress cards" checked={progressCards} onChange={(next) => void patchSettings({ ade: { progressCards: next } })} />
        </Row>
      </Card>
    </Section>
  )
}

/** Coding agents in the terminals may use the other terminals (main/features/terminals/agentTools.ts). */
function AgentTerminalsSection(): JSX.Element {
  const on = useApp((s) => s.settings?.ade.agentTerminals ?? true)
  const patchSettings = useApp((s) => s.patchSettings)
  return (
    <Section label="Agents">
      <Card>
        <Row
          title="Agents can use the terminals"
          description="A coding agent in a terminal can open more terminals (Claude Code, Codex, any CLI or a shell), type into them, read what they show, wait for them and close the ones agents opened. Claude Code and Codex get these as tools; every terminal also has the eaon-term command. Applies to terminals opened from now on."
        >
          <Switch label="Agents can use the terminals" checked={on} onChange={(next) => void patchSettings({ ade: { agentTerminals: next } })} />
        </Row>
      </Card>
    </Section>
  )
}

function SleepSection(): JSX.Element {
  const minutes = useApp((s) => s.settings?.ade.autoSleepMinutes ?? 0)
  const patchSettings = useApp((s) => s.patchSettings)
  return (
    <Section label="Memory">
      <Card>
        <Row
          title="Sleep idle sessions"
          description="A session you leave keeps its terminals and agents running. Asleep, they close and give their memory back; open the session and they start again, Claude Code and Codex on the same conversations. Never the session that’s open, one with an agent working, or one running a local server."
        >
          <Select
            value={String(minutes)}
            options={AUTO_SLEEP_CHOICES.map((m) => ({ value: String(m), label: autoSleepLabel(m) }))}
            width={190}
            onChange={(next) => void patchSettings({ ade: { autoSleepMinutes: Number(next) } })}
          />
        </Row>
        <Row title="By hand" description="Right-click a session in the ADE’s sidebar: Sleep session, or Sleep other sessions. Asleep sessions show a moon." />
      </Card>
    </Section>
  )
}

/**
 * The ADE's terminal theme. It was a Theme button in the ADE's top bar; it
 * lives here with the rest of the ADE's settings now, and `/theme` typed in
 * any terminal still opens the picker that previews them in place.
 */
function TerminalThemeSection(): JSX.Element {
  const ade = useApp((s) => s.settings?.ade)
  const saveLook = useTerminals((s) => s.saveLook)
  const current = ade?.theme ?? DEFAULT_THEME_ID
  const scenes = ade?.scenes ?? true
  return (
    <Section label="Terminal theme">
      <Card>
        <div className="ade-themes" role="radiogroup" aria-label="Terminal theme">
          {TERMINAL_THEMES.map((theme) => (
            <button
              key={theme.id}
              type="button"
              role="radio"
              aria-checked={theme.id === current}
              className="ade-theme"
              data-on={theme.id === current || undefined}
              title={theme.blurb}
              onClick={() => saveLook({ theme: theme.id })}
            >
              <ThemeSwatch theme={theme} />
              <span className="ade-theme__name">{theme.name}</span>
            </button>
          ))}
        </div>
        <Row title="Scenes" description="Draw the theme’s picture (a forest, a night sky…) behind the terminal text.">
          <Switch label="Scenes" checked={scenes} onChange={(on) => saveLook({ scenes: on })} />
        </Row>
        <Row title="In a terminal" description="Type /theme in any ADE terminal to try themes on your panes before keeping one." />
      </Card>
    </Section>
  )
}

/** A theme's background with a few of its colours on it; the app's own colours for Eaon. */
function ThemeSwatch({ theme }: { theme: TerminalTheme }): JSX.Element {
  const c = theme.colors
  // Eaon's own palette is the app's, read when drawn; without its dots the
  // selected (default) swatch looked empty next to every other theme.
  const own = c ? null : appTheme()
  const dots = c ? [c.red, c.green, c.yellow, c.blue, c.magenta] : [own?.red, own?.green, own?.yellow, own?.blue, own?.magenta].filter((color): color is string => Boolean(color))
  return (
    <span className="ade-theme__swatch" style={c ? { background: c.background } : undefined} data-own={c ? undefined : ''}>
      {dots.map((color, i) => (
        <span key={i} className="ade-theme__dot" style={{ background: color }} />
      ))}
      <span className="ade-theme__text" style={c ? { color: c.foreground } : undefined}>
        Aa
      </span>
    </span>
  )
}

const SAME = '__same'
const pickValue = (providerId: string, modelId: string | null): string => `${providerId}::${modelId ?? ''}`

/**
 * Settings → ADE → Speech to text: hold a key to dictate (into a terminal
 * here, code/terminal/AdeDictation.tsx; the key is the app's, HoldToTalk.tsx),
 * and which model the ADE uses — the one under Model providers, a hosted
 * one, or one that runs on this computer.
 */
function DictationSection(): JSX.Element {
  const { dictation, patchSettings, providers } = useApp(useShallow((s) => ({ dictation: s.settings?.ade?.dictation, patchSettings: s.patchSettings, providers: s.providers })))
  const providerId = dictation?.speechProviderId ?? null
  const modelId = dictation?.speechModelId ?? null
  const local = useLocalSpeech()
  const [failed, setFailed] = useState<string | null>(null)

  const save = (patch: Partial<NonNullable<typeof dictation>>): void => void patchSettings({ ade: { dictation: patch } })

  const nameOf = (id: string): string => providers.find((p) => p.id === id)?.name ?? id
  const options = [
    { value: SAME, label: 'Same as Model providers → Speech to text' },
    ...[...LOCAL_SPEECH_MODELS, ...(local?.hub ?? [])].map((m) => ({ value: pickValue(LOCAL_SPEECH_ID, m.id), label: `On this computer — ${m.label}` })),
    ...SPEECH_PROVIDERS.filter((sp) => providers.some((p) => p.id === sp.providerId)).flatMap((sp) =>
      sp.models.map((m) => ({ value: pickValue(sp.providerId, m.id), label: `${nameOf(sp.providerId)} — ${m.label}` }))
    )
  ]
  const value = providerId ? pickValue(providerId, modelId) : SAME
  const isLocal = providerId === LOCAL_SPEECH_ID
  const model = isLocal ? localSpeechModel(modelId, local?.hub) : undefined
  const downloaded = Boolean(model && local?.downloaded.includes(model.id))
  const downloading = model && local?.downloading?.id === model.id ? local.downloading.progress : null
  const hosted = providerId && !isLocal ? providers.find((p) => p.id === providerId) : undefined
  const needsKey = Boolean(hosted && !hosted.local && hosted.auth !== 'none' && !hosted.hasKey)

  const download = (): void => {
    if (!model) return
    setFailed(null)
    window.api.voice.localDownload(model.id).catch((e: unknown) => {
      const message = clean(e)
      if (!/abort/i.test(message)) setFailed(message)
    })
  }

  return (
    <Section label="Speech to text">
      <Card>
        <HoldToTalkRows description="Hold the key and speak. In the ADE, what you said goes into the terminal you last typed in, ready for you to press Enter; in Chat and Workers, into the message box. The same key everywhere." />
        <Row title="Model in the ADE" description="Online models send the recording to that provider. Models on this computer download once and never send anything.">
          <Select
            value={options.some((o) => o.value === value) ? value : SAME}
            options={options}
            width={300}
            onChange={(next) => {
              setFailed(null)
              if (next === SAME) return save({ speechProviderId: null, speechModelId: null })
              const [pid, mid] = next.split('::')
              save({ speechProviderId: pid, speechModelId: mid || null })
            }}
          />
        </Row>
        {isLocal && model && !downloaded && (
          <Row
            title={downloading !== null ? `Downloading ${model.label}… ${Math.round(downloading * 100)}%` : `${model.label} isn’t downloaded yet`}
            description={failed ?? (local && !local.available ? 'This build of Eaon has no local speech engine for this computer.' : `${Math.round(model.bytes / 1e6)} MB, from Hugging Face. It’s checked before it’s used.`)}
          >
            {downloading !== null ? (
              <button type="button" className="btn btn--sm" onClick={() => void window.api.voice.localCancel()}>
                Stop
              </button>
            ) : (
              <button type="button" className="btn btn--sm" disabled={Boolean(local && (!local.available || local.downloading))} onClick={download}>
                <Download size={13} strokeWidth={2} />
                Download
              </button>
            )}
          </Row>
        )}
        {needsKey && hosted && <Row title={`${hosted.name} needs an API key`} description="Add one in Settings → Model providers, or pick a model that runs on this computer." />}
      </Card>
    </Section>
  )
}
