import { type JSX } from 'react'
import { MessageSquareText, SquareTerminal } from 'lucide-react'
import { CODE_MODE_HINT, CODE_MODE_LABEL, type CodeMode } from '@shared/tabs'
import { switchCodeMode } from '../lib/codeModes'
import { useAdeShown } from '../state/store'

const MODES: readonly CodeMode[] = ['ide', 'ade']

/**
 * Code's two modes, at the start of the top bar while Code is in front:
 * Chat (an agent coding in the project in a chat) and the ADE (Claude Code,
 * Codex and the rest side by side in terminals). The ADE is legacy: the
 * switch shows only while it's on in Settings → ADE, or while it's in front.
 * Switching keeps the project (lib/codeModes.ts).
 */
export function CodeModes({ mode }: { mode: CodeMode }): JSX.Element | null {
  const shown = useAdeShown()
  if (!shown && mode !== 'ade') return null
  return (
    <div className="code-modes" role="tablist" aria-label="Code">
      {MODES.map((m) => (
        <button
          key={m}
          type="button"
          role="tab"
          className="code-modes__option"
          aria-selected={m === mode}
          data-active={m === mode || undefined}
          data-mode={m}
          title={`${CODE_MODE_LABEL[m]}: ${CODE_MODE_HINT[m]}${m === 'ade' ? ' (legacy)' : ''}`}
          onClick={() => m !== mode && void switchCodeMode(m)}
        >
          {m === 'ide' ? <MessageSquareText size={14} strokeWidth={2} /> : <SquareTerminal size={14} strokeWidth={2} />}
          <span className="code-modes__label">{CODE_MODE_LABEL[m]}</span>
          {m === 'ade' && <span className="code-modes__tag">Legacy</span>}
        </button>
      ))}
    </div>
  )
}
