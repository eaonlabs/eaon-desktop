import { useEffect, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { ArrowUp, AtSign, AudioLines, Eye, FileText, Globe, Laptop, Mic, Paperclip, Plus, ShieldCheck, ShoppingBag, Square, Target, X, Zap } from '../icons'
import { inkOn, useCall } from './call/callStore'
import { useApp } from '../../state/store'
import { errorText, useWorkers } from './workersStore'
import { WorkerFace } from './WorkerFace'
import { MenuItem, MenuSeparator, Popover, useDisclosure } from '../ui'
import { GoalEndChip, goalEndAt, PluginsSubmenu, type GoalEnd } from '../Composer'
import { PluginLogo } from '../plugins/PluginLogo'
import { useMcpStatuses, useSkills } from '../plugins/usePlugins'
import { useSuggest, type SuggestItem, type SuggestSources } from '../composer/SuggestMenu'
import { liveMentions, permissionItems, pluginItems, skillItems, toolMentionItems, type Mention } from '../composer/sources'
import { removeMention } from '../composer/suggest'
import { useDictation } from '../composer/useDictation'
import { VoiceField, useVoiceWriting } from '../composer/VoiceField'
import { ModelSelect } from '../composer/ModelSelect'
import { ENGINE_LABEL } from '@shared/engines'
import { fileName, fileUrl, isImagePath } from '../../lib/files'
import { mcpCatalogEntry } from '@shared/mcpCatalog'
import { GOAL_MAX_TURNS, MAIN_THREAD, mentionedWorkers, readsMidTurnOn, threadKey, WORKER_ACCESS, type Worker, type WorkerAccess } from '@shared/workers'
import { conversationLines, learnSent, usePrediction } from '../predict/usePrediction'
import { GhostText } from '../predict/GhostText'
import type { McpServer } from '@shared/types'
import { usePurchaseDialog } from '../purchase/purchaseStore'
import { ElsewhereAsk } from '../agent/ElsewhereAsk'
import { typingElsewhere, useHoldToTalk } from '../composer/useHoldToTalk'
import { SpeechSetup } from '../composer/SpeechSetup'
import { useFitInput } from '../composer/useFitInput'
import { holdKeyLabel } from '@shared/holdKey'
import { isMac } from '../../lib/platform'
import { findLogin, type FoundLogin } from '@shared/workerVault'
import { workerAppsEnabled } from '@shared/workerApps'
import { SaveLoginDialog } from './WorkerVault'

const ACCESS_ICON: Record<WorkerAccess, typeof Zap> = { autonomous: Zap, safe: ShieldCheck, 'read-only': Eye }

/** How long a worker can be left on a goal from the composer: from an hour to twelve. */
const WORKER_GOAL_SPANS = [60, 180, 480, 720]

/**
 * Writing to a worker: text and files, plus what Chat's + menu offers that
 * makes sense for a worker — making the message its goal, plugins, its
 * browser, computer use and how much it may do alone. Swarm is left out on
 * purpose: workers already split work between themselves. While it is busy,
 * a message is read at its next step, without stopping what it's doing (on
 * Eaon's own engine; on Codex or Claude Code it waits for the next turn).
 *
 * "@" mentions colleagues (they get their own copy of the message, see
 * engine.send), plugins and tools; "/" runs the + menu's commands.
 */
/**
 * `threadId` is the thread being written to: the main one, another of the
 * worker's threads, or `'new'` to start a task that runs beside the rest.
 * Goal belongs to the main thread only.
 */
export function WorkerComposer({ worker, threadId = MAIN_THREAD }: { worker: Worker; threadId?: string }): JSX.Element {
  const { send, stop, save, workers, setBrowser } = useWorkers(
    useShallow((s) => ({ send: s.send, stop: s.stop, save: s.save, workers: s.workers, setBrowser: s.setBrowser }))
  )
  const { settings, mcpServers, saveMcpServers, setSettingsPage, setView } = useApp(
    useShallow((s) => ({
      settings: s.settings,
      mcpServers: s.mcpServers,
      saveMcpServers: s.saveMcpServers,
      setSettingsPage: s.setSettingsPage,
      setView: s.setView
    }))
  )
  // What Auto (no model of its own) runs on: the model picked in Chat.
  const chatModel = useApp((s) => s.defaultModel()?.label)
  const statuses = useMcpStatuses()
  const { skills } = useSkills()
  const [text, setText] = useState('')
  const [files, setFiles] = useState<string[]>([])
  // Armed per message, like Chat's Goal: the next send becomes the worker's goal.
  const [goalArmed, setGoalArmed] = useState(false)
  // How long it works on the goal: until it's done, or for hours on end.
  const [goalEnd, setGoalEnd] = useState<GoalEnd>({ kind: 'none' })
  const [mentions, setMentions] = useState<Mention[]>([])
  const [dragging, setDragging] = useState(false)
  const [hasBrowser, setHasBrowser] = useState(false)
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  // A starter picked on the page (WorkerStarter) lands here to edit and send, never sent by itself.
  const prefill = useWorkers((s) => (s.prefill?.workerId === worker.id && threadId === MAIN_THREAD ? s.prefill : null))
  useEffect(() => {
    if (!prefill) return
    setText(prefill.text)
    requestAnimationFrame(() => {
      const node = box.current
      node?.focus()
      node?.setSelectionRange(node.value.length, node.value.length)
    })
  }, [prefill?.at])
  // Dictation: what is said is written into the message as it's said, a pause at a time,
  // ready to edit and never sent by itself. Esc takes it all back out.
  const voice = useVoiceWriting(text, setText, box)
  const dictation = useDictation(voice.onText, { live: true, onDiscard: voice.onDiscard })
  const dictating = dictation.state !== 'idle'
  // A voice chat with this worker is on: the call button gives way to the plain mic.
  const inCall = useCall((s) => s.phase !== 'idle' && s.workerId === worker.id)
  useEffect(() => {
    if (!dictating) voice.done()
  }, [dictating, voice.done])
  // Text that wraps takes the whole box, with + and send under it.
  const stacked = useFitInput(box, text, 260)
  // Hold to talk, as in Chat and the ADE: while this box is on screen and nobody is typing in another field.
  const hold = useHoldToTalk(dictation, {
    ready: () => {
      const node = box.current
      return Boolean(node && node.offsetParent !== null) && !typingElsewhere(node)
    }
  })
  const plusAnchor = useRef<HTMLButtonElement>(null)
  const plusMenu = useDisclosure()
  const info = worker.threads.find((t) => t.id === threadId)
  const isMain = threadId === MAIN_THREAD
  const working = isMain ? worker.runningMessageId !== null : Boolean(info?.runningMessageId)


  // Its browser opens the first time it browses; until then there is nothing to show.
  useEffect(() => {
    let live = true
    void window.api.workers.hasBrowser(worker.id).then((has) => live && setHasBrowser(has))
    return () => {
      live = false
    }
  }, [worker.id, plusMenu.open, text.includes('@')])

  const addFiles = (paths: string[]): void => setFiles((current) => [...new Set([...current, ...paths])].slice(0, 12))
  const pickFiles = (): void =>
    void window.api.app.openFiles({ properties: ['openFile', 'openDirectory', 'multiSelections'] }).then(addFiles)
  // A worker on a worker computer has its window on that computer's screen: the live view shows it here instead.
  const showBrowser = (): void => void window.api.workers.showBrowser(worker.id).then((shown) => !shown && setBrowser(worker.id))
  const setAccess = (access: WorkerAccess): void => {
    if (access === worker.access) return
    void save({ id: worker.id, name: worker.name, color: worker.color, personality: worker.personality, purpose: worker.purpose, access })
  }
  const pullInPlugin = (server: McpServer): void => {
    // The + menu's toggle: plugins are on or off everywhere, workers included.
    if (!server.enabled) void saveMcpServers(mcpServers.map((m) => (m.id === server.id ? { ...m, enabled: true } : m)))
    setMentions((current) => (current.some((m) => m.id === server.id) ? current : [...current, { id: server.id, name: server.name, pluginId: server.pluginId }]))
  }

  // Only what this worker may use: one limited to some plugins can't use the others (engine.pluginsOf), so "@" doesn't offer them.
  const usablePlugins = worker.plugins === null || worker.plugins === undefined ? mcpServers : mcpServers.filter((m) => worker.plugins!.includes(m.id) || m.id === worker.trading?.via)
  const colleagues = workers.filter((w) => w.id !== worker.id)
  const sources: SuggestSources = {
    '/': () => [
      { id: 'attach', command: 'attach', title: 'Add photos and files', keywords: 'attach file image upload', section: 'Add', icon: <Paperclip size={16} strokeWidth={1.8} />, run: pickFiles },
      ...(isMain
        ? [
            {
              id: 'goal',
              command: 'goal',
              title: 'Goal',
              keywords: 'goal aim objective',
              description: `Make this message ${worker.name}'s goal`,
              section: 'Modes',
              icon: <Target size={16} strokeWidth={1.8} />,
              checked: goalArmed,
              run: () => setGoalArmed(!goalArmed)
            }
          ]
        : []),
      ...permissionItems(
        WORKER_ACCESS.map((a) => {
          const Icon = ACCESS_ICON[a.id]
          return { id: a.id, command: a.label.toLowerCase().replace(/\s+/g, '-'), title: a.label, description: a.description, keywords: `${a.id} freedom`, icon: <Icon size={16} strokeWidth={1.8} /> }
        }),
        worker.access,
        setAccess
      ),
      // Only once it has opened one: before that there is nothing to watch.
      ...(hasBrowser
        ? [{ id: 'browser', command: 'browser', title: 'Its browser', keywords: 'browser web watch sign in', description: 'Watch it, or sign it in', section: 'Tools', icon: <Globe size={16} strokeWidth={1.8} />, run: showBrowser }]
        : []),
      {
        id: 'purchase',
        command: 'purchase',
        title: 'Purchase schedule',
        keywords: 'purchase buy order shop reorder recurring subscribe free',
        description: `Have ${worker.name} buy something, once or on repeat`,
        section: 'Tools',
        icon: <ShoppingBag size={16} strokeWidth={1.8} />,
        run: () => usePurchaseDialog.getState().show({ workerId: worker.id })
      },
      { id: 'computer', command: 'computer', title: 'Computer use', keywords: 'computer screen mouse', section: 'Tools', icon: <Laptop size={16} strokeWidth={1.8} />, hint: settings?.computerUse.enabled ? 'On' : 'Off', run: () => setSettingsPage('computer-use') },
      { id: 'plugins', command: 'plugins', title: 'Browse plugins', keywords: 'plugins mcp integrations', section: 'Tools', icon: <AtSign size={16} strokeWidth={1.8} />, run: () => setView('plugins') },
      { id: 'wake', command: 'check-in', title: 'Check in now', keywords: 'wake check in now', section: worker.name, icon: <Zap size={16} strokeWidth={1.8} />, run: () => void window.api.workers.wake(worker.id) },
      ...skillItems(skills, settings?.disabledSkills ?? [])
    ],
    '@': () => [
      ...colleagues.map(
        (w): SuggestItem => ({
          id: `worker:${w.id}`,
          title: w.name,
          keywords: `${w.purpose} worker`,
          description: w.purpose ? (w.purpose.length > 70 ? `${w.purpose.slice(0, 67)}…` : w.purpose) : undefined,
          section: 'Workers',
          icon: <WorkerFace color={w.color} shape={w.shape} size={18} />,
          hint: 'Gets it too',
          insert: `@${w.name}`
        })
      ),
      ...pluginItems(usablePlugins, statuses, pullInPlugin),
      ...toolMentionItems({
        computerOn: Boolean(settings?.computerUse.enabled),
        onBrowser: hasBrowser ? showBrowser : undefined,
        onComputerSettings: () => setSettingsPage('computer-use'),
        browserHint: `${worker.name}'s own`
      })
    ]
  }
  const suggest = useSuggest({ text, setText, textarea: box, sources, label: { '/': 'Commands', '@': 'Workers, plugins and tools' } })
  // Predictive text: the next few words in grey after the caret; Tab takes them (predict/usePrediction.ts).
  const prediction = usePrediction({
    surface: 'worker',
    id: `worker:${worker.id}:${threadId}`,
    text,
    setText,
    textarea: box,
    active: !dictating && !suggest.menu,
    context: () => conversationLines(useWorkers.getState().threads[threadKey(worker.id, threadId)]?.messages ?? []),
    to: worker.name
  })
  const copiedTo = mentionedWorkers(text, colleagues, worker.id)
  const shownMentions = liveMentions(mentions, text)
  const hasChips = goalArmed || copiedTo.length > 0 || shownMentions.length > 0
  const hasContent = text.trim().length > 0 || files.length > 0

  // The box empties only once main has the message: a refused send (the
  // worker removed, a bad file) leaves what was written there to try again.
  // A password in the message is offered to the vault before anything is sent (see SaveLoginDialog).
  const [pendingLogin, setPendingLogin] = useState<FoundLogin | null>(null)
  const submit = async (override?: { text: string; checked: boolean }): Promise<void> => {
    if ((!text.trim() && files.length === 0) || sending) return
    if (!override?.checked && workerAppsEnabled()) {
      const found = findLogin(text)
      if (found) {
        setPendingLogin(found)
        return
      }
    }
    const sent = text
    const body = override?.text ?? text
    const sentFiles = files
    setSending(true)
    setSendError(null)
    try {
      await send(worker.id, body.trim(), files, {
        ...(isMain && goalArmed && text.trim() ? { goal: true, until: goalEndAt(goalEnd) } : {}),
        ...(isMain ? {} : { threadId })
      })
      learnSent(sent)
      // Anything typed while it was sending stays.
      setText((current) => (current === sent ? '' : current))
      setFiles((current) => current.filter((path) => !sentFiles.includes(path)))
      setMentions([])
      setGoalArmed(false)
      setGoalEnd({ kind: 'none' })
    } catch (error) {
      setSendError(errorText(error))
    } finally {
      setSending(false)
    }
  }

  return (
    <div
      className="composer-stack composer-stack--chat"
      data-dragging={dragging || undefined}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault()
        setDragging(false)
        addFiles([...e.dataTransfer.files].map((file) => window.api.app.pathForFile(file)).filter(Boolean))
      }}
    >
      {/* A chat stopped to ask while a worker is on screen: here, above its box, not over it. */}
      {/* Dictation with nothing to turn speech into text: a model to download, right here. */}
      {dictation.needsSetup && <SpeechSetup holdKey={hold.enabled ? hold.key : null} onClose={dictation.dismissError} />}
      <ElsewhereAsk everyChat />
      {pendingLogin && (
        <SaveLoginDialog
          worker={worker}
          found={pendingLogin}
          onCancel={() => setPendingLogin(null)}
          onSaved={() => {
            const redacted = pendingLogin.redacted
            setPendingLogin(null)
            void submit({ text: redacted, checked: true })
          }}
          onSendAnyway={() => {
            setPendingLogin(null)
            void submit({ text, checked: true })
          }}
        />
      )}
      <div className="composer composer--worker" data-variant="chat" data-stacked={stacked || undefined} data-goal={goalArmed || undefined}>
        <VoiceField dictation={dictation} input={box} landing={voice.landing} />
        {files.length > 0 && (
          <div className="composer__attachments">
            {files.map((path) => (
              <span key={path} className="attachment-chip" title={path}>
                {isImagePath(path) ? <img className="attachment-chip__thumb" src={fileUrl(path)} alt="" /> : <FileText size={14} strokeWidth={1.8} />}
                <span className="attachment-chip__name">{fileName(path)}</span>
                <button className="attachment-chip__remove" aria-label={`Remove ${path}`} onClick={() => setFiles((c) => c.filter((p) => p !== path))}>
                  <X size={12} strokeWidth={2.2} />
                </button>
              </span>
            ))}
          </div>
        )}
        {sendError && (
          <div className="voice-error" role="alert">
            <span className="voice-error__text">Couldn’t send: {sendError}</span>
            <button onClick={() => setSendError(null)} aria-label="Dismiss">
              <X size={12} strokeWidth={2.2} />
            </button>
          </div>
        )}
        {dictation.error && !dictation.needsSetup && (
          <div className="voice-error" role="alert">
            <span className="voice-error__text">{dictation.error}</span>
            <button onClick={dictation.dismissError} aria-label="Dismiss">
              <X size={12} strokeWidth={2.2} />
            </button>
          </div>
        )}
        {/* One line between + and the round button at the end: the mic while
            there's nothing to send, send once there is, stop while it works. */}
        <div className="composer__row">
          <button
            ref={plusAnchor}
            className="composer__round"
            data-open={plusMenu.open || undefined}
            onClick={plusMenu.toggle}
            aria-label="Add files and more"
            title="Add files, plugins and more"
          >
            <Plus size={18} strokeWidth={1.9} />
          </button>
          {/* While dictating it stays, read-only, saying it's listening until the first words come. */}
          <textarea aria-label={`Message ${worker.name}`}
            ref={box}
            className="composer__input"
            rows={1}
            value={text}
            readOnly={dictating}
            placeholder={
              dictating
                ? dictation.state === 'transcribing'
                  ? 'Writing out what you said…'
                  : 'Listening…'
                : worker.paused
                ? `${worker.name} is paused — messages wait until you resume it`
                : threadId === 'new'
                  ? `Describe a task for ${worker.name} — it runs beside everything else`
                  : goalArmed
                    ? `Describe ${worker.name}'s goal`
                    : info
                      ? `Message ${worker.name} in “${info.title}”`
                      : `Message ${worker.name}`
            }
            onChange={(e) => {
              setText(e.target.value)
              suggest.onCaret()
            }}
            onSelect={suggest.onCaret}
            onKeyDown={(e) => {
              // Enter and Esc belong to dictation while it listens (VoiceField).
              if (dictating) return
              if (suggest.onKeyDown(e)) return
              if (prediction.onKeyDown(e)) return
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                void submit()
              }
            }}
          />
          <GhostText textarea={box} text={text} ghost={prediction.ghost} onAccept={prediction.accept} />
          {working && (hasContent || dictating) && (
            <button
              className="composer__round worker-stop"
              onClick={() => void stop(worker.id, threadId)}
              aria-label="Stop"
              title={isMain ? `Stop what ${worker.name} is doing in this conversation; its other tasks carry on` : `Stop this task; ${worker.name}'s other work carries on`}
            >
              <Square size={11} strokeWidth={0} fill="currentColor" />
            </button>
          )}
          {dictating ? (
            <>
              {/* The mic finishes (the rest of what was said is written out); ✕ throws it all away. */}
              <button
                className="composer__round composer__mic"
                data-active
                onClick={() => (dictation.state === 'recording' ? dictation.finish() : dictation.cancel())}
                disabled={dictation.state === 'transcribing'}
                aria-label="Stop dictating"
                title="Done: write out the rest (⏎)"
              >
                <Mic size={16} strokeWidth={1.9} />
              </button>
              <button className="composer__round composer__voice-discard" onClick={dictation.cancel} aria-label="Discard dictation" title="Discard what was said (Esc)">
                <X size={16} strokeWidth={2} />
              </button>
            </>
          ) : hasContent ? (
            <button
              key="send"
              className="send"
              disabled={sending}
              onClick={() => void submit()}
              aria-label="Send"
              title={
                !working
                  ? 'Send'
                  : readsMidTurnOn(worker.engine) && !goalArmed
                    ? `Send — ${worker.name} reads it at its next step, without stopping`
                    : `Send — ${worker.name} reads it when it finishes`
              }
            >
              <ArrowUp size={17} strokeWidth={2.2} />
            </button>
          ) : working ? (
            <>
              {/* Talking to it doesn't need it idle: its voice can say what it's doing. */}
              {!inCall && (
                <button
                  key="call"
                  className="composer__round composer__call"
                  onClick={() => void useCall.getState().start(worker.id)}
                  aria-label={`Voice chat with ${worker.name}`}
                  title={`Talk to ${worker.name} while it works`}
                >
                  <AudioLines size={16} strokeWidth={2} />
                </button>
              )}
              <button
                key="stop"
                className="send send--stop"
                onClick={() => void stop(worker.id, threadId)}
                aria-label="Stop"
                title={isMain ? `Stop what ${worker.name} is doing in this conversation; its other tasks carry on` : `Stop this task; ${worker.name}'s other work carries on`}
              >
                <Square size={11} strokeWidth={0} fill="currentColor" />
              </button>
            </>
          ) : inCall ? (
            <button
              key="mic"
              className="send send--mic"
              onClick={() => void dictation.start()}
              aria-label="Dictate"
              title={hold.enabled ? `Dictate a message (or hold ${holdKeyLabel(hold.key, isMac)})` : 'Dictate a message'}
            >
              <Mic size={16} strokeWidth={2} />
            </button>
          ) : (
            // The mic for dictating, and beside it, in the worker's colour, the way to talk to it out loud.
            <>
              <button
                key="mic"
                className="composer__round composer__dictate"
                onClick={() => void dictation.start()}
                aria-label="Dictate"
                title={hold.enabled ? `Dictate a message (or hold ${holdKeyLabel(hold.key, isMac)})` : 'Dictate a message'}
              >
                <Mic size={16} strokeWidth={2} />
              </button>
              <button
                key="call"
                className="send send--call"
                style={{ ['--call' as string]: worker.color, ['--call-ink' as string]: inkOn(worker.color) }}
                onClick={() => void useCall.getState().start(worker.id)}
                aria-label={`Voice chat with ${worker.name}`}
                title={`Talk to ${worker.name}`}
              >
                <AudioLines size={17} strokeWidth={2.1} />
              </button>
            </>
          )}
        </div>
      </div>
      <div className="composer__meta composer__meta--worker">
        {hasChips && (
          <div className="composer__chips">
            {goalArmed && (
              <Chip icon={<Target size={13} strokeWidth={2} />} label="Goal" title={`This message becomes ${worker.name}'s goal`} onClear={() => setGoalArmed(false)} clearLabel="Turn off Goal" />
            )}
            {goalArmed && (
              <GoalEndChip
                value={goalEnd}
                onChange={setGoalEnd}
                who={worker.name}
                doneHint={`Stops when it's met, or checks in after ${GOAL_MAX_TURNS} turns`}
                spans={WORKER_GOAL_SPANS}
              />
            )}
            {copiedTo.map((w) => (
              <Chip
                key={w.id}
                icon={<WorkerFace color={w.color} shape={w.shape} size={14} />}
                label={w.name}
                title={`${w.name} gets this message too`}
                onClear={() => setText(removeMention(text, w.name))}
                clearLabel={`Remove @${w.name}`}
              />
            ))}
            {shownMentions.map((m) => (
              <Chip
                key={m.id}
                icon={
                  <span className="composer-chip__logo">
                    <PluginLogo logo={m.pluginId ? mcpCatalogEntry(m.pluginId)?.logoAssetName : undefined} name={m.name} size={13} />
                  </span>
                }
                label={m.name}
                title={`${m.name} is mentioned in this message`}
                onClear={() => {
                  setMentions((current) => current.filter((x) => x.id !== m.id))
                  setText(removeMention(text, m.name))
                }}
                clearLabel={`Remove @${m.name}`}
              />
            ))}
          </div>
        )}
        <div className="composer__spacer" />
        {/* The model this worker thinks with, chosen here as in Chat (it was only in Edit worker). */}
        <ModelSelect
          variant="chip"
          engine={worker.engine ?? 'native'}
          label={`${worker.name}’s model`}
          value={worker.model}
          defaultLabel={worker.engine && worker.engine !== 'native' ? `${ENGINE_LABEL[worker.engine]}’s default` : 'Auto'}
          defaultNote={worker.engine && worker.engine !== 'native' ? undefined : chatModel}
          onChange={(ref) =>
            void save({
              id: worker.id,
              name: worker.name,
              color: worker.color,
              personality: worker.personality,
              purpose: worker.purpose,
              model: ref && ref.modelId ? { providerId: ref.providerId ?? worker.engine ?? 'native', modelId: ref.modelId } : null
            })
          }
        />
      </div>
      {suggest.menu}
      <WorkerAddMenu
        worker={worker}
        anchor={plusAnchor}
        open={plusMenu.open}
        onClose={plusMenu.close}
        onAttach={pickFiles}
        goalArmed={goalArmed}
        canGoal={isMain}
        onGoal={() => {
          setGoalArmed(!goalArmed)
          box.current?.focus()
        }}
        hasBrowser={hasBrowser}
        onBrowser={showBrowser}
        onAccess={setAccess}
      />
    </div>
  )
}

