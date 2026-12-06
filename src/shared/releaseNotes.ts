/**
 * What changed in a release, for the popup that comes up once after Eaon
 * updates (components/whatsNew/UpdateNotes.tsx). Read from CHANGELOG.md, the
 * same notes the GitHub release carries, so there is one place to write them.
 *
 * A release is a `## [name] — date` section; its `### Added`, `### Changed`
 * and `### Fixed` lists become New, Better and Fixed. Each item is
 * `- **Title.** What it does.`: the title is the line people read, the rest
 * opens under it. Pure, so tests drive it directly.
 */

export type NoteGroupKind = 'new' | 'better' | 'fixed' | 'security' | 'removed' | 'other'

/** What an item is about, for its icon. */
export type NoteTopic =
  | 'chat'
  | 'model'
  | 'terminal'
  | 'worker'
  | 'browser'
  | 'git'
  | 'usage'
  | 'speed'
  | 'look'
  | 'keyboard'
  | 'security'
  | 'cloud'
  | 'platform'
  | 'update'
  | 'files'
  | 'general'

export interface NoteItem {
  /** The bold lead, without its closing full stop. */
  title: string
  /** The rest of the item, in plain text. */
  detail: string
  topic: NoteTopic
  /** A picture of it (`![what it shows](docs/whats-new/<name>.webp)` in the item), shown when the item is opened. */
  image?: NoteImage
}

/** A picture in the changelog, from docs/whats-new (the app bundles that folder; GitHub shows it in CHANGELOG.md). */
export interface NoteImage {
  /** The file name in docs/whats-new. */
  file: string
  alt: string
}

export interface NoteGroup {
  kind: NoteGroupKind
  label: string
  items: NoteItem[]
}

export interface ReleaseNotes {
  /** The release's name as its heading gives it: its GitHub name (shared/version.ts). */
  name: string
  date: string | null
  groups: NoteGroup[]
}

const GROUPS: Record<string, { kind: NoteGroupKind; label: string }> = {
  added: { kind: 'new', label: 'New' },
  new: { kind: 'new', label: 'New' },
  changed: { kind: 'better', label: 'Better' },
  improved: { kind: 'better', label: 'Better' },
  fixed: { kind: 'fixed', label: 'Fixed' },
  security: { kind: 'security', label: 'Security' },
  removed: { kind: 'removed', label: 'Removed' }
}
const ORDER: NoteGroupKind[] = ['new', 'better', 'fixed', 'security', 'removed', 'other']

/** Markdown inline marks as plain text: links keep their words, code its text. */
export function plainText(markdown: string): string {
  return markdown
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

/** An item's picture: its first image, when it is one of docs/whats-new's. Anything else stays out (it isn't in the app). */
export function noteImage(markdown: string): NoteImage | undefined {
  const found = /!\[([^\]]*)\]\((?:\.\/)?docs\/whats-new\/([a-z0-9][a-z0-9-]*\.(?:webp|png|jpe?g))\)/.exec(markdown)
  return found ? { file: found[2], alt: plainText(found[1]) } : undefined
}

/** Longest a title runs before it's cut back to its lead: a line or two in the popup. */
const TITLE_MAX = 120

