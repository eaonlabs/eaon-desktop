import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type JSX, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { useShallow } from 'zustand/react/shallow'
import { AudioLines, Check, CircleAlert, Mic, MicOff, PhoneOff, RotateCcw, Settings } from '../icons'
import { formatCallDuration } from '@shared/voiceCall'
import { useApp } from '../../state/store'
import { callAudio, useCall } from '../workers/call/callStore'
import { followLevel } from '../composer/voiceLevel'
import './chat-call.css'

/**
 * Voice calls from a chat (Chat's conversations, project chats too): the
 * header's call button rings the chat's agent, and a card drops from it with
 * the chat, what the call is doing, how long it has run, the last thing the
 * voice sent into the chat, a field of dots that rises with whoever is
 * talking, and mute and hang up. What the user wants goes into the chat as a
 * message and the voice tells them the reply (workers/call/callStore.ts,
 * main: features/voiceCall.ts).
 *
 * The call carries on when the card closes, and when you leave the chat: a
 * small pill (ChatCallPill) keeps it in reach until you hang up, in another
 * chat's header or, off Chat, at the top right.
 */

/** The chat a call is from, by title. */
const useChatTitle = (chatId: string | null): string => useApp((s) => (chatId ? (s.chats.find((c) => c.id === chatId)?.title ?? 'Chat') : 'Chat'))

/* ----------------------------------------------------------- the button */

/**
 * A chat header's call: the button that rings this chat, or, while a call is
 * on with another chat, that call's pill (one call at a time).
 */
export function ChatCallHeader({ chatId }: { chatId: string }): JSX.Element | null {
  const elsewhere = useCall((s) => s.phase !== 'idle' && s.chatId !== null && s.chatId !== chatId)
  return elsewhere ? <ChatCallPill inline /> : <ChatCallButton chatId={chatId} />
}

/** The chat a start page's call just started: its header's card opens as it comes up. */
let openOnArrival: string | null = null

/**
 * A start page's call: the same button, ringing a chat started for it. The
 * chat opens with the card dropped from its header, and what is said goes
 * into it like any call's; hung up before anything was said, the chat goes
 * and the start page is back. While a call is on, its pill.
 */
export function ChatCallStart(): JSX.Element {
  const onCall = useCall((s) => s.phase !== 'idle' && s.chatId !== null)
  if (onCall) return <ChatCallPill inline />
  return (
    <button
      type="button"
      className="dock-tool chat-call-btn"
      aria-label="Voice call"
      title="Talk to a new chat: say what you want, and hear the replies"
      onClick={() => void ringNewChat()}
    >
      <CallMark live={false} />
    </button>
  )
}

async function ringNewChat(): Promise<void> {
  const app = useApp.getState()
  const temporary = app.pendingTemporary
  const chatId = app.startEmptyChat('Voice call')
  if (!chatId) return
  openOnArrival = chatId
  const ringing = useCall.getState().startChat(chatId)
  dropIfUnused(chatId, temporary)
  await ringing
}

/**
 * A chat started for a call that ends with nothing said in it is removed,
 * and the start page it came from is back (temporary again if it was). It
 * stays while the call is on or the card says why it couldn't go on, and
 * for good once it has a message. Checked a moment after each change, so
 * "Call again" (the trouble cleared, then a new ring) doesn't drop it in between.
 */
function dropIfUnused(chatId: string, temporary: boolean): void {
  let seen = false
  let timer: ReturnType<typeof setTimeout> | null = null
  const stop = (): void => {
    offCall()
    offApp()
    if (timer) clearTimeout(timer)
  }
  const check = (): void => {
    timer = null
    const app = useApp.getState()
    const chat = app.chats.find((c) => c.id === chatId)
    if (!chat || chat.messages.length > 0) return stop()
    const call = useCall.getState()
    const busy = (call.phase !== 'idle' && call.chatId === chatId) || call.startError?.chatId === chatId
    if (busy) seen = true
    if (busy || !seen) return
    stop()
    const here = app.activeChatId === chatId && app.view === 'chat'
    app.deleteChat(chatId)
    if (here && temporary) app.setPendingTemporary(true)
  }
  const later = (): void => {
    if (!timer) timer = setTimeout(check, 0)
  }
  const offCall = useCall.subscribe(later)
  const offApp = useApp.subscribe(later)
  check()
}

