import { PageHeader } from '../PageHeader'
import { useEffect, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useApp, useIsWork } from '../../../state/store'
import { Card, ErrorDetails, Fold, Modal, Row, Section, Segmented, Select, Switch } from '../../ui'
import { LinkAccounts } from '../../LinkAccounts'
import { Compass, ExternalLink, Github, Sparkles, Star } from '../../icons'
import type { LaunchMode } from '@shared/types'
import type { StarStatus } from '@shared/star'
import type { AwakeReason, AwakeStatus } from '@shared/awake'
import { DOCS_URL, ISSUES_URL, RELEASES_URL, REPO_URL } from '@shared/links'
import { WHATS_NEW_RELEASE } from '@shared/whatsNew'
import { useOnboarding } from '../../onboarding/onboardingStore'
import { moveTabsTo } from '../../ModeSwitch'
import { useTradingOn } from '../../trading/useTradingOn'
import { errorText, explainUpdateError } from '../../../lib/errors'
import { isMac } from '../../../lib/platform'
import { CreditsSection } from './Credits'
import { HoldToTalkRows } from './HoldToTalk'
import { SpeechModelRow } from './SpeechModelRow'
import { CustomInstructions } from './CustomInstructions'
import { PredictiveText } from './PredictiveText'
import { CommandRules } from './CommandRules'
import { ProjectChecks } from './ProjectChecks'
import { CommandSandbox } from './CommandSandbox'
import { updateLabel, versionLabel } from '@shared/version'
import { shownTabs, TAB_LABEL } from '@shared/tabs'
import { TabsPicker } from '../TabsPicker'
import { openUpdateNotes } from '../../whatsNew/UpdateNotes'

