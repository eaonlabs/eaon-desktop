import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type JSX } from 'react'
import { Check, ChevronDown, CircleAlert, Loader2, MessageCircleMore, Mic, MicOff, PhoneOff, Play, Settings, Square, X } from '../../icons'
import { useShallow } from 'zustand/react/shallow'
import { CALL_LANGUAGES, SPEED_STOPS, callSettings, type CallProviderId, type CallVoice } from '@shared/voiceCall'
import { useApp } from '../../../state/store'
import { useWorkers } from '../workersStore'
import { WorkerFace } from '../WorkerFace'
import { followLevel } from '../../composer/voiceLevel'
import { callAudio, useCall } from './callStore'
import { playVoicePreview, stopVoicePreview, useCallVoices } from './useCallVoices'
import '../../../styles/voice-call.css'

/**
 * The call, floating over the top of the page: the worker's face,
 * a dotted meter that moves with whoever is talking, and settings, the
 * transcript, mute and hang up. Settings and the transcript open below it in
 * the same card. With no call, a failed start shows here instead, with the
 * way to fix it.
 */
export function VoiceCallDock(): JSX.Element | null {
  const call = useCall(
    useShallow((s) => ({ phase: s.phase, workerId: s.workerId, panel: s.panel, error: s.error, startError: s.startError, muted: s.muted }))
  )
  const worker = useWorkers((s) => (call.workerId ? s.workers.find((w) => w.id === call.workerId) : undefined))
  // The panel's contents stay while it folds shut, so closing animates instead of snapping.
  const [shown, setShown] = useState(call.panel)
  useEffect(() => {
    if (call.panel) {
      setShown(call.panel)
      return
    }
    const timer = setTimeout(() => setShown(null), 320)
    return () => clearTimeout(timer)
  }, [call.panel])

  // Esc closes an open panel; the call itself only ends on the red button.
  useEffect(() => {
    if (!call.panel) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') useCall.getState().setPanel(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [call.panel])

  if (call.phase === 'idle') {
    // A call from the ADE shows its own trouble in its own card (code/call/IdeCall.tsx).
    if (!call.startError || call.startError.paneId) return null
    return <StartError message={call.startError.message} needsKey={call.startError.needsKey} />
  }
  if (!worker) return null
  const color = worker.color
  return (
    <div className="call-dock">
      <section
        className="call-card"
        data-panel={call.panel ?? undefined}
        style={{ '--call-color': color } as CSSProperties}
        aria-label={`Voice chat with ${worker.name}`}
      >
        <div className="call-bar">
          <CallFace color={color} shape={worker.shape} />
          <CallMeter color={color} />
          <div className="call-actions">
            <button
              type="button"
              className="call-btn"
              data-on={call.panel === 'settings' || undefined}
              onClick={() => useCall.getState().setPanel('settings')}
              aria-label="Voice settings"
              aria-expanded={call.panel === 'settings'}
              title="Voice, speed and language"
            >
              <Settings size={20} strokeWidth={1.75} />
            </button>
            <button
              type="button"
              className="call-btn"
              data-on={call.panel === 'chat' || undefined}
              onClick={() => useCall.getState().setPanel('chat')}
              aria-label="Transcript"
              aria-expanded={call.panel === 'chat'}
              title="What’s been said"
            >
              <MessageCircleMore size={20} strokeWidth={1.75} />
            </button>
            <button
              type="button"
              className="call-btn"
              data-muted={call.muted || undefined}
              onClick={() => useCall.getState().toggleMute()}
              aria-label={call.muted ? 'Unmute' : 'Mute'}
              aria-pressed={call.muted}
              title={call.muted ? 'Unmute' : 'Mute'}
            >
              {call.muted ? <MicOff size={20} strokeWidth={1.75} /> : <Mic size={20} strokeWidth={1.75} />}
            </button>
            <button type="button" className="call-btn call-btn--end" onClick={() => void useCall.getState().end()} aria-label="Hang up" title="Hang up">
              <PhoneOff size={24} strokeWidth={1.9} />
            </button>
          </div>
        </div>
        {call.error && (
          <div className="call-error" role="alert">
            <CircleAlert size={14} strokeWidth={2} />
            <span>{call.error}</span>
            <button type="button" onClick={() => useCall.getState().dismissError()} aria-label="Dismiss">
              <X size={13} strokeWidth={2} />
            </button>
          </div>
        )}
        <div className="call-panel" aria-hidden={!call.panel}>
          <div className="call-panel__inner">
            {shown === 'chat' && <CallTranscript name={worker.name} />}
            {shown === 'settings' && <CallSettingsPanel />}
          </div>
        </div>
      </section>
      <LiveStatus name={worker.name} />
    </div>
  )
}

/* ------------------------------------------------------------------ face */

/**
 * The worker's face, alive to the call: it leans in and bobs with its own
 * voice, looks curious while it thinks, and dozes off on mute.
 */
function CallFace({ color, shape }: { color: string; shape?: Parameters<typeof WorkerFace>[0]['shape'] }): JSX.Element {
  const wrap = useRef<HTMLDivElement>(null)
  const { thinking, muted, phase } = useCall(useShallow((s) => ({ thinking: s.thinking, muted: s.muted, phase: s.phase })))
  const [speaking, setSpeaking] = useState(false)
  useEffect(() => {
    let raf = 0
    let level = 0
    let wasSpeaking = false
    const tick = (): void => {
      raf = requestAnimationFrame(tick)
      const audio = callAudio()
      const voice = audio?.levels().voice ?? 0
      level = followLevel(level, voice)
      wrap.current?.style.setProperty('--talk', level.toFixed(3))
      const now = Boolean(audio?.speaking())
      if (now !== wasSpeaking) {
        wasSpeaking = now
        setSpeaking(now)
      }
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])
  const mood = phase === 'starting' ? 'sleepy' : speaking ? 'happy' : thinking ? 'curious' : muted ? 'sleepy' : 'neutral'
  return (
    <div className="call-face" ref={wrap} data-speaking={speaking || undefined}>
      <WorkerFace color={color} shape={shape} mood={mood} size={44} />
    </div>
  )
}

/* ----------------------------------------------------------------- meter */

const DOT = 3.2
const PITCH = 8.5
const STEP_MS = 70
const MAX_H = 22

/**
 * A row of dots that rise into bars with the voice on the call: the newest at
 * the right, bright, scrolling left and fading. While connecting, a soft
 * pulse runs along it instead.
 */
function CallMeter({ color }: { color: string }): JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const node = canvas.current
    const paint = node?.getContext('2d')
    if (!node || !paint) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.body.dataset.reduceMotion === 'on'
    const history: number[] = []
    let level = 0
    let last = performance.now()
    let raf = 0
    let lastPaint = 0
    const draw = (now: number): void => {
      raf = requestAnimationFrame(draw)
      if (reduce && now - lastPaint < 200) return
      lastPaint = now
      const ratio = window.devicePixelRatio || 1
      const width = node.clientWidth
      const height = node.clientHeight
      if (node.width !== Math.round(width * ratio)) node.width = Math.round(width * ratio)
      if (node.height !== Math.round(height * ratio)) node.height = Math.round(height * ratio)
      const count = Math.max(1, Math.floor(width / PITCH))
      const audio = callAudio()
      const state = useCall.getState()
      const levels = audio?.levels()
      const source = levels ? Math.max(levels.voice, state.muted ? 0 : levels.mic * 0.9) : 0
      level = followLevel(level, source)
      while (now - last >= STEP_MS) {
        history.push(level)
        last += STEP_MS
      }
      if (history.length > count) history.splice(0, history.length - count)
      paint.setTransform(ratio, 0, 0, ratio, 0, 0)
      paint.clearRect(0, 0, width, height)
      paint.fillStyle = color
      const mid = height / 2
      const connecting = state.phase === 'starting' || (state.phase === 'live' && !state.connectedAt)
      for (let i = 0; i < count; i++) {
        // i = 0 is the newest, at the right edge.
        const x = width - DOT / 2 - i * PITCH - DOT / 2
        const value = connecting ? 0 : (history[history.length - 1 - i] ?? 0)
        const wave = connecting ? Math.max(0, Math.sin(now / 260 - i * 0.55)) : 0
        const h = Math.max(DOT, value * MAX_H)
        paint.globalAlpha = Math.max(0.16, 1 - (i / count) * 0.9) * (connecting ? 0.35 + wave * 0.65 : 1)
        const top = mid - h / 2
        paint.beginPath()
        paint.roundRect(x, top, DOT, h, DOT / 2)
        paint.fill()
      }
      paint.globalAlpha = 1
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [color])
  return <canvas className="call-meter" ref={canvas} aria-hidden="true" />
}

/* ------------------------------------------------------------ transcript */

function CallTranscript({ name }: { name: string }): JSX.Element {
  const { lines, tasks, thinking } = useCall(useShallow((s) => ({ lines: s.lines, tasks: s.tasks, thinking: s.thinking })))
  const scroller = useRef<HTMLDivElement>(null)
  const shown = lines.filter((l) => l.text.trim())
  useLayoutEffect(() => {
    const node = scroller.current
    if (node) node.scrollTop = node.scrollHeight
  }, [shown.length, shown[shown.length - 1]?.text, tasks.length])
  return (
    <div className="call-chat" ref={scroller}>
      {shown.length === 0 && <p className="call-chat__empty">{name} is listening. Say anything.</p>}
      {shown.map((line) => (
        <div key={`${line.role}:${line.id}`} className={`call-line call-line--${line.role}`}>
          {line.text}
          {line.cut && <span className="call-line__cut">—</span>}
        </div>
      ))}
      {tasks.map((task) => (
        <div key={task.task} className="call-task" data-status={task.status}>
          {task.status === 'started' ? <Loader2 size={13} strokeWidth={2.2} className="call-task__spin" /> : task.status === 'done' ? <Check size={13} strokeWidth={2.4} /> : <CircleAlert size={13} strokeWidth={2} />}
          <span>
            {task.status === 'started' ? 'Working on' : task.status === 'done' ? 'Done' : 'Couldn’t finish'}: {task.task}
          </span>
        </div>
      ))}
      {thinking && (
        <div className="call-line call-line--worker call-line--typing" aria-label={`${name} is thinking`}>
          <span />
          <span />
          <span />
        </div>
      )}
    </div>
  )
}

/* -------------------------------------------------------------- settings */

function CallSettingsPanel(): JSX.Element {
  const { providerId, voice } = useCall(useShallow((s) => ({ providerId: s.providerId, voice: s.voice })))
  const raw = useApp((s) => s.settings?.voice?.call)
  const settings = callSettings(raw)
  const voices = useCallVoices(providerId)
  return (
    <div className="call-settings">
      <SpeedSlider value={settings.speed} onChange={(speed) => useCall.getState().setSpeed(speed)} />
      {providerId && (
        <VoiceGrid providerId={providerId} voices={voices} selected={voice} speed={settings.speed} onPick={(id) => useCall.getState().setVoice(id)} />
      )}
      <div className="call-row">
        <span className="call-row__label">Language</span>
        <LanguageSelect value={settings.language} onChange={(language) => useCall.getState().setLanguage(language)} />
      </div>
    </div>
  )
}

/** The speed control: a pill with a stop for each speed, filled up to the one picked. */
export function SpeedSlider({ value, onChange }: { value: number; onChange: (speed: number) => void }): JSX.Element {
  const index = Math.max(0, SPEED_STOPS.reduce((best, stop, i) => (Math.abs(stop - value) < Math.abs(SPEED_STOPS[best] - value) ? i : best), 0))
  const track = useRef<HTMLDivElement>(null)
  const pick = (clientX: number): void => {
    const node = track.current
    if (!node) return
    const box = node.getBoundingClientRect()
    const share = (clientX - box.left - 14) / Math.max(1, box.width - 28)
    const next = Math.round(Math.max(0, Math.min(1, share)) * (SPEED_STOPS.length - 1))
    if (SPEED_STOPS[next] !== value) onChange(SPEED_STOPS[next])
  }
  const fill = (index / (SPEED_STOPS.length - 1)).toFixed(4)
  return (
    <div className="call-row call-row--speed">
      <span className="call-row__label" id="call-speed-label">
        Speed
      </span>
      <div
        className="speed"
        ref={track}
        role="slider"
        tabIndex={0}
        aria-labelledby="call-speed-label"
        aria-valuemin={SPEED_STOPS[0]}
        aria-valuemax={SPEED_STOPS[SPEED_STOPS.length - 1]}
        aria-valuenow={SPEED_STOPS[index]}
        aria-valuetext={speedLabel(SPEED_STOPS[index])}
        style={{ '--f': fill } as CSSProperties}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId)
          pick(event.clientX)
        }}
        onPointerMove={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) pick(event.clientX)
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowRight' || event.key === 'ArrowUp') onChange(SPEED_STOPS[Math.min(SPEED_STOPS.length - 1, index + 1)])
          else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') onChange(SPEED_STOPS[Math.max(0, index - 1)])
          else return
          event.preventDefault()
        }}
      >
        <span className="speed__fill" />
        {SPEED_STOPS.map((stop, i) => (
          <span key={stop} className="speed__dot" data-on={i < index || undefined} hidden={i === index} style={{ left: `calc(15px + (100% - 30px) * ${i / (SPEED_STOPS.length - 1)})` }} />
        ))}
        <span className="speed__thumb" />
      </div>
      <span className="call-row__value">{speedLabel(SPEED_STOPS[index])}</span>
    </div>
  )
}

