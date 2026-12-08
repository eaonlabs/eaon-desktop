import { useEffect, useMemo, useRef, useState, type JSX, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, Copy, FileDown, FolderOpen, LayoutGrid, Trash2 } from '../icons'
import { useShallow } from 'zustand/react/shallow'
import { WORKER_ACCESS, WORKER_COLORS, WORKER_PERSONALITIES, type Worker, type WorkerAccess, type WorkerControl, type WorkerDraft, type WorkerTrading } from '@shared/workers'
import type { BrowserControlStatus } from '@shared/browserUse'
import type { ComputerUseStatus, PermissionState } from '@shared/computerUse'
import { WORKER_SHAPES, shapeSpec } from '@shared/workerLook'
import { ENGINE_LABEL, type EngineId } from '@shared/engines'
import { EFFORT_LABEL, orderEfforts } from '@shared/effort'
import type { EffortLevel } from '@shared/types'
import type { WorkerHostState } from '@shared/workerHost'
import { workerAppsEnabled } from '@shared/workerApps'
import { useApp } from '../../state/store'
import { ConfirmDialog, Select, Switch } from '../ui'
import { ModelSelect } from '../composer/ModelSelect'
import { useTradingOn } from '../trading/useTradingOn'
import { WorkerFace } from './WorkerFace'
import { Choices, CustomColor } from './WorkerCreate'
import { engineNote, useEngines } from './WorkerEditor'
import { PluginPicker } from './WorkerApps'
import { openConnect } from './WorkerConnect'
import { limitsOf, WorkerLimitsFields, type LimitsDraft } from './WorkerLimits'
import { WorkerTradingFields } from './WorkerTradingFields'
import { duplicateWorker, exportWorker } from './WorkerTransfer'
import { errorText, useWorkers } from './workersStore'

/**
 * Every setting a worker has, changed right in its Details panel: who it is
 * (name, look, personality, instructions), how it thinks (engine, model,
 * thinking), where it works (the computer, its folder, its freedom, its
 * plugins and apps), its limits, its trading, and what can be done with it.
 * Each change saves as it is made; nothing waits for a Save button except the
 * longer forms (limits, trading), which keep one so a half-typed cap doesn't
 * apply.
 */
export function WorkerSettingsTab({ worker }: { worker: Worker }): JSX.Element {
  const [error, setError] = useState<string | null>(null)
  const save = useWorkers((s) => s.save)
  // Everything the draft needs, then what changed: undefined fields keep what is set.
  const patch = async (changes: Partial<WorkerDraft>): Promise<boolean> => {
    setError(null)
    try {
      await save({ id: worker.id, name: worker.name, color: worker.color, personality: worker.personality, purpose: worker.purpose, ...changes })
      return true
    } catch (e) {
      setError(errorText(e))
      return false
    }
  }

  return (
    <div className="ws">
      {error && (
        <p className="ws-error" role="alert">
          Couldn’t save that: {error}
        </p>
      )}
      <Identity worker={worker} patch={patch} />
      <Thinking worker={worker} patch={patch} />
      <Workplace worker={worker} patch={patch} />
      <Limits worker={worker} patch={patch} />
      <Trading worker={worker} patch={patch} />
      <Actions worker={worker} />
    </div>
  )
}

type Patch = (changes: Partial<WorkerDraft>) => Promise<boolean>

/* ------------------------------------------------------------------ Who it is */