export function GeneralPage(): JSX.Element {
  const { settings, patchSettings } = useApp(useShallow((s) => ({ settings: s.settings, patchSettings: s.patchSettings })))
  const isWork = useIsWork()
  const update = useApp((s) => s.updateStatus)
  const [version, setVersion] = useState('')
  const [confirmStable, setConfirmStable] = useState(false)
  // A beta, release candidate or other prerelease: `2026.6.2-beta.3`.
  const isBeta = /^\d+\.\d+\.\d+-[0-9A-Za-z]/.test(version)
  // The same switch as Scheduled → Keep running in the background: one setting, two places.
  const [background, setBackground] = useState<{ supported: boolean; enabled: boolean } | null>(null)
  const [backgroundError, setBackgroundError] = useState<string | null>(null)
  const [linking, setLinking] = useState(false)

  useEffect(() => {
    void window.api.app.version().then((v) => setVersion(versionLabel(v)))
    void window.api.app.background().then(setBackground)
  }, [])

  const setLaunchAtLogin = (on: boolean): void => {
    setBackgroundError(null)
    window.api.app.setBackground(on).then(setBackground, (error: unknown) =>
      setBackgroundError(`Couldn't ${on ? 'turn on' : 'turn off'} launch at login: ${errorText(error)}`)
    )
  }

  if (!settings) return <></>
  const g = settings.general
  // Code (`ide`), once a tab of its own, opens in Chat.
  const launchTab = g.launchMode === 'last' ? null : g.launchMode === 'ide' || !g.launchMode ? 'chat' : g.launchMode

  return (
    <>
      <PageHeader title="General" lede={<>How Eaon starts, how chats behave{isWork ? ', and what the agent may do on its own' : ''}.</>} />

      <Section label="Tabs">
        <p className="settings__section-note">Which tabs there are, in order from left to right. Chat holds every chat: the ones coding in a project folder under Projects, the rest under Chats. The ADE runs coding agents side by side in terminals.</p>
        <Card>
          <Row title="Where the tabs go" description="Sidebar: at the top of the sidebar, the tab you’re on a pill with its name, the others icons. Top bar: the switch in the middle of the top bar, with each tab’s name.">
            <Segmented
              value={g.tabsPlace ?? 'sidebar'}
              options={[
                { value: 'sidebar', label: 'Sidebar' },
                { value: 'top', label: 'Top bar' }
              ]}
              onChange={(next) => moveTabsTo(next)}
            />
          </Row>
          <TabsPicker />
        </Card>
      </Section>

      <Section label="Startup">
        <Card>
          <Row title="Open on launch" description="The tab Eaon opens in">
            <Select
              value={launchTab ?? 'last'}
              onChange={(value) => void patchSettings({ general: { launchMode: value as LaunchMode } })}
              options={[
                // The tabs shown, in their order; one opened on before it was hidden stays listed so the choice still reads.
                ...shownTabs(g.tabs)
                  .concat(launchTab && !shownTabs(g.tabs).includes(launchTab) ? [launchTab] : [])
                  .map((tab) => ({ value: tab, label: TAB_LABEL[tab] })),
                { value: 'last', label: 'Where I left off' }
              ]}
            />
          </Row>
          {background?.supported && (
            <Row title="Launch at login" description="Start Eaon in the background when you log in, so scheduled tasks run">
              <Switch label="Launch at login" checked={background.enabled} onChange={setLaunchAtLogin} />
            </Row>
          )}
          {backgroundError && <Row title={<span className="ch-error">{backgroundError}</span>} />}
          <Row title="Prevent sleep while running" description="Keep the computer awake while the assistant works on a task">
            <Switch label="Prevent sleep while running" checked={g.preventSleep} onChange={(on) => void patchSettings({ general: { preventSleep: on } })} />
          </Row>
          <LidAwakeRow />
          <Row
            title="Carry on interrupted work"
            description="When Eaon closes or crashes while an agent is working, it picks up where it left off the next time Eaon opens"
            more="A chat’s unfinished reply goes on, and on a Mac or Linux so does an agent in an ADE terminal: Claude Code, Codex, OpenCode or Eaon Code, back in its own conversation. Work cut off more than a day earlier stays as it is."
          >
            <Switch label="Carry on interrupted work" checked={g.carryOn !== false} onChange={(on) => void patchSettings({ general: { carryOn: on } })} />
          </Row>
          <Row title="Notify me when an agent needs me" description="A system notification when a task finishes or an agent waits for your OK, while Eaon isn’t in front">
            <Switch
              label="Notify me when an agent needs me"
              checked={settings.notifications?.taskComplete !== false}
              onChange={(on) => void patchSettings({ notifications: { taskComplete: on } })}
            />
          </Row>
        </Card>
      </Section>

      <Section label="Chat">
        <Card>
          <Row title="Quick chat shortcut" description={`Open a new chat from any app with ${isMac ? '⌘⇧Space' : 'Ctrl+Shift+Space'}`}>
            <Switch label="Quick chat shortcut" checked={g.quickChat === true} onChange={(on) => void patchSettings({ general: { quickChat: on } })} />
          </Row>
          <Row title="Auto-compact long chats" description="Summarize older messages when a chat nears the model’s limit, so it can keep going" more="Nothing in the chat is removed; the summary is added to it.">
            <Switch label="Auto-compact long chats" checked={settings.context?.autoCompact !== false} onChange={(on) => void patchSettings({ context: { autoCompact: on } })} />
          </Row>
        </Card>
      </Section>

      <PredictiveText />

      <CustomInstructions />

      {/* The permission model below exists only for Eaon Work's tools: meaningless copy in chat mode. */}
      {isWork && (
        <>
          <Section label="Agent permissions">
            <Card>
              {/* What fullAccess really gates (localTools.ts riskyPath): the "outside the work folder" check. */}
              <Row
                title="Change files outside the project"
                description="Let the agent change files anywhere on this computer, not just in its project folder"
                more="Off: changing anything outside the folder the agent works in (a chat’s project, or Eaon’s folder) asks you first, in Ask and Auto-approve. On: it can change files anywhere. This is separate from the access mode under the message box; with Full access there, nothing but what can’t be undone asks."
              >
                <Switch label="Change files outside the project" checked={g.fullAccess} onChange={(on) => void patchSettings({ general: { fullAccess: on } })} />
              </Row>
            </Card>
          </Section>
          <CommandRules />
          <Fold label="Advanced agent controls" summary="Command sandbox, checks after edits">
            <CommandSandbox />
            <ProjectChecks />
          </Fold>
        </>
      )}

      <Section label="Speech to text">
        <Card>
          <HoldToTalkRows description="Hold the key and speak. What you said goes into the message box, ready to edit before you send it." />
          <SpeechModelRow />
        </Card>
      </Section>

      <Section label="Accounts and features">
        <Card>
          {/* Accounts only: chats and projects stay in the other apps. Reading
              another app's stored sign-in to "import" it can get the account
              banned, so Link accounts uses each provider's own sign-in. */}
          <Row title="Use your accounts from other AI apps" description="Finds AI apps on this computer and signs in to their providers the official way" more="Chats and projects stay in those apps.">
            <button type="button" className="btn" onClick={() => setLinking(true)}>
              Link accounts
            </button>
          </Row>
          <TradingRow />
        </Card>
      </Section>
      <LinkAccounts open={linking} onClose={() => setLinking(false)} />

      <Section label="Software update">
        <Card>
          <Row title="Version" description={version ? `You're on version ${version}` : undefined}>
            <button
              className="btn"
              disabled={update.state === 'checking' || update.state === 'downloading'}
              onClick={() => void window.api.updater.check()}
            >
              {update.state === 'checking'
                ? 'Checking…'
                : update.state === 'downloading'
                  ? `Downloading… ${update.percent}%`
                  : 'Check for updates'}
            </button>
          </Row>
          {update.state === 'not-available' && <Row title="Up to date" description="You have the latest version installed" />}
          {update.state === 'available' && <Row title="Update available" description={`Version ${updateLabel(update)} is downloading in the background`} />}
          {update.state === 'downloaded' && (
            <Row title="Update ready" description={`Version ${updateLabel(update)} is ready. Restart Eaon to install it.`}>
              <button className="btn" onClick={() => void window.api.updater.install()}>
                Restart & install
              </button>
            </Row>
          )}
          {update.state === 'error' && <UpdateError message={update.message} />}
          {isBeta && (
            <Row title="Go back to the stable version" description="You’re on a beta, which can be unstable. Installs the latest stable release when Eaon restarts.">
              <button className="btn" onClick={() => setConfirmStable(true)}>
                Switch to stable
              </button>
            </Row>
          )}
        </Card>
      </Section>
      <Modal
        open={confirmStable}
        onClose={() => setConfirmStable(false)}
        title="Go back to the stable version?"
        width={460}
        actions={
          <>
            <button className="btn btn--ghost" onClick={() => setConfirmStable(false)}>
              Stay on the beta
            </button>
            <button
              className="btn btn--primary"
              onClick={() => {
                setConfirmStable(false)
                window.api.updater.switchToStable().catch(() => undefined)
              }}
            >
              Download the stable version
            </button>
          </>
        }
      >
        <p style={{ margin: 0, lineHeight: 1.45 }}>
          Eaon downloads the latest stable release and installs it when you restart. Your chats stay, but things the beta added (such as new worker threads and
          ADE sessions) may not show in the older version, so copy <code>~/Library/Application Support/Eaon</code> first if it holds anything you care about.
        </p>
      </Modal>

      <BetaUpdates version={version} />

      <Section label="Resources">
        <Card>
          {/* The tours: here on every platform (on a Mac they're in the Help menu too). */}
          <Row title="Tour" description="A one-minute look at where everything is">
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => useOnboarding.getState().startTour()}>
              <Compass size={13} strokeWidth={1.9} aria-hidden />
              Take the tour
            </button>
          </Row>
          <Row title={`What’s new in ${WHATS_NEW_RELEASE}`} description="What has changed in Chat, Workers and the ADE, tab by tab">
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => useOnboarding.getState().startTour('whatsNew')}>
              <Sparkles size={13} strokeWidth={1.9} aria-hidden />
              Show me
            </button>
          </Row>
          <Row title="Documentation" description="How to install Eaon, pick models, and use Chat, Workers and the ADE">
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => void window.api.app.openExternal(DOCS_URL)}>
              View docs
              <ExternalLink size={13} strokeWidth={1.9} aria-hidden />
            </button>
          </Row>
          <Row title="License" description="Eaon’s license and copyright notice, in its GitHub repository">
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => void window.api.app.openExternal(`${REPO_URL}/blob/main/NOTICE`)}>
              View
              <ExternalLink size={13} strokeWidth={1.9} aria-hidden />
            </button>
          </Row>
          <Row title="Release notes" description={version ? `What changed in Eaon ${version}` : "What's new in Eaon"}>
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => void openUpdateNotes()}>
              What’s new
            </button>
          </Row>
        </Card>
      </Section>

      <Section label="Community">
        <Card>
          <StarRow />
          <Row title="GitHub" description="Eaon's source code. Contributions are welcome.">
            <button
              type="button"
              className="icon-btn"
              aria-label="Open Eaon on GitHub"
              title="Open Eaon on GitHub"
              onClick={() => void window.api.app.openExternal(REPO_URL)}
            >
              <Github size={16} strokeWidth={1.9} />
            </button>
          </Row>
        </Card>
      </Section>

      <Section label="Support">
        <Card>
          <Row title="Report an issue" description="Found a bug? File an issue on GitHub. Include your Eaon version and what you were doing.">
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => void window.api.app.openExternal(ISSUES_URL)}>
              Report issue
              <ExternalLink size={13} strokeWidth={1.9} aria-hidden />
            </button>
          </Row>
        </Card>
      </Section>

      <CreditsSection />
    </>
  )
}

