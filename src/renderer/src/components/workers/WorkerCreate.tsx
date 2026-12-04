import { useMemo, useRef, useState, type JSX, type KeyboardEvent, type ReactNode } from 'react'
import { Pipette } from 'lucide-react'
import { MAX_WORKERS, WORKER_COLORS, WORKER_PERSONALITIES, type WorkerMood } from '@shared/workers'
import { WORKER_SHAPES, shapeSpec, type WorkerShape } from '@shared/workerLook'
import { Modal } from '../ui'
import { WorkerFace } from './WorkerFace'
import { errorText, useWorkers } from './workersStore'

/**
 * A new worker, in one small dialog over wherever you are: its face, big and
 * live; a name; its shape and its colour, every one in view; Create. Nothing
 * else is asked. Its job, its apps and the rest come after, in the
 * conversation it opens on (which asks what to start with) and its Details.
 *
 * The face answers as you go: it shows a shape or colour while the pointer is
 * on it, hops when a new one is picked, smiles once it has a name, and is
 * thrilled while it is being made.
 */
export function WorkerCreate(): JSX.Element {
  const workers = useWorkers((s) => s.workers)
  const [color, setColor] = useState(() => freeColor(workers.map((w) => w.color)))
  const [shape, setShape] = useState<WorkerShape>(() => freeShape(workers.map((w) => w.shape)))
  // What the pointer is on: the preview tries it on before it is picked.
  const [tryShape, setTryShape] = useState<WorkerShape | null>(null)
  const [tryColor, setTryColor] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const full = workers.length >= MAX_WORKERS
  const taken = useMemo(() => new Set(workers.map((w) => w.name.trim().toLowerCase())), [workers])
  const clash = taken.has(name.trim().toLowerCase())
  const close = (): void => useWorkers.getState().setCreating(false)

  const shownShape = tryShape ?? shape
  const shownColor = tryColor ?? color
  const mood: WorkerMood = saving ? 'excited' : name.trim() ? 'happy' : 'neutral'
  const ready = name.trim().length > 0 && !clash && !saving && !full

  const create = async (): Promise<void> => {
    if (!ready) return
    setSaving(true)
    setError(null)
    try {
      const saved = await useWorkers.getState().save({ name: name.trim(), color, shape, personality: WORKER_PERSONALITIES[0].text, purpose: '' })
      // Opens on its conversation, which asks what to start with.
      useWorkers.getState().select(saved.id)
    } catch (e) {
      setError(errorText(e))
      setSaving(false)
    }
  }

  return (
    <Modal
      open
      onClose={close}
      title="New worker"
      className="modal--create"
      actions={
        <>
          <button
            type="button"
            className="wc-team"
            onClick={() => {
              close()
              useWorkers.getState().openTeamDialog(true)
            }}
          >
            Start a team instead
          </button>
          <button type="button" className="wc-btn" onClick={close}>
            Cancel
          </button>
          <button type="button" className="wc-btn wc-btn--go" disabled={!ready} onClick={() => void create()}>
            {saving ? 'Creating…' : 'Create'}
          </button>
        </>
      }
    >
      <div className="wc">
        <div className="wc-preview" aria-hidden="true">
          {/* Keyed on the shape, so a new one bounces in. */}
          <WorkerFace key={shownShape} color={shownColor} shape={shownShape} mood={mood} size={104} enter follow />
        </div>

        <form
          className="wc-name"
          onSubmit={(e) => {
            e.preventDefault()
            void create()
          }}
        >
          <input
            autoFocus
            className="worker-create__input"
            value={name}
            maxLength={40}
            placeholder="Name your worker"
            aria-label="Name"
            aria-invalid={clash || undefined}
            spellCheck={false}
            onChange={(e) => {
              setName(e.target.value)
              setError(null)
            }}
          />
        </form>
        {(clash || error || full) && (
          <p className="wc-note" role="alert">
            {full ? `You have ${MAX_WORKERS} workers already; remove one to make another.` : clash ? `You already have a worker called ${name.trim()}.` : error}
          </p>
        )}

        <h3 className="wc-label" id="wc-shape">
          Shape
        </h3>
        <Choices
          label="wc-shape"
          className="wc-card wc-shapes"
          items={WORKER_SHAPES.map((s) => s.id)}
          value={shape}
          onPick={setShape}
          onTry={setTryShape}
          name={(id) => shapeSpec(id).label}
          render={(id, on) => <WorkerFace color={shownColor} shape={id} mood={on ? mood : 'neutral'} size={38} />}
        />

        <h3 className="wc-label" id="wc-color">
          Colour
        </h3>
        <div className="wc-card">
          <div className="wc-colors-wrap">
            <Choices
              label="wc-color"
              className="wc-colors"
              items={WORKER_COLORS}
              value={WORKER_COLORS.find((c) => c.toLowerCase() === color.toLowerCase()) ?? ''}
              onPick={setColor}
              onTry={setTryColor}
              name={(c) => c}
              render={(c) => <span className="wc-swatch" style={{ background: c }} />}
            />
            <CustomColor value={color} onPick={setColor} />
          </div>
        </div>
      </div>
    </Modal>
  )
}