function Identity({ worker, patch }: { worker: Worker; patch: Patch }): JSX.Element {
  const workers = useWorkers((s) => s.workers)
  const [open, setOpen] = useState<'look' | 'personality' | 'instructions' | null>(null)
  const toggle = (which: typeof open): void => setOpen((current) => (current === which ? null : which))
  const persona = WORKER_PERSONALITIES.find((p) => p.text === worker.personality)
  const taken = useMemo(() => new Set(workers.filter((w) => w.id !== worker.id).map((w) => w.name.trim().toLowerCase())), [workers, worker.id])
  return (
    <Section title="This worker">
      <InlineText
        label="Name"
        value={worker.name}
        maxLength={40}
        check={(v) => (!v.trim() ? 'A worker needs a name.' : taken.has(v.trim().toLowerCase()) ? `You already have a worker called ${v.trim()}.` : null)}
        onSave={(v) => patch({ name: v.trim() })}
      />
      <Row label="Look" open={open === 'look'} onClick={() => toggle('look')} value={
        <>
          <WorkerFace color={worker.color} shape={worker.shape} size={16} />
          {shapeSpec(worker.shape).label}
        </>
      } />
      {open === 'look' && (
        <Expand>
          <div className="ws-look">
            <Choices
              label="ws-look-shape"
              className="wc-shapes ws-shapes"
              items={WORKER_SHAPES.map((s) => s.id)}
              value={worker.shape}
              onPick={(shape) => void patch({ shape })}
              onTry={() => {}}
              name={(id) => shapeSpec(id).label}
              render={(id) => <WorkerFace color={worker.color} shape={id} size={28} />}
            />
            <div className="wc-colors-wrap ws-colors">
              <Choices
                label="ws-look-color"
                className="wc-colors"
                items={WORKER_COLORS}
                value={WORKER_COLORS.find((c) => c.toLowerCase() === worker.color.toLowerCase()) ?? ''}
                onPick={(color) => void patch({ color })}
                onTry={() => {}}
                name={(c) => c}
                render={(c) => <span className="wc-swatch" style={{ background: c }} />}
              />
              <CustomColor value={worker.color} onPick={(color) => void patch({ color })} />
            </div>
          </div>
        </Expand>
      )}
      <Row label="Personality" open={open === 'personality'} onClick={() => toggle('personality')} value={persona?.label ?? (worker.personality.trim() ? 'Your own' : 'None')} />
      {open === 'personality' && (
        <Expand>
          <div className="persona-chips ws-chips">
            {WORKER_PERSONALITIES.map((p) => (
              <button key={p.label} type="button" className="persona-chip" data-on={worker.personality === p.text || undefined} onClick={() => void patch({ personality: p.text })}>
                {p.label}
              </button>
            ))}
          </div>
          <TextArea value={worker.personality} placeholder="How it talks and behaves" rows={2} label="Personality" onSave={(v) => patch({ personality: v.trim() })} />
        </Expand>
      )}
      <Row label="Instructions" open={open === 'instructions'} onClick={() => toggle('instructions')} value={worker.purpose.trim() ? clip(worker.purpose, 22) : 'None'} />
      {open === 'instructions' && (
        <Expand>
          <TextArea
            value={worker.purpose}
            placeholder={`What ${worker.name} is for, e.g. “Watch my training runs, report the loss every hour and restart one that crashes.”`}
            rows={4}
            label="Instructions"
            onSave={(v) => patch({ purpose: v.trim() })}
          />
        </Expand>
      )}
    </Section>
  )
}

/* ------------------------------------------------------------------ How it thinks */

