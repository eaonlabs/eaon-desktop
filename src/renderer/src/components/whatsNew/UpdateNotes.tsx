import { useEffect, useRef, useState, type CSSProperties, type JSX } from 'react'
import { create } from 'zustand'
import {
  BarChart3,
  Bot,
  Check,
  Cloud,
  Cpu,
  Download,
  FileText,
  Gauge,
  GitBranch,
  Globe,
  Keyboard,
  MessageSquare,
  Minus,
  Monitor,
  Palette,
  ShieldCheck,
  Sparkles,
  SquareTerminal,
  Wand2,
  type IconComponent
} from '../icons'
import { notesSince, parseChangelog, previewGroups, type NoteGroup, type NoteGroupKind, type NoteItem, type NoteTopic, type ReleaseNotes, type UpdateNotes as Notes } from '@shared/releaseNotes'
import { versionLabel } from '@shared/version'
import { RELEASES_URL } from '@shared/links'
import { useApp } from '../../state/store'
import { Modal } from '../ui'
import { useOnboarding } from '../onboarding/onboardingStore'
import { MARK, MARK_CELLS, PRINT_STEPS, PRINT_STEP_MS, cellHash, markCells, stripCells } from './hero'
import '../../styles/whatsNew.css'

/**
 * "Here's what's new": once after Eaon updates, what changed in the version
 * it updated to (and in any it skipped), from CHANGELOG.md
 * (shared/releaseNotes.ts). A few items first, by New, Better and Fixed;
 * See all opens the rest, each item opens to say more, and All releases goes
 * to GitHub. Help → Release Notes, Settings → General and the command
 * palette bring it back for the version running.
 *
 * It waits for the setup, a tour and the tab prompts, and isn't shown to a
 * fresh install or when the what's-new tour is due (main/features/onboarding.ts),
 * which is what's new then.
 */

interface NotesState {
  notes: Notes | null
  /** Opened from a menu, not after an update. */
  asked: boolean
  show: (notes: Notes, asked: boolean) => void
  close: () => void
}

export const useUpdateNotes = create<NotesState>((set) => ({
  notes: null,
  asked: false,
  show: (notes, asked) => {
    set({ notes, asked })
    useOnboarding.getState().setNotesOpen(true)
  },
  close: () => {
    set({ notes: null })
    useOnboarding.getState().setNotesOpen(false)
  }
}))

let changelog: Promise<ReleaseNotes[]> | null = null

/** The releases CHANGELOG.md describes. Loaded the first time they're needed: the file is large and most launches never need it. */
function releases(): Promise<ReleaseNotes[]> {
  changelog ??= import('../../../../../CHANGELOG.md?raw').then((file) => parseChangelog(file.default))
  return changelog
}

/** What changed in `version` and since `since` (app versions; the changelog names them as GitHub does). */
export async function notesFor(version: string, since: string | null): Promise<Notes | null> {
  return notesSince(await releases(), versionLabel(version), since ? versionLabel(since) : null)
}

/** What's new in the version running, from a menu; its GitHub page when the changelog has nothing on it (a build that isn't a release). */
export async function openUpdateNotes(): Promise<void> {
  const notes = await notesFor(await window.api.app.version(), null).catch(() => null)
  if (notes) useUpdateNotes.getState().show(notes, true)
  else void window.api.app.openReleaseNotes()
}

const TOPIC_ICON: Record<NoteTopic, IconComponent> = {
  chat: MessageSquare,
  model: Cpu,
  terminal: SquareTerminal,
  worker: Bot,
  browser: Globe,
  git: GitBranch,
  usage: BarChart3,
  speed: Gauge,
  look: Palette,
  keyboard: Keyboard,
  security: ShieldCheck,
  cloud: Cloud,
  platform: Monitor,
  update: Download,
  files: FileText,
  general: Sparkles
}

/** An item about nothing in particular takes its group's mark. */
const GROUP_ICON: Record<NoteGroupKind, IconComponent> = {
  new: Sparkles,
  better: Wand2,
  fixed: Check,
  security: ShieldCheck,
  removed: Minus,
  other: Sparkles
}

function iconFor(item: NoteItem, kind: NoteGroupKind): IconComponent {
  if (kind === 'fixed' && item.topic === 'general') return Check
  return item.topic === 'general' ? GROUP_ICON[kind] : TOPIC_ICON[item.topic]
}

