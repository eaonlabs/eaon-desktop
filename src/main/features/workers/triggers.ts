import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { TriggerHit, WorkerTrigger } from '@shared/workerTriggers'
import { secrets } from '../../secrets'

/**
 * Looks at what a trigger watches (shared/workerTriggers.ts) and says what is
 * there now. Which of it is new is the engine's to decide (`newHits`), so a
 * look keeps nothing itself.
 *
 * GitHub goes through the user's own `gh`, signed in as them, as the Pull
 * requests page does: nothing to sign in to here, and a worker that acts on
 * what it hears uses the same `gh`. Only the endpoints the trigger's events
 * need are asked, newest first, a page each.
 */

export type TriggerReading = { ok: true; found: TriggerHit[]; summary: string } | { ok: false; summary: string }

export interface TriggerLookDeps {
  /** `gh api <path>`, parsed. */
  gh: (path: string) => Promise<unknown>
  /** A Linear GraphQL query with the key Eaon keeps; throws when Linear isn't connected. */
  linear: <T>(query: string, variables?: Record<string, unknown>) => Promise<T>
}

const execFileAsync = promisify(execFile)
const ghBin = (): string => process.env.EAON_GH_BIN || 'gh'

/**
 * Linear's GraphQL API with the key Eaon keeps for it (features/linear.ts
 * connects it). Asked here rather than through that feature, which brings
 * the ADE with it, so a worker computer's build stays small.
 */
async function linearQuery<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const key = secrets.get('linear')
  if (!key) throw new Error('Linear isn’t connected on this computer: connect it in the ADE’s Linear issues with an API key.')
  let response: Response
  try {
    response = await fetch(process.env.EAON_LINEAR_API || 'https://api.linear.app/graphql', {
      method: 'POST',
      headers: { Authorization: key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(20_000)
    })
  } catch {
    throw new Error('Linear didn’t answer.')
  }
  if (response.status === 401 || response.status === 403) throw new Error('Linear didn’t accept its API key: connect Linear again.')
  const json = (await response.json().catch(() => null)) as { data?: T; errors?: { message?: string }[] } | null
  if (!json) throw new Error(`Linear answered ${response.status}.`)
  if (json.errors?.length) throw new Error(json.errors[0]?.message ?? 'Linear returned an error.')
  return json.data as T
}

const defaultDeps: TriggerLookDeps = {
  gh: async (path) => {
    const { stdout } = await execFileAsync(ghBin(), ['api', '-H', 'Accept: application/vnd.github+json', path], {
      timeout: 30_000,
      maxBuffer: 8 * 1024 * 1024,
      windowsHide: true
    })
    return JSON.parse(stdout)
  },
  linear: linearQuery
}

const BODY_CHARS = 1500
const time = (value: unknown): number => {
  const at = typeof value === 'string' ? Date.parse(value) : NaN
  return Number.isFinite(at) ? at : 0
}
const text = (value: unknown): string => (typeof value === 'string' ? value : '')
const body = (value: unknown): string => {
  const all = text(value).replace(/\r\n/g, '\n').trim()
  return all.length > BODY_CHARS ? `${all.slice(0, BODY_CHARS)}…` : all
}
const list = (value: unknown): Record<string, any>[] => (Array.isArray(value) ? value.filter((v) => v && typeof v === 'object') : [])

