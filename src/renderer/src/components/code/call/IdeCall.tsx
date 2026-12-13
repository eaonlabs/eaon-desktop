import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type JSX, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { useShallow } from 'zustand/react/shallow'
import { AudioLines, CircleAlert, Mic, MicOff, PhoneOff, RotateCcw, Settings } from '../../icons'
import { formatCallDuration } from '@shared/voiceCall'
import { paneTab, type TerminalAgentId } from '@shared/terminals'
import { useApp } from '../../../state/store'
import { useCode } from '../codeStore'
import { useTerminals, shownTab } from '../terminal/terminalStore'
import { terminals } from '../terminal/registry'
import { AgentMark } from '../terminal/TerminalWorkspace'
import { callAudio, useCall } from '../../workers/call/callStore'
import { followLevel } from '../../composer/voiceLevel'
import './ide-call.css'

/**
 * Voice calls in the ADE: the header's call button rings the coding agent in
 * the terminal you were last in (Claude Code, Codex, …), and a card drops
 * from it with the agent, how long the call has run, a field of dots that
 * rises with whoever is talking, and mute and hang up. What you ask for is
 * typed into that terminal; when the agent stops, its voice tells you what it
 * did, or reads out what it's asking (main: voiceCall/terminalCall.ts).
 *
 * The call carries on when the card closes, and when you leave the ADE: a
 * small pill (IdeCallPill) keeps it in reach until you hang up.
 */

interface CallablePane {
  id: string
  agent: TerminalAgentId
  label: string
}

const agentLabel = (agent: TerminalAgentId): string => useTerminals.getState().agents.find((a) => a.id === agent)?.label ?? agent

/** The terminal a call from this folder rings: the one last typed in, else the first agent in the tab on screen, else any. */
function callablePane(cwd: string): CallablePane | null {
  const state = useTerminals.getState()
  const panes = (state.layout[cwd] ?? []).filter((p) => p.agent !== 'shell' && !p.id.startsWith('guest-'))
  if (panes.length === 0) return null
  const focused = terminals.lastFocused()
  const tab = shownTab(state, cwd)
  const pane = panes.find((p) => p.id === focused) ?? panes.find((p) => paneTab(p) === tab && !p.minimized) ?? panes.find((p) => !p.minimized) ?? panes[0]
  return { id: pane.id, agent: pane.agent, label: agentLabel(pane.agent) }
}

/**
 * The terminal a call from the ADE is with, wherever its folder is, under
 * the agent it rang: what runs in a pane can change mid-call (the agent quits
 * to its shell), and the card shouldn't turn into "Shell" when it does.
 */
function usePaneOnCall(): CallablePane | null {
  const paneId = useCall((s) => (s.phase !== 'idle' || s.startError?.paneId ? (s.paneId ?? s.startError?.paneId ?? null) : null))
  const rang = useCall((s) => s.agent)
  const pane = useTerminals((s) => {
    if (!paneId) return null
    for (const list of Object.values(s.layout)) {
      const found = list.find((p) => p.id === paneId)
      if (found) return found
    }
    return null
  })
  const label = useTerminals((s) => (pane ? (s.agents.find((a) => a.id === pane.agent)?.label ?? pane.agent) : ''))
  if (!pane) return null
  return rang ? { id: pane.id, agent: rang.id as TerminalAgentId, label: rang.label } : { id: pane.id, agent: pane.agent, label }
}

/* ----------------------------------------------------------- the button */

