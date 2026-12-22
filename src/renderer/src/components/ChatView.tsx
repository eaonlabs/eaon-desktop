import { Fragment, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, memo, useMemo, type ReactNode } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { useShallow } from 'zustand/react/shallow'
import {
  Archive,
  ArrowDown,
  AudioLines,
  CalendarClock,
  Check,
  ChevronDown,
  Copy,
  Eye,
  FileDown,
  FileText,
  FolderInput,
  FolderOpen,
  HeartPulse,
  Hourglass,
  KeyRound,
  Zap,
  MoreHorizontal,
  PanelRight,
  PencilLine,
  Sparkles,
  Target,
  Terminal,
  Trash2,
  TriangleAlert,
  X
} from './icons'
import { codeFolder, codeProject, messageText, runIn, useApp, useCoding, useIsWork, vmDeletedWith } from '../state/store'
import { setVeil } from '../lib/veil'
import { Composer } from './Composer'
import { FolderMenu } from './composer/ComposerBits'
import { ContextMenu } from './Sidebar'
import { ConfirmDialog, Modal } from './ui'
import { notify } from './Notice'
import { errorText } from '../lib/errors'
import { Markdown } from './agent/Markdown'
import { HandoffCard } from './chat/HandoffCard'
import { EditedFiles } from './chatCode/EditedFiles'
import { toolPartChanges } from './agent/ToolCall'
import { WorkerOutputs } from './workers/WorkerOutputs'
import { TurnLive } from './agent/StepCards'
import { TurnHeader } from './agent/TurnSteps'
import { ToolCall } from './agent/ToolCall'
import { PlanRow, ThoughtRow, ToolRun } from './chat/WorkRows'
import { workLog, workerThreadItems } from './chat/workLog'
import { TopBar } from './TopBar'
import { AsciiField } from './AsciiField'
import { RowBoundary } from './ErrorBoundary'
import { GoalBanner, PlanCard, TodoPanel, UsageLine } from './agent/WorkBits'
import { MessageActions } from './agent/MessageActions'
import { ProviderErrorActions } from './composer/ProviderErrorActions'
import { ApprovalRow } from './agent/ApprovalRow'
import { ElsewhereAsk, elsewhereShown, subscribeElsewhere } from './agent/ElsewhereAsk'
import { CompactedDivider, CompactionNotice } from './chat/Compaction'
import { TemporaryHint, TemporaryLabel, TemporaryNote, TemporaryPill, TemporaryToggle } from './chat/Temporary'
import { exportChatToFile } from './chat/exportChat'
import { ArchivedNote } from './chat/ArchivedNote'
import { WorkerFace } from './workers/WorkerFace'
import { ChatCardContext, WorkerCardRow, WorkerEventLine, WorkerThreadContext } from './workers/WorkerCards'
import { CardDeckContext, StockCards, useCardDeck } from './workers/WorkerUi'
import { useWorkers } from './workers/workersStore'
import { ChannelLogo } from './channels/ChannelLogo'
import { DockToggle, DrawerToggle } from './ide/Dock'
import { useIde } from './ide/ideStore'
import { CodeKeys } from './chatCode/CodeTools'
import { useCardInline, WorkspaceCard, WorkspaceToggle } from './chatCode/WorkspaceCard'
import { TerminalDrawer } from './chatCode/TerminalDrawer'
import { ProjectSearch } from './chatCode/ProjectSearch'
import { QuickOpen } from './chatCode/QuickOpen'
import { FileLinks, type FileLinkHandler } from './agent/FileRef'
import { joinPath } from './ide/paths'
import { preferredTarget, useChatCode } from './chatCode/chatCodeStore'
import { openInCode } from './ide/ideStore'
import { CHANNEL_LABEL } from '@shared/channels'
import { answerOf, type WorkerMail } from '@shared/workers'
import { AnswerMail } from './workers/AnswerMail'
import { CallRecord } from './workers/call/CallRecord'
import { ChatCallHeader, ChatCallStart } from './call/ChatCall'
import { datedError, WorkerErrorActions } from './workers/WorkerErrorActions'
import { fileUrl, isImagePath, isVideoPath } from '../lib/files'
import { CLIPBOARD_FAILED, copyText } from '../lib/clipboard'
import { FindBar } from './chat/FindBar'
import { Minimap } from './chat/Minimap'
import { QuoteSelection } from './chat/QuoteSelection'
import { modelName, modelSwitches } from './chat/modelSwitch'
import { inlineCode, userSegments } from './chat/userText'
import { viewImage } from './chat/ImageViewer'
import type { Chat, ChatMessage, ChatToolPart, RouteRecord } from '@shared/types'
import { isKey } from '../lib/bindings'
import { PlaceBadge, PlaceSetup, SignInThere } from './environments/Place'

/** Window event: the app menu's Archive Chat, for the conversation on screen to handle like its own Archive. */
export const ARCHIVE_REQUEST = 'eaon:archive-chat'

type ViewTransitionDocument = Document & {
  startViewTransition?: (update: () => void) => { finished: Promise<void>; ready?: Promise<void>; skipTransition?: () => void }
}

/** How long the switch may wait for the glide to start before it is made anyway. */
const GLIDE_WAIT_MS = 150

/** What glides on its own (chat.css), by its view-transition name: the box, and the model and permission chips. */
const GLIDERS: [name: string, selector: string][] = [
  ['composer', '.composer-stack'],
  ['composer-model', '.composer-stack .chip--model'],
  ['composer-permission', '.composer-stack :is(.composer-pill--permission, .composer-permission-icon)']
]
const GLIDE_MS = 580
/** Leaves gently, travels, and settles gently: no snap at the start, no bump at the end. */
const GLIDE_EASE = 'cubic-bezier(0.4, 0, 0.15, 1)'

const glidersAt = (): Map<string, DOMRect | null> => new Map(GLIDERS.map(([name, selector]) => [name, document.querySelector(selector)?.getBoundingClientRect() ?? null]))

/**
 * The box can glide: the browser has view transitions, motion is on, and the
 * window is on screen (a hidden one draws no frames, so a transition there
 * would never get to make the switch).
 */
const canGlide = (): boolean =>
  typeof (document as ViewTransitionDocument).startViewTransition === 'function' &&
  document.visibilityState === 'visible' &&
  document.body.dataset.reduceMotion !== 'on' &&
  !window.matchMedia('(prefers-reduced-motion: reduce)').matches

