import { ArrowRight, PanelLeft, SquarePen } from 'lucide-react'
import { useApp, useWorkspaceKind } from '../state/store'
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
 */
export function CollapsedNav(): JSX.Element {
  const toggleSidebar = useApp((s) => s.toggleSidebar)
  const newChat = useApp((s) => s.newChat)
  const goForward = useApp((s) => s.goForward)
  const canGoForward = useApp((s) => s.canGoForward())
  const kind = useWorkspaceKind()

  return (
    <span className="collapsed-nav">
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
    </span>
  )
}