/** "1.0x", "0.85x", "1.2x". */
function speedLabel(speed: number): string {
  const text = String(Number(speed.toFixed(2)))
  return `${text.includes('.') ? text : `${text}.0`}x`
}

/** The voices as cards, two to a row, each with a sample to hear. */
export function VoiceGrid({
  providerId,
  voices,
  selected,
  speed,
  onPick
}: {
  providerId: CallProviderId
  voices: CallVoice[]
  selected: string | null
  speed: number
  /** Without it the cards are only for listening (Settings → Voice). */
  onPick?: (voiceId: string) => void
}): JSX.Element {
  const [playing, setPlaying] = useState<string | null>(null)
  const [loading, setLoading] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => () => stopVoicePreview(), [])
  const listen = async (voice: CallVoice): Promise<void> => {
    if (playing === voice.id) {
      stopVoicePreview()
      setPlaying(null)
      return
    }
    setError(null)
    setLoading(voice.id)
    setPlaying(null)
    const failure = await playVoicePreview(providerId, voice, speed, () => setPlaying((current) => (current === voice.id ? null : current)))
    setLoading((current) => (current === voice.id ? null : current))
    if (failure) setError(failure)
    else setPlaying(voice.id)
  }
  return (
    <div className="voice-grid-wrap">
      <div className="voice-grid" role={onPick ? 'radiogroup' : 'list'} aria-label="Voices">
        {voices.map((voice) => (
          <div key={voice.id} className="voice-card" role={onPick ? undefined : 'listitem'} data-selected={voice.id === selected || undefined}>
            {onPick ? (
              <button type="button" className="voice-card__pick" role="radio" aria-checked={voice.id === selected} onClick={() => onPick(voice.id)}>
                <span className="voice-card__name">{voice.name}</span>
                {voice.blurb && <span className="voice-card__blurb">{voice.blurb}</span>}
              </button>
            ) : (
              <div className="voice-card__pick">
                <span className="voice-card__name">{voice.name}</span>
                {voice.blurb && <span className="voice-card__blurb">{voice.blurb}</span>}
              </div>
            )}
            <button
              type="button"
              className="voice-card__play"
              onClick={() => void listen(voice)}
              aria-label={playing === voice.id ? `Stop ${voice.name}` : `Hear ${voice.name}`}
              title={playing === voice.id ? 'Stop' : `Hear ${voice.name}`}
            >
              {loading === voice.id ? (
                <Loader2 size={14} strokeWidth={2} className="call-task__spin" />
              ) : playing === voice.id ? (
                <Square size={11} strokeWidth={0} fill="currentColor" />
              ) : (
                <Play size={14} strokeWidth={1.8} className="voice-card__play-glyph" />
              )}
            </button>
          </div>
        ))}
      </div>
      {error && <p className="voice-grid__error">{error}</p>}
    </div>
  )
}

