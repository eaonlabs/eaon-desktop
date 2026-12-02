/**
 * Triggers: what in the user's own tools wakes a worker, besides being written
 * to, the clock and its own watches. A pull request opened on a repo, a review
 * someone asked of the user, an issue assigned to them in Linear: each new one
 * lands in a task thread of its own, with the trigger's instructions, and the
 * worker gets on with it.
 *
 * The user sets triggers up from the worker's page (the worker can't), and
 * Eaon does the looking (features/workers/triggers.ts) without the model:
 * GitHub through the user's own `gh`, Linear through the API key Eaon already
 * keeps for it. Only what is new since the trigger was made counts, so turning
 * one on never floods a worker with a repo's whole history.
 */

export type TriggerSource = 'github' | 'linear'

export type GithubEvent = 'pr_opened' | 'issue_opened' | 'review_requested' | 'mentioned' | 'ci_failed'
export type LinearEvent = 'issue_assigned' | 'issue_created'
export type TriggerEvent = GithubEvent | LinearEvent

export const GITHUB_EVENTS: { id: GithubEvent; label: string; detail: string }[] = [
  { id: 'pr_opened', label: 'A pull request is opened', detail: 'on the repository' },
  { id: 'issue_opened', label: 'An issue is opened', detail: 'on the repository' },
  { id: 'review_requested', label: 'Your review is requested', detail: 'on the repository' },
  { id: 'mentioned', label: 'You’re mentioned', detail: 'in an issue or pull request there' },
  { id: 'ci_failed', label: 'A check run fails', detail: 'GitHub Actions on the repository' }
]

export const LINEAR_EVENTS: { id: LinearEvent; label: string; detail: string }[] = [
  { id: 'issue_assigned', label: 'An issue is assigned to you', detail: 'in any team' },
  { id: 'issue_created', label: 'An issue is created', detail: 'in the team' }
]

export interface WorkerTrigger {
  id: string
  source: TriggerSource
  /** GitHub: `owner/name`. Linear: a team key ("ENG"), or empty for any team (assigned issues). */
  target: string
  events: TriggerEvent[]
  /** What to do with each event, in the user's words: "Review it and leave comments", "Triage and label it". */
  note: string
  enabled: boolean
  createdAt: number
  /** Only events after this count: when the trigger was made, or turned back on. */
  since: number
  /** The ids of events already handed over, newest last, so one is never handed over twice. */
  seen: string[]
  /** The last look: when, whether it worked, and what it found or why it failed. */
  last: { at: number; ok: boolean; summary: string } | null
  fires: number
  firedAt: number | null
}

/** One thing that happened, ready to hand to the worker. */
export interface TriggerHit {
  /** Stable across looks: "pr:owner/name#12", "linear:ENG-41". */
  id: string
  event: TriggerEvent
  title: string
  url: string
  /** Who did it, when known. */
  by: string
  /** The body or the first of it, already cut to size. */
  body: string
  at: number
}

/** How often a trigger is looked at. GitHub allows 5,000 requests an hour; a look is one to three. */
export const TRIGGER_EVERY_MS = 2 * 60_000
export const MAX_TRIGGERS = 8
/** At most this many events are handed over from one look; the rest wait for the next. */
export const MAX_HITS_PER_LOOK = 5
const SEEN_KEPT = 300

const REPO = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/
const TEAM = /^[A-Za-z0-9]{1,10}$/

/** `owner/name` from what the user typed: a full GitHub address, `owner/name.git`, or `owner/name`. */
export function githubRepo(raw: string): string | null {
  const text = raw.trim().replace(/\.git$/i, '').replace(/\/+$/, '')
  const fromUrl = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/\s]+\/[^/\s#?]+)/i.exec(text)
  const repo = fromUrl ? fromUrl[1] : text.replace(/^git@github\.com:/i, '')
  return REPO.test(repo) ? repo : null
}

const eventsFor = (source: TriggerSource): string[] => (source === 'github' ? GITHUB_EVENTS : LINEAR_EVENTS).map((e) => e.id)

/** What the user set up, checked: a trigger to save, or why it can't be. */
export function triggerDraft(
  raw: { source?: unknown; target?: unknown; events?: unknown; note?: unknown },
  now: number,
  id: string
): { trigger: WorkerTrigger } | { error: string } {
  const source = raw.source === 'linear' ? 'linear' : raw.source === 'github' ? 'github' : null
  if (!source) return { error: 'Choose GitHub or Linear.' }
  const allowed = eventsFor(source)
  const events = (Array.isArray(raw.events) ? raw.events : []).filter((e): e is TriggerEvent => typeof e === 'string' && allowed.includes(e))
  if (events.length === 0) return { error: 'Pick at least one thing that should wake it.' }
  let target = typeof raw.target === 'string' ? raw.target.trim() : ''
  if (source === 'github') {
    const repo = githubRepo(target)
    if (!repo) return { error: 'Give the repository as owner/name, or paste its GitHub address.' }
    target = repo
  } else {
    target = target.toUpperCase()
    if (target && !TEAM.test(target)) return { error: 'A Linear team key is a few letters, like ENG.' }
    if (!target && events.includes('issue_created')) return { error: 'Say which team: new issues are watched one team at a time.' }
  }
  const note = typeof raw.note === 'string' ? raw.note.trim().slice(0, 1000) : ''
  return {
    trigger: { id, source, target, events: [...new Set(events)], note, enabled: true, createdAt: now, since: now, seen: [], last: null, fires: 0, firedAt: null }
  }
}