export function ChatView(): JSX.Element {
  const chat = useApp((s) => s.activeChat())
  const id = chat?.id ?? null
  // The page on screen follows the active chat, except when a new chat takes
  // over from the start page: then the switch is made inside a view
  // transition, so the message box glides from the middle of the page to the
  // foot of the conversation while the rest crossfades (chat.css,
  // [data-composer-glide]). For that one frame the start page stays.
  const [onScreen, setOnScreen] = useState<string | null>(id)
  const gliding = useRef(false)
  // The chat to land on is whichever is active when the switch is made: a New chat
  // followed at once by a message mustn't land back on the start page.
  const latest = useRef(id)
  latest.current = id
  // Only into a conversation: going back to the start page is immediate, so a New chat
  // followed at once by typing types into the new box, never the old one.
  const glide = onScreen !== id && onScreen === null && chat !== null && chat.messages.length <= 2 && canGlide()
  useLayoutEffect(() => {
    if (onScreen === id) return
    if (!glide) {
      setOnScreen(id)
      return
    }
    if (gliding.current) return
    gliding.current = true
    const root = document.documentElement
    root.dataset.composerGlide = ''
    let switched = false
    const show = (): void => {
      if (switched) return
      switched = true
      flushSync(() => setOnScreen(latest.current))
    }
    // While it glides the box is drawn as a picture and can't be clicked: a click lands on the
    // page itself. It mustn't take the focus from the box, or what is typed next goes nowhere.
    const keepFocus = (event: MouseEvent): void => {
      if (event.target === document.documentElement || event.target === document.body) event.preventDefault()
    }
    document.addEventListener('mousedown', keepFocus, true)
    const from = glidersAt()
    const transition = (document as ViewTransitionDocument).startViewTransition!(show)
    // The move, by position alone (chat.css turns the browser's own off): from where each was to
    // where it is now, on the compositor, so it stays smooth while the conversation is built.
    void transition.ready
      ?.then(() => {
        const to = glidersAt()
        for (const [name] of GLIDERS) {
          const a = from.get(name)
          const b = to.get(name)
          if (!a || !b) continue
          document.documentElement.animate(
            { transform: [`translate(${a.left}px, ${a.top}px)`, `translate(${b.left}px, ${b.top}px)`] },
            { duration: GLIDE_MS, easing: GLIDE_EASE, pseudoElement: `::view-transition-group(${name})` }
          )
        }
      })
      .catch(() => {})
    // Frames that never come (the window hidden as it starts) don't keep the conversation away.
    const late = window.setTimeout(() => {
      transition.skipTransition?.()
      show()
    }, GLIDE_WAIT_MS)
    void transition.finished.finally(() => {
      window.clearTimeout(late)
      document.removeEventListener('mousedown', keepFocus, true)
      delete root.dataset.composerGlide
      gliding.current = false
      // The active chat changed again while it glided: catch up, without another glide.
      setOnScreen(latest.current)
    })
  }, [id, onScreen, glide])
  const shown = glide ? (onScreen === null ? null : useApp.getState().chats.find((c) => c.id === onScreen) ?? null) : chat
  // The overlay approval card is mounted once, at the app's root (App.tsx),
  // not here: a run that asked while Settings or another tab was open waited
  // on a card nobody could see. The open conversation asks in its transcript
  // (see ApprovalPrompt and MessageRow).
  return shown ? <Conversation chat={shown} /> : <Home />
}

function Home(): JSX.Element {
  const { browserOpen, toggleBrowser } = useApp(useShallow((s) => ({ browserOpen: s.browserOpen, toggleBrowser: s.toggleBrowser })))
  const isWork = useIsWork()
  // A chat in a project codes; an ordinary one has none of the coding tools.
  const coding = useCoding() && isWork
  // The next chat isn't kept: the title says so with the mark beside it, a note under the box says what that means, and the box is dashed.
  const temporary = useApp((s) => s.pendingTemporary) && isWork
  // A project's start page is only its question and the box: the project by name, no mark.
  const project = useApp((s) => (coding ? codeProject(s) : null))

  return (
    <>
      <TopBar
        left={isWork ? <TemporaryLabel /> : null}
        right={
          <div className="chat-header__actions">
            {/* A voice call from here rings a new chat; one already on carries on here as its pill (call/ChatCall.tsx). */}
            <ChatCallStart />
            {/* A temporary chat can't be in a project: its switch is on the start page of a chat in none. */}
            {isWork && !coding && <TemporaryToggle />}
            {isWork ? <PanelToggles over /> : !browserOpen && <BrowserToggle onClick={() => toggleBrowser()} />}
          </div>
        }
      />
      <AsciiField className="home__field" />
      {/* The mark, the title and the box together in the middle of the page.
          Sending the first message glides the box down to the foot of the conversation (ChatView). */}
      <div className="home">
        <div className="home__hero">
          {!project && !temporary && <EaonSymbol className="home__mark" />}
          <h1 className="home__title" data-temporary={temporary || undefined}>
            {temporary ? (
              <>
                <EaonSymbol className="home__title-mark" />
                You’re in a temporary chat
              </>
            ) : project ? (
              <>
                What should we build in{' '}
                <span className="home__project" title={project.folder ?? undefined}>
                  {project.name}
                </span>
                ?
              </>
            ) : isWork ? (
              'What should we work on?'
            ) : (
              'What can I help with?'
            )}
          </h1>
        </div>
        <div className="home__dock">
          <Composer variant="home" />
          {temporary && <TemporaryHint />}
        </div>
      </div>
      {coding && <WorkspaceCard over />}
      {coding && <TerminalDrawer />}
      {coding && <ProjectSearch />}
      {coding && <QuickOpen />}
    </>
  )
}

/** Eaon's mark, in the text colour: the brand's symbol, drawn inline so it follows the theme. */
function EaonSymbol({ className }: { className?: string }): JSX.Element {
  return (
    <svg className={className} viewBox="0 0 200 200" aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M186.6 50A100 100 0 1 0 186.6 150H103A15 15 0 0 1 103 120H197.98A100 100 0 0 0 197.98 80H103A15 15 0 0 1 103 50Z"
      />
    </svg>
  )
}

/**
 * Opens the browser panel. Shown only while the agent has used the browser
 * in this chat, or on the home screen once the panel has been opened before —
 * otherwise it lives in the + menu, where it does not crowd the top bar.
 */
/**
 * The top bar's panel switches in Chat: the workspace card, the terminal
 * under the conversation, and the dock (whose Files is the editor, as ⌘P is).
 * With the dock open the last two are on the dock's own bar instead. `over`: the card opens over the page, never
 * beside it (the start page has no room kept for it). An ordinary chat, in
 * no project, has only the dock, for the browser.
 */
function PanelToggles({ over = false }: { over?: boolean }): JSX.Element {
  const dockOpen = useIde((s) => s.open)
  const coding = useCoding()
  return (
    <div className="panel-toggles">
      {coding && <CodeKeys />}
      {coding && <WorkspaceToggle over={over} />}
      {coding && !dockOpen && <DrawerToggle />}
      {!dockOpen && <DockToggle holds={coding ? undefined : 'the browser'} />}
    </div>
  )
}

function BrowserToggle({ onClick }: { onClick: () => void }): JSX.Element | null {
  const used = useApp((s) => s.activeChat()?.messages.some((m) => m.parts.some((p) => p.type === 'tool' && p.name === 'browser')) ?? false)
  if (!used) return null
  return (
    <button className="icon-btn" onClick={onClick} aria-label="Show browser" title="Show browser">
      <PanelRight size={16} strokeWidth={1.9} />
    </button>
  )
}

/** Dialog titles per tool; anything unlisted asks generically. */
/** A path in a reply opens in the code panel at its line; ⌘-click opens it in the editor the Open button uses. */
const fileLinks: FileLinkHandler = {
  open: (path, line, external) => {
    const code = useChatCode.getState()
    const target = external ? preferredTarget(code.targets, code.preferred) : null
    if (target && target.kind === 'editor' && code.folder) {
      void window.api.chatCode.openIn(code.folder, target.id, joinPath(code.folder, path), line).catch(() => openInCode(path, line ?? undefined))
      return
    }
    void openInCode(path, line ?? undefined)
  }
}


/**
 * A chat's question on a page with no message box (Settings, Workers, the
 * ADE): the same strip that asks above the message box (agent/ElsewhereAsk),
 * floating at the foot of the window. Where a message box is on screen it
 * asks there instead, and this stays away.
 */
export function ApprovalPrompt(): JSX.Element | null {
  const boxShown = useSyncExternalStore(subscribeElsewhere, elsewhereShown)
  if (boxShown) return null
  return createPortal(<ElsewhereAsk floating />, document.body)
}