/** An API address for an issue or pull request, as the page people open. */
export function htmlUrl(api: string): string {
  return api.replace(/^https:\/\/api\.github\.com\/repos\//, 'https://github.com/').replace(/\/pulls\/(\d+)$/, '/pull/$1')
}

/** Why a look failed, in words that say what to do. */
export function triggerError(error: unknown, source: WorkerTrigger['source']): string {
  const message = error instanceof Error ? error.message : String(error)
  if (source === 'linear') return message.split('\n')[0] || 'Linear didn’t answer.'
  if (/ENOENT/.test(message)) return 'GitHub CLI (gh) isn’t installed on this computer.'
  if (/gh auth login|not logged in|authentication|HTTP 401/i.test(message)) return 'GitHub CLI isn’t signed in: run gh auth login in a terminal.'
  if (/HTTP 404/.test(message)) return 'GitHub can’t find that repository, or your account can’t see it.'
  if (/HTTP 403/.test(message)) return 'GitHub refused: the rate limit, or your account can’t read this.'
  if ((error as { killed?: boolean }).killed) return 'GitHub didn’t answer in time.'
  return message.split('\n').find((line) => line.trim())?.slice(0, 200) ?? 'GitHub didn’t answer.'
}

async function lookAtGithub(trigger: WorkerTrigger, deps: TriggerLookDeps): Promise<TriggerHit[]> {
  const repo = trigger.target
  const wants = new Set(trigger.events)
  const found: TriggerHit[] = []
  if (wants.has('pr_opened')) {
    for (const pr of list(await deps.gh(`repos/${repo}/pulls?state=open&sort=created&direction=desc&per_page=20`))) {
      found.push({ id: `pr:${repo}#${pr.number}`, event: 'pr_opened', title: text(pr.title), url: text(pr.html_url), by: text(pr.user?.login), body: body(pr.body), at: time(pr.created_at) })
    }
  }
  if (wants.has('issue_opened')) {
    for (const issue of list(await deps.gh(`repos/${repo}/issues?state=open&sort=created&direction=desc&per_page=20`))) {
      // The issues list has pull requests in it too.
      if (issue.pull_request) continue
      found.push({ id: `issue:${repo}#${issue.number}`, event: 'issue_opened', title: text(issue.title), url: text(issue.html_url), by: text(issue.user?.login), body: body(issue.body), at: time(issue.created_at) })
    }
  }
  if (wants.has('review_requested') || wants.has('mentioned')) {
    const since = new Date(Math.max(trigger.since, Date.now() - 7 * 24 * 3_600_000)).toISOString()
    for (const note of list(await deps.gh(`repos/${repo}/notifications?participating=true&all=true&per_page=50&since=${encodeURIComponent(since)}`))) {
      const reason = text(note.reason)
      const event = reason === 'review_requested' ? 'review_requested' : reason === 'mention' || reason === 'team_mention' ? 'mentioned' : null
      if (!event || !wants.has(event)) continue
      const url = text(note.subject?.url)
      const number = /\/(\d+)$/.exec(url)?.[1] ?? text(note.id)
      // A review is asked once per pull request; each new mention is its own.
      const id = event === 'review_requested' ? `review:${repo}#${number}` : `mention:${repo}#${number}@${text(note.updated_at)}`
      found.push({ id, event, title: text(note.subject?.title), url: url ? htmlUrl(url) : `https://github.com/${repo}`, by: '', body: '', at: time(note.updated_at) })
    }
  }
  if (wants.has('ci_failed')) {
    const runs = (await deps.gh(`repos/${repo}/actions/runs?status=failure&per_page=10`)) as { workflow_runs?: unknown }
    for (const run of list(runs?.workflow_runs)) {
      found.push({
        id: `run:${repo}:${run.id}`,
        event: 'ci_failed',
        title: `${text(run.name) || 'A workflow'} failed on ${text(run.head_branch) || 'a branch'}: ${text(run.display_title)}`,
        url: text(run.html_url),
        by: text(run.triggering_actor?.login ?? run.actor?.login),
        body: '',
        at: time(run.updated_at ?? run.run_started_at)
      })
    }
  }
  return found
}

const LINEAR_FIELDS = 'id identifier title description url createdAt updatedAt creator { name } team { key }'

async function lookAtLinear(trigger: WorkerTrigger, deps: TriggerLookDeps): Promise<TriggerHit[]> {
  const wants = new Set(trigger.events)
  const found: TriggerHit[] = []
  const hit = (issue: Record<string, any>, event: TriggerHit['event'], at: number): TriggerHit => ({
    id: `linear:${event}:${text(issue.identifier) || text(issue.id)}`,
    event,
    title: `${text(issue.identifier)} ${text(issue.title)}`.trim(),
    url: text(issue.url),
    by: text(issue.creator?.name),
    body: body(issue.description),
    at
  })
  if (wants.has('issue_assigned')) {
    const data = await deps.linear<{ viewer: { assignedIssues: { nodes: unknown } } }>(
      `query { viewer { assignedIssues(first: 25, orderBy: updatedAt, filter: { state: { type: { nin: ["completed", "canceled"] } } }) { nodes { ${LINEAR_FIELDS} } } } }`
    )
    // Linear doesn't say when an issue was assigned; the engine takes the first look's list as already seen.
    for (const issue of list(data?.viewer?.assignedIssues?.nodes)) {
      if (trigger.target && text(issue.team?.key).toUpperCase() !== trigger.target) continue
      found.push(hit(issue, 'issue_assigned', time(issue.updatedAt)))
    }
  }
  if (wants.has('issue_created') && trigger.target) {
    const data = await deps.linear<{ issues: { nodes: unknown } }>(
      `query($key: String!, $since: DateTimeOrDuration!) { issues(first: 25, orderBy: createdAt, filter: { team: { key: { eq: $key } }, createdAt: { gt: $since } }) { nodes { ${LINEAR_FIELDS} } } }`,
      { key: trigger.target, since: new Date(trigger.since).toISOString() }
    )
    for (const issue of list(data?.issues?.nodes)) found.push(hit(issue, 'issue_created', time(issue.createdAt)))
  }
  return found
}

/** One look at a trigger: everything there now that its events cover. */
export async function lookAtTrigger(trigger: WorkerTrigger, deps: TriggerLookDeps = defaultDeps): Promise<TriggerReading> {
  try {
    const found = trigger.source === 'github' ? await lookAtGithub(trigger, deps) : await lookAtLinear(trigger, deps)
    return { ok: true, found, summary: found.length === 0 ? 'Nothing yet' : `${found.length} item${found.length === 1 ? '' : 's'} there` }
  } catch (error) {
    return { ok: false, summary: triggerError(error, trigger.source) }
  }
}