function Thinking({ worker, patch }: { worker: Worker; patch: Patch }): JSX.Element {
  const models = useApp((s) => s.availableModels())
  const chatModel = useApp((s) => s.currentModel()?.label)
  const engines = useEngines()
  const engine: EngineId = worker.engine ?? 'native'
  const native = engine === 'native'
  const others = engines.statuses.filter((e) => e.id !== 'native')
  const note = native ? null : engineNote(engines.statuses.find((e) => e.id === engine), ENGINE_LABEL[engine])
  const [signingIn, setSigningIn] = useState(false)
  const efforts = useMemo((): EffortLevel[] => {
    if (!worker.model) return []
    const { providerId, modelId } = worker.model
    if (!native) return orderEfforts(engines.models[engine]?.models.find((m) => m.id === modelId)?.efforts ?? [])
    return orderEfforts(models.find((m) => m.providerId === providerId && m.id === modelId)?.efforts ?? [])
  }, [worker.model, native, engine, engines.models, models])

  return (
    <Section title="How it thinks">
      {(others.length > 0 || !native) && (
        <div className="wd-row wd-row--split">
          <span className="wd-row__title">Engine</span>
          <Select
            label={`${worker.name}’s engine`}
            value={engine}
            onChange={(next: EngineId) => void patch({ engine: next, model: null, effort: null })}
            options={[
              { value: 'native', label: 'Eaon' },
              ...others.map((e) => ({ value: e.id, label: e.installed ? ENGINE_LABEL[e.id] : `${ENGINE_LABEL[e.id]} (not installed)` }))
            ]}
          />
        </div>
      )}
      {note && (
        <div className="ws-note" data-warning={!note.ok || undefined}>
          <span>{note.text}</span>
          {note.signIn && (
            <button
              type="button"
              className="wd-btn"
              disabled={signingIn}
              onClick={() => {
                setSigningIn(true)
                window.api.engines
                  .login(engine)
                  .catch(() => {})
                  .finally(() => setSigningIn(false))
              }}
            >
              {signingIn ? 'Waiting for the browser…' : `Sign in to ${ENGINE_LABEL[engine]}`}
            </button>
          )}
        </div>
      )}
      <div className="wd-row wd-row--split">
        <span className="wd-row__title">Model</span>
        <ModelSelect
          variant="chip"
          engine={engine}
          label={`${worker.name}’s model`}
          value={worker.model}
          defaultLabel={native ? 'Auto' : `${ENGINE_LABEL[engine]}’s default`}
          defaultNote={native ? chatModel : undefined}
          onChange={(ref) => void patch({ model: ref && ref.modelId ? { providerId: ref.providerId ?? engine, modelId: ref.modelId } : null, effort: null })}
        />
      </div>
      {efforts.length > 0 && (
        <div className="wd-row wd-row--split">
          <span className="wd-row__title">Thinking</span>
          <Select
            label={`How hard ${worker.name} thinks`}
            value={worker.effort ?? ''}
            onChange={(next: EffortLevel | '') => void patch({ effort: next || null })}
            options={[{ value: '', label: 'Auto' }, ...efforts.map((level) => ({ value: level, label: EFFORT_LABEL[level] }))]}
          />
        </div>
      )}
    </Section>
  )
}

/* ------------------------------------------------------------------ Where it works */

function Workplace({ worker, patch }: { worker: Worker; patch: Patch }): JSX.Element {
  const setSettingsPage = useApp((s) => s.setSettingsPage)
  const setAppsFor = useWorkers((s) => s.setAppsFor)
  const host = useHostState()
  const [plugins, setPlugins] = useState(false)
  const access = WORKER_ACCESS.find((a) => a.id === worker.access)
  const onHost = Boolean(host?.enabled && host.host)
  const where = onHost ? (host?.hello?.name ?? host?.host?.name ?? 'Your worker computer') : 'This computer'
  const hostState = onHost && host?.connection !== 'connected' ? ` · ${host?.connection ?? 'offline'}` : ''
  const pluginCount = worker.plugins === null ? 'Every plugin' : worker.plugins.length === 0 ? 'None' : `${worker.plugins.length} plugin${worker.plugins.length === 1 ? '' : 's'}`

  return (
    <Section title="Where it works">
      <Row
        label="Runs on"
        value={`${where}${hostState}`}
        title="Every worker runs on the same computer: this one, or a worker computer that keeps them going while this one is off"
        onClick={() => setSettingsPage('worker-computer')}
      />
      <Row
        label="Working folder"
        value={
          <>
            <FolderOpen size={13} strokeWidth={1.9} />
            {shortPath(worker.folder)}
          </>
        }
        title={`${worker.folder}: show it in the file browser`}
        onClick={() => void window.api.app.showItem(worker.folder)}
      />
      <div className="wd-row wd-row--split">
        <span className="wd-row__title">Freedom</span>
        <Select
          label={`What ${worker.name} may do`}
          value={worker.access}
          onChange={(next: WorkerAccess) => void patch({ access: next })}
          options={WORKER_ACCESS.map((a) => ({ value: a.id, label: a.label }))}
        />
      </div>
      {access && <p className="ws-hint">{access.description}</p>}
      <YourComputer worker={worker} patch={patch} away={onHost ? where : null} />
      <Row label="Plugins" open={plugins} onClick={() => setPlugins(!plugins)} value={pluginCount} />
      {plugins && (
        <Expand>
          <PluginPicker value={worker.plugins} onChange={(next) => void patch({ plugins: next })} onConnect={() => openConnect(worker.id)} />
        </Expand>
      )}
      {workerAppsEnabled() && (
        <Row
          label="Apps"
          value={
            <>
              <LayoutGrid size={13} strokeWidth={1.9} />
              {worker.apps.length === 0 ? 'None' : `${worker.apps.length} app${worker.apps.length === 1 ? '' : 's'}`}
            </>
          }
          onClick={() => setAppsFor(worker.id)}
        />
      )}
    </Section>
  )
}