function Conversation({ chat }: { chat: Chat }): JSX.Element {
  const { streamingMessageId, remoteStreaming, browserOpen, toggleBrowser, archiveChat, deleteChat, renameChat, stop } = useApp(useShallow((s) => ({ streamingMessageId: runIn(s, chat.id), remoteStreaming: s.remoteStreaming, browserOpen: s.browserOpen, toggleBrowser: s.toggleBrowser, archiveChat: s.archiveChat, deleteChat: s.deleteChat, renameChat: s.renameChat, stop: s.stop })))
  const isWork = useIsWork()
  const thread = useRef<HTMLDivElement>(null)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const [confirmArchive, setConfirmArchive] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [finding, setFinding] = useState(false)
  // Move to a project from the top bar's menu, as from the sidebar's.
  const [moving, setMoving] = useState(false)
  const moreButton = useRef<HTMLButtonElement>(null)
  // Before paint, so the app-wide dialog never flashes a question the transcript has taken.

  // ⌘F (or the key saved for it in Settings → Keyboard shortcuts) finds in
  // the conversation. Not from the browser panel, a terminal or the code
  // editor, which have their own find; not over a dialog.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (!isKey('find-chat', event)) return
      const target = event.target instanceof Element ? event.target : null
      if (target?.closest('.browser, .term-pane, .xterm, .term-wrapper, .cm-editor, .monaco-editor, .ide')) return
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return
      event.preventDefault()
      // A reader looking something up isn't following the reply any more.
      following.current = false
      setFinding(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  useEffect(() => setFinding(false), [chat.id])

  const streaming = streamingMessageId !== null
  const switches = useMemo(() => modelSwitches(chat.messages), [chat.messages])
  // The replies Adaptive chose a model for, by the message they answer: its switches say so.
  const routedAt = useMemo(() => {
    const at = new Map<string, RouteRecord>()
    let asked: string | null = null
    for (const m of chat.messages) {
      if (m.role === 'user') asked = m.id
      else if (m.role === 'assistant' && m.routed && asked) at.set(asked, m.routed)
    }
    return at
  }, [chat.messages])
  // Only the last reply can be asked again; see retryPlan.
  const lastReplyId = useMemo(() => {
    for (let i = chat.messages.length - 1; i >= 0; i--) {
      if (chat.messages[i].role === 'assistant') return chat.messages[i].id
      if (chat.messages[i].role === 'user') return null
    }
    return null
  }, [chat.messages])

  // Keep the newest content in view while tokens arrive — but only while the
  // reader is at the bottom, which their own scrolling decides. Measuring after
  // the content grew got both cases wrong: anything that landed taller than
  // the threshold in one go (a long pasted message, a tool card, a code block)
  // stopped the follow, and a reader who had scrolled up a little was yanked
  // back down on the next token.
  const following = useRef(true)
  const seen = useRef({ chatId: chat.id, count: chat.messages.length })
  useLayoutEffect(() => {
    const node = thread.current
    if (!node) return
    // A different chat opens at its end, and a new message (the user's own
    // send) jumps there too.
    if (seen.current.chatId !== chat.id || chat.messages.length > seen.current.count) following.current = true
    seen.current = { chatId: chat.id, count: chat.messages.length }
    if (following.current) node.scrollTop = node.scrollHeight
  }, [chat.id, chat.messages])

  // The thread changing size without a new message — the code panel or the
  // browser sliding open, the window resizing, a card folding — keeps a
  // reader who was at the end there, rather than leaving the reply below the fold.
  useEffect(() => {
    const node = thread.current
    const inner = node?.firstElementChild
    if (!node || !inner) return
    const observer = new ResizeObserver(() => {
      if (following.current) node.scrollTop = node.scrollHeight
    })
    observer.observe(node)
    observer.observe(inner)
    return () => observer.disconnect()
  }, [])

  // Rows already there when a chat opens have been read: they appear with the
  // thread, which fades in as one. Only rows that arrive afterwards rise into
  // place, so opening a long chat no longer replays every message's entrance.
  const opened = useRef<{ chatId: string; ids: Set<string> }>({ chatId: '', ids: new Set() })
  if (opened.current.chatId !== chat.id) opened.current = { chatId: chat.id, ids: new Set(chat.messages.map((m) => m.id)) }
  // The cards the agent keeps in this chat (show_ui with an id), each drawn where it first appeared, as it is now.
  const cardDeck = useCardDeck(chat.messages)
  const cardChat = useMemo(() => ({ chatId: chat.id }), [chat.id])
  useLayoutEffect(() => {
    if (document.body.dataset.reduceMotion === 'on') return
    thread.current?.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], {
      duration: 240,
      easing: 'cubic-bezier(0.32, 0.72, 0, 1)'
    })
  }, [chat.id])

  // Scrolled away from the end: a button to get back to it.
  const [away, setAway] = useState(false)
  // Scrolled off the top: a veil of graded blur builds over what passes
  // under the top bar, as far as the reader has scrolled — no re-render,
  // one custom property the veil's blur and wash are scaled by. Not its
  // opacity: a backdrop blur can't see past a parent that isn't fully
  // opaque, so fading the veil kept the blur off until the fade ended.
  // The thread gets one too: under a translucent window it fades its own top
  // instead of the blur (chat.css), and sooner, since a short scroll already
  // takes the first message under the bar.
  // The same at the foot, over what passes under the message box, as far as
  // the reader is from the end: at the end, the last line is left clear.
  const veil = useRef<HTMLDivElement>(null)
  const footVeil = useRef<HTMLDivElement>(null)
  const showVeil = (top: number, gap = 0): void => {
    // Smoothstep: eases in from nothing and settles, rather than a straight ramp.
    const ease = (value: number, distance: number): string => {
      const t = Math.min(1, Math.max(0, value / distance))
      return (t * t * (3 - 2 * t)).toFixed(3)
    }
    setVeil(veil.current, ease(top, 140))
    thread.current?.style.setProperty('--veil', ease(top, 48))
    setVeil(footVeil.current, ease(gap, 140))
    thread.current?.style.setProperty('--veil-foot', ease(gap, 48))
  }
  const gapOf = (node: HTMLElement | null): number => (node ? Math.max(0, node.scrollHeight - node.scrollTop - node.clientHeight) : 0)
  useEffect(() => {
    setAway(false)
    showVeil(thread.current?.scrollTop ?? 0, gapOf(thread.current))
  }, [chat.id])
  const toEnd = (): void => {
    const node = thread.current
    if (!node) return
    following.current = true
    node.scrollTo({ top: node.scrollHeight, behavior: document.body.dataset.reduceMotion === 'on' ? 'auto' : 'smooth' })
  }

  const requestArchive = (): void => {
    // A temporary chat isn't kept, so there is nothing to put away: archiving it ends it.
    if (streaming && !chat.temporary) setConfirmArchive(true)
    else archiveChat(chat.id)
  }
  // ⇧⌘A and File → Archive Chat. They archived straight from the store, so a
  // chat in the middle of a reply was stopped without the question below.
  const archiveRequest = useRef(requestArchive)
  archiveRequest.current = requestArchive
  useEffect(() => {
    const onRequest = (): void => archiveRequest.current()
    window.addEventListener(ARCHIVE_REQUEST, onRequest)
    return () => window.removeEventListener(ARCHIVE_REQUEST, onRequest)
  }, [])

  const workFolder = useApp((s) => codeFolder(s) ?? s.settings?.work.defaultFolder ?? '~/Eaon')
  const projectName = useApp((s) => (chat.projectId ? (s.projects.find((p) => p.id === chat.projectId)?.name ?? null) : null))
  const coding = useCoding() && isWork
  // The workspace card beside the conversation: the thread and the message box move over for it.
  const cardInline = useCardInline() && coding

  return (
    <FileLinks.Provider value={coding ? fileLinks : null}>
      <TopBar
        className="chat-header--float"
        left={
          <>
            {/* A project's chat says which project first: "tally / Add refunds". */}
            {projectName && (
              <>
                <span className="chat-header__project" title={workFolder}>
                  {projectName}
                </span>
                <span className="chat-header__crumb" aria-hidden>
                  /
                </span>
              </>
            )}
            <span className="chat-header__title" title={chat.title}>
              {chat.title}
            </span>
            {chat.temporary && <TemporaryPill />}
            {/* Runs in a cloud environment: which machine, and what can be done with it. */}
            {chat.place && <PlaceBadge chat={chat} />}
            <button
              ref={moreButton}
              className="icon-btn"
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect()
                setMenu({ x: rect.left, y: rect.bottom })
              }}
              aria-label="Chat options"
              title="Chat options"
            >
              <MoreHorizontal size={16} strokeWidth={1.9} />
            </button>
          </>
        }
        right={
          <div className="chat-header__actions">
            {/* A voice call with this chat's agent: what's said goes into the chat (call/ChatCall.tsx). */}
            <ChatCallHeader chatId={chat.id} />
            {isWork && <PanelToggles />}
          </div>
        }
      />
      {coding && <WorkspaceCard />}

      <FindBar open={finding} onClose={() => setFinding(false)} thread={thread} version={chat.messages} />
      <Minimap thread={thread} version={chat.messages.length} />
      <QuoteSelection thread={thread} />
      <div ref={veil} className="scroll-veil" aria-hidden="true">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <span key={i} style={{ '--i': i } as React.CSSProperties} />
        ))}
      </div>
      <div
        ref={thread}
        className="thread scroll"
        data-card={cardInline || undefined}
        onScroll={(e) => {
          // Reaching the end follows again. Leaving it is only ever the
          // reader's doing (below): layout moves the scroll position too — a
          // panel sliding open reflows the thread, scroll anchoring shifts it —
          // and dropping the follow on those left the reply below the fold.
          const node = e.currentTarget
          const gap = node.scrollHeight - node.scrollTop - node.clientHeight
          if (gap < 8) following.current = true
          // Past a screenful's edge, not a nudge: the button is for finding the way back.
          setAway(!following.current && gap > 160)
          showVeil(node.scrollTop, gap)
        }}
        onKeyDown={(e) => {
          if (['ArrowUp', 'PageUp', 'Home'].includes(e.key) || (e.key === ' ' && e.shiftKey)) following.current = false
        }}
        // On the thread itself rather than a message: the scrollbar.
        onPointerDown={(e) => {
          if (e.target === e.currentTarget) following.current = false
        }}
        // Wheel events arrive before the scroll they cause, so this lets go
        // before the next token's scroll-to-end can undo the user's move.
        onWheel={(e) => {
          if (e.deltaY < 0) following.current = false
        }}
      >
        <CardDeckContext.Provider value={cardDeck}>
        <ChatCardContext.Provider value={cardChat}>
        <div className="thread__inner">
          {chat.temporary && <TemporaryNote />}
          {chat.archived && <ArchivedNote chatId={chat.id} />}
          {chat.messages.map((message) => (
            <Fragment key={message.id}>
              {/* The conversation moved to another model here. */}
              {switches.has(message.id) && <ModelSwitchLine model={switches.get(message.id)!} routed={routedAt.get(message.id)} />}
              {/* Compacting before this reply: said where the reply is about to appear. */}
              {message.role === 'assistant' && <CompactionNotice chatId={chat.id} messageId={message.id} />}
              <RowBoundary item={message}>
                {/* Its cloud environment being got ready: the steps, where the reply will come. */}
                {message.id === streamingMessageId && chat.place?.state === 'preparing' && message.parts.length === 0 ? (
                  <PlaceSetup place={chat.place} />
                ) : message.handoff ? (
                  <HandoffCard handoff={message.handoff} />
                ) : (
                <MessageRow
                  message={message}
                  streaming={message.id === streamingMessageId || remoteStreaming.includes(message.id)}
                  chatActions
                  last={message.id === lastReplyId}
                  canRetry={message.id === lastReplyId && !streaming}
                  canEdit={!streaming}
                  fresh={!opened.current.ids.has(message.id)}
                />
                )}
              </RowBoundary>
              {/* Where the chat was last compacted: the model works from a summary of what's above. */}
              {message.id === chat.summary?.throughMessageId && <CompactedDivider summary={chat.summary.text} />}
            </Fragment>
          ))}
        </div>
        </ChatCardContext.Provider>
        </CardDeckContext.Provider>
      </div>

      <div className="composer-dock" data-card={cardInline || undefined}>
        <div ref={footVeil} className="scroll-veil scroll-veil--foot" aria-hidden="true">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <span key={i} style={{ '--i': i } as React.CSSProperties} />
          ))}
        </div>
        <button className="thread-jump" data-shown={away || undefined} onClick={toEnd} tabIndex={away ? 0 : -1} aria-hidden={!away} aria-label="Scroll to latest" title="Scroll to latest">
          <ArrowDown size={15} strokeWidth={2} />
        </button>
        {isWork && (
          <div className="composer-dock__pinned">
            <GoalBanner chat={chat} />
            <TodoPanel chat={chat} />
          </div>
        )}
        {/* Keyed on the chat, so what was typed in one chat stays with it
            (Composer keeps each chat's unsent draft) instead of following
            the user into the next. */}
        <Composer key={chat.id} variant="chat" />
      </div>
      {coding && <TerminalDrawer />}
      {coding && <ProjectSearch />}
      {coding && <QuickOpen />}

      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          items={[
            // window.prompt does nothing in Electron, so Rename here did nothing.
            // A temporary chat has no name to keep, and nowhere to move to or archive to.
            ...(chat.temporary ? [] : [{ icon: <PencilLine size={15} strokeWidth={1.9} />, label: 'Rename', action: () => setRenaming(true) }]),
            {
              icon: <Copy size={15} strokeWidth={1.9} />,
              label: 'Copy transcript',
              action: () =>
                void copyTranscript(chat).then(
                  () => notify('Transcript copied'),
                  () => notify("Couldn't copy the transcript. Click in the window and try again.", 'error')
                )
            },
            // The save dialog is main's; see main/features/chatExport.ts.
            { icon: <FileDown size={15} strokeWidth={1.9} />, label: 'Export as Markdown', action: () => void exportChatToFile(chat, 'markdown') },
            { icon: <FileDown size={15} strokeWidth={1.9} />, label: 'Export as JSON', action: () => void exportChatToFile(chat, 'json') },
            // A project on another machine has no folder here to show.
            ...(workFolder.startsWith('ssh://')
              ? []
              : [
                  {
                    icon: <FolderOpen size={15} strokeWidth={1.9} />,
                    label: coding ? 'Open project folder' : 'Open Eaon’s folder',
                    action: () =>
                      void window.api.app.showItem(workFolder).then((shown) => {
                        if (!shown) notify(`${workFolder} doesn't exist yet. Eaon makes it the first time it works with files.`, 'error')
                      })
                  }
                ]),
            ...(chat.temporary
              ? []
              : [
                  { icon: <FolderInput size={15} strokeWidth={1.9} />, label: chat.projectId ? 'Move to another project' : 'Move to a project', action: () => setMoving(true) },
                  { icon: <Archive size={15} strokeWidth={1.9} />, label: 'Archive', action: requestArchive }
                ]),
            // Deleting can't be undone, so it asks; Archive is the way to put a chat away.
            { icon: <Trash2 size={15} strokeWidth={1.9} />, label: chat.temporary ? 'End temporary chat' : 'Delete', danger: true, action: () => setConfirmDelete(true) }
          ]}
        />
      )}

      {moving && (
        <FolderMenu
          anchor={moreButton}
          open
          onClose={() => setMoving(false)}
          onChoose={(folder) => {
            const app = useApp.getState()
            app.moveChat(chat.id, folder ? app.projectForFolder(folder).id : null)
          }}
          // Its own project isn't somewhere to move it to.
          current={chat.projectId ? (useApp.getState().projects.find((p) => p.id === chat.projectId)?.folder ?? null) : null}
          none={chat.projectId ? 'Move to Chats' : undefined}
        />
      )}

      <Modal
        open={confirmArchive}
        onClose={() => setConfirmArchive(false)}
        title="Stop and archive this chat?"
        actions={
          <>
            <button className="btn btn--ghost" onClick={() => setConfirmArchive(false)}>
              Cancel
            </button>
            <button
              className="btn btn--danger"
              autoFocus
              onClick={() => {
                stop()
                archiveChat(chat.id)
                setConfirmArchive(false)
              }}
            >
              Stop and archive
            </button>
          </>
        }
      >
        Archiving will stop any ongoing work. You can restore the chat later in settings.
      </Modal>

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title={chat.temporary ? 'End this temporary chat?' : 'Delete this chat?'}
        confirmLabel={chat.temporary ? 'End chat' : 'Delete'}
        onConfirm={() => deleteChat(chat.id)}
      >
        {chat.temporary
          ? 'The conversation is removed from this window. It was never saved, so it can’t be brought back.'
          : `“${chat.title}” and its messages are removed from this computer.${vmDeletedWith(chat, useApp.getState().settings) ? ` Its VM, ${vmDeletedWith(chat, useApp.getState().settings)}, is deleted from exe.dev with everything on it.` : ''} This can’t be undone. To put a chat away and keep it, archive it instead.`}
      </ConfirmDialog>

      {renaming && <RenameChat title={chat.title} onClose={() => setRenaming(false)} onRename={(title) => renameChat(chat.id, title)} />}
    </FileLinks.Provider>
  )
}

