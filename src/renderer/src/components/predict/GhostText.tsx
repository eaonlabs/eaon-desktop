import { useLayoutEffect, useRef, type JSX, type RefObject } from 'react'
import './predict.css'

/** What the mirror copies from the box, so its words land exactly where the box's do. */
const COPIED = [
  'fontFamily',
  'fontSize',
  'fontWeight',
  'fontStyle',
  'fontVariant',
  'fontFeatureSettings',
  'letterSpacing',
  'wordSpacing',
  'lineHeight',
  'textTransform',
  'textIndent',
  'textAlign',
  'direction',
  'tabSize',
  'paddingTop',
  'paddingLeft',
  'paddingBottom',
  'borderTopWidth',
  'borderRightWidth',
  'borderBottomWidth',
  'borderLeftWidth'
] as const

/**
 * The prediction after the caret (predict/usePrediction.ts): a mirror of the
 * message box laid over it, its typed text invisible and the predicted words
 * in grey, with a Tab key after them that takes them (as the key does).
 * Placed as the box's sibling; it takes no room in the layout. When the
 * words run onto a line the box doesn't have, the box grows to show them.
 */
export function GhostText({ textarea, text, ghost, onAccept }: { textarea: RefObject<HTMLTextAreaElement | null>; text: string; ghost: string | null; onAccept: () => void }): JSX.Element | null {
  const mirror = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const node = textarea.current
    const box = mirror.current
    if (!node || !box || !ghost) return
    const place = (): void => {
      const style = getComputedStyle(node)
      for (const key of COPIED) box.style[key] = style[key]
      // The box's scrollbar (if it shows one) narrows its lines; the mirror has none, so pads for it.
      const bar = node.offsetWidth - node.clientWidth - parseFloat(style.borderLeftWidth) - parseFloat(style.borderRightWidth)
      box.style.paddingRight = `${parseFloat(style.paddingRight) + Math.max(0, bar)}px`
      box.style.width = `${node.offsetWidth}px`
      box.style.height = 'auto'
      // Words on a line the box hasn't got: it grows to them, while it isn't scrolling already.
      const need = box.offsetHeight
      const cap = parseFloat(style.maxHeight) || Infinity
      if (need > node.offsetHeight && node.scrollHeight <= node.clientHeight + 1) node.style.minHeight = `${Math.min(need, cap)}px`
      box.style.height = `${node.offsetHeight}px`
      // Onto the box, wherever the mirror's containing block is.
      box.style.left = '0px'
      box.style.top = '0px'
      const at = node.getBoundingClientRect()
      const from = box.getBoundingClientRect()
      box.style.left = `${at.left - from.left}px`
      box.style.top = `${at.top - from.top}px`
      box.scrollTop = node.scrollTop
    }
    place()
    const observer = new ResizeObserver(() => place())
    observer.observe(node)
    const scrolled = (): void => {
      box.scrollTop = node.scrollTop
    }
    node.addEventListener('scroll', scrolled)
    return () => {
      observer.disconnect()
      node.removeEventListener('scroll', scrolled)
      node.style.minHeight = ''
    }
  }, [textarea, text, ghost])

  if (!ghost) return null
  return (
    <div ref={mirror} className="ghost-text" aria-hidden="true">
      <span className="ghost-text__typed">{text}</span>
      <span className="ghost-text__guess">{ghost}</span>
      <kbd
        className="ghost-text__key"
        title="Press Tab to use this, or → for its next word"
        onMouseDown={(e) => {
          // Keeps the caret in the box.
          e.preventDefault()
          onAccept()
        }}
      >
        Tab
      </kbd>
    </div>
  )
}