export function IdeCallButton(): JSX.Element | null {
  const cwd = useCode((s) => s.cwd)
  const hasAgent = useTerminals((s) => (cwd ? (s.layout[cwd] ?? []).some((p) => p.agent !== 'shell' && !p.id.startsWith('guest-')) : false))
  const call = useCall(useShallow((s) => ({ phase: s.phase, paneId: s.paneId, workerId: s.workerId, failed: s.startError?.paneId ?? null })))
  const onCall = call.phase !== 'idle' && call.paneId !== null
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLButtonElement>(null)

  // A call that drops (or never connects) says why in the card.
  useEffect(() => {
    if (call.failed) setOpen(true)
  }, [call.failed])

  if (!cwd) return null
  const ring = (): void => {
    if (onCall || call.failed) {
      setOpen(!open)
      return
    }
    const target = callablePane(cwd)
    if (!target) return
    setOpen(true)
    void useCall.getState().startTerminal(target.id, { id: target.agent, label: target.label })
  }
  const title = onCall
    ? 'Voice call: show or hide it'
    : hasAgent
      ? 'Talk to the agent in your terminal'
      : 'Start a coding agent in a terminal to talk to it'
  return (
    <>
      <button
        ref={ref}
        type="button"
        className="dock-tool ide-call-btn"
        data-live={onCall || undefined}
        data-open={open || undefined}
        aria-label="Voice call"
        aria-expanded={open}
        aria-haspopup="dialog"
        disabled={!onCall && !call.failed && !hasAgent}
        title={title}
        onClick={ring}
      >
        <CallOrb live={onCall} />
      </button>
      <IdeCallCard anchor={ref} open={open} onClose={() => setOpen(false)} />
    </>
  )
}

/** The button's mark: a little ball of dots that glows and breathes while a call is on. */
function CallOrb({ live }: { live: boolean }): JSX.Element {
  return (
    <span className="ide-call-orb" data-live={live || undefined} aria-hidden="true">
      <AudioLines size={15} strokeWidth={1.8} />
    </span>
  )
}

/* ------------------------------------------------------------- the card */

function IdeCallCard({ anchor, open, onClose }: { anchor: RefObject<HTMLElement>; open: boolean; onClose: () => void }): JSX.Element | null {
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
    <div ref={card} className="ide-call" data-closing={closing || undefined} style={place} role="dialog" aria-label="Voice call">
      <CallBody onDone={onClose} />
    </div>,
    document.body
  )
}

/** What the card shows: the call, or why it couldn't go on. */
function CallBody({ onDone }: { onDone: () => void }): JSX.Element | null {
  const target = usePaneOnCall()
  const call = useCall(useShallow((s) => ({ phase: s.phase, paneId: s.paneId, startError: s.startError, muted: s.muted, error: s.error })))
  const onCall = call.phase !== 'idle' && call.paneId !== null

  // Hung up: the card folds away once the call is gone.
  const wasOnCall = useRef(onCall)
  useEffect(() => {
    if (wasOnCall.current && !onCall && !call.startError?.paneId) onDone()
    wasOnCall.current = onCall
  }, [onCall, call.startError, onDone])

  if (!onCall && call.startError?.paneId) return <CallTrouble target={target} message={call.startError.message} needsKey={call.startError.needsKey} onDone={onDone} />
  if (!onCall || !target) return null
  return (
    <>
      <CallHead target={target} />
      <CallField />
      {call.error && (
        <div className="ide-call__note" role="status">
          <CircleAlert size={13} strokeWidth={2} />
          <span>{call.error}</span>
        </div>
      )}
      <div className="ide-call__controls">
        <button
          type="button"
          className="ide-call__btn"
          data-muted={call.muted || undefined}
          onClick={() => useCall.getState().toggleMute()}
          aria-pressed={call.muted}
          aria-label={call.muted ? 'Unmute' : 'Mute'}
          title={call.muted ? 'Unmute' : 'Mute'}
        >
          {call.muted ? <MicOff size={21} strokeWidth={1.7} /> : <Mic size={21} strokeWidth={1.7} />}
        </button>
        <button type="button" className="ide-call__btn ide-call__btn--end" onClick={() => void useCall.getState().end()} aria-label="Hang up" title="Hang up">
          <PhoneOff size={22} strokeWidth={1.8} />
        </button>
      </div>
    </>
  )
}

/** The agent, what the call is doing, and how long it's been on. */
function CallHead({ target }: { target: CallablePane }): JSX.Element {
  const state = useCallState()
  const connectedAt = useCall((s) => s.connectedAt)
  const elapsed = useElapsed(connectedAt)
  const working = useCall((s) => s.agentStatus === 'working')
  return (
    <div className="ide-call__head">
      <span className="ide-call__mark" data-agent={target.agent}>
        <AgentMark agent={target.agent} size={26} />
      </span>
      <div className="ide-call__who">
        <strong>{target.label}</strong>
        <span className="ide-call__state" data-tone={state.tone}>
          <i aria-hidden="true" />
          <span>{state.label}</span>
          {working && state.tone !== 'connecting' && <em>· working</em>}
        </span>
      </div>
      <span className="ide-call__time" data-on={connectedAt > 0 || undefined}>
        {formatCallDuration(elapsed)}
      </span>
    </div>
  )
}