/**
 * A row of choices that acts as one control: Tab lands on the picked one, the
 * arrow keys move the pick, and the pointer previews one before it is clicked.
 */
export function Choices<T extends string>({
  label,
  className,
  items,
  value,
  onPick,
  onTry,
  name,
  render
}: {
  label: string
  className: string
  items: readonly T[]
  value: T | ''
  onPick: (item: T) => void
  onTry: (item: T | null) => void
  name: (item: T) => string
  render: (item: T, on: boolean) => ReactNode
}): JSX.Element {
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const at = Math.max(0, items.indexOf(value as T))
  const move = (event: KeyboardEvent, index: number): void => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
    if (!step) return
    event.preventDefault()
    const next = (index + step + items.length) % items.length
    onPick(items[next])
    refs.current[next]?.focus()
  }
  return (
    <div className={className} role="radiogroup" aria-labelledby={label} onPointerLeave={() => onTry(null)}>
      {items.map((item, i) => {
        const on = item === value
        return (
          <button
            key={item}
            ref={(node) => {
              refs.current[i] = node
            }}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={name(item)}
            title={name(item)}
            tabIndex={i === at ? 0 : -1}
            className="wc-choice"
            data-on={on || undefined}
            style={{ ['--i' as string]: i }}
            onPointerEnter={() => onTry(item)}
            onFocus={() => onTry(null)}
            onKeyDown={(e) => move(e, i)}
            onClick={() => onPick(item)}
          >
            {render(item, on)}
          </button>
        )
      })}
    </div>
  )
}

/** Any colour at all: the dropper at the end of the swatches, ringed when the colour is its own. */
export function CustomColor({ value, onPick }: { value: string; onPick: (color: string) => void }): JSX.Element {
  const custom = !WORKER_COLORS.some((c) => c.toLowerCase() === value.toLowerCase())
  return (
    <label className="wc-choice wc-custom" data-on={custom || undefined} title="Any colour">
      <span className="wc-swatch wc-swatch--any" style={custom ? { background: value } : undefined}>
        {!custom && <Pipette size={13} strokeWidth={2.2} />}
      </span>
      <input type="color" aria-label="Any colour" value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#888888'} onChange={(e) => onPick(e.target.value)} />
    </label>
  )
}

function freeColor(used: string[]): string {
  const taken = new Set(used.map((c) => c.toLowerCase()))
  return WORKER_COLORS.find((c) => !taken.has(c.toLowerCase())) ?? WORKER_COLORS[used.length % WORKER_COLORS.length]
}

function freeShape(used: (WorkerShape | undefined)[]): WorkerShape {
  const taken = new Set(used)
  return WORKER_SHAPES.find((s) => !taken.has(s.id))?.id ?? 'pebble'
}
