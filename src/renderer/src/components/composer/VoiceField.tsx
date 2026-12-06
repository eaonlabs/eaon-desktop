import { useCallback, useEffect, useRef, useState, type JSX, type RefObject } from 'react'
import type { Dictation } from './useDictation'
import { joinTranscript } from './useDictation'
import { PixelField, type WordTarget } from './pixelField'
import './voice.css'

/** The words dictation just wrote: where they are in the message. */
export interface Landing {
  id: number
  from: number
  to: number
}

let landings = 0

/**
 * The composer's side of dictation: each sentence's words go at the end of
 * the message as they come (`onText`), and where they went is kept so
 * VoiceField can write them out of the pixels. Discarding puts the message
 * back as it was before the first word.
 */
export function useVoiceWriting(
  text: string,
  setText: (text: string) => void,
  input: RefObject<HTMLTextAreaElement | null>
): { onText: (spoken: string) => void; onDiscard: () => void; landing: Landing | null; done: () => void } {
  const now = useRef(text)
  now.current = text
  const before = useRef<string | null>(null)
  const [landing, setLanding] = useState<Landing | null>(null)

  const onText = useCallback(
    (spoken: string): void => {
      const said = spoken.trim()
      if (!said) return
      if (before.current === null) before.current = now.current
      const next = joinTranscript(now.current, said)
      now.current = next
      setText(next)
      setLanding({ id: ++landings, from: next.length - said.length, to: next.length })
      requestAnimationFrame(() => {
        const node = input.current
        if (!node) return
        node.focus()
        node.setSelectionRange(node.value.length, node.value.length)
        node.scrollTop = node.scrollHeight
      })
    },
    [setText, input]
  )
  const onDiscard = useCallback((): void => {
    if (before.current !== null) setText(before.current)
    before.current = null
    setLanding(null)
  }, [setText])
  const done = useCallback((): void => {
    before.current = null
  }, [])
  return { onText, onDiscard, landing, done }
}

/** A textarea's typesetting, copied onto the layer that writes its newest words out. */
const TYPE = [
  'fontFamily',
  'fontSize',
  'fontWeight',
  'fontStyle',
  'fontStretch',
  'fontVariant',
  'fontFeatureSettings',
  'fontVariationSettings',
  'lineHeight',
  'letterSpacing',
  'wordSpacing',
  'textTransform',
  'textIndent',
  'textAlign',
  'tabSize',
  'direction',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'borderTopWidth',
  'borderRightWidth',
  'borderBottomWidth',
  'borderLeftWidth',
  'boxSizing',
  'color'
] as const

/**
 * Dictation in the message box: a field of pixels along its bottom that
 * rises with your voice, and the words, as each pause is written out, rising
 * out of it into the message. Laid over the box (its `.composer`), behind
 * the buttons; the text box itself stays, saying "Listening…" until the
 * first words come. Enter finishes, Esc throws it all away.
 */
