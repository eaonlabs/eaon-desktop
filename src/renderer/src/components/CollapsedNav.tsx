import { useEffect, useRef } from 'react'
import { ArrowRight, PanelLeft, SquarePen } from './icons'
import { useApp, useWorkspaceKind } from '../state/store'
import { usePresence } from '../lib/presence'
import { DownloadsButton } from './DownloadsPanel'
import { openNewSession } from './code/sessionsStore'
import { useWorkers } from './workers/workersStore'

/**
 * The window-controls cluster shown at the top-left of every screen once the
 * sidebar is hidden. The tabs, the sidebar's first row, go with the sidebar
 * rather than crowding in here: they come back when it does, and ⌘1–⌘3 still
 * switch while it's hidden. Rendered inline as the first child of the existing
 * draggable header row for that screen — never as a second, separately
 * positioned drag region, which is what silently ate clicks before: Electron
 * computes draggable regions by aggregating every element that declares
 * `-webkit-app-region`, and two overlapping rows disagreeing about the same
 * screen pixels produces unreliable hit-testing.
 *
 * Always there, and `shown` while the sidebar is hidden: it opens out from
 * nothing as the sidebar slides away and folds back as it returns (app.css
 * .collapsed-nav), so the title beside it glides along with the sidebar.
 * Mounted only once hidden, it appeared at full width in a single frame and
 * threw the title the other way first. Its buttons, though, come and go with
 * the slide (--sidebar-slide-dur, 280ms): kept while the sidebar is open, they
 * were a second, invisible "New chat" or "New worker" beside the real one.
 */
export function CollapsedNav({ shown }: { shown: boolean }): JSX.Element {
  const toggleSidebar = useApp((s) => s.toggleSidebar)
  const newChat = useApp((s) => s.newChat)
  const goForward = useApp((s) => s.goForward)
  const canGoForward = useApp((s) => s.canGoForward())
  const kind = useWorkspaceKind()
  // Folded away, its buttons are out of reach of Tab and of screen readers.
  // (React 18 has no `inert` prop, so it is set directly.)
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (ref.current) ref.current.inert = !shown
  }, [shown])
  const buttons = usePresence(shown, 340)

  return (
    <span ref={ref} className="collapsed-nav" data-shown={shown || undefined} aria-hidden={!shown}>
      <span className="collapsed-nav__row">
        {buttons.mounted && (
          <>
            <DownloadsButton />
            <button className="icon-btn" onClick={toggleSidebar} aria-label="Show sidebar" title="Show sidebar">
              <PanelLeft size={16} strokeWidth={1.9} />
            </button>
            {canGoForward && (
              <button className="icon-btn" onClick={goForward} aria-label="Forward" title="Forward">
                <ArrowRight size={16} strokeWidth={1.9} />
              </button>
            )}
            <button
              className="icon-btn"
              onClick={() =>
                kind === 'code' ? void openNewSession() : kind === 'workers' ? useWorkers.getState().openEditor(null) : newChat()
              }
              aria-label={kind === 'code' ? 'New session' : kind === 'workers' ? 'New worker' : 'New chat'}
              title={kind === 'code' ? 'New session' : kind === 'workers' ? 'New worker' : 'New chat'}
            >
              <SquarePen size={16} strokeWidth={1.9} />
            </button>
          </>
        )}
      </span>
    </span>
  )
}