/** Shows the popup once after an update, when nothing else is on screen to get through first. */
export function UpdateNotes(): JSX.Element | null {
  const notes = useUpdateNotes((s) => s.notes)
  const asked = useUpdateNotes((s) => s.asked)
  const close = useUpdateNotes((s) => s.close)
  const ready = useApp((s) => Boolean(s.settings) && s.settings?.onboarding.setup !== 'pending')
  const touring = useOnboarding((s) => s.tourOpen)
  const tabsOpen = useOnboarding((s) => s.tabsOpen)
  const placeOpen = useOnboarding((s) => s.placeOpen)
  const checked = useRef(false)

  useEffect(() => {
    if (!ready || touring || tabsOpen || placeOpen || checked.current) return
    checked.current = true
    let live = true
    void (async () => {
      const version = await window.api.app.version()
      const seen = useApp.getState().settings?.onboarding.notesSeen
      if (seen === version) return
      const found = await notesFor(version, seen ?? null).catch(() => null)
      // Seen either way: a build the changelog says nothing about doesn't look again.
      void useApp.getState().patchSettings({ onboarding: { notesSeen: version } })
      if (found && live && !useUpdateNotes.getState().notes) useUpdateNotes.getState().show(found, false)
    })()
    return () => {
      live = false
    }
  }, [ready, touring, tabsOpen, placeOpen])

  if (!notes) return null
  return <NotesDialog notes={notes} asked={asked} onClose={close} />
}

