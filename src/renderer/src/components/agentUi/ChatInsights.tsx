import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type JSX, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { ChartNoAxesColumn, X } from 'lucide-react'
import type { Chat } from '@shared/types'
import { codeFolder, runIn, useApp, useCoding, useIsWork } from '../../state/store'
import { useChatEngine } from '../composer/chatEngine'
import { modelName } from '../chat/modelSwitch'
import { ContextWindow } from './ContextWindow'
import { TokenBudget } from './TokenBudget'
import { CostWaterfall } from './CostWaterfall'
import { ChatCheckpoints } from './ChatCheckpoints'
import { chatTurns, type InsightTurn } from './chatInsightsData'
import '../../styles/agentUi/chatInsights.css'

/**
 * "This chat": a sheet at the side of the conversation with what the open
 * chat has used. How full the model's context is, how full it got after each
 * reply, what each reply cost, and the points the chat can go back to. Opened
 * from a button in the conversation's top bar. It sits beside the thread
 * rather than over it, so clicking a checkpoint scrolls the conversation
 * while the sheet stays open; Esc inside it, its close button, or the top
 * bar's button again closes it.
 */
export function ChatInsightsButton({ chat }: { chat: Chat }): JSX.Element {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const sheetId = useId()
  return (
    <>
      <button
        ref={button}
        type="button"
        className="icon-btn"
        data-active={open}
        aria-expanded={open}
        aria-controls={open ? sheetId : undefined}
        aria-label="This chat: context, tokens and cost"
        title="This chat"
        onClick={() => setOpen(!open)}
      >
        <ChartNoAxesColumn size={16} strokeWidth={1.9} />
      </button>
      {open && createPortal(<InsightsSheet id={sheetId} chat={chat} anchor={button} onClose={() => setOpen(false)} />, document.body)}
    </>
  )
}

/**
 * Each reply's cost at published rates, by the same pricing the context
 * meter's "This chat" line uses (`chatContext.cost`, main/features/chatContext/
 * cost.ts), one reply at a time so each step has its own figure. Null for a
 * reply whose model has no known price. Asked again only when the replies'
 * counts change, not on every streamed word.
 */
function useTurnCosts(turns: InsightTurn[]): { costs: Record<string, number | null>; pricing: boolean } {
  const counted = turns.filter((turn) => turn.usage && !turn.running)
  const key = JSON.stringify(counted.map((turn) => [turn.id, turn.model, turn.usage]))
  const [state, setState] = useState<{ key: string; costs: Record<string, number | null> } | null>(null)
  useEffect(() => {
    if (counted.length === 0) {
      setState({ key, costs: {} })
      return
    }
    let live = true
    void Promise.all(
      counted.map(async (turn): Promise<[string, number | null]> => {
        if (!turn.model || !turn.usage) return [turn.id, null]
        try {
          const priced = await window.api.chatContext.cost([{ model: turn.model, usage: turn.usage, turns: 1 }])
          return [turn.id, typeof priced?.usd === 'number' && Number.isFinite(priced.usd) ? priced.usd : null]
        } catch {
          return [turn.id, null]
        }
      })
    ).then((entries) => live && setState({ key, costs: Object.fromEntries(entries) }))
    return () => {
      live = false
    }
    // The replies are compared by their key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return { costs: state?.costs ?? {}, pricing: state?.key !== key }
}

/** The top of the sheet: just under the button that opened it, so it never covers the top bar. */
function useTopUnder(anchor: RefObject<HTMLElement>): number {
  const [top, setTop] = useState(56)
  useLayoutEffect(() => {
    const place = (): void => {
      const rect = anchor.current?.getBoundingClientRect()
      if (rect) setTop(Math.round(rect.bottom + 8))
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [anchor])
  return top
}

function InsightsSheet({ id, chat, anchor, onClose }: { id: string; chat: Chat; anchor: RefObject<HTMLButtonElement>; onClose: () => void }): JSX.Element {
  const sheet = useRef<HTMLElement>(null)
  const top = useTopUnder(anchor)
  const runningId = useApp((s) => runIn(s, chat.id))
  const turns = useMemo(() => chatTurns(chat.messages, runningId), [chat.messages, runningId])
  const { costs, pricing } = useTurnCosts(turns)

  // The model and its window as the message box's context meter reads them (Composer.tsx):
  // the chosen model, or none for a Codex engine, which doesn't say how big its window is.
  const selection = useApp((s) => s.modelSelection())
  const engine = useChatEngine()
  const model = engine ? null : selection.model
  const providers = useApp((s) => s.providers)
  const label = (id: string): string => modelName(providers, id)
  const compactAt = useApp((s) => (s.settings?.context?.autoCompact !== false ? (s.settings?.context?.compactAt ?? 0.7) : null))

  const isWork = useIsWork()
  const coding = useCoding() && isWork
  const folder = useApp(codeFolder)
  const newChat = useApp((s) => s.newChat)

  // Focus moves into the sheet when it opens, and back to the button when it closes from inside.
  useEffect(() => {
    sheet.current?.focus({ preventScroll: true })
    const button = anchor.current
    return () => {
      const active = document.activeElement
      if (button?.isConnected && (!active || active === document.body || sheet.current?.contains(active))) button.focus({ preventScroll: true })
    }
  }, [anchor])

  return (
    <aside
      ref={sheet}
      id={id}
      className="ci-sheet scroll"
      role="dialog"
      aria-modal="false"
      aria-labelledby={`${id}-title`}
      tabIndex={-1}
      style={{ top }}
      onKeyDown={(event) => {
        // Esc closes it only while focus is in it: elsewhere Esc belongs to the message box or a menu.
        if (event.key !== 'Escape' || event.defaultPrevented) return
        event.preventDefault()
        event.stopPropagation()
        onClose()
      }}
    >
      <header className="ci-sheet__head">
        <div className="ci-sheet__titles">
          <h2 id={`${id}-title`} className="ci-sheet__title">
            This chat
          </h2>
          <span className="ci-sheet__sub" title={chat.title}>
            {chat.title}
          </span>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close" title="Close (Esc)">
          <X size={15} strokeWidth={2} />
        </button>
      </header>
      <div className="ci-sheet__body">
        <ContextWindow
          chat={chat}
          contextWindow={model?.contextWindow}
          modelName={model?.label ?? (engine ? engine.label : null)}
          onNewChat={() => {
            onClose()
            newChat(chat.projectId)
          }}
        />
        <TokenBudget turns={turns} contextWindow={model?.contextWindow} compactAt={compactAt} modelLabel={label} />
        <CostWaterfall turns={turns} costs={costs} pricing={pricing} />
        <ChatCheckpoints chat={chat} turns={turns} costs={costs} coding={coding} folder={folder} busy={runningId !== null} onRewind={onClose} />
      </div>
    </aside>
  )
}