/** One list item's markdown as a note: its bold lead is the title; without one, its first sentence is. */
export function noteItem(markdown: string): NoteItem {
  const text = markdown.trim()
  const bold = /^\*\*(.+?)\*\*\s*(.*)$/s.exec(text)
  let title: string
  let detail: string
  if (bold) {
    title = plainText(bold[1])
    detail = plainText(bold[2])
    // "**Tool activity** on Settings → Usage: …": the lead runs on into the sentence, so the title takes it up to its end,
    // unless that makes a paragraph of it; then the lead stands alone.
    if (!/[.!?:]$/.test(title) && detail && !/^[A-Z(]/.test(detail)) {
      const end = /^(.*?[.!?:])(\s+|$)/.exec(detail)
      const rest = end ? end[1] : detail
      if (title.length + rest.length < TITLE_MAX) {
        title = `${title} ${rest}`
        detail = end ? detail.slice(end[0].length).trim() : ''
      } else title = title.replace(/[,;]$/, '')
    }
  } else {
    const whole = plainText(text)
    const end = /^(.*?[.!?])(\s+|$)/.exec(whole)
    title = end ? end[1] : whole
    detail = end ? whole.slice(end[0].length).trim() : ''
    // A long first sentence: its first clause is the title, and the sentence's rest leads the detail.
    if (title.length > TITLE_MAX) {
      const clause = /^(.{20,}?)(?:[,;:]| —| –)\s/.exec(title.slice(0, TITLE_MAX))
      if (clause) {
        detail = `${whole.slice(clause[0].length).trim()}`
        title = clause[1]
      }
    }
  }
  title = title.replace(/[.:]\s*$/, '')
  const image = noteImage(text)
  return { title, detail, topic: noteTopic(`${title} ${detail}`, title), ...(image ? { image } : {}) }
}

/** Each topic and the words that say an item is about it, most telling first. */
const TOPICS: [NoteTopic, RegExp][] = [
  ['security', /\b(security|secure|secret|password|keychain|sign[- ]?in|signed in|api key|token|permission|approv\w*|sandbox)\b/i],
  ['terminal', /\b(terminal|ADE|pane|shell|command line|CLI)\b/i],
  ['worker', /\b(workers?|automations?|triggers?|inbox|schedul\w*|playbook)\b/i],
  ['git', /\b(git|commit|branch|pull request|PR|diff|merge|repository)\b/i],
  ['browser', /\b(browser|web ?page|website|URL)\b/i],
  ['usage', /\b(usage|tokens?|cost|spend|limits?|credits?)\b/i],
  ['speed', /\b(memory|GPU|faster|fast|speed|slow|performance|lag|freez\w*)\b/i],
  ['keyboard', /\b(keyboard|shortcuts?|hotkey)\b/i],
  ['cloud', /\b(cloud|environments?|VM|remote|SSH)\b/i],
  ['platform', /\b(Linux|Windows|macOS|Mac|Arch|Fedora|Wayland|Ubuntu|AppImage|package)\b/i],
  ['update', /\b(update[sd]?|updating|install\w*|release|beta|version)\b/i],
  ['model', /\b(models?|Claude|Codex|Gemini|GPT|Copilot|pi|engines?|providers?|Ollama|LM Studio|thinking|effort)\b/i],
  ['look', /\b(sidebar|tabs?|top bar|window|theme|see-through|look|colou?rs?|design|icons?|card|popup|pill)\b/i],
  ['files', /\b(files?|folders?|attach\w*|upload\w*|images?|PDF)\b/i],
  ['chat', /\b(chats?|repl(y|ies)|messages?|conversations?|composer|message box)\b/i]
]

/** What an item is about, from its words: the title decides when it can, the rest when it can't. */
export function noteTopic(text: string, title = text): NoteTopic {
  for (const [topic, words] of TOPICS) if (words.test(title)) return topic
  for (const [topic, words] of TOPICS) if (words.test(text)) return topic
  return 'general'
}

const HEADING = /^##\s+\[([^\]]+)\](?:\s*[—–-]\s*(\S+))?/

/** Every release CHANGELOG.md describes, newest first. [Unreleased] isn't one. */
export function parseChangelog(markdown: string): ReleaseNotes[] {
  const releases: ReleaseNotes[] = []
  let release: ReleaseNotes | null = null
  let group: NoteGroup | null = null
  let item: string[] | null = null

  const endItem = (): void => {
    if (item && group) {
      const note = noteItem(item.join(' '))
      if (note.title) group.items.push(note)
    }
    item = null
  }
  const endRelease = (): void => {
    endItem()
    if (release) {
      release.groups = release.groups.filter((g) => g.items.length > 0).sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind))
      if (release.name.toLowerCase() !== 'unreleased') releases.push(release)
    }
    release = null
    group = null
  }

  for (const line of markdown.split(/\r?\n/)) {
    const heading = HEADING.exec(line)
    if (heading) {
      endRelease()
      release = { name: heading[1].trim(), date: heading[2] ?? null, groups: [] }
      continue
    }
    if (!release) continue
    const sub = /^###\s+(.+?)\s*$/.exec(line)
    if (sub) {
      endItem()
      const known = GROUPS[sub[1].toLowerCase()]
      const kind = known?.kind ?? 'other'
      const label = known?.label ?? sub[1]
      // Two lists of the same kind in one release (a second "Fixed" further down) are one group.
      group = (release as ReleaseNotes).groups.find((g) => g.kind === kind && g.label === label) ?? null
      if (!group) {
        group = { kind, label, items: [] }
        ;(release as ReleaseNotes).groups.push(group)
      }
      continue
    }
    if (/^#/.test(line)) {
      endItem()
      group = null
      continue
    }
    const bullet = /^[-*]\s+(.*)$/.exec(line)
    if (bullet) {
      endItem()
      if (group) item = [bullet[1]]
      continue
    }
    // An item's own lines go on, indented or not, until a blank line or the next item.
    if (item && line.trim()) (item as string[]).push(line.trim())
    else if (!line.trim()) endItem()
  }
  endRelease()
  return releases
}

