import type { AdeSession } from './adeSessions'
import type { BranchPr } from './adeReview'
import type { PaneLife } from './adeSleep'

/**
 * Merged worktrees cleaned up. With Settings → ADE → "Clean up merged
 * worktrees" on, a session whose pull request has been merged has the
 * worktree Eaon made for it removed and leaves the sidebar. Its branch stays,
 * and so do its agents' conversations in Claude Code and Codex.
 *
 * Only a worktree Eaon made (a new session's, a Linear issue's), on this
 * computer, on a branch, made before the merge. Never the session open in the
 * ADE, one whose terminals are working, serving a local site or printed in
 * the last few minutes, one with changes nobody committed, or one with
 * commits the merged pull request didn't have.
 */

/** How often the window looks for merged sessions. */
export const CLEANUP_EVERY_MS = 10 * 60_000
/** How soon after launch, or after the setting is turned on, it first looks. */
export const CLEANUP_FIRST_MS = 20_000
/** A terminal that printed this recently may still be wanted: its worktree waits. */
export const QUIET_FOR_MS = 10 * 60_000

/** What the window knows that rules a session out before main is asked about its pull request. */
export function mayCleanUp(session: AdeSession, panes: PaneLife[], opts: { current: boolean; now: number }): boolean {
  if (!session.worktree || !session.repo || !session.branch || session.host || session.place || session.missing) return false
  if (opts.current) return false
  const live = panes.filter((p) => p.known && p.status !== 'exited')
  return !live.some((p) => p.status === 'working' || p.serving || opts.now - p.lastData < QUIET_FOR_MS)
}

/** Main's word on a session's worktree (`ade:merged`): merged and safe to remove, or why not. */
export type MergedVerdict = { merged: true; pr: number } | { merged: false; why: string }

/** What main looks at to say whether a session's worktree can go. */
export interface MergedChecks {
  /** The project's pull requests by branch; null when GitHub couldn't be asked. */
  prs: () => Promise<Record<string, BranchPr> | null>
  /** Nothing uncommitted in the worktree, new files included. */
  clean: () => Promise<boolean>
  /** The repository has this commit. */
  has: (oid: string) => Promise<boolean>
  /** Fetches the pull request's head, for a commit pushed from somewhere else. */
  fetchPr: (pr: number) => Promise<void>
  /** The worktree's last commit is `oid` or comes before it: nothing committed there that `oid` lacks. */
  within: (oid: string) => Promise<boolean>
  /** A terminal in the worktree printed lately, in any window. */
  active: () => boolean
}

const no = (why: string): MergedVerdict => ({ merged: false, why })

/**
 * Whether a session's worktree is finished and merged: its branch's pull
 * request merged (an open one on the same branch keeps it), after the session
 * was made, with every commit in the worktree part of what was merged and
 * nothing left uncommitted.
 */
export async function mergedVerdict(session: AdeSession, checks: MergedChecks): Promise<MergedVerdict> {
  if (!session.worktree || !session.branch || session.host || session.place || session.missing) return no('Eaon didn’t make this worktree on a branch here.')
  const prs = await checks.prs()
  if (!prs) return no('GitHub couldn’t be asked about its pull request.')
  const pr = prs[session.branch]
  if (!pr || pr.state !== 'MERGED') return no('Its pull request isn’t merged.')
  if (!pr.head) return no('GitHub didn’t say which commit was merged.')
  // A branch name used again by a newer session: the old pull request isn't its work.
  if (pr.mergedAt !== undefined && session.createdAt > pr.mergedAt) return no('The session was made after that pull request merged.')
  if (checks.active()) return no('Its terminals were busy lately.')
  if (!(await checks.clean())) return no('It has changes nobody committed.')
  if (!(await checks.has(pr.head))) await checks.fetchPr(pr.number).catch(() => undefined)
  if (!(await checks.within(pr.head))) return no('It has commits the pull request didn’t have.')
  return { merged: true, pr: pr.number }
}

/** The notice after a sweep: "Removed the merged worktree of Checkout baseline (#12)." */
export function cleanedNotice(done: { title: string; pr: number }[]): string {
  const named = done.map((d) => `${d.title} (#${d.pr})`)
  if (named.length === 1) return `Removed the merged worktree of ${named[0]}. Its branch is still there.`
  const list = named.length > 4 ? `${named.slice(0, 3).join(', ')} and ${named.length - 3} more` : `${named.slice(0, -1).join(', ')} and ${named[named.length - 1]}`
  return `Removed ${named.length} merged worktrees: ${list}. Their branches are still there.`
}
