import { useState, type JSX, type ReactNode } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { AlarmClock, Brain, Lightbulb, Wand2 } from '../icons'
import { MAIN_THREAD, type Worker } from '@shared/workers'
import { useWorkers } from './workersStore'

/**
 * A few things to try with a worker, one tap each, at the top of its
 * Details. A tap writes a question into its message box, to edit and send
 * (never sent by itself), and that suggestion goes; Hide puts the list away.
 * Only what still applies is offered: no routine idea once it has a
 * routine, no first job once it has done one. Which were used is this
 * computer's own convenience, so losing it only brings them back.
 */
interface Suggestion {
  id: string
  icon: ReactNode
  label: string
  text: string
}

const ICON = { size: 15, strokeWidth: 1.9 } as const

function suggestionsFor(worker: Worker): Suggestion[] {
  const out: Suggestion[] = []
  if (worker.lastRunAt === null) {
    out.push({
      id: 'first-job',
      icon: <Lightbulb {...ICON} />,
      label: 'Give it a first job',
      text: 'What are three useful things you could do for me today? Start on the one I pick.'
    })
  }
  if ((worker.routines ?? []).length === 0) {
    out.push({
      id: 'routine',
      icon: <AlarmClock {...ICON} />,
      label: 'Set up a routine',
      text: 'What could you do for me regularly without being asked? Suggest one routine, and set it up once I say yes.'
    })
  }
  out.push({
    id: 'make',
    icon: <Wand2 {...ICON} />,
    label: 'Make something',
    text: 'Make me something useful for your job, like a page, a sheet or a doc, and tell me what it is for.'
  })
  out.push({
    id: 'about-me',
    icon: <Brain {...ICON} />,
    label: 'Get to know me',
    text: 'What do you know about me so far? Ask me the few questions that would help you most.'
  })
  return out
}

const usedKey = (id: string): string => `eaon.workerSuggestions.used.${id}`
const hiddenKey = (id: string): string => `eaon.workerSuggestions.hidden.${id}`

function readUsed(id: string): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(usedKey(id)) ?? '[]')
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []
  } catch {
    return []
  }
}

function readHidden(id: string): boolean {
  try {
    return localStorage.getItem(hiddenKey(id)) === '1'
  } catch {
    return false
  }
}

function remember(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    // A private window or blocked storage: it just shows again next time.
  }
}

export function WorkerSuggestions({ worker }: { worker: Worker }): JSX.Element | null {
  const { prefillComposer, selectThread } = useWorkers(useShallow((s) => ({ prefillComposer: s.prefillComposer, selectThread: s.selectThread })))
  const [used, setUsed] = useState(() => readUsed(worker.id))
  const [hidden, setHidden] = useState(() => readHidden(worker.id))
  // Another worker's panel reuses this one: read its own state, not the last worker's.
  const [shownFor, setShownFor] = useState(worker.id)
  if (shownFor !== worker.id) {
    setShownFor(worker.id)
    setUsed(readUsed(worker.id))
    setHidden(readHidden(worker.id))
  }
  const left = suggestionsFor(worker)
    .filter((s) => !used.includes(s.id))
    .slice(0, 3)
  if (hidden || left.length === 0) return null

  const pick = (suggestion: Suggestion): void => {
    // The message box only takes a starter on the main conversation.
    selectThread(worker.id, MAIN_THREAD)
    prefillComposer(worker.id, suggestion.text)
    const next = [...used, suggestion.id]
    setUsed(next)
    remember(usedKey(worker.id), JSON.stringify(next))
  }

  return (
    <section className="wd-section wd-suggest" aria-label={`Things to try with ${worker.name}`}>
      <div className="wd-section__head">
        <h3 className="wd-section__title">Try</h3>
        <button
          className="wd-section__link"
          onClick={() => {
            setHidden(true)
            remember(hiddenKey(worker.id), '1')
          }}
          title={`Hide these suggestions for ${worker.name}`}
        >
          Hide
        </button>
      </div>
      <div className="wd-card">
        {left.map((suggestion) => (
          <button key={suggestion.id} className="wd-row wd-suggest__item" onClick={() => pick(suggestion)} title={`Write “${suggestion.text}” in the message box`}>
            <span className="wd-row__lead">{suggestion.icon}</span>
            <span className="wd-row__title">{suggestion.label}</span>
          </button>
        ))}
      </div>
    </section>
  )
}
