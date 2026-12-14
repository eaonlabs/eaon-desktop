import { type JSX } from 'react'
import { useCode } from './codeStore'
import { TopBar } from '../TopBar'
import { AdeTabs } from './terminal/TerminalWorkspace'
import { NewTerminalButton } from './terminal/AgentLauncher'
import { UsagePlacement } from '../UsagePlacement'
import { ReviewButton } from './ReviewPanel'
import { useBindingLabel } from '../../lib/bindings'
import { DockToggle } from '../ide/Dock'
import { useAdeDock } from '../ide/adeDock'
import { IdeCallButton } from './call/IdeCall'

export const folderName = (path: string): string => path.split(/[\\/]/).filter(Boolean).pop() ?? path

/**
 * The ADE's top bar: the folder's terminal tabs on the left; plan usage,
 * review, a voice call with the terminal's agent and the dock's switch on
 * the right. New terminals start from the
 * row of agents under it (AgentLauncher), or with that row turned off, from
 * New terminal here; the project is the one picked
 * in the sidebar, whose menu for a session also opens it in an editor.
 */
export function CodeHeader(): JSX.Element {
  const cwd = useCode((s) => s.cwd)
  // Open, the dock has its own switch in the same corner.
  const dockOpen = useAdeDock((s) => s.open)
  const browserKey = useBindingLabel('toggle-browser')
  return (
    <TopBar
      className="code-header"
      left={cwd ? <AdeTabs /> : null}
      right={
        <div className="chat-header__actions">
          <UsagePlacement />
          {/* One capsule of matching round icons rather than a row of buttons of different shapes and widths; each says what it is on hover. */}
          <div className="ade-tools" role="toolbar" aria-label="ADE tools">
            <ReviewButton />
            <IdeCallButton />
            <NewTerminalButton />
            {cwd && !dockOpen && <DockToggle store={useAdeDock} holds={`browser${browserKey ? ` (${browserKey})` : ''}, files, diff, pull request`} />}
          </div>
        </div>
      }
    />
  )
}
