import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { cleanedNotice, mayCleanUp, mergedVerdict, QUIET_FOR_MS, type MergedChecks } from '@shared/adeCleanup'
import { branchPrsFromGh, type BranchPr } from '@shared/adeReview'
import type { AdeSession } from '@shared/adeSessions'
import type { PaneLife } from '@shared/adeSleep'
import { hasCommit, headWithin, isClean } from '../src/main/features/ade/git'

/* Merged worktrees cleaned up (shared/adeCleanup.ts): which sessions, and what keeps one. */

const now = 50_000_000
const HEAD = 'a'.repeat(40)

const session = (extra: Partial<AdeSession> = {}): AdeSession => ({
  id: 'ses-1',
  title: 'Checkout baseline',
  project: '/code/shop',
  cwd: '/home/me/Eaon/worktrees/shop/checkout-baseline',
  branch: 'feature/checkout-baseline',
  repo: true,
  worktree: true,
  createdAt: now - 86_400_000,
  ...extra
})

const pane = (extra: Partial<PaneLife> = {}): PaneLife => ({ known: true, status: 'idle', lastData: now - 2 * QUIET_FOR_MS, serving: false, ...extra })

const merged = (extra: Partial<BranchPr> = {}): BranchPr => ({
  number: 12,
  title: 'Checkout baseline',
  url: 'https://github.com/o/shop/pull/12',
  state: 'MERGED',
  draft: false,
  checks: 'passed',
  reviewDecision: 'APPROVED',
  head: HEAD,
  mergedAt: now - 3600_000,
  ...extra
})

/** Checks that answer as a merged, clean, idle worktree would; `asked` records what was looked at. */
function checks(over: Partial<MergedChecks> = {}, asked: string[] = []): MergedChecks {
  return {
    prs: async () => (asked.push('prs'), { 'feature/checkout-baseline': merged() }),
    clean: async () => (asked.push('clean'), true),
    has: async () => (asked.push('has'), true),
    fetchPr: async (n) => void asked.push(`fetch ${n}`),
    within: async () => (asked.push('within'), true),
    active: () => (asked.push('active'), false),
    ...over
  }
}

test('the window rules out what isn’t Eaon’s worktree here, the open session, and busy terminals', () => {
  const opts = { current: false, now }
  assert.equal(mayCleanUp(session(), [], opts), true)
  assert.equal(mayCleanUp(session(), [pane(), pane({ known: false }), pane({ status: 'exited', lastData: now })], opts), true)
  // Not a worktree Eaon made, no branch (a pull request being read), another machine, a cloud copy, gone.
  assert.equal(mayCleanUp(session({ worktree: false }), [], opts), false)
  assert.equal(mayCleanUp(session({ branch: null }), [], opts), false)
  assert.equal(mayCleanUp(session({ host: 'box' }), [], opts), false)
  assert.equal(mayCleanUp(session({ place: { folder: 'ssh://x/y', source: '/code/shop' } as AdeSession['place'] }), [], opts), false)
  assert.equal(mayCleanUp(session({ missing: true }), [], opts), false)
  // The one open in the ADE.
  assert.equal(mayCleanUp(session(), [], { ...opts, current: true }), false)
  // An agent working, a local site served, or anything printed in the last few minutes.
  assert.equal(mayCleanUp(session(), [pane({ status: 'working' })], opts), false)
  assert.equal(mayCleanUp(session(), [pane({ serving: true })], opts), false)
  assert.equal(mayCleanUp(session(), [pane({ lastData: now - 60_000 })], opts), false)
  // Archived: its terminals ended, so it may go.
  assert.equal(mayCleanUp(session({ archivedAt: now - 1000 }), [pane({ known: false })], opts), true)
})

test('merged, clean, every commit in the pull request: it can go', async () => {
  const asked: string[] = []
  assert.deepEqual(await mergedVerdict(session(), checks({}, asked)), { merged: true, pr: 12 })
  assert.deepEqual(asked, ['prs', 'active', 'clean', 'has', 'within'])
})

test('an unmerged, closed or missing pull request keeps the worktree, and git isn’t asked', async () => {
  for (const prs of [{ 'feature/checkout-baseline': merged({ state: 'OPEN' }) }, { 'feature/checkout-baseline': merged({ state: 'CLOSED' }) }, {}, null]) {
    const asked: string[] = []
    const verdict = await mergedVerdict(session(), checks({ prs: async () => (asked.push('prs'), prs) }, asked))
    assert.equal(verdict.merged, false)
    assert.deepEqual(asked, ['prs'])
  }
})

test('without the merged commit, or merged before the session was made, it stays', async () => {
  assert.equal((await mergedVerdict(session(), checks({ prs: async () => ({ 'feature/checkout-baseline': merged({ head: undefined }) }) }))).merged, false)
  // A branch name used again after an old pull request of that name merged.
  const reused = await mergedVerdict(session({ createdAt: now }), checks({ prs: async () => ({ 'feature/checkout-baseline': merged({ mergedAt: now - 1000 }) }) }))
  assert.deepEqual(reused, { merged: false, why: 'The session was made after that pull request merged.' })
})

test('busy terminals, uncommitted changes, or commits past the pull request keep it', async () => {
  assert.deepEqual(await mergedVerdict(session(), checks({ active: () => true })), { merged: false, why: 'Its terminals were busy lately.' })
  assert.deepEqual(await mergedVerdict(session(), checks({ clean: async () => false })), { merged: false, why: 'It has changes nobody committed.' })
  assert.deepEqual(await mergedVerdict(session(), checks({ within: async () => false })), { merged: false, why: 'It has commits the pull request didn’t have.' })
})