/** The header menu's Rename, as a small dialog with the title selected. */
function RenameChat({ title, onRename, onClose }: { title: string; onRename: (title: string) => void; onClose: () => void }): JSX.Element {
  const [draft, setDraft] = useState(title)
  const save = (): void => {
    if (draft.trim() && draft.trim() !== title) onRename(draft.trim())
    onClose()
  }
  return (
    <Modal
      open
      onClose={onClose}
      title="Rename chat"
      actions={
        <>
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn--primary" disabled={!draft.trim()} onClick={save}>
            Rename
          </button>
        </>
      }
    >
      <input
        className="input"
        aria-label="Chat name"
        value={draft}
        autoFocus
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setDraft(e.target.value)}
        // Not while an input method is composing: that Enter picks the characters.
        onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && save()}
      />
    </Modal>
  )
}

/**
 * Memoised deliberately: during streaming the store hands back a new `chats`
 * array every token, but `.map()` preserves the identity of every message
 * except the one being written to. Without this, a 100-turn conversation
 * re-rendered all 100 rows — and re-ran both `messageText` joins on each —
 * for every single token.
 */
export const MessageRow = memo(function MessageRow({
  message,
  streaming,
  quietWhenEmpty = false,
  chatActions = false,
  last = false,
  newest = false,
  canRetry = false,
  canEdit = false,
  fresh = true,
  bubbles = false
}: {
  message: ChatMessage
  streaming: boolean
  /** A chat's own message, with nothing running: Edit from here is offered. */
  canEdit?: boolean
  /**
   * A worker's thread: each run of the reply's text is its own bubble, and a
   * turn that has said nothing yet shows nothing — the thread's "is working"
   * line stands in for it.
   */
  bubbles?: boolean
  /** Arrived while the chat was open, so it rises into place; see Conversation. */
  fresh?: boolean
  /**
   * A chat's reply: thumbs, emoji, reply, fork and (for the last reply) try
   * again, all kept in the chat. A worker's reply has nowhere to keep them, so
   * its bar is copy, read aloud and the time.
   */
  chatActions?: boolean
  /** A worker thread's newest message: a failed turn there offers Try again. */
  newest?: boolean
  /** The chat's latest reply: its bar stays in view rather than waiting for a hover. */
  last?: boolean
  canRetry?: boolean
  /**
   * A finished turn with nothing in it shows nothing, rather than "No
   * response". A worker's turn that was stopped, or woke and had nothing to
   * say, is not a reply that went missing.
   */
  quietWhenEmpty?: boolean
}): JSX.Element | null {
  const row = useRef<HTMLDivElement>(null)
  // Joining the parts is O(total length); recomputing it on unrelated renders
  // is what made a long reply quadratic.
  const body = useMemo(() => messageText(message), [message])
  const workerThread = useContext(WorkerThreadContext)
  // A worker's files are shown from its own folder, not the chat's.
  const workerFolder = useWorkers((s) => (workerThread ? (s.workers.find((w) => w.id === workerThread.workerId)?.folder ?? null) : null))
  // Sentences, thoughts and runs of calls in the order they happened; see chat/workLog.ts.
  // A worker's thread reads as a conversation: what it said, the cards and
  // pictures it showed, never its thinking, its reads and runs, or the code it
  // wrote. Those stay in Activity, and "is working" under the thread covers the wait.
  const items = useMemo(() => {
    const all = workLog(message.parts, bubbles)
    return bubbles ? workerThreadItems(all) : all
  }, [message.parts, bubbles])
  // A turn that only thought or called tools and said nothing still has
  // content to show; testing the joined text alone would render it as "No response".
  const hasContent = items.length > 0
  // A turn that did work — thought, read, ran — gets the "Worked for" line over it; a plain answer doesn't.
  // A worker's card or event line is something it said, not work.
  const didWork = useMemo(() => !bubbles && items.some((item) => item.kind !== 'text' && item.kind !== 'card' && item.kind !== 'event' && item.kind !== 'stocks'), [items, bubbles])
  // What this turn is asking the user, in the conversation (a chat's own
  // replies only: a worker asks through its own card), and how many more wait.
  const ask = useApp((s) =>
    chatActions ? ((s.pendingApproval?.messageId === message.id ? s.pendingApproval : s.approvalQueue.find((a) => a.messageId === message.id)) ?? null) : null
  )
  // More questions from this same turn (a swarm's sub-agents), after this one.
  const askWaiting = useApp((s) => (ask ? [s.pendingApproval, ...s.approvalQueue].filter((a) => a && a.messageId === message.id).length - 1 : 0))
  // The call it asks about. The loop announces a call before it asks, so it
  // is in a run already, reading as running; the question stands in for it
  // until it is answered. A sub-agent's calls aren't in the transcript.
  const askedPart = useMemo(() => {
    if (!ask || ask.agent) return null
    const input = JSON.stringify(ask.input)
    for (let i = message.parts.length - 1; i >= 0; i--) {
      const part = message.parts[i]
      if (part.type === 'tool' && part.status === 'running' && part.name === ask.tool && JSON.stringify(part.input) === input) return part.id
    }
    return null
  }, [ask, message.parts])
  const changes = useMemo(
    () => toolPartChanges(message.parts.filter((part): part is ChatToolPart => part.type === 'tool')),
    [message.parts]
  )
  // Any call can change files (a shell command can write them), and a coding reply's card reads what changed from its checkpoints.
  const calledTools = useMemo(() => message.parts.some((part) => part.type === 'tool'), [message.parts])
  // Still being written, by this window's run or another's (another window, a
  // scheduled task): its action bar waits until it is finished.
  const unfinished = streaming || message.parts.some((part) => part.type === 'tool' && part.status === 'running')
  const isWork = useIsWork()
  const coding = useCoding() && isWork
  // The action bar (and the Try again in it) only shows for a reply with
  // something in it; one cut off before it said anything gets its own button.
  const actionBar = Boolean(body || message.usage) && !unfinished
  const retryReply = useApp((s) => s.retryReply)
  // A finished turn folds its work — thoughts, calls, what it said along the
  // way — under "Worked for 2m 4s", leaving its answer and what it changed.
  const [workOpen, setWorkOpen] = useState(false)
  const foldable = didWork && !unfinished && !bubbles && Boolean(message.finishedAt) && !message.error && !message.stopped
  const folded = foldable && !workOpen
  // The answer: the sentences after the turn's last run of steps.
  const answerFrom = useMemo(() => {
    for (let i = items.length - 1; i >= 0; i--) if (items[i].kind !== 'text') return i + 1
    return 0
  }, [items])

  if (message.role === 'user') {
    // A voice chat that ended: one quiet line, its transcript a click away.
    if (message.call) {
      return (
        <div className="msg-row" data-fresh={fresh || undefined}>
          <CallRecord messageId={message.id} call={message.call} />
        </div>
      )
    }
    // A worker's turn: each piece of mail is its own bubble, and a heartbeat
    // is a quiet marker rather than something the user seems to have said.
    if (message.mail || message.heartbeat) {
      // In a worker's thread, colleagues' messages fold into one line —
      // "Messages from ● Nova and ● Chief" — that opens to show them.
      const colleagues = bubbles ? (message.mail ?? []).filter((m) => !m.event && m.from !== 'user' && !m.channel) : []
      const rest = bubbles ? (message.mail ?? []).filter((m) => !colleagues.includes(m)) : (message.mail ?? [])
      return (
        <div className="msg-row msg-row--mail" data-fresh={fresh || undefined}>
          {colleagues.length > 0 && <ColleagueMail mail={colleagues} />}
          {message.heartbeat && (
            <div className="msg__heartbeat" title={message.heartbeat ? `It woke itself up: ${message.heartbeat}` : undefined}>
              <HeartPulse size={13} strokeWidth={2} />
              <span>Heartbeat{message.heartbeat ? ` · ${message.heartbeat}` : ''}</span>
            </div>
          )}
          {rest.map((mail) =>
            mail.event ? (
              <MailEvent key={mail.id} event={mail.event} text={mail.text} />
            ) : mail.from === 'user' ? (
              <div key={mail.id} className="msg-user-block">
                <Attachments paths={mail.files} />
                {answerOf(mail) ? <AnswerMail answer={answerOf(mail)!} /> : mail.text && <div className="msg--user">{mail.text}</div>}
                {mail.call && (
                  <span className="msg__via">
                    <AudioLines size={13} strokeWidth={2} />
                    Asked on a voice chat
                  </span>
                )}
                {/* The worker's reaction (react), on the last thing the user said in this turn. */}
                {bubbles && message.feedback?.reaction && mail === rest.filter((m) => m.from === 'user' && !m.event).at(-1) && (
                  <span className="msg__reaction" role="img" aria-label={`Reacted ${message.feedback.reaction}`}>
                    {message.feedback.reaction}
                  </span>
                )}
                {mail.channel && (
                  <span className="msg__via">
                    <ChannelLogo kind={mail.channel.kind} size={13} />
                    {mail.channel.isGroup ? `In ${mail.channel.chatName} on ${CHANNEL_LABEL[mail.channel.kind]}` : `From ${CHANNEL_LABEL[mail.channel.kind]}`}
                  </span>
                )}
              </div>
            ) : (
              <div key={mail.id} className="msg-mail">
                {mail.channel ? (
                  <span className="msg-mail__avatar" aria-hidden="true">
                    {initials(mail.fromName)}
                  </span>
                ) : (
                  <WorkerFace color={mail.fromColor ?? '#6B7280'} size={26} />
                )}
                <div className="msg-mail__body">
                  <span className="msg-mail__from">
                    {mail.channel && <ChannelLogo kind={mail.channel.kind} size={14} />}
                    {mail.fromName}
                    {mail.channel?.isGroup && <span className="msg-mail__where"> in {mail.channel.chatName}</span>}
                  </span>
                  <div className="msg-mail__text">{mail.text}</div>
                  <Attachments paths={mail.files} align="start" />
                </div>
              </div>
            )
          )}
        </div>
      )
    }
    return (
      <div className="msg-row msg-user-block" data-fresh={fresh || undefined} data-user-message={message.id}>
        {message.scheduledTaskId && (
          <span className="msg__scheduled">
            <CalendarClock size={12} strokeWidth={2} />
            Scheduled run
          </span>
        )}
        <Attachments paths={message.attachments} />
        {body && <UserText text={body} />}
        {chatActions && body && <UserActions message={message} text={body} canEdit={canEdit && !message.scheduledTaskId} />}
      </div>
    )
  }

  // A worker's turn that only made files still shows what it made.
  const outputs = bubbles && changes.length > 0
  if (!hasContent && !streaming && !message.error && !message.plan && quietWhenEmpty && !outputs) return null
  if (bubbles && !hasContent && streaming && !message.error && !message.plan) return null

  return (
    <TurnLive.Provider value={unfinished}>
      <div className="msg-row" ref={row} data-fresh={fresh || undefined}>
        {(didWork || (streaming && !hasContent)) && (
          <TurnHeader
            startedAt={message.createdAt}
            finishedAt={message.finishedAt}
            live={unfinished}
            {...(foldable ? { open: workOpen, onToggle: () => setWorkOpen(!workOpen) } : {})}
          />
        )}
        {/* An error no longer replaces what the turn already did: a Work turn
            that failed on its twentieth call used to hide the nineteen edits and
            commands before it, which still happened. */}
        {hasContent ? (
          // Rendered part by part rather than as one joined string, so a thought
          // or a tool call stays where the model made it — between the sentence
          // that led to it and the one that follows from its result.
          <div className="msg--assistant" data-streaming={streaming || undefined}>
            {/* Folded, the turn keeps its answer and its cards: a card is something to look at, not a step. */}
            {(folded ? items.filter((item, i) => i >= answerFrom || item.kind === 'card') : items).map((item, index) =>
              item.kind === 'card' ? (
                <WorkerCardRow key={item.key} part={item.part} />
              ) : item.kind === 'stocks' ? (
                <StockCards key={item.key} symbols={item.symbols} range={item.range} />
              ) : item.kind === 'event' ? (
                <WorkerEventLine key={item.key} part={item.part} />
              ) : item.kind === 'text' ? (
                bubbles ? (
                  <div key={item.key} className="msg-bubble">
                    <Markdown text={item.text} />
                  </div>
                ) : (
                  <Markdown key={item.key} text={item.text} />
                )
              ) : item.kind === 'thought' ? (
                // Only the turn's newest thought, while it streams, is still being written.
                <ThoughtRow key={item.key} text={item.text} live={streaming && (folded ? answerFrom : 0) + index === items.length - 1} />
              ) : item.kind === 'tools' ? (
                item.parts.some((part) => part.id === askedPart) ? (
                  item.parts.length > 1 && <ToolRun key={item.key} parts={item.parts.filter((part) => part.id !== askedPart)} />
                ) : (
                  <ToolRun key={item.key} parts={item.parts} />
                )
              ) : (
                <ToolCall key={item.key} part={item.part} />
              )
            )}
          </div>
        ) : streaming ? (
          // No pill saying Thinking: the turn's "Working" line above already
          // says the reply is on its way. What's left here is unseen: the
          // status for screen readers, and the mark that the reply is still
          // coming (data-loading).
          <span className="msg__waiting" data-loading role="status" aria-live="polite">
            Thinking
          </span>
        ) : message.error || message.interrupted || outputs ? null : (
          <div className="msg__status" style={{ color: 'var(--text-3)' }}>
            No response
          </div>
        )}

        {/* What the reply is waiting on (a retry after the provider was busy), said while it waits. */}
        {streaming && message.notice && (
          <div className="wl" role="status">
            <div className="wl-row" data-static>
              <span className="wl-row__icon" aria-hidden>
                <Hourglass size={16} strokeWidth={1.8} />
              </span>
              <span className="wl-row__label">{message.notice}</span>
            </div>
          </div>
        )}

        {ask && <ApprovalRow key={ask.requestId} ask={ask} waiting={askWaiting} />}

        {message.interrupted && !streaming && (
          <div className="msg__status" style={{ color: 'var(--text-3)' }} role="status">
            Eaon was closed before this reply finished{hasContent ? '; this is what it had so far' : ''}.
            {canRetry && actionBar && ' To ask again, use Try again in the menu below it.'}
            {canRetry && !actionBar && !message.error && (
              <button type="button" className="btn btn--sm" onClick={() => retryReply(message.id)}>
                Try again
              </button>
            )}
          </div>
        )}

        {message.error && (
          <div className="msg__error">
            <TriangleAlert size={15} strokeWidth={1.9} style={{ flex: 'none', marginTop: 1 }} />
            <span>{workerThread ? datedError(message.error, message.createdAt) : message.error}</span>
            <SignInThere error={message.error} />
            <ProviderErrorActions issue={message.errorIssue} retryId={canRetry ? message.id : null} />
            {workerThread && newest && !streaming && message.role === 'assistant' && (
              <WorkerErrorActions workerId={workerThread.workerId} messageId={message.id} error={message.error} />
            )}
          </div>
        )}

        {message.plan && <PlanCard message={message} plan={message.plan} />}

        {/* The plan is pinned above the composer while the latest reply works through it; after that it lives here. */}
        {!unfinished && message.todos && message.todos.length > 0 && (!last || message.todos.every((t) => t.status === 'done')) && (
          <PlanRow todos={message.todos} />
        )}

        {/* A worker shows what it made as things to open; a chat reviews its changes as code. */}
        {!streaming && outputs && <WorkerOutputs changes={changes} folder={workerFolder} />}
        {!streaming && !bubbles && (changes.length > 0 || (isWork && calledTools)) && (
          <EditedFiles messageId={message.id} changes={changes} work={isWork} undone={message.undone === true} base={workerFolder} />
        )}

        {message.stopped && !streaming && (
          <div className="msg__stopped" role="status">
            <X size={13} strokeWidth={2.2} />
            <span>Stopped</span>
            <span className="msg__stopped-why">· You stopped this reply</span>
          </div>
        )}

        {actionBar && (
          <div className="msg__actions" data-pinned={last || Boolean(message.feedback) || undefined}>
            <ReplyActions message={message} text={body} row={row} chatActions={chatActions} canRetry={canRetry} />
          </div>
        )}
      </div>
    </TurnLive.Provider>
  )
})