function ChatCallButton({ chatId }: { chatId: string }): JSX.Element {
  const call = useCall(useShallow((s) => ({ phase: s.phase, chatId: s.chatId, failed: s.startError?.chatId ?? null })))
  const onCall = call.phase !== 'idle' && call.chatId === chatId
  const failedHere = call.failed === chatId
  // Rung from the start page: the card is open as the chat comes up.
  const [open, setOpen] = useState(() => openOnArrival === chatId)
  const ref = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (openOnArrival === chatId) openOnArrival = null
  }, [chatId])

  // A call that drops (or never connects) says why in the card.
  useEffect(() => {
    if (failedHere) setOpen(true)
  }, [failedHere])

  const ring = (): void => {
    if (onCall || failedHere) {
      setOpen(!open)
      return
    }
    setOpen(true)
    void useCall.getState().startChat(chatId)
  }
  return (
    <>
      <button
        ref={ref}
        type="button"
        className="dock-tool chat-call-btn"
        data-live={onCall || undefined}
        data-open={open || undefined}
        aria-label="Voice call"
        aria-expanded={open}
        aria-haspopup="dialog"
        title={onCall ? 'Voice call: show or hide it' : 'Talk to this chat: say what you want, and hear the replies'}
        onClick={ring}
      >
        <CallMark live={onCall} />
      </button>
      <CallCard anchor={ref} open={open} onClose={() => setOpen(false)} />
    </>
  )
}

/**
 * The button's mark: sound bars, drawn like the icons beside it. On a call
 * they move gently, as a level meter does, in the same ink.
 */
function CallMark({ live }: { live: boolean }): JSX.Element {
  return (
    <span className="chat-call-mark" data-live={live || undefined} aria-hidden="true">
      {live ? (
        <span className="chat-call-mark__bars">
          <i />
          <i />
          <i />
          <i />
        </span>
      ) : (
        <AudioLines size={15} strokeWidth={1.8} />
      )}
    </span>
  )
}

/* ------------------------------------------------------------- the card */

function CallCard({ anchor, open, onClose }: { anchor: RefObject<HTMLElement>; open: boolean; onClose: () => void }): JSX.Element | null {
  const [mounted, setMounted] = useState(open)
  const [closing, setClosing] = useState(false)
  const [place, setPlace] = useState<CSSProperties>({ top: 0, right: 0, opacity: 0 })
  const card = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (open) {
      setMounted(true)
      setClosing(false)
      return
    }
    if (!mounted) return
    setClosing(true)
    const timer = setTimeout(() => {
      setMounted(false)
      setClosing(false)
    }, 180)
    return () => clearTimeout(timer)
  }, [open, mounted])

  // Under the button, its right edge on the button's.
  useLayoutEffect(() => {
    if (!mounted) return
    const placeIt = (): void => {
      const rect = anchor.current?.getBoundingClientRect()
      if (!rect) return
      setPlace({ top: Math.round(rect.bottom + 8), right: Math.max(8, Math.round(window.innerWidth - rect.right - 6)) })
    }
    placeIt()
    window.addEventListener('resize', placeIt)
    return () => window.removeEventListener('resize', placeIt)
  }, [mounted, anchor])

  // A click anywhere else, or Escape, puts the card away; the call goes on.
  useEffect(() => {
    if (!open) return
    const onDown = (event: MouseEvent): void => {
      const target = event.target as Node
      if (card.current?.contains(target) || anchor.current?.contains(target)) return
      onClose()
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !event.defaultPrevented) onClose()
    }
    document.addEventListener('mousedown', onDown, true)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown, true)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, onClose, anchor])

  if (!mounted) return null
  return createPortal(
    <div ref={card} className="chat-call" data-closing={closing || undefined} style={place} role="dialog" aria-label="Voice call">
      <CallBody onDone={onClose} />
    </div>,
    document.body
  )
}

/** What the card shows: the call, or why it couldn't go on. */
function CallBody({ onDone }: { onDone: () => void }): JSX.Element | null {
  const call = useCall(useShallow((s) => ({ phase: s.phase, chatId: s.chatId, startError: s.startError, muted: s.muted, error: s.error })))
  const onCall = call.phase !== 'idle' && call.chatId !== null

  // Hung up: the card folds away once the call is gone.
  const wasOnCall = useRef(onCall)
  useEffect(() => {
    if (wasOnCall.current && !onCall && !call.startError?.chatId) onDone()
    wasOnCall.current = onCall
  }, [onCall, call.startError, onDone])

  if (!onCall && call.startError?.chatId) return <CallTrouble chatId={call.startError.chatId} message={call.startError.message} needsKey={call.startError.needsKey} onDone={onDone} />
  if (!onCall || !call.chatId) return null
  return (
    <>
      <CallHead chatId={call.chatId} />
      <CallTask />
      <CallField />
      {call.error && (
        <div className="chat-call__note" role="status">
          <CircleAlert size={13} strokeWidth={2} />
          <span>{call.error}</span>
        </div>
      )}
      <div className="chat-call__controls">
        <button
          type="button"
          className="chat-call__btn"
          data-muted={call.muted || undefined}
          onClick={() => useCall.getState().toggleMute()}
          aria-pressed={call.muted}
          aria-label={call.muted ? 'Unmute' : 'Mute'}
          title={call.muted ? 'Unmute' : 'Mute'}
        >
          {call.muted ? <MicOff size={21} strokeWidth={1.7} /> : <Mic size={21} strokeWidth={1.7} />}
        </button>
        <button type="button" className="chat-call__btn chat-call__btn--end" onClick={() => void useCall.getState().end()} aria-label="Hang up" title="Hang up">
          <PhoneOff size={22} strokeWidth={1.8} />
        </button>
      </div>
    </>
  )
}