test('a merged commit pushed from elsewhere is fetched before comparing; a failed fetch keeps the worktree', async () => {
  const asked: string[] = []
  let fetched = false
  const verdict = await mergedVerdict(
    session(),
    checks({ has: async () => (asked.push('has'), false), fetchPr: async (n) => void (asked.push(`fetch ${n}`), (fetched = true)), within: async () => (asked.push('within'), fetched) }, asked)
  )
  assert.deepEqual(verdict, { merged: true, pr: 12 })
  assert.deepEqual(asked, ['prs', 'active', 'clean', 'has', 'fetch 12', 'within'])
  const offline = await mergedVerdict(session(), checks({ has: async () => false, fetchPr: async () => Promise.reject(new Error('offline')), within: async () => false }))
  assert.equal(offline.merged, false)
})

test('only Eaon’s own worktrees on this computer are ever looked at', async () => {
  for (const s of [session({ worktree: false }), session({ branch: null }), session({ host: 'box' }), session({ missing: true })]) {
    const asked: string[] = []
    assert.equal((await mergedVerdict(s, checks({}, asked))).merged, false)
    assert.deepEqual(asked, [])
  }
})

test('the notice names what was removed', () => {
  assert.equal(cleanedNotice([{ title: 'Checkout baseline', pr: 12 }]), 'Removed the merged worktree of Checkout baseline (#12). Its branch is still there.')
  assert.equal(cleanedNotice([{ title: 'A', pr: 1 }, { title: 'B', pr: 2 }]), 'Removed 2 merged worktrees: A (#1) and B (#2). Their branches are still there.')
  assert.equal(
    cleanedNotice([1, 2, 3, 4, 5].map((n) => ({ title: `S${n}`, pr: n }))),
    'Removed 5 merged worktrees: S1 (#1), S2 (#2), S3 (#3) and 2 more. Their branches are still there.'
  )
})

test('a branch’s pull request carries its head commit, and when it merged', () => {
  const row = (number: number, state: string, more: Record<string, unknown> = {}): Record<string, unknown> => ({
    number,
    title: `PR ${number}`,
    url: `https://github.com/o/r/pull/${number}`,
    state,
    isDraft: false,
    headRefName: `fix/${number}`,
    isCrossRepository: false,
    reviewDecision: '',
    statusCheckRollup: [],
    ...more
  })
  const prs = branchPrsFromGh(
    [
      row(1, 'MERGED', { headRefOid: 'ABCDEF0123456789ABCDEF0123456789ABCDEF01', mergedAt: '2026-12-11T14:41:07Z' }),
      row(2, 'OPEN', { headRefOid: 'b'.repeat(40), mergedAt: null }),
      row(3, 'MERGED', { headRefOid: 'not-a-sha', mergedAt: 'whenever' })
    ],
    'o'
  )
  assert.equal(prs['fix/1'].head, 'abcdef0123456789abcdef0123456789abcdef01')
  assert.equal(prs['fix/1'].mergedAt, Date.parse('2026-12-11T14:41:07Z'))
  assert.equal(prs['fix/2'].head, 'b'.repeat(40))
  assert.equal(prs['fix/2'].mergedAt, undefined)
  assert.equal(prs['fix/3'].head, undefined)
  assert.equal(prs['fix/3'].mergedAt, undefined)
})

/* The git behind the checks, against a real repository in a scratch folder. */

let tmp = ''
let repo = ''
const git = (cwd: string, ...args: string[]): string => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim()

before(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ade-cleanup-')))
  repo = path.join(tmp, 'shop')
  fs.mkdirSync(repo)
  process.env.GIT_AUTHOR_NAME = process.env.GIT_COMMITTER_NAME = 'Test'
  process.env.GIT_AUTHOR_EMAIL = process.env.GIT_COMMITTER_EMAIL = 'test@example.com'
  git(repo, 'init', '-q', '-b', 'main')
  fs.writeFileSync(path.join(repo, 'README.md'), 'hello\n')
  git(repo, 'add', '.')
  git(repo, 'commit', '-q', '-m', 'first')
})

after(() => {
  fs.rmSync(tmp, { recursive: true, force: true })
})

test('git: the worktree’s commits are within what merged only when the merged commit has them all', async () => {
  const first = git(repo, 'rev-parse', 'HEAD')
  fs.writeFileSync(path.join(repo, 'a.txt'), 'a\n')
  git(repo, 'add', '.')
  git(repo, 'commit', '-q', '-m', 'second')
  const second = git(repo, 'rev-parse', 'HEAD')
  // HEAD is the merged commit itself, or came before it: nothing extra here.
  assert.equal(await headWithin(repo, second), true)
  // HEAD has a commit the merged one lacks.
  assert.equal(await headWithin(repo, first), false)
  git(repo, 'checkout', '-q', first)
  assert.equal(await headWithin(repo, second), true)
  git(repo, 'checkout', '-q', 'main')
  assert.equal(await hasCommit(repo, second), true)
  assert.equal(await hasCommit(repo, 'f'.repeat(40)), false)
  assert.equal(await headWithin(repo, 'f'.repeat(40)), false)
})

test('git: clean means nothing changed and no new files', async () => {
  assert.equal(await isClean(repo), true)
  fs.writeFileSync(path.join(repo, 'new.txt'), 'new\n')
  assert.equal(await isClean(repo), false)
  fs.rmSync(path.join(repo, 'new.txt'))
  fs.appendFileSync(path.join(repo, 'README.md'), 'more\n')
  assert.equal(await isClean(repo), false)
  git(repo, 'checkout', '--', 'README.md')
  assert.equal(await isClean(repo), true)
  assert.equal(await isClean(path.join(tmp, 'not-a-folder')), false)
})