/**
 * A reply's action bar (see agent/MessageActions.tsx) with what it does in a
 * chat: thumbs and emoji kept on the message, Reply quoting the reply (or the
 * part of it that is selected) into the message box, Try again, and Fork.
 */
function ReplyActions({
  message,
  text,
  row,
  chatActions,
  canRetry
}: {
  message: ChatMessage
  text: string
  row: React.RefObject<HTMLDivElement>
  chatActions: boolean
  canRetry: boolean
}): JSX.Element {
  const { setMessageFeedback, retryReply, forkChat, setComposerDraft } = useApp(
    useShallow((s) => ({ setMessageFeedback: s.setMessageFeedback, retryReply: s.retryReply, forkChat: s.forkChat, setComposerDraft: s.setComposerDraft }))
  )
  // In a worker's thread: an emoji kept on the worker's reply, and Reply quoting it into the worker's message box.
  const inWorker = useContext(WorkerThreadContext)
  const quoted = (): string => {
    const selection = window.getSelection()
    const picked = selection && !selection.isCollapsed && row.current?.contains(selection.anchorNode) ? selection.toString().trim() : ''
    const source = picked || text.trim()
    const excerpt = source.length > 280 ? `${source.slice(0, 280).trimEnd()}…` : source
    return `${excerpt.split('\n').map((line) => `> ${line}`).join('\n')}\n\n`
  }
  const quote = (): void => setComposerDraft(quoted())
  const workerActions =
    !chatActions && inWorker
      ? {
          onReact: (reaction: string | null) =>
            void window.api.workers
              .feedback(inWorker.workerId, message.id, reaction, inWorker.threadId)
              .catch((error: unknown) => notify(`Couldn't keep that reaction: ${errorText(error)}`, 'error')),
          onReply: () => useWorkers.getState().prefillComposer(inWorker.workerId, quoted())
        }
      : {}
  return (
    <MessageActions
      text={text}
      sentAt={new Date(message.createdAt)}
      vote={message.feedback?.vote ?? null}
      reaction={message.feedback?.reaction ?? null}
      {...(chatActions
        ? {
            onVote: (vote) => setMessageFeedback(message.id, { vote }),
            onReact: (reaction) => setMessageFeedback(message.id, { reaction }),
            onReply: quote,
            onFork: () => forkChat(message.id),
            ...(canRetry ? { onRetry: () => retryReply(message.id) } : {})
          }
        : workerActions)}
    >
      {message.routed && (
        <span className="usage-line routed-line" title={`Adaptive chose ${message.routed.label} for this reply: ${message.routed.reason}`}>
          <Sparkles size={11} strokeWidth={2} aria-hidden="true" />
          {message.routed.label} · {message.routed.reason}
        </span>
      )}
      {message.usage && <UsageLine usage={message.usage} />}
    </MessageActions>
  )
}