/** Why a call from the ADE stopped or never started, with the way on. */
function CallTrouble({ target, message, needsKey, onDone }: { target: CallablePane | null; message: string; needsKey: boolean; onDone: () => void }): JSX.Element {
  const again = (): void => {
    const paneId = useCall.getState().startError?.paneId
    useCall.getState().dismissStartError()
    if (paneId) void useCall.getState().startTerminal(paneId, target ? { id: target.agent, label: target.label } : undefined)
  }
  const settings = (): void => {
    useCall.getState().dismissStartError()
    onDone()
    useApp.getState().setSettingsPage('voice')
  }
  return (
    <div className="ide-call__trouble" role="alert">
      <div className="ide-call__head">
        <span className="ide-call__mark ide-call__mark--alert">
          <CircleAlert size={20} strokeWidth={1.9} />
        </span>
        <div className="ide-call__who">
          <strong>{target ? `Couldn’t reach ${target.label}` : 'The call ended'}</strong>
          <span className="ide-call__message">{message}</span>
        </div>
      </div>
      <div className="ide-call__actions">
        {needsKey ? (
          <button type="button" className="ide-call__action" onClick={settings}>
            <Settings size={14} strokeWidth={1.9} />
            Voice settings
          </button>
        ) : (
          target && (
            <button type="button" className="ide-call__action" onClick={again}>
              <RotateCcw size={14} strokeWidth={1.9} />
              Call again
            </button>
          )
        )}
        <button
          type="button"
          className="ide-call__action ide-call__action--quiet"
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

/* -------------------------------------------- the pill, outside the ADE */

/**
 * A call from the ADE goes on while you're elsewhere in Eaon: this pill, top
 * right, keeps it in reach (open it, mute, hang up). Shown wherever the
 * ADE's header, which has the call button, isn't.
 */
export function IdeCallPill(): JSX.Element | null {
  const onCall = useCall((s) => s.phase !== 'idle' && s.paneId !== null)
  const muted = useCall((s) => s.muted)
  const connectedAt = useCall((s) => s.connectedAt)
  const elapsed = useElapsed(connectedAt)
  const target = usePaneOnCall()
  const state = useCallState()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLButtonElement>(null)
  if (!onCall || !target) return null
  return (
    <div className="ide-call-pill" data-tone={state.tone}>
      <button ref={ref} type="button" className="ide-call-pill__who" onClick={() => setOpen(!open)} aria-expanded={open} title={`Voice call with ${target.label}`}>
        <span className="ide-call-pill__mark">
          <AgentMark agent={target.agent} size={16} />
        </span>
        <span className="ide-call-pill__dot" aria-hidden="true" />
        <span className="ide-call-pill__time">{formatCallDuration(elapsed)}</span>
      </button>
      <button
        type="button"
        className="ide-call-pill__btn"
        data-muted={muted || undefined}
        onClick={() => useCall.getState().toggleMute()}
        aria-pressed={muted}
        aria-label={muted ? 'Unmute' : 'Mute'}
        title={muted ? 'Unmute' : 'Mute'}
      >
        {muted ? <MicOff size={14} strokeWidth={1.9} /> : <Mic size={14} strokeWidth={1.9} />}
      </button>
      <button type="button" className="ide-call-pill__btn ide-call-pill__btn--end" onClick={() => void useCall.getState().end()} aria-label="Hang up" title="Hang up">
        <PhoneOff size={14} strokeWidth={2} />
      </button>
      <IdeCallCard anchor={ref} open={open} onClose={() => setOpen(false)} />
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
    // The ridge's edge follows the theme (ide-call.css): light on a dark card, deep ember on a light one.
    let line = '255, 238, 222'
    const size = (): void => {
      scale = Math.min(2, window.devicePixelRatio || 1)
      width = el.clientWidth
      height = el.clientHeight
      el.width = Math.round(width * scale)
      el.height = Math.round(height * scale)
      line = getComputedStyle(el).getPropertyValue('--ide-call-line').trim() || line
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
  return <canvas ref={canvas} className="ide-call__field" aria-hidden="true" />
}