/** A failed update check or download, in plain words, with the raw error kept for bug reports. */
function UpdateError({ message }: { message: string }): JSX.Element {
  const explained = explainUpdateError(message)
  return (
    <div className="row row--stack">
      <div className="row__body">
        <div className="row__title">Update didn't finish</div>
        <div className="row__desc">{explained.message}</div>
        <ErrorDetails detail={message} />
      </div>
      {explained.offerDownload && (
        <button type="button" className="btn btn--sm" onClick={() => void window.api.app.openExternal(RELEASES_URL)}>
          Open releases page
          <ExternalLink size={13} strokeWidth={1.9} aria-hidden />
        </button>
      )}
    </div>
  )
}

/**
 * Beta updates, apart from the stable ones above: switched on here, and then
 * a newer beta is offered with its own Download button. Nothing is downloaded
 * until it is pressed, and what is installed stays what you chose.
 */
function BetaUpdates({ version }: { version: string }): JSX.Element {
  const { settings, patchSettings } = useApp(useShallow((s) => ({ settings: s.settings, patchSettings: s.patchSettings })))
  const beta = useApp((s) => s.betaStatus)
  // A beta build already follows betas and stable releases by itself.
  const onBeta = /^\d+\.\d+\.\d+-/.test(version)
  const enabled = settings?.updates.beta ?? false

  const turn = (on: boolean): void => {
    void patchSettings({ updates: { beta: on } }).then(() => window.api.updater.betaChanged())
  }

  return (
    <Section label="Beta updates">
      <Card>
        {onBeta ? (
          <Row
            title="You're on a beta build"
            description="Its updates follow betas and stable releases, so a newer beta arrives with the usual update above."
          />
        ) : (
          <>
            <Row
              title="Install beta updates"
              description="Be told when a beta is out. It's an early build for testing and can have bugs. It's never downloaded unless you press Download, and your chats and settings carry over."
            >
              <Switch label="Install beta updates" checked={enabled} onChange={turn} />
            </Row>
            {enabled && beta.state === 'checking' && <Row title="Looking for a beta…" />}
            {enabled && beta.state === 'available' && (
              <Row title={`Beta ${updateLabel(beta)} is out`} description="Download it now, then restart Eaon to switch to it.">
                <button className="btn btn--accent" onClick={() => void window.api.updater.downloadBeta()}>
                  Download beta
                </button>
              </Row>
            )}
            {enabled && beta.state === 'downloading' && (
              <Row title="Downloading the beta…" description={`${beta.percent}% — keep using Eaon, this runs in the background`} />
            )}
            {enabled && beta.state === 'downloaded' && (
              <Row title="Beta ready" description={`Version ${updateLabel(beta)} installs when you restart`}>
                <button className="btn btn--accent" onClick={() => void window.api.updater.install()}>
                  Restart & install
                </button>
              </Row>
            )}
            {enabled && (beta.state === 'idle' || beta.state === 'not-available') && (
              <Row
                title={beta.state === 'idle' ? 'No beta checked yet' : 'No newer beta'}
                description={beta.state === 'idle' ? undefined : 'You have the newest build, or there is no newer beta out right now.'}
              >
                <button className="btn btn--ghost btn--sm" onClick={() => void window.api.updater.checkBeta()}>
                  Check for betas
                </button>
              </Row>
            )}
            {enabled && beta.state === 'error' && (
              <Row title="Couldn't get the beta" description={beta.message}>
                <button className="btn btn--ghost btn--sm" onClick={() => void window.api.updater.checkBeta()}>
                  Try again
                </button>
              </Row>
            )}
          </>
        )}
      </Card>
    </Section>
  )
}