/**
 * Files sent with a message. They were attached and sent to the model but
 * never shown in the conversation, so a reply about "the photo" had nothing
 * next to it. Images and videos preview; everything else is a chip that
 * opens the file.
 */
function Attachments({ paths, align = 'end' }: { paths?: string[]; align?: 'start' | 'end' }): JSX.Element | null {
  if (!paths || paths.length === 0) return null
  // A file moved or deleted since, or with no app to open it, said nothing.
  const open = (path: string): void =>
    void window.api.library.open(path).catch((error: unknown) => notify(`Couldn't open it: ${errorText(error)}`, 'error'))
  return (
    <div className="msg-attachments" data-align={align}>
      {paths.map((path) => {
        const name = path.split(/[\\/]/).pop() ?? path
        if (isImagePath(path)) {
          return (
            <button key={path} className="msg-attachment msg-attachment--media" title={name} onClick={() => viewImage(path, chatImages())}>
              <img src={fileUrl(path)} alt={name} loading="lazy" />
            </button>
          )
        }
        if (isVideoPath(path)) {
          return (
            <button key={path} className="msg-attachment msg-attachment--media" title={name} onClick={() => open(path)}>
              <video src={fileUrl(path)} preload="metadata" muted />
            </button>
          )
        }
        return <FileCard key={path} path={path} name={name} onOpen={() => open(path)} />
      })}
    </div>
  )
}