/** Saved triggers, repaired: unknown sources and events dropped, at most MAX_TRIGGERS. */
export function normalizeTriggers(raw: unknown): WorkerTrigger[] {
  if (!Array.isArray(raw)) return []
  const out: WorkerTrigger[] = []
  for (const item of raw) {
    const t = item as Partial<WorkerTrigger> | null
    if (!t || typeof t.id !== 'string' || (t.source !== 'github' && t.source !== 'linear') || typeof t.target !== 'string') continue
    const allowed = eventsFor(t.source)
    const events = (Array.isArray(t.events) ? t.events : []).filter((e): e is TriggerEvent => typeof e === 'string' && allowed.includes(e))
    if (events.length === 0) continue
    const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)
    const createdAt = num(t.createdAt, 0)
    out.push({
      id: t.id,
      source: t.source,
      target: t.target,
      events,
      note: typeof t.note === 'string' ? t.note : '',
      enabled: t.enabled !== false,
      createdAt,
      since: num(t.since, createdAt),
      seen: Array.isArray(t.seen) ? t.seen.filter((s): s is string => typeof s === 'string').slice(-SEEN_KEPT) : [],
      last: t.last && typeof t.last.at === 'number' ? { at: t.last.at, ok: t.last.ok === true, summary: String(t.last.summary ?? '') } : null,
      fires: num(t.fires, 0),
      firedAt: typeof t.firedAt === 'number' ? t.firedAt : null
    })
    if (out.length >= MAX_TRIGGERS) break
  }
  return out
}

/**
 * What a look found that is new: not seen before and not older than the
 * trigger, oldest first, at most MAX_HITS_PER_LOOK. `seen` comes back with
 * the new ones added (and the oldest let go), to save on the trigger.
 */
export function newHits(trigger: Pick<WorkerTrigger, 'since' | 'seen' | 'events'>, found: TriggerHit[]): { hits: TriggerHit[]; seen: string[] } {
  const seen = new Set(trigger.seen)
  const fresh = found
    .filter((hit) => trigger.events.includes(hit.event) && hit.at >= trigger.since && !seen.has(hit.id))
    .sort((a, b) => a.at - b.at)
  // The same pull request can come up twice in one look (opened, and a review asked); it is handed over once.
  const hits: TriggerHit[] = []
  for (const hit of fresh) {
    if (hits.length >= MAX_HITS_PER_LOOK) break
    if (hits.some((h) => h.id === hit.id)) continue
    hits.push(hit)
  }
  return { hits, seen: [...trigger.seen, ...hits.map((h) => h.id)].slice(-SEEN_KEPT) }
}

const EVENT_WORDS: Record<TriggerEvent, string> = {
  pr_opened: 'A pull request was opened',
  issue_opened: 'An issue was opened',
  review_requested: 'Your review was requested',
  mentioned: 'You were mentioned',
  ci_failed: 'A check run failed',
  issue_assigned: 'An issue was assigned to you',
  issue_created: 'An issue was created'
}

/** The trigger in a few words: "pull requests and issues on acme/web", "Linear issues assigned to you". */
export function triggerText(trigger: Pick<WorkerTrigger, 'source' | 'target' | 'events'>): string {
  if (trigger.source === 'github') {
    const names = trigger.events.map((e) => GITHUB_EVENTS.find((g) => g.id === e)?.label.toLowerCase() ?? e)
    return `${trigger.target}: ${names.join(', ')}`
  }
  const names = trigger.events.map((e) => (e === 'issue_assigned' ? 'issues assigned to you' : `new issues in ${trigger.target}`))
  return `Linear: ${names.join(', ')}`
}

/** The mail a hit becomes: what happened, the link, the body, and what the user wants done. */
export function hitMail(trigger: Pick<WorkerTrigger, 'source' | 'target' | 'note'>, hit: TriggerHit): { title: string; text: string } {
  const where = trigger.source === 'github' ? trigger.target : 'Linear'
  const title = `${EVENT_WORDS[hit.event]}: ${hit.title}`.slice(0, 160)
  const text = [
    `${EVENT_WORDS[hit.event]} on ${where}${hit.by ? ` by ${hit.by}` : ''}: ${hit.title}`,
    hit.url,
    hit.body ? `\n${hit.body}` : '',
    trigger.note ? `\nWhat the user wants done with it: ${trigger.note}` : '\nThe user set this trigger up without saying what to do: look into it and report what matters.',
    trigger.source === 'github' ? '\nUse `gh` (signed in as the user) to read more or to act on it.' : ''
  ]
    .filter(Boolean)
    .join('\n')
  return { title, text }
}