/**
 * Trading is off unless switched on. Its engine, tools and broker link
 * start with the app, so switching it on takes a restart; switching it off
 * stops them at once.
 */
function TradingRow(): JSX.Element {
  const patchSettings = useApp((s) => s.patchSettings)
  const { wanted, started } = useTradingOn()
  return (
    <Row
      title="Trading"
      more="A trading worker you set up before keeps its settings but stays idle while this is off."
      description={
        wanted && !started
          ? 'On. Restart Eaon to start the Trading desk, its tools and trading workers.'
          : 'The Trading desk, its tools and trading workers. Off by default'
      }
    >
      <Switch label="Trading" checked={wanted} onChange={(on) => void patchSettings({ general: { trading: on } })} />
    </Row>
  )
}


/** Star Eaon: says so once the GitHub CLI's account has starred it, also when that was done on github.com. */
function StarRow(): JSX.Element {
  const [status, setStatus] = useState<StarStatus>('unknown')
  useEffect(() => {
    let live = true
    const check = (): void => void window.api.star.status().then((next) => live && setStatus(next)).catch(() => undefined)
    check()
    // Back from github.com after pressing the star there.
    window.addEventListener('focus', check)
    return () => {
      live = false
      window.removeEventListener('focus', check)
    }
  }, [])
  const starred = status === 'starred'
  return (
    <Row
      title={starred ? 'You starred Eaon' : 'Star Eaon'}
      description={starred ? 'Thank you. Your star helps other developers find it.' : 'Stars it for you with the GitHub CLI signed in on this computer, without opening anything. Without the CLI, opens the repository to star it there.'}
    >
      {starred ? (
        <span className="btn btn--ghost btn--sm" aria-live="polite" style={{ pointerEvents: 'none' }}>
          <Star size={13} strokeWidth={1.9} fill="currentColor" />
          Starred
        </span>
      ) : (
        <button
          className="btn btn--ghost btn--sm"
          onClick={() =>
            void window.api.star.answer('star').then((result) => result?.starred && setStatus('starred')).catch(() => undefined)
          }
        >
          <Star size={13} strokeWidth={1.9} />
          Star on GitHub
        </button>
      )}
    </Row>
  )
}

