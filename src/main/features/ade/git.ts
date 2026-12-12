import { execFile } from 'node:child_process'
import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { parseChanges, type AdeChanges } from '@shared/adeSessions'

const exec = promisify(execFile)

/**
 * The little git an ADE session needs: which repository a folder is in and on
 * which branch, and making or removing a worktree for a new branch. Run as
 * the user's own `git`, so their config, hooks and credentials apply as they
 * would in a terminal.
 */

export class GitError extends Error {}

/** Runs git in `cwd`. Its own message (the last line it printed) on failure. */
async function git(cwd: string, args: string[], timeout = 15_000): Promise<string> {
  try {
    const { stdout } = await exec('git', ['-C', cwd, ...args], {
      timeout,
      maxBuffer: 4 * 1024 * 1024,
      // Never stop to ask for a password or an editor: there is no terminal to answer in.
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_EDITOR: 'true' }
    })
    return stdout.trim()
  } catch (error) {
    const e = error as { stderr?: string; message?: string; code?: unknown }
    if (e.code === 'ENOENT') throw new GitError('Git isn’t installed on this computer.')
    const said = (e.stderr ?? '').trim().split('\n').filter(Boolean)
    const line = said.find((l) => /^(fatal|error):/.test(l)) ?? said.pop() ?? e.message ?? 'git failed'
    throw new GitError(line.replace(/^(fatal|error):\s*/, ''))
  }
}

export interface RepoInfo {
  /** The working tree `dir` is in (a worktree's own folder, for a worktree). */
  top: string
  /** The repository's main folder: where its `.git` folder is. */
  root: string
  /** The branch checked out there; null when HEAD is detached. */
  branch: string | null
}

/** The repository `dir` is in, or null when it isn't in one (or git isn't there). */
export async function repoInfo(dir: string): Promise<RepoInfo | null> {
  let top: string
  let common: string
  try {
    ;[top, common] = (await git(dir, ['rev-parse', '--show-toplevel', '--path-format=absolute', '--git-common-dir'], 5000)).split('\n')
  } catch {
    return null
  }
  if (!top || !common) return null
  // `<main>/.git` for a normal repository, whichever worktree asked; a bare one is its own root.
  const root = path.basename(common) === '.git' ? path.dirname(common) : common
  const branch = await git(dir, ['symbolic-ref', '--quiet', '--short', 'HEAD'], 5000).catch(() => null)
  return { top: path.resolve(top), root: path.resolve(root), branch: branch || null }
}

/** Past these, new files are counted as files but not read for their lines. */
const MAX_UNTRACKED_READ = 60
const MAX_UNTRACKED_BYTES = 1_000_000

/** Lines in the files git doesn't track yet, as a diff would count them added (git's numstat leaves them out). */
async function untrackedLines(dir: string, files: string[]): Promise<number> {
  let lines = 0
  for (const file of files.slice(0, MAX_UNTRACKED_READ)) {
    try {
      const full = path.join(dir, file)
      if ((await stat(full)).size > MAX_UNTRACKED_BYTES) continue
      const text = await readFile(full, 'utf8')
      if (text.includes('\0')) continue
      lines += text === '' ? 0 : text.split('\n').length - (text.endsWith('\n') ? 1 : 0)
    } catch {
      /* gone, or not readable: not counted */
    }
  }
  return lines
}

/**
 * Uncommitted changes in a working tree, against its last commit, new files'
 * lines included, as the Diff counts them; null outside git or before the
 * first commit.
 */
export async function changes(dir: string): Promise<AdeChanges | null> {
  try {
    const [numstat, untracked] = await Promise.all([
      git(dir, ['diff', 'HEAD', '--numstat', '--no-renames'], 5000),
      git(dir, ['ls-files', '--others', '--exclude-standard'], 5000)
    ])
    const counted = parseChanges(numstat, untracked)
    counted.added += await untrackedLines(dir, untracked.split('\n').filter(Boolean))
    return counted
  } catch {
    return null
  }
}