/** One release's notes and the ones it skipped over, as the popup shows them. */
export interface UpdateNotes {
  /** The release updated to. */
  name: string
  /** The releases whose changes are in it, newest first; more than one when updates were skipped. */
  releases: string[]
  groups: NoteGroup[]
  count: number
}

/**
 * What changed in `current` and every release since `since` (both names as
 * the changelog has them), with the groups of several releases put
 * together, newest first. A release that isn't a beta goes back at least to
 * the release before it that isn't one, its betas and all, whatever was seen
 * last: someone who had its betas reads the whole of what it is, as everyone
 * else does. Otherwise only `current` when `since` isn't in the changelog,
 * or isn't older. Null when the changelog says nothing about `current`, as
 * for a build that isn't a release.
 */
export function notesSince(releases: ReleaseNotes[], current: string, since: string | null): UpdateNotes | null {
  const at = releases.findIndex((r) => r.name === current)
  if (at === -1) return null
  const seen = since ? releases.findIndex((r) => r.name === since) : -1
  const stable = (name: string): boolean => !name.includes('-')
  const lastStable = stable(current) ? releases.findIndex((r, i) => i > at && stable(r.name)) : -1
  const end = Math.max(seen > at ? seen : -1, lastStable)
  const span = end > at ? releases.slice(at, end) : [releases[at]]
  const groups: NoteGroup[] = []
  for (const release of span) {
    for (const g of release.groups) {
      const into = groups.find((x) => x.kind === g.kind && x.label === g.label)
      if (into) into.items.push(...g.items)
      else groups.push({ ...g, items: [...g.items] })
    }
  }
  groups.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind))
  const count = groups.reduce((n, g) => n + g.items.length, 0)
  if (count === 0) return null
  return { name: current, releases: span.map((r) => r.name), groups, count }
}

/** The first few items, group by group, for the popup before See all: up to `limit`, at least one from each of the first groups. */
export function previewGroups(groups: NoteGroup[], limit = 5): NoteGroup[] {
  const out: NoteGroup[] = []
  let left = limit
  for (const [index, g] of groups.entries()) {
    if (left <= 0) break
    // Leave room for the next group to show one too, so Fixed isn't crowded out by a long New.
    const later = groups.slice(index + 1).filter((x) => x.items.length > 0).length
    const take = Math.max(1, Math.min(g.items.length, left - Math.min(later, left - 1)))
    out.push({ ...g, items: g.items.slice(0, take) })
    left -= take
  }
  return out
}