/** What is keeping the computer awake, in words. */
const AWAKE_FOR: Record<AwakeReason, string> = {
  chat: 'a chat is replying',
  workers: 'a worker is on a job',
  ade: 'a terminal is working',
  remote: 'Eaon Remote is linked'
}

/**
 * Settings → General → Keep working with the lid closed (main/features/awake):
 * the computer stays awake with its lid shut while work runs or Eaon Remote
 * is linked. Turning it on the first time asks macOS for an administrator's
 * password; the line under it says what is keeping it awake now. Shown on
 * Remote devices too, where being reachable with the lid closed matters most.
 */
export function LidAwakeRow(): JSX.Element | null {
  const [status, setStatus] = useState<AwakeStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    void window.api.awake.status().then(setStatus)
    return window.api.awake.onStatus(setStatus)
  }, [])
  if (!status?.supported) return null
  const on = status.enabled && status.ready
  const computer = isMac ? 'your Mac' : 'your computer'
  const toggle = async (next: boolean): Promise<void> => {
    setError(null)
    if (!next) return setStatus(await window.api.awake.disable())
    setBusy(true)
    const result = await window.api.awake.enable().catch((e: unknown) => ({ ok: false as const, error: errorText(e) }))
    setBusy(false)
    if (!result.ok) setError(result.error)
    setStatus(await window.api.awake.status())
  }
  const now = !on
    ? null
    : status.lowBattery
      ? `The battery is low, so ${computer} sleeps when you close it until it charges.`
      : status.reasons.length > 0
        ? `Awake now: ${status.reasons.map((r) => AWAKE_FOR[r]).join(', ')}.`
        : `Nothing is running, so ${computer} sleeps as usual when you close it.`
  return (
    <>
      <Row
        title="Keep working with the lid closed"
        description="While a chat, a worker or a terminal is working, or Eaon Remote is linked, your computer stays awake with its lid shut, so the work carries on and Eaon Remote can reach it"
        more={
          isMac
            ? 'On battery it lets your Mac sleep once the charge is down to 20%. The first time, macOS asks for your password, to let Eaon turn sleep off and back on, and nothing else. Leave the Mac somewhere it can breathe while it works shut.'
            : 'On battery it lets the computer sleep once the charge is down to 20%. Leave it somewhere it can breathe while it works shut.'
        }
      >
        <Switch label="Keep working with the lid closed" checked={on} disabled={busy} onChange={(next) => void toggle(next)} />
      </Row>
      {/* What is keeping it awake now, while it's on. */}
      {now && <Row title={<span className="row__desc">{now}</span>} />}
      {error && <Row title={<span className="ch-error">{error}</span>} />}
    </>
  )
}