const permitted = (p: PermissionState | undefined): boolean => p === undefined || p === 'granted' || p === 'not-needed'

/**
 * The user's own browsers and whole computer, beyond the browser the worker
 * has of its own: off until switched on here, for this worker alone
 * (shared/workers.ts WorkerControl). The app's own switch in Settings has to
 * be on too, so switching a worker on turns it on; what else it needs (Browser
 * Use set up, macOS's permissions) is a link to its Settings page.
 */
function YourComputer({ worker, patch, away }: { worker: Worker; patch: Patch; away: string | null }): JSX.Element {
  const { settings, patchSettings, setSettingsPage } = useApp(
    useShallow((s) => ({ settings: s.settings, patchSettings: s.patchSettings, setSettingsPage: s.setSettingsPage }))
  )
  const [browser, setBrowser] = useState<BrowserControlStatus | null>(null)
  const [computer, setComputer] = useState<ComputerUseStatus | null>(null)
  const browserOn = settings?.browserUse.enabled ?? false
  const computerOn = settings?.computerUse.enabled ?? false
  useEffect(() => {
    let live = true
    void window.api.browserControl
      .status()
      .then((s) => live && setBrowser(s))
      .catch(() => {})
    void window.api.computerUse
      .status()
      .then((s) => live && setComputer(s))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [browserOn, computerOn])

  const control = worker.control ?? { browsers: false, computer: false }
  const set = (what: keyof WorkerControl, on: boolean): void => {
    void patch({ control: { ...control, [what]: on } })
    if (!on || !settings) return
    if (what === 'browsers' && !settings.browserUse.enabled) void patchSettings({ browserUse: { ...settings.browserUse, enabled: true } })
    if (what === 'computer' && !settings.computerUse.enabled) void patchSettings({ computerUse: { enabled: true } })
  }
  const browserReady = browser === null || browser.installed
  const computerReady = computer === null || (permitted(computer.screen) && permitted(computer.accessibility))
  const asksEachStep = worker.access !== 'autonomous' && (settings?.computerUse.confirmEachAction ?? true)

  return (
    <>
      <div className="wd-row wd-row--split">
        <span className="wd-row__title" title="Chrome and your other browsers, signed in as you. Its own browser is there either way.">
          Your browsers
        </span>
        <Switch label={`${worker.name} may use your browsers`} checked={control.browsers} disabled={Boolean(away)} onChange={(on) => set('browsers', on)} />
      </div>
      {control.browsers && !away && !browserReady && (
        <p className="ws-hint ws-hint--act">
          Browser control isn’t set up yet.
          <button type="button" className="wd-btn" onClick={() => setSettingsPage('browser-control')}>
            Set up
          </button>
        </p>
      )}
      <div className="wd-row wd-row--split">
        <span className="wd-row__title" title="Its screen, mouse and keyboard, and the apps on it, as you use them">
          Your whole computer
        </span>
        <Switch label={`${worker.name} may use your whole computer`} checked={control.computer} disabled={Boolean(away)} onChange={(on) => set('computer', on)} />
      </div>
      {control.computer && !away && !computerReady && (
        <p className="ws-hint ws-hint--act">
          Eaon needs Screen Recording and Accessibility first.
          <button type="button" className="wd-btn" onClick={() => setSettingsPage('computer-use')}>
            Set up
          </button>
        </p>
      )}
      {control.computer && !away && computerReady && asksEachStep && (
        <p className="ws-hint">Each click asks first, and nobody’s there to answer it: set Freedom to Autonomous for {worker.name} to use the computer on its own.</p>
      )}
      {away && (control.browsers || control.computer) && (
        <p className="ws-hint">Your workers run on {away}, so they can’t reach this computer’s browsers or screen until they’re back here.</p>
      )}
    </>
  )
}

/** Where every worker runs right now, and whether that computer is reachable. */
function useHostState(): WorkerHostState | null {
  const [state, setState] = useState<WorkerHostState | null>(null)
  useEffect(() => {
    let live = true
    void window.api.workerHost
      .state()
      .then((s) => live && setState(s))
      .catch(() => {})
    const off = window.api.workerHost.onState((s) => live && setState(s))
    return () => {
      live = false
      off()
    }
  }, [])
  return state
}

/* ------------------------------------------------------------------ Limits and trading */

function Limits({ worker, patch }: { worker: Worker; patch: Patch }): JSX.Element {
  const [draft, setDraft] = useState<LimitsDraft>(() => limitsOf(worker))
  const [busy, setBusy] = useState(false)
  const saved = limitsOf(worker)
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved)
  return (
    <Section title="Limits and safety">
      <div className="ws-form">
        <WorkerLimitsFields worker={worker} value={draft} onChange={setDraft} bare />
        {dirty && (
          <div className="ws-form__foot">
            <button type="button" className="wd-btn" onClick={() => setDraft(saved)}>
              Undo
            </button>
            <button
              type="button"
              className="wd-btn wd-btn--go"
              disabled={busy}
              onClick={() => {
                setBusy(true)
                void patch({ ...draft }).finally(() => setBusy(false))
              }}
            >
              {busy ? 'Saving…' : 'Save limits'}
            </button>
          </div>
        )}
      </div>
    </Section>
  )
}

