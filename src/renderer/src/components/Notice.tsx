import { useEffect } from 'react'
import { create } from 'zustand'
import { Check, CircleAlert, X } from 'lucide-react'

/**
 * A one-line result for an action that has nowhere else to say it: a menu
 * item that copied something, or a folder that couldn't be opened. Most
 * failures belong next to the control that caused them; this is for the
 * ones whose control (a menu) is already gone.
 *
 * Several at once stack: the newest in front, the ones before it peeking out
 * behind, so one result never wipes out another unread. Dismissing the front
 * one (or its time running out) brings the next one forward.
 */
type Tone = 'done' | 'error'

interface NoticeItem {
  id: number
  text: string
  tone: Tone
}

interface NoticeState {
  /** Newest first. */
  notices: NoticeItem[]
  /** The one in front: the newest. */
  notice: NoticeItem | null
  show: (text: string, tone?: Tone) => void
  dismiss: (id?: number) => void
}

/** How many wait behind the front one; older ones go. */
const KEPT = 4

let nextId = 1

export const useNotice = create<NoticeState>((set) => ({
  notices: [],
  notice: null,
  show: (text, tone = 'done') =>
    set((state) => {
      // The same words again (copying twice) come forward rather than stacking up.
      const rest = state.notices.filter((notice) => notice.text !== text || notice.tone !== tone)
      const notices = [{ id: nextId++, text, tone }, ...rest].slice(0, KEPT)
      return { notices, notice: notices[0] }
    }),
  dismiss: (id) =>
    set((state) => {
      const gone = id ?? state.notices[0]?.id
      const notices = state.notices.filter((notice) => notice.id !== gone)
      return { notices, notice: notices[0] ?? null }
    })
}))

/** Shorthand for code outside React. */
export const notify = (text: string, tone: Tone = 'done'): void => useNotice.getState().show(text, tone)

/** Cards drawn behind the front one: the rest wait unseen. */
const PEEKING = 2

export function Notice(): JSX.Element | null {
  const notices = useNotice((s) => s.notices)
  const dismiss = useNotice((s) => s.dismiss)
  const front = notices[0]
  useEffect(() => {
    if (!front) return
    // Only the front one's time runs. Errors stay longer: they are the ones someone needs time to read.
    const timer = setTimeout(() => dismiss(front.id), front.tone === 'error' ? 9000 : 3000)
    return () => clearTimeout(timer)
  }, [front, dismiss])
  if (!front) return null
  const shown = notices.slice(0, PEEKING + 1)
  return (
    <div className="notice-stack" data-count={notices.length}>
      {/* Back to front, so the front card paints last. */}
      {[...shown].reverse().map((notice) => {
        const depth = shown.indexOf(notice)
        const isFront = depth === 0
        return (
          <div
            key={notice.id}
            className="update-toast notice-toast"
            data-depth={depth}
            style={{ ['--depth' as string]: depth }}
            role={isFront ? (notice.tone === 'error' ? 'alert' : 'status') : undefined}
            aria-hidden={isFront ? undefined : true}
          >
            <span className="update-toast__icon" data-tone={notice.tone}>
              {notice.tone === 'error' ? <CircleAlert size={16} strokeWidth={1.9} /> : <Check size={16} strokeWidth={2} />}
            </span>
            <div className="update-toast__body">
              <p className="notice-toast__text">{notice.text}</p>
            </div>
            {isFront && notices.length > 1 && (
              <span className="notice-stack__more" title={`${notices.length - 1} more`}>
                +{notices.length - 1}
              </span>
            )}
            {/* Only the front card's button can be reached: the ones behind are a glimpse, not controls. */}
            <button
              type="button"
              className="icon-btn update-toast__close"
              aria-label="Dismiss"
              title="Dismiss"
              tabIndex={isFront ? undefined : -1}
              onClick={() => dismiss(notice.id)}
            >
              <X size={14} strokeWidth={1.9} />
            </button>
          </div>
        )
      })}
    </div>
  )
}