export function LanguageSelect({ value, onChange }: { value: string; onChange: (language: string) => void }): JSX.Element {
  return (
    <span className="call-select">
      <select value={value} onChange={(event) => onChange(event.target.value)} aria-label="Language">
        {CALL_LANGUAGES.map((language) => (
          <option key={language.id} value={language.id}>
            {language.label}
          </option>
        ))}
      </select>
      <ChevronDown size={14} strokeWidth={2} aria-hidden="true" />
    </span>
  )
}

/* ---------------------------------------------------------------- status */

/** What a screen reader hears as the call changes; nothing on screen. */
function LiveStatus({ name }: { name: string }): JSX.Element {
  const { phase, connectedAt, thinking, muted } = useCall(useShallow((s) => ({ phase: s.phase, connectedAt: s.connectedAt, thinking: s.thinking, muted: s.muted })))
  const text =
    phase === 'starting' || (phase === 'live' && !connectedAt)
      ? `Calling ${name}…`
      : phase === 'ending'
        ? 'Hanging up'
        : muted
          ? 'Muted'
          : thinking
            ? `${name} is thinking`
            : `On a call with ${name}`
  return (
    <span className="call-sr" role="status">
      {text}
    </span>
  )
}

function StartError({ message, needsKey }: { message: string; needsKey: boolean }): JSX.Element {
  const openVoiceSettings = (): void => {
    useCall.getState().dismissStartError()
    useApp.getState().setSettingsPage('voice')
  }
  return (
    <div className="call-dock">
      <div className="call-card call-card--notice" role="alert">
        <CircleAlert size={18} strokeWidth={2} className="call-notice__icon" />
        <p className="call-notice__text">{message}</p>
        {needsKey && (
          <button type="button" className="call-notice__action" onClick={openVoiceSettings}>
            Link API key
          </button>
        )}
        <button type="button" className="call-notice__close" onClick={() => useCall.getState().dismissStartError()} aria-label="Dismiss">
          <X size={14} strokeWidth={2} />
        </button>
      </div>
    </div>
  )
}