/** The chat, what the call is doing and whether the agent is replying, and how long it's been on. */
function CallHead({ chatId }: { chatId: string }): JSX.Element {
  const state = useCallState()
  const connectedAt = useCall((s) => s.connectedAt)
  const elapsed = useElapsed(connectedAt)
  const title = useChatTitle(chatId)
  const replying = useApp((s) => Boolean(s.runs[chatId]))
  return (
    <div className="chat-call__head">
      <span className="chat-call__mark">
        <AudioLines size={22} strokeWidth={1.8} />
      </span>
      <div className="chat-call__who">
        <strong title={title}>{title}</strong>
        <span className="chat-call__state" data-tone={state.tone}>
          <i aria-hidden="true" />
          <span>{state.label}</span>
          {replying && state.tone !== 'connecting' && <em>· it’s replying</em>}
        </span>
      </div>
      <span className="chat-call__time" data-on={connectedAt > 0 || undefined}>
        {formatCallDuration(elapsed)}
      </span>
    </div>
  )
}

/**
 * The last thing the voice sent into the chat, and whether the agent is on
 * it or has replied. Before anything is sent, a word on how the call works.
 */
function CallTask(): JSX.Element {
  const task = useCall((s) => s.tasks.at(-1) ?? null)
  if (!task) {
    return <p className="chat-call__empty">Say what you want done or asked. It goes into this chat as a message, and you’ll hear the reply.</p>
  }
  const state = task.status === 'started' ? 'working' : task.status
  return (
    <div className="chat-call__task" data-state={state} title={task.task}>
      <span className="chat-call__task-state" aria-label={state === 'working' ? 'working on it' : state === 'done' ? 'replied' : 'stopped'}>
        {state === 'done' ? <Check size={11} strokeWidth={2.6} /> : <i />}
      </span>
      <span className="chat-call__task-text">{task.task}</span>
    </div>
  )
}

/** Why a call from a chat stopped or never started, with the way on. */
function CallTrouble({ chatId, message, needsKey, onDone }: { chatId: string; message: string; needsKey: boolean; onDone: () => void }): JSX.Element {
  const again = (): void => {
    useCall.getState().dismissStartError()
    void useCall.getState().startChat(chatId)
  }
  const settings = (): void => {
    useCall.getState().dismissStartError()
    onDone()
    useApp.getState().setSettingsPage('voice')
  }
  return (
    <div className="chat-call__trouble" role="alert">
      <div className="chat-call__head">
        <span className="chat-call__mark chat-call__mark--alert">
          <CircleAlert size={20} strokeWidth={1.9} />
        </span>
        <div className="chat-call__who">
          <strong>The call couldn’t go on</strong>
          <span className="chat-call__message">{message}</span>
        </div>
      </div>
      <div className="chat-call__actions">
        {needsKey ? (
          <button type="button" className="chat-call__action" onClick={settings}>
            <Settings size={14} strokeWidth={1.9} />
            Voice settings
          </button>
        ) : (
          <button type="button" className="chat-call__action" onClick={again}>
            <RotateCcw size={14} strokeWidth={1.9} />
            Call again
          </button>
        )}
        <button
          type="button"
          className="chat-call__action chat-call__action--quiet"
          onClick={() => {
            useCall.getState().dismissStartError()
            onDone()
          }}
        >
          Close
        </button>
      </div>
    </div>
  )
}

/* -------------------------------------------- the pill, outside the chat */

/**
 * A call from a chat goes on while you're elsewhere in Eaon: this pill keeps
 * it in reach (open it, mute, hang up). In another chat's header it sits
 * where that chat's call button would (`inline`); off Chat, at the top right.
 */