export async function branchExists(root: string, branch: string): Promise<boolean> {
  try {
    await git(root, ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`], 5000)
    return true
  } catch {
    return false
  }
}

/** Git's own verdict on a branch name: its normalised form, or a GitError saying why not. */
export async function checkBranchName(root: string, branch: string): Promise<string> {
  try {
    return await git(root, ['check-ref-format', '--branch', branch], 5000)
  } catch {
    throw new GitError(`“${branch}” isn’t a branch name git accepts.`)
  }
}

/** Makes `branch` from what `root` has checked out, in a new worktree at `dir`. */
export async function addWorktree(root: string, dir: string, branch: string): Promise<void> {
  await git(root, ['worktree', 'add', '-b', branch, dir], 60_000)
}

/** What runs before a worktree is removed: the terminals feature ends the shells in it and waits for them to go. */
let beforeRemoval: ((dir: string) => Promise<void>) | null = null

/**
 * Has `wait` run before every worktree removal. The window closes a session's
 * panes without waiting for their shells to exit, and on Windows git can't
 * delete a folder a process is still in.
 */
export function onWorktreeRemoval(wait: (dir: string) => Promise<void>): void {
  beforeRemoval = wait
}

/** Whether a terminal in a folder printed lately: the terminals feature answers, for every window. */
let activity: ((dir: string, withinMs: number) => boolean) | null = null

/** Has the terminals feature say whether a shell in a folder printed in the last `withinMs` (ptyManager `activeIn`). */
export function onTerminalActivity(ask: (dir: string, withinMs: number) => boolean): void {
  activity = ask
}

/** A terminal in `dir` printed in the last `withinMs`; false before the terminals feature has started. */
export function terminalsActiveIn(dir: string, withinMs: number): boolean {
  return activity?.(dir, withinMs) ?? false
}

/**
 * Removes the worktree at `dir`. Never forced: git refuses when it has
 * changes nobody committed, and that refusal is what the user is told.
 */
export async function removeWorktree(root: string, dir: string): Promise<void> {
  // Git's own refusal comes only after the shells are ended: asked first, a
  // folder that stays keeps its agents running.
  const pending = await git(dir, ['status', '--porcelain'], 15_000).catch(() => '')
  if (pending) throw new GitError('it has changes nobody committed. Commit or discard them first.')
  await beforeRemoval?.(dir).catch(() => undefined)
  await git(root, ['worktree', 'remove', dir], 60_000)
}

/**
 * Whether a working tree whose top is `top` should be ignored for `dir`: it
 * holds the home folder (the home folder itself put under git, for dotfiles
 * or by an accidental `git init`) and `dir` is a folder inside it. Taken at
 * its word, every project in the home folder that isn't a repository of its
 * own became one project, named after the home folder, on its branch.
 */
export function homeRepoFor(top: string, dir: string, home: string): boolean {
  const t = path.resolve(top)
  const h = path.resolve(home)
  const holdsHome = t === h || h.startsWith(t.endsWith(path.sep) ? t : t + path.sep)
  return holdsHome && path.resolve(dir) !== t
}

/** The repository `dir` belongs to as a project: `repoInfo`, except that a home-folder repository doesn't count for the folders in it. */
export async function projectRepo(dir: string, home: string): Promise<RepoInfo | null> {
  const info = await repoInfo(dir)
  return info && homeRepoFor(info.top, dir, home) ? null : info
}

/** The `origin` remote's URL, or null when there is none. */
export async function remoteUrl(dir: string): Promise<string | null> {
  try {
    return (await git(dir, ['remote', 'get-url', 'origin'], 5000)) || null
  } catch {
    return null
  }
}

/** Fetches `refspec` from origin into `root` (a pull request's head, a base branch). */
export async function fetchOrigin(root: string, refspec: string): Promise<void> {
  await git(root, ['fetch', '--quiet', 'origin', refspec], 120_000)
}

/** A worktree at `dir` on `ref`, on no branch: for reading a pull request, not for working on it. */
export async function addDetachedWorktree(root: string, dir: string, ref: string): Promise<void> {
  await git(root, ['worktree', 'add', '--detach', dir, ref], 60_000)
}

/** Moves an existing worktree to `ref`, on no branch. Never forced: changes made there stop it. */
export async function checkoutDetached(dir: string, ref: string): Promise<void> {
  await git(dir, ['checkout', '--detach', ref], 60_000)
}

/** The repository's own .git folder (shared by every worktree), for its info/exclude. */
export async function commonDir(dir: string): Promise<string> {
  return path.resolve(dir, await git(dir, ['rev-parse', '--path-format=absolute', '--git-common-dir'], 5000))
}

/** A worktree at `dir` on a branch that already exists. */
export async function addWorktreeOn(root: string, dir: string, branch: string): Promise<void> {
  await git(root, ['worktree', 'add', dir, branch], 60_000)
}

/** Nothing uncommitted in the working tree at `dir`, new files included; false when git can't say. */
export async function isClean(dir: string): Promise<boolean> {
  try {
    return (await git(dir, ['status', '--porcelain'], 15_000)) === ''
  } catch {
    return false
  }
}

/** The repository at `dir` has the commit `oid`. */
export async function hasCommit(dir: string, oid: string): Promise<boolean> {
  try {
    await git(dir, ['cat-file', '-e', `${oid}^{commit}`], 5000)
    return true
  } catch {
    return false
  }
}

/** The last commit at `dir` is `oid` or comes before it: nothing is committed there that `oid` lacks. */
export async function headWithin(dir: string, oid: string): Promise<boolean> {
  try {
    await git(dir, ['merge-base', '--is-ancestor', 'HEAD', oid], 15_000)
    return true
  } catch {
    return false
  }
}