function Trading({ worker, patch }: { worker: Worker; patch: Patch }): JSX.Element | null {
  const { on } = useTradingOn()
  const [draft, setDraft] = useState<WorkerTrading | null>(worker.trading)
  const [busy, setBusy] = useState(false)
  if (!on) return null
  const dirty = JSON.stringify(draft) !== JSON.stringify(worker.trading)
  return (
    <Section title="Trading">
      <div className="ws-form">
        <WorkerTradingFields value={draft} onChange={setDraft} access={worker.access} />
        {dirty && (
          <div className="ws-form__foot">
            <button type="button" className="wd-btn" onClick={() => setDraft(worker.trading)}>
              Undo
            </button>
            <button
              type="button"
              className="wd-btn wd-btn--go"
              disabled={busy}
              onClick={() => {
                setBusy(true)
                void patch({ trading: draft }).finally(() => setBusy(false))
              }}
            >
              {busy ? 'Saving…' : 'Save trading'}
            </button>
          </div>
        )}
      </div>
    </Section>
  )
}

/* ------------------------------------------------------------------ Actions */

function Actions({ worker }: { worker: Worker }): JSX.Element {
  const { remove } = useWorkers(useShallow((s) => ({ remove: s.remove })))
  const [confirm, setConfirm] = useState(false)
  return (
    <Section title="Actions">
      <Row label="Duplicate worker" icon={<Copy size={14} strokeWidth={1.9} />} onClick={() => void duplicateWorker(worker)} />
      <Row label="Export setup…" icon={<FileDown size={14} strokeWidth={1.9} />} onClick={() => void exportWorker(worker)} />
      <Row label="Delete worker…" icon={<Trash2 size={14} strokeWidth={1.9} />} danger onClick={() => setConfirm(true)} />
      <ConfirmDialog
        open={confirm}
        title={`Delete ${worker.name}?`}
        confirmLabel="Delete worker"
        onClose={() => setConfirm(false)}
        onConfirm={() => {
          setConfirm(false)
          void remove(worker.id)
        }}
      >
        {worker.name} stops, and its conversations, routines and memory go. Its folder stays on disk.
      </ConfirmDialog>
    </Section>
  )
}