function Chip({ icon, label, title, onClear, clearLabel }: { icon: JSX.Element; label: string; title: string; onClear: () => void; clearLabel: string }): JSX.Element {
  return (
    <span className="composer-chip" title={title}>
      {icon}
      <span className="composer-chip__label">{label}</span>
      <button className="composer-chip__clear" onClick={onClear} aria-label={clearLabel} title={clearLabel}>
        <X size={11} strokeWidth={2.4} />
      </button>
    </span>
  )
}

/**
 * A worker's + menu: Chat's, minus Swarm and Plan. A worker coordinates
 * with its team instead of spawning helpers, and it runs unattended, where a
 * plan would wait on an approval nobody is there to give. Permissions are
 * the worker's own setting (the editor's "Freedom"), not the app's.
 */
function WorkerAddMenu({
  worker,
  anchor,
  open,
  onClose,
  onAttach,
  goalArmed,
  canGoal,
  onGoal,
  hasBrowser,
  onBrowser,
  onAccess
}: {
  worker: Worker
  anchor: React.RefObject<HTMLElement>
  open: boolean
  onClose: () => void
  onAttach: () => void
  goalArmed: boolean
  /** Goal is for the main conversation; a side thread has none. */
  canGoal: boolean
  onGoal: () => void
  hasBrowser: boolean
  onBrowser: () => void
  onAccess: (access: WorkerAccess) => void
}): JSX.Element {
  const { settings, setSettingsPage } = useApp(useShallow((s) => ({ settings: s.settings, setSettingsPage: s.setSettingsPage })))
  const connected = useApp((s) => s.mcpServers.filter((m) => m.enabled).length)
  const pluginsRow = useRef<HTMLDivElement>(null)
  const accessRow = useRef<HTMLDivElement>(null)
  const [sub, setSub] = useState<'plugins' | 'access' | null>(null)
  const access = WORKER_ACCESS.find((a) => a.id === worker.access)
  const AccessIcon = ACCESS_ICON[worker.access]

  const close = (): void => {
    setSub(null)
    onClose()
  }

  return (
    <Popover anchor={anchor} open={open} onClose={close} placement="bottom-start" width={280} className="menu--tall">
      <MenuItem
        icon={<Paperclip size={16} strokeWidth={1.8} />}
        title="Add photos and files"
        onMouseEnter={() => setSub(null)}
        onClick={() => {
          close()
          onAttach()
        }}
      />

      {canGoal && (
        <>
          <div className="menu__label">Modes</div>
          <MenuItem
            icon={<Target size={16} strokeWidth={1.8} />}
            title="Goal"
            hint={goalArmed ? undefined : `Set ${worker.name}'s goal`}
            checked={goalArmed}
            onMouseEnter={() => setSub(null)}
            onClick={() => {
              onGoal()
              close()
            }}
          />
        </>
      )}

      <div className="menu__label">Tools</div>
      <MenuItem
        icon={<Globe size={16} strokeWidth={1.8} />}
        title="Its browser"
        hint={hasBrowser ? 'Watch or sign in' : 'Not opened yet'}
        disabled={!hasBrowser}
        onMouseEnter={() => setSub(null)}
        onClick={() => {
          onBrowser()
          close()
        }}
      />
      <MenuItem
        icon={<ShoppingBag size={16} strokeWidth={1.8} />}
        title="Purchase schedule"
        hint="Buy on repeat"
        onMouseEnter={() => setSub(null)}
        onClick={() => {
          usePurchaseDialog.getState().show({ workerId: worker.id })
          close()
        }}
      />
      <MenuItem
        icon={<Laptop size={16} strokeWidth={1.8} />}
        title="Computer use"
        hint={settings?.computerUse.enabled ? 'On' : 'Off'}
        onMouseEnter={() => setSub(null)}
        onClick={() => {
          setSettingsPage('computer-use')
          close()
        }}
      />
      <div ref={pluginsRow} onMouseEnter={() => setSub('plugins')}>
        <MenuItem
          icon={<AtSign size={16} strokeWidth={1.8} />}
          title="Plugins"
          hint={connected > 0 ? `${connected} on` : undefined}
          submenu
          open={sub === 'plugins'}
          onClick={() => setSub(sub === 'plugins' ? null : 'plugins')}
        />
      </div>

      <MenuSeparator />
      <div ref={accessRow} onMouseEnter={() => setSub('access')}>
        <MenuItem
          icon={<AccessIcon size={16} strokeWidth={1.8} />}
          title="Permissions"
          hint={access?.label}
          submenu
          open={sub === 'access'}
          onClick={() => setSub(sub === 'access' ? null : 'access')}
        />
      </div>

      <PluginsSubmenu anchor={pluginsRow} open={open && sub === 'plugins'} onClose={() => setSub(null)} onDone={close} />
      <Popover anchor={accessRow} open={open && sub === 'access'} onClose={() => setSub(null)} placement="right-start" width={330}>
        <div className="menu__label">How much {worker.name} may do alone</div>
        {WORKER_ACCESS.map((level) => {
          const Icon = ACCESS_ICON[level.id]
          return (
            <MenuItem
              key={level.id}
              icon={<Icon size={16} strokeWidth={1.8} />}
              title={level.label}
              description={level.description}
              checked={worker.access === level.id}
              onClick={() => {
                onAccess(level.id)
                close()
              }}
            />
          )
        })}
      </Popover>
    </Popover>
  )
}