/** "812 B", "44 KB", "3.2 MB". */
const fileSize = (bytes: number): string =>
  bytes < 1024 ? `${bytes} B` : bytes < 1024 ** 2 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 ** 2).toFixed(1)} MB`

/** Pasted text saved as a file (the composer's long paste): its own card, not its timestamped name. */
const PASTED_TEXT = /^Pasted text \d{4}-\d{2}-\d{2} [\d.]+ \w+\.txt$/

/**
 * A file sent with a message, as a card: its name, then what kind of file it
 * is and how big. Pasted text says so. A file gone since says that instead.
 */
function FileCard({ path, name, onOpen }: { path: string; name: string; onOpen: () => void }): JSX.Element {
  const [info, setInfo] = useState<{ exists: boolean; size: number } | null>(null)
  useEffect(() => {
    let live = true
    void window.api.library
      .stat([path])
      .then(([stat]) => live && stat && setInfo({ exists: stat.exists, size: stat.size }))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [path])
  const pasted = PASTED_TEXT.test(name)
  const ext = name.includes('.') ? name.split('.').pop()!.toUpperCase() : 'File'
  const kind = pasted ? 'Text' : ext.length <= 5 ? ext : 'File'
  const detail = info === null ? kind : info.exists ? `${kind} · ${fileSize(info.size)}` : 'No longer there'
  return (
    <button className="msg-attachment msg-attachment--file msg-attachment--card" title={path} onClick={onOpen} data-missing={info?.exists === false || undefined}>
      <span className="msg-attachment__glyph" aria-hidden>
        <FileText size={16} strokeWidth={1.8} />
      </span>
      <span className="msg-attachment__text">
        <span className="msg-attachment__name">{pasted ? 'Pasted text' : name}</span>
        <span className="msg-attachment__detail">{detail}</span>
      </span>
    </button>
  )
}

/** Every picture attached in the open chat, in order: what the image viewer steps through. */
function chatImages(): string[] {
  const chat = useApp.getState().activeChat()
  return (chat?.messages ?? []).flatMap((m) => [...(m.attachments ?? []), ...(m.mail?.flatMap((mail) => mail.files ?? []) ?? [])]).filter(isImagePath)
}

/** Past this, a message of the user's folds to its first lines, with a way to open it. */
const FOLD_LINES = 12
const FOLD_CHARS = 900

/**
 * What the user wrote. A long paste — a log, a file, a spec — folds to its
 * first lines with a fade and a Show more, so it doesn't push the reply a
 * screen away. Find opens folded messages while it's up (chat.css).
 */
function UserText({ text }: { text: string }): JSX.Element {
  const [open, setOpen] = useState(false)
  const long = text.length > FOLD_CHARS || text.split('\n').length > FOLD_LINES
  return (
    <div className="msg--user" data-folded={(long && !open) || undefined}>
      <div className="msg-user__body">
        <UserBody text={text} />
      </div>
      {long && (
        <button type="button" className="msg-user__more" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? 'Show less' : 'Show more'}
        </button>
      )}
    </div>
  )
}

/** What the user wrote, with its code as code: a fenced block under its `path:line`, and `inline` spans. */
function UserBody({ text }: { text: string }): JSX.Element {
  const segments = useMemo(() => userSegments(text), [text])
  if (segments.length === 1 && segments[0].kind === 'text' && !segments[0].text.includes('`')) return <>{text}</>
  return (
    <>
      {segments.map((segment, index) =>
        segment.kind === 'code' ? (
          <div key={index} className="msg-user__block">
            {(segment.ref || segment.lang) && <div className="msg-user__block-head">{segment.ref ?? segment.lang}</div>}
            <pre className="msg-user__pre">{segment.text}</pre>
          </div>
        ) : (
          <span key={index} className="msg-user__text">
            {inlineCode(segment.text).map((piece, i) =>
              i % 2 === 1 ? (
                <code key={i} className="msg-user__code">
                  {piece}
                </code>
              ) : (
                piece
              )
            )}
          </span>
        )
      )}
    </>
  )
}