/* ------------------------------------------------------------------ Pieces */

function Section({ title, children }: { title: string; children: ReactNode }): JSX.Element {
  return (
    <section className="wd-section">
      <h3 className="wd-section__title">{title}</h3>
      <div className="wd-card">{children}</div>
    </section>
  )
}

/** A row that does something: a label, what it is now, and a chevron (down when it opens in place). */
function Row({
  label,
  value,
  icon,
  open,
  danger,
  title,
  onClick
}: {
  label: string
  value?: ReactNode
  icon?: ReactNode
  open?: boolean
  danger?: boolean
  title?: string
  onClick: () => void
}): JSX.Element {
  return (
    <button type="button" className="wd-row wd-row--split ws-row" data-danger={danger || undefined} aria-expanded={open} title={title} onClick={onClick}>
      <span className="wd-row__title ws-row__label">
        {icon}
        {label}
      </span>
      <span className="wd-row__value ws-row__value">
        {value}
        {open === undefined ? <ChevronRight size={14} strokeWidth={2} /> : <ChevronDown size={14} strokeWidth={2} className="ws-row__chev" data-open={open || undefined} />}
      </span>
    </button>
  )
}

function Expand({ children }: { children: ReactNode }): JSX.Element {
  return <div className="ws-expand">{children}</div>
}

/** A value edited where it is shown: click it, type, Enter or click away saves, Escape puts it back. */
function InlineText({
  label,
  value,
  maxLength,
  check,
  onSave
}: {
  label: string
  value: string
  maxLength?: number
  check: (value: string) => string | null
  onSave: (value: string) => Promise<boolean>
}): JSX.Element {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  const problem = editing ? check(draft) : null
  const done = useRef(false)
  const commit = async (): Promise<void> => {
    if (done.current) return
    done.current = true
    if (draft.trim() === value.trim() || problem) {
      setDraft(value)
      setEditing(false)
      return
    }
    if (await onSave(draft)) setEditing(false)
    else done.current = false
  }
  if (!editing) {
    return (
      <button
        type="button"
        className="wd-row wd-row--split ws-row"
        title={`Rename ${value}`}
        onClick={() => {
          setDraft(value)
          done.current = false
          setEditing(true)
        }}
      >
        <span className="wd-row__title">{label}</span>
        <span className="wd-row__value ws-row__value">{value}</span>
      </button>
    )
  }
  return (
    <div className="wd-row wd-row--split ws-row" data-editing>
      <span className="wd-row__title">{label}</span>
      <input
        autoFocus
        className="ws-inline"
        aria-label={label}
        aria-invalid={problem ? true : undefined}
        title={problem ?? undefined}
        value={draft}
        maxLength={maxLength}
        spellCheck={false}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={() => void commit()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          else if (e.key === 'Escape') {
            e.stopPropagation()
            done.current = true
            setDraft(value)
            setEditing(false)
          }
        }}
      />
    </div>
  )
}

/** A longer text, saved when the field is left. */
function TextArea({
  value,
  placeholder,
  rows,
  label,
  onSave
}: {
  value: string
  placeholder: string
  rows: number
  label: string
  onSave: (value: string) => Promise<boolean>
}): JSX.Element {
  const [draft, setDraft] = useState(value)
  // A pick from the chips above changes it from outside.
  useEffect(() => setDraft(value), [value])
  return (
    <textarea
      className="ws-text"
      aria-label={label}
      rows={rows}
      value={draft}
      placeholder={placeholder}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft.trim() !== value.trim()) void onSave(draft)
      }}
    />
  )
}

function clip(text: string, max: number): string {
  const line = text.trim().split('\n')[0]
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line
}

/** ~/Eaon/Workers/Nova, or its last two parts when it is long. */
function shortPath(path: string): string {
  const home = path.replace(/^\/Users\/[^/]+|^\/home\/[^/]+|^[A-Z]:\\Users\\[^\\]+/, '~')
  const parts = home.split(/[/\\]/)
  return parts.length > 4 ? `…/${parts.slice(-2).join('/')}` : home
}
