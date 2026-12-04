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
  type LucideIcon
} from 'lucide-react'
import { notesSince, parseChangelog, previewGroups, type NoteGroup, type NoteGroupKind, type NoteItem, type NoteTopic, type ReleaseNotes, type UpdateNotes as Notes } from '@shared/releaseNotes'
import { versionLabel } from '@shared/version'
import { RELEASES_URL } from '@shared/links'
import { useApp } from '../../state/store'
import { Modal } from '../ui'
import { useOnboarding } from '../onboarding/onboardingStore'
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

const TOPIC_ICON: Record<NoteTopic, LucideIcon> = {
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
const GROUP_ICON: Record<NoteGroupKind, LucideIcon> = {
  new: Sparkles,
  better: Wand2,
  fixed: Check,
  security: ShieldCheck,
  removed: Minus,
  other: Sparkles
}

function iconFor(item: NoteItem, kind: NoteGroupKind): LucideIcon {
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
          <NotesHero groups={notes.groups} badge={beta ? 'Beta update' : 'Update'} />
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

function Item({ item, kind }: { item: NoteItem; kind: NoteGroupKind }): JSX.Element {
  const [open, setOpen] = useState(false)
  const Icon = iconFor(item, kind)
  const body = (
    <>
      <span className="notes__icon" aria-hidden="true">
        <Icon size={15} strokeWidth={1.9} />
      </span>
      <span className="notes__text">
        <span className="notes__title">{item.title}</span>
        {item.detail && <span className="notes__detail">{item.detail}</span>}
      </span>
    </>
  )
  return (
    <li className="notes__item">
      {item.detail ? (
        // Opens to the whole of what it says; two lines of it show until then.
        <button type="button" className="notes__row" aria-expanded={open} data-open={open || undefined} onClick={() => setOpen(!open)}>
          {body}
        </button>
      ) : (
        <div className="notes__row">{body}</div>
      )}
    </li>
  )
}

/** Where the floating marks sit over the banner, and how each drifts. */
const FLOATS: { left: string; top: string; size: number; delay: string; tilt: number }[] = [
  { left: '9%', top: '46%', size: 34, delay: '0s', tilt: -8 },
  { left: '23%', top: '18%', size: 28, delay: '-2.4s', tilt: 6 },
  { left: '73%', top: '20%', size: 30, delay: '-1.2s', tilt: -5 },
  { left: '86%', top: '52%', size: 34, delay: '-3.6s', tilt: 7 }
]

/**
 * Eaon's mark in a glow, on the accent's colours, with the release's own
 * subjects floating round it: the icons of what changed most.
 */
function NotesHero({ groups, badge }: { groups: NoteGroup[]; badge: string }): JSX.Element {
  const topics = leadingTopics(groups, FLOATS.length)
  return (
    <div className="notes-hero" aria-hidden="true">
      <span className="notes-hero__aurora notes-hero__aurora--a" />
      <span className="notes-hero__aurora notes-hero__aurora--b" />
      <span className="notes-hero__aurora notes-hero__aurora--c" />
      <span className="notes-hero__grid" />
      <span className="notes-hero__ring" />
      <span className="notes-hero__ring notes-hero__ring--outer" />
      {topics.map((topic, i) => {
        const Icon = TOPIC_ICON[topic]
        const at = FLOATS[i]
        const style = { left: at.left, top: at.top, width: at.size, height: at.size, animationDelay: at.delay, '--tilt': `${at.tilt}deg` } as CSSProperties
        return (
          <span key={topic} className="notes-hero__float" style={style}>
            <Icon size={Math.round(at.size * 0.46)} strokeWidth={1.8} />
          </span>
        )
      })}
      <span className="notes-hero__mark">
        <span className="notes-hero__glow" />
        <svg viewBox="0 0 200 200">
          <path
            fill="currentColor"
            fillRule="evenodd"
            d="M186.6 50A100 100 0 1 0 186.6 150H103A15 15 0 0 1 103 120H197.98A100 100 0 0 0 197.98 80H103A15 15 0 0 1 103 50Z"
          />
        </svg>
      </span>
      <span className="notes-hero__badge">{badge}</span>
    </div>
  )
}

/** The subjects the release says most about, most first; a quiet release fills in with Eaon's own. */
function leadingTopics(groups: NoteGroup[], count: number): NoteTopic[] {
  const tally = new Map<NoteTopic, number>()
  for (const g of groups) for (const item of g.items) if (item.topic !== 'general') tally.set(item.topic, (tally.get(item.topic) ?? 0) + 1)
  const ranked = [...tally.entries()].sort((a, b) => b[1] - a[1]).map(([topic]) => topic)
  for (const fill of ['chat', 'model', 'terminal', 'worker'] as NoteTopic[]) if (!ranked.includes(fill)) ranked.push(fill)
  return ranked.slice(0, count)
}