/** Under one of the user's messages, on hover: copy it, or edit it and go again from there. */
function UserActions({ message, text, canEdit }: { message: ChatMessage; text: string; canEdit: boolean }): JSX.Element {
  const editMessage = useApp((s) => s.editMessage)
  const [copied, setCopied] = useState(false)
  return (
    <div className="msg-user__actions">
      <button
        type="button"
        className="msg-user__action"
        aria-label={copied ? 'Copied' : 'Copy message'}
        title={copied ? 'Copied' : 'Copy'}
        onClick={() =>
          void copyText(text).then((ok) => {
            if (!ok) return notify(CLIPBOARD_FAILED, 'error')
            setCopied(true)
            setTimeout(() => setCopied(false), 1400)
          })
        }
      >
        {copied ? <Check size={13} strokeWidth={2.2} /> : <Copy size={13} strokeWidth={1.9} />}
      </button>
      {canEdit && (
        <button
          type="button"
          className="msg-user__action"
          aria-label="Edit from here"
          title="Edit from here — the replies after it are replaced"
          onClick={() => editMessage(message.id)}
        >
          <PencilLine size={13} strokeWidth={1.9} />
        </button>
      )}
    </div>
  )
}

async function copyTranscript(chat: Chat): Promise<void> {
  const text = chat.messages
    .map((m) => `${m.role === 'user' ? 'You' : 'Assistant'}: ${messageText(m)}`)
    .join('\n\n')
  await navigator.clipboard.writeText(`# ${chat.title}\n\n${text}`)
}

/** "Alex Rivera (@alex)" → "AR": a guest from a chat app has no face of its own. */
function initials(name: string): string {
  const words = name.replace(/\(.*?\)/g, '').trim().split(/\s+/).filter(Boolean)
  return ((words[0]?.[0] ?? '?') + (words.length > 1 ? words[words.length - 1][0] : '')).toUpperCase()
}

const EVENT_ICON = { job: Terminal, watch: Eye, goal: Target, app: KeyRound, trigger: Zap } as const

/**
 * Colleagues' messages in a worker's thread, folded into one centred line
 * with their faces and names in their colours; a click opens what they said.
 */
function ColleagueMail({ mail }: { mail: WorkerMail[] }): JSX.Element {
  const [open, setOpen] = useState(false)
  const workers = useWorkers((s) => s.workers)
  const senders = [...new Map(mail.map((m) => [m.from, m])).values()]
  const look = (m: WorkerMail): { color: string; shape?: (typeof workers)[number]['shape'] } => {
    const w = workers.find((x) => x.id === m.from)
    return { color: w?.color ?? m.fromColor ?? '#6B7280', shape: w?.shape }
  }
  return (
    <div className="msg-from" data-open={open || undefined}>
      <button className="msg-from__line" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="msg-from__label">Message{mail.length === 1 ? '' : 's'} from</span>
        {senders.map((m, i) => (
          <span key={m.from} className="msg-from__who-wrap">
            {i > 0 && <span className="msg-from__and">{i === senders.length - 1 ? 'and' : ','}</span>}
            <span className="msg-from__who">
              <WorkerFace color={look(m).color} shape={look(m).shape} size={20} />
              {m.fromName}
            </span>
          </span>
        ))}
        <ChevronDown size={13} strokeWidth={2} className="msg-from__chevron" />
      </button>
      {open &&
        mail.map((m) => (
          <div key={m.id} className="msg-mail">
            <WorkerFace color={look(m).color} shape={look(m).shape} size={26} />
            <div className="msg-mail__body">
              <span className="msg-mail__from">{m.fromName}</span>
              <div className="msg-mail__text">{m.text}</div>
              <Attachments paths={m.files} align="start" />
            </div>
          </div>
        ))}
    </div>
  )
}

/**
 * Something a worker set up reporting back — a job ending, a watch firing,
 * a timed goal running out — as a quiet marker like a heartbeat, with what
 * it said one click away.
 */
function MailEvent({ event, text }: { event: NonNullable<WorkerMail['event']>; text: string }): JSX.Element {
  const [open, setOpen] = useState(false)
  const Icon = EVENT_ICON[event.kind] ?? Eye
  return (
    <div className="msg__event" data-open={open || undefined}>
      <button className="msg__heartbeat msg__event-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <Icon size={13} strokeWidth={2} />
        <span>{event.title}</span>
        <ChevronDown size={12} strokeWidth={2} className="msg__event-chevron" />
      </button>
      {open && <pre className="msg__event-text">{text}</pre>}
    </div>
  )
}

const FOR_KIND: Record<RouteRecord['kind'], string> = { quick: 'a quick question', write: 'writing', code: 'coding', hard: 'a hard problem' }

/** A quiet rule where the conversation moved to another model: "Switched to Opus 5.5", or "Adaptive: Opus 5.5 for a hard problem". */
function ModelSwitchLine({ model, routed }: { model: string; routed?: RouteRecord }): JSX.Element {
  const name = useApp((s) => modelName(s.providers, model))
  return (
    <div className="model-switch" role="note">
      <span className="model-switch__text">{routed ? `Adaptive switched to ${routed.label} for ${FOR_KIND[routed.kind]}` : `Switched to ${name}`}</span>
    </div>
  )
}