export function ChatCallPill({ inline = false }: { inline?: boolean }): JSX.Element | null {
  const chatId = useCall((s) => (s.phase !== 'idle' ? s.chatId : null))
  const muted = useCall((s) => s.muted)
  const connectedAt = useCall((s) => s.connectedAt)
  const elapsed = useElapsed(connectedAt)
  const title = useChatTitle(chatId)
  const state = useCallState()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLButtonElement>(null)
  if (!chatId) return null
  return (
    <div className="chat-call-pill" data-inline={inline || undefined} data-tone={state.tone}>
      <button ref={ref} type="button" className="chat-call-pill__who" onClick={() => setOpen(!open)} aria-expanded={open} title={`Voice call with “${title}”`}>
        <span className="chat-call-pill__mark">
          <AudioLines size={14} strokeWidth={1.9} />
        </span>
        <span className="chat-call-pill__dot" aria-hidden="true" />
        <span className="chat-call-pill__time">{formatCallDuration(elapsed)}</span>
      </button>
      <button
        type="button"
        className="chat-call-pill__btn"
        data-muted={muted || undefined}
        onClick={() => useCall.getState().toggleMute()}
        aria-pressed={muted}
        aria-label={muted ? 'Unmute' : 'Mute'}
        title={muted ? 'Unmute' : 'Mute'}
      >
        {muted ? <MicOff size={14} strokeWidth={1.9} /> : <Mic size={14} strokeWidth={1.9} />}
      </button>
      <button type="button" className="chat-call-pill__btn chat-call-pill__btn--end" onClick={() => void useCall.getState().end()} aria-label="Hang up" title="Hang up">
        <PhoneOff size={14} strokeWidth={2} />
      </button>
      <CallCard anchor={ref} open={open} onClose={() => setOpen(false)} />
    </div>
  )
}

/* -------------------------------------------------------------- state */

type Tone = 'connecting' | 'listening' | 'speaking' | 'thinking' | 'muted'

/** What the call is doing, from the store and the sound itself: polled, since speaking is only known to the audio. */
function useCallState(): { tone: Tone; label: string } {
  const { connectedAt, muted, thinking } = useCall(useShallow((s) => ({ connectedAt: s.connectedAt, muted: s.muted, thinking: s.thinking })))
  const [speaking, setSpeaking] = useState(false)
  useEffect(() => {
    const timer = setInterval(() => setSpeaking(callAudio()?.speaking() ?? false), 150)
    return () => clearInterval(timer)
  }, [])
  if (!connectedAt) return { tone: 'connecting', label: 'Connecting…' }
  if (speaking) return { tone: 'speaking', label: 'Speaking' }
  if (muted) return { tone: 'muted', label: 'Muted' }
  if (thinking) return { tone: 'thinking', label: 'Thinking…' }
  return { tone: 'listening', label: 'Listening' }
}

function useElapsed(since: number): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!since) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(timer)
  }, [since])
  return since ? Math.max(0, now - since) : 0
}

/* ---------------------------------------------------------- the field */

/** A small steady hash, so each dot keeps its own twinkle. */
function hash(x: number, y: number): number {
  let h = Math.imul(x * 374761393 + y * 668265263, 1274126177)
  h = Math.imul(h ^ (h >>> 13), 1103515245)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295
}

/** Warm, left to right: amber into ember. */
const STOPS = [
  [255, 200, 112],
  [248, 152, 74],
  [234, 98, 60]
] as const

function colorAt(t: number): [number, number, number] {
  const scaled = Math.min(0.999, Math.max(0, t)) * (STOPS.length - 1)
  const i = Math.floor(scaled)
  const f = scaled - i
  const a = STOPS[i]
  const b = STOPS[i + 1]
  return [Math.round(a[0] + (b[0] - a[0]) * f), Math.round(a[1] + (b[1] - a[1]) * f), Math.round(a[2] + (b[2] - a[2]) * f)]
}

/**
 * A field of dots under a soft ridge: the ridge swells with the voice and
 * with you as you talk, and the dots under it thin out with depth and
 * twinkle. Drawn on a canvas at the screen's resolution; still, with reduced
 * motion, apart from following the sound.
 */