export function VoiceField({
  dictation,
  input,
  landing
}: {
  dictation: Dictation
  input: RefObject<HTMLTextAreaElement | null>
  landing: Landing | null
}): JSX.Element | null {
  const { state, analyser, finish, cancel } = dictation
  const active = state !== 'idle'
  const [shown, setShown] = useState(active)
  const host = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const ink = useRef<HTMLDivElement>(null)
  const field = useRef<PixelField | null>(null)
  const stopLanding = useRef<(() => void) | null>(null)
  /** The last landing written out: each is played once, not again when the next dictation brings the field back. */
  const played = useRef(0)

  if (active && !shown) setShown(true)

  // The painter, for as long as the field is up; the box knows, to lift its buttons over it.
  useEffect(() => {
    if (!shown || !canvas.current) return
    const painter = new PixelField(canvas.current)
    painter.onGone = () => setShown(false)
    field.current = painter
    const box = host.current?.parentElement
    if (box) box.dataset.voice = 'on'
    return () => {
      // Whatever is still being written out when the field goes is simply shown.
      stopLanding.current?.()
      stopLanding.current = null
      painter.destroy()
      field.current = null
      if (box) delete box.dataset.voice
    }
  }, [shown])

  useEffect(() => {
    field.current?.setSource(analyser)
  }, [analyser, shown])

  useEffect(() => {
    const painter = field.current
    if (!painter) return
    painter.setMode(state === 'idle' ? 'leaving' : state === 'transcribing' ? 'thinking' : 'listening')
    // However the frames go, the field is gone a moment after dictation ends.
    if (state !== 'idle') return
    const gone = setTimeout(() => setShown(false), 4000)
    return () => clearTimeout(gone)
  }, [state, shown])

  // Enter finishes and Esc throws it away, from the message box or from nowhere in particular.
  useEffect(() => {
    if (!active) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.isComposing) return
      const target = event.target as HTMLElement | null
      const typing = target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
      if (typing && target !== input.current) return
      // Kept from everything else: Esc here must not also stop a reply, nor Enter send.
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        cancel()
      } else if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault()
        event.stopPropagation()
        finish()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [active, cancel, finish, input])

  // The newest words: shown in a copy of the text box laid exactly over it,
  // each hidden until the pixels flying up to it arrive.
  useEffect(() => {
    if (!landing || !shown || landing.id <= played.current) return
    played.current = landing.id
    const textarea = input.current
    const layer = ink.current
    const painter = field.current
    const box = host.current
    if (!textarea || !layer || !painter || !box) return
    stopLanding.current?.()
    let settled = false
    // Typing once dictation is done: the words are simply there, at once.
    const typed = (): void => stopLanding.current?.()
    const settle = (): void => {
      if (settled) return
      settled = true
      textarea.removeEventListener('input', typed)
      textarea.classList.remove('voice-inked')
      layer.replaceChildren()
      layer.hidden = true
    }
    textarea.addEventListener('input', typed)
    const frame = requestAnimationFrame(() => {
      const value = textarea.value
      if (landing.to > value.length || landing.from >= landing.to) return settle()
      const style = getComputedStyle(textarea)
      for (const name of TYPE) layer.style[name] = style[name]
      const area = textarea.getBoundingClientRect()
      const origin = box.getBoundingClientRect()
      layer.style.left = `${area.left - origin.left}px`
      layer.style.top = `${area.top - origin.top}px`
      layer.style.width = `${area.width}px`
      layer.style.height = `${area.height}px`
      const words: HTMLSpanElement[] = []
      const parts: Node[] = [document.createTextNode(value.slice(0, landing.from))]
      for (const piece of value.slice(landing.from, landing.to).split(/(\s+)/)) {
        if (!piece) continue
        if (/^\s+$/.test(piece)) {
          parts.push(document.createTextNode(piece))
          continue
        }
        const word = document.createElement('span')
        word.className = 'voice-ink__word'
        word.textContent = piece
        words.push(word)
        parts.push(word)
      }
      parts.push(document.createTextNode(value.slice(landing.to)))
      layer.replaceChildren(...parts)
      layer.hidden = false
      layer.scrollTop = textarea.scrollTop
      textarea.classList.add('voice-inked')
      const font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
      const targets: WordTarget[] = words.map((word) => {
        const rect = word.getBoundingClientRect()
        return { text: word.textContent ?? '', left: rect.left - origin.left, top: rect.top - origin.top, width: rect.width, height: rect.height, font }
      })
      const stop = painter.land(
        targets,
        (i) => words[i]?.classList.add('voice-ink__word--in'),
        settle
      )
      stopLanding.current = () => {
        stop()
        settle()
      }
    })
    return () => {
      cancelAnimationFrame(frame)
    }
  }, [landing?.id, shown])

  if (!shown) return null
  return (
    <div ref={host} className="voice-field" aria-hidden="true">
      <canvas ref={canvas} className="voice-field__canvas" />
      <div ref={ink} className="voice-ink" hidden />
    </div>
  )
}