function NotesDialog({ notes, asked, onClose }: { notes: Notes; asked: boolean; onClose: () => void }): JSX.Element {
  const [all, setAll] = useState(false)
  const preview = previewGroups(notes.groups)
  const previewCount = preview.reduce((n, g) => n + g.items.length, 0)
  const shown = all ? notes.groups : preview
  const beta = /-(beta|rc|alpha)/i.test(notes.name)
  // Releases skipped on the way, whose changes are here too.
  const skipped = notes.releases.slice(1)

  return (
    <Modal
      open
      onClose={onClose}
      title="Here’s what’s new"
      width={560}
      className="notes"
      header={
        <>
          <NotesHero groups={notes.groups} count={notes.count} badge={beta ? 'Beta update' : 'Update'} />
          <p className="notes__kicker">
            {asked ? `Eaon ${notes.name}` : `Updated to ${notes.name}`}
            {skipped.length > 0 && (
              <span className="notes__since"> · with {skipped.length === 1 ? skipped[0] : `the ${skipped.length} releases before it`}</span>
            )}
          </p>
        </>
      }
      actions={
        <>
          {/* In the button row, so it's in view however long the first few items run. */}
          {!all && notes.count > previewCount && (
            <button type="button" className="notes__all" onClick={() => setAll(true)}>
              See all {notes.count} changes
            </button>
          )}
          <button type="button" className="btn btn--ghost notes__releases" onClick={() => void window.api.app.openExternal(RELEASES_URL)}>
            All releases
          </button>
          <button type="button" className="btn btn--primary notes__done" autoFocus onClick={onClose}>
            Got it
          </button>
        </>
      }
    >
      <div className="notes__groups">
        {shown.map((group) => (
          <section key={`${group.kind}:${group.label}`} className="notes__group" data-kind={group.kind}>
            <h3 className="notes__group-label">{group.label}</h3>
            <ul className="notes__items">
              {group.items.map((item, index) => (
                <Item key={`${index}:${item.title}`} item={item} kind={group.kind} />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Modal>
  )
}

/** The pictures in docs/whats-new, as the app has them, by file name (CHANGELOG.md names them there). */
const SHOTS: Record<string, string> = Object.fromEntries(
  Object.entries(import.meta.glob('../../../../../docs/whats-new/*.{webp,png,jpg,jpeg}', { eager: true, query: '?url', import: 'default' }) as Record<string, string>).map(
    ([path, url]) => [path.slice(path.lastIndexOf('/') + 1), url]
  )
)

function Item({ item, kind }: { item: NoteItem; kind: NoteGroupKind }): JSX.Element {
  const [open, setOpen] = useState(false)
  const Icon = iconFor(item, kind)
  const shot = item.image ? (SHOTS[item.image.file] ?? null) : null
  const body = (
    <>
      <span className="notes__icon" data-kind={kind} aria-hidden="true">
        <Icon size={16} strokeWidth={1.75} />
      </span>
      <span className="notes__text">
        <span className="notes__title">{item.title}</span>
        {item.detail && <span className="notes__detail">{item.detail}</span>}
      </span>
      {shot && !open && <img className="notes__thumb" src={shot} alt="" aria-hidden="true" draggable={false} />}
    </>
  )
  return (
    <li className="notes__item">
      {item.detail || shot ? (
        // Opens to the whole of what it says, and its picture; two lines of it and a small one show until then.
        <button type="button" className="notes__row" aria-expanded={open} data-open={open || undefined} onClick={() => setOpen(!open)}>
          {body}
        </button>
      ) : (
        <div className="notes__row">{body}</div>
      )}
      {shot && open && <img className="notes__shot" src={shot} alt={item.image?.alt ?? ''} draggable={false} />}
    </li>
  )
}

const CELL_COLOR: Record<NoteGroupKind, string> = {
  new: 'var(--hero-new)',
  better: 'var(--hero-better)',
  fixed: 'var(--hero-fixed)',
  security: 'var(--hero-security)',
  removed: 'var(--hero-other)',
  other: 'var(--hero-other)'
}

/**
 * The banner: the update itself. Eaon's mark in square pixels, printing in
 * once in hard steps (with motion turned down, there at once), then still;
 * how many changes, and a strip of one square per change in its group's
 * colour, with what they are.
 */
function NotesHero({ groups, count, badge }: { groups: NoteGroup[]; count: number; badge: string }): JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const el = canvas.current
    const ctx = el?.getContext('2d')
    if (!el || !ctx) return
    const dpr = Math.max(1, Math.round(window.devicePixelRatio || 1))
    const css = el.clientWidth || 120
    el.width = css * dpr
    el.height = css * dpr
    const path = new Path2D(MARK)
    const cells = markCells((x, y) => ctx.isPointInPath(path, x, y, 'evenodd'))
    // Device pixels a cell, and the gap that makes each one a square of its own.
    const cell = Math.floor((css * dpr) / MARK_CELLS)
    const gap = Math.max(1, Math.round(dpr))
    const offset = Math.floor((css * dpr - cell * MARK_CELLS) / 2)
    const order = cells.map((c, i) => ({ ...c, at: Math.floor(cellHash(i) * PRINT_STEPS) }))
    const draw = (step: number): void => {
      ctx.clearRect(0, 0, el.width, el.height)
      for (const c of order) {
        if (c.at > step) continue
        // Just printed: full white for a step. After: the LED rows, every other one a shade lower.
        ctx.globalAlpha = c.at === step && step < PRINT_STEPS ? 1 : c.row % 2 ? 0.74 : 0.9
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(offset + c.col * cell, offset + c.row * cell, cell - gap, cell - gap)
      }
      ctx.globalAlpha = 1
    }
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.body.dataset.reduceMotion === 'on'
    if (still) return draw(PRINT_STEPS)
    const start = performance.now()
    let raf = 0
    let drawn = -1
    const frame = (now: number): void => {
      const step = Math.min(PRINT_STEPS, Math.floor((now - start) / PRINT_STEP_MS))
      if (step !== drawn) {
        drawn = step
        draw(step)
      }
      if (step < PRINT_STEPS) raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [])

  const tally = groups.map((g) => ({ kind: g.kind, label: g.label, count: g.items.length })).filter((g) => g.count > 0)
  const strip = stripCells(tally)
  return (
    <div className="notes-hero" aria-hidden="true">
      <canvas ref={canvas} className="notes-hero__mark" />
      <div className="notes-hero__facts">
        <span className="notes-hero__badge">{badge}</span>
        <span className="notes-hero__count">
          <span className="notes-hero__number">{count}</span>
          <span className="notes-hero__unit">{count === 1 ? 'change' : 'changes'}</span>
        </span>
        <span className="notes-hero__strip">
          {strip.map((kind, i) => (
            <span key={i} className="notes-hero__cell" data-kind={kind} style={{ '--cell': CELL_COLOR[kind], '--i': i } as CSSProperties} />
          ))}
        </span>
        <span className="notes-hero__legend">
          {tally.map((g) => (
            <span key={g.kind} data-kind={g.kind}>
              <i style={{ '--cell': CELL_COLOR[g.kind] } as CSSProperties} />
              {g.count} {g.label.toLowerCase()}
            </span>
          ))}
        </span>
      </div>
    </div>
  )
}