function CallField(): JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const el = canvas.current
    const ctx = el?.getContext('2d')
    if (!el || !ctx) return
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let width = 0
    let height = 0
    let scale = 1
    // The ridge's edge follows the theme (chat-call.css): light on a dark card, deep ember on a light one.
    let line = '255, 238, 222'
    const size = (): void => {
      scale = Math.min(2, window.devicePixelRatio || 1)
      width = el.clientWidth
      height = el.clientHeight
      el.width = Math.round(width * scale)
      el.height = Math.round(height * scale)
      line = getComputedStyle(el).getPropertyValue('--chat-call-line').trim() || line
    }
    size()
    const resize = new ResizeObserver(size)
    resize.observe(el)

    const GAP = 3.25
    const DOT = 1.3
    let level = 0
    let voiceShare = 0
    let frame = 0
    let last = performance.now()
    let phase = 0

    const draw = (now: number): void => {
      const dt = Math.min(64, now - last)
      last = now
      const sound = callAudio()?.levels() ?? { mic: 0, voice: 0 }
      const drive = Math.max(sound.voice, sound.mic * 0.85)
      level = followLevel(level, drive)
      voiceShare += ((sound.voice >= sound.mic ? 1 : 0) - voiceShare) * 0.08
      if (!still) phase += dt * (0.00042 + level * 0.0011)

      ctx.setTransform(scale, 0, 0, scale, 0, 0)
      ctx.clearRect(0, 0, width, height)
      const base = height * 0.6
      const lift = height * (0.12 + level * 0.2)
      // The ridge: a broad swell, drifting, with a smaller wave riding it.
      const ridge = (x: number): number => {
        const u = x / width
        const swell = Math.exp(-((u - 0.6 - Math.sin(phase * 0.7) * 0.1) ** 2) / 0.16)
        const ripple = Math.sin(u * 9 + phase * 2.3) * 0.18 + Math.sin(u * 17 - phase * 3.1) * 0.08 * level
        const edge = Math.sin(Math.PI * u) ** 0.6
        return base - lift * edge * (0.35 + swell * 0.8 + ripple)
      }

      // A glow under the ridge, so the dots sit in light rather than on black.
      ctx.beginPath()
      ctx.moveTo(0, height)
      for (let x = 0; x <= width; x += 4) ctx.lineTo(x, ridge(x))
      ctx.lineTo(width, height)
      ctx.closePath()
      const glow = ctx.createLinearGradient(0, base - lift, 0, height)
      glow.addColorStop(0, `rgba(248, 152, 74, ${0.1 + level * 0.1})`)
      glow.addColorStop(0.55, 'rgba(226, 98, 62, 0.05)')
      glow.addColorStop(1, 'rgba(226, 98, 62, 0)')
      ctx.fillStyle = glow
      ctx.fill()

      // The dots.
      const tick = still ? 0 : Math.floor(now / 140)
      const cols = Math.ceil(width / GAP)
      for (let c = 0; c <= cols; c++) {
        const x = c * GAP
        const top = ridge(x)
        const [r, g, b] = colorAt(x / width)
        const body = `rgb(${r}, ${g}, ${b})`
        // Just under the ridge the dots run together into a bright, paler crest.
        const crest = `rgb(${Math.min(255, r + 10)}, ${Math.min(255, g + 40)}, ${Math.min(255, b + 50)})`
        const first = Math.max(0, Math.ceil(top / GAP))
        let style = ''
        for (let y = first * GAP; y < height; y += GAP) {
          const below = y - top
          const depth = below / (height - top + 1)
          const density = Math.exp(-depth * 2.4) * (0.85 + level * 0.15)
          const seed = hash(c, Math.round(y / GAP))
          if (seed > density) continue
          const near = Math.max(0, 1 - below / 12)
          const want = near > 0.35 ? crest : body
          if (want !== style) ctx.fillStyle = style = want
          const twinkle = still ? 1 : 0.6 + 0.4 * Math.sin(tick * 0.5 + seed * 40)
          ctx.globalAlpha = Math.min(1, ((1 - depth * 0.8) * (0.45 + density * 0.65) + near * 0.35) * twinkle)
          ctx.fillRect(x - DOT / 2, y - DOT / 2, DOT, DOT)
        }
      }
      ctx.globalAlpha = 1

      // The ridge's edge: a fine light line, warmer while the voice talks.
      ctx.beginPath()
      for (let x = 0; x <= width; x += 3) {
        const y = ridge(x)
        if (x === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      ctx.strokeStyle = `rgba(${line}, ${0.6 + level * 0.25 + voiceShare * 0.1})`
      ctx.lineWidth = 1.4
      ctx.shadowColor = 'rgba(255, 190, 120, 0.55)'
      ctx.shadowBlur = 8
      ctx.stroke()
      ctx.shadowBlur = 0

      frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(frame)
      resize.disconnect()
    }
  }, [])
  return <canvas ref={canvas} className="chat-call__field" aria-hidden="true" />
}
