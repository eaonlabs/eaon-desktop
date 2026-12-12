import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'
import { app } from 'electron'
import type { Feature } from './types'
import { store } from '../store'
import { RecentFolders } from './eaonCode/recents'
import { SessionBook, type SavedSessions } from './ade/sessions'
import { allConversations, conversationsIn } from './ade/conversations'
import { adeHistory } from './ade/history'
import { changes, fetchOrigin, hasCommit, headWithin, isClean, projectRepo, terminalsActiveIn } from './ade/git'
import { mergedVerdict, QUIET_FOR_MS, type MergedVerdict } from '@shared/adeCleanup'
import { allowFolders, allowed } from './workspaceFiles'
import { HostBook } from './ade/hosts'
import { makeRunner } from './ade/runner'
import { resolveRemoteFolder } from './ade/ssh'
import {
  abortMerge,
  baseBranches,
  branchPullRequests,
  checkLog,
  prFeedback,
  commitAll,
  createPullRequest,
  finishMerge,
  markResolved,
  mergePullRequest,
  pullRequestText,
  push,
  readConflictFile,
  reviewState,
  updateFromBase,
  writeConflictFile
} from './ade/review'
import { parseChanges, type AdeChanges, type AdeConversation, type AdeImportCandidate, type AdeSession, type NewSessionRequest } from '@shared/adeSessions'
import { hostLabel, isRemote, remoteCwd, type ManualHostInput, type NewRemoteSessionRequest, type NewRemoteSessionResult, type RemoteFolderResult } from '@shared/adeRemote'
import type { TerminalLayout } from '@shared/terminals'
import type { BranchPr } from '@shared/adeReview'

/**
 * The ADE's sessions (see `shared/adeSessions.ts`): the list, making one on a
 * branch of its own, opening one, the conversations filed for its folder, and
 * importing the folders Claude Code and Codex have conversations in.
 */

const FILE = 'ade-sessions.json'
/** The terminals feature's saved grid, per folder: the folders that had terminals before sessions. */
const LAYOUT_FILE = 'ade-terminals.json'
/** A project's pull requests, once asked, are given again for this long. */
const BRANCH_PRS_FOR_MS = 30_000

/** Where new sessions' worktrees go: Eaon's own folder in the home folder, where the user can find them. */
export const worktreesRoot = (): string => path.join(os.homedir(), 'Eaon', 'worktrees')

const text = (value: unknown, what: string): string => {
  if (typeof value !== 'string' || !value.trim() || value.length > 4096) throw new Error(`Expected ${what}.`)
  return value
}

const isDir = (dir: string): boolean => {
  try {
    return fs.statSync(dir).isDirectory()
  } catch {
    return false
  }
}

/** SSH hosts: ~/.ssh/config's, then the ones added in Eaon. */
export const sshHosts = new HostBook({
  load: () => store.getJson<unknown>('ade-ssh-hosts.json', []),
  save: (list) => store.setJson('ade-ssh-hosts.json', list)
})
/** git and gh in a session's folder, here or over SSH. */
const run = makeRunner(sshHosts)

/** The branch of a folder on an SSH host, and whether it is in a repository; null when the host can't say. */
async function remoteRepo(cwd: string): Promise<{ branch: string | null; repo: boolean } | null> {
  const inside = await run(cwd, 'git', ['rev-parse', '--is-inside-work-tree'], 15_000)
  if (inside.code === null) return null
  if (!inside.ok) return { branch: null, repo: false }
  const branch = await run(cwd, 'git', ['symbolic-ref', '--quiet', '--short', 'HEAD'], 15_000)
  return { branch: branch.ok ? branch.stdout.trim() || null : null, repo: true }
}

/** Uncommitted changes in a session's folder, here or on its host. */
export async function changesIn(cwd: string): Promise<AdeChanges | null> {
  if (!isRemote(cwd)) return changes(cwd)
  const [numstat, untracked] = await Promise.all([
    run(cwd, 'git', ['diff', 'HEAD', '--numstat', '--no-renames'], 15_000),
    run(cwd, 'git', ['ls-files', '--others', '--exclude-standard'], 15_000)
  ])
  return numstat.ok && untracked.ok ? parseChanges(numstat.stdout, untracked.stdout) : null
}

let book: SessionBook | null = null

/** The ADE's sessions, for the features that make them (pull request reviews, Linear issues). */
export function adeSessions(): SessionBook {
  return sessions()
}

/** Folders the ADE knows: every session's project, then the recent ones. */
export function knownProjects(): string[] {
  const recents = RecentFolders.at(app.getPath('userData')).list()
  return [...new Set([...sessions().list().map((s) => s.project), ...recents])]
}

function sessions(): SessionBook {
  if (!book) {
    book = new SessionBook({
      load: () => store.getJson<SavedSessions>(FILE, { sessions: [] }),
      save: (value) => store.setJson(FILE, value),
      now: Date.now,
      worktreesRoot,
      remoteRepo
    })
  }
  return book
}

/** Makes `cwd` the folder the ADE reopens at launch, and its project a recent one. */
function remember(recents: RecentFolders, session: AdeSession): string[] {
  // Recents are folders the folder picker can open here; a folder on another machine isn't one.
  const list = isRemote(session.cwd) ? recents.list() : recents.add(session.project)
  const settings = store.getSettings().eaonCode
  if (settings.lastCwd !== session.cwd) store.patchSettings({ eaonCode: { ...settings, lastCwd: session.cwd } })
  return list
}

/**
 * What Import found: the folders of the conversations that ran in the ADE's
 * own terminals (ade/history.ts), with their project and branch, newest
 * first. Not every folder Claude Code or Codex was ever used in: that brought
 * back sessions long closed, for work that was never in the ADE.
 */
async function importCandidates(): Promise<AdeImportCandidate[]> {
  const history = await adeHistory()
  const byFolder = new Map<string, AdeConversation[]>()
  for (const conversation of await allConversations()) {
    if (!history.has(conversation.agent, conversation.id)) continue
    const cwd = path.resolve(conversation.cwd)
    const list = byFolder.get(cwd) ?? []
    list.push(conversation)
    byFolder.set(cwd, list)
  }
  const out: AdeImportCandidate[] = []
  for (const [cwd, conversations] of byFolder) {
    // A folder deleted since (a temporary checkout, an old worktree) has nothing to open.
    if (!isDir(cwd)) continue
    // A session the user removed stays removed.
    if (sessions().isClosed(cwd)) continue
    const repo = await projectRepo(cwd, os.homedir())
    out.push({ cwd, project: repo ? repo.root : cwd, branch: repo?.branch ?? null, conversations, already: Boolean(sessions().byCwd(cwd)) })
  }
  return out.sort((a, b) => (b.conversations[0]?.touched ?? 0) - (a.conversations[0]?.touched ?? 0))
}

export const adeFeature: Feature = {
  id: 'ade-sessions',
  register: ({ ipcMain }) => {
    const recents = RecentFolders.at(app.getPath('userData'))

    // The ADE's dock shows a session's files, diff and pull request: its folder and its project, on this computer.
    allowFolders(() => [...sessions().list().map((s) => s.cwd), ...knownProjects()])

    ipcMain.handle('ade:sessions', async () => {
      const book = sessions()
      if (!book.adopted) {
        const layout = store.getJson<TerminalLayout>(LAYOUT_FILE, {})
        const withPanes = Object.entries(layout ?? {})
          .filter(([, panes]) => Array.isArray(panes) && panes.length > 0)
          .map(([cwd]) => cwd)
        const last = store.getSettings().eaonCode.lastCwd
        await book.adopt([...new Set([...(last ? [last] : []), ...withPanes, ...recents.list()])])
      }
      return book.refresh()
    })

    ipcMain.handle('ade:create', (_e, req: NewSessionRequest) =>
      sessions().create({
        project: text(req?.project, 'a project folder'),
        title: text(req?.title, 'a name'),
        ...(typeof req?.branch === 'string' && req.branch.trim() ? { branch: req.branch } : {})
      })
    )

    ipcMain.handle('ade:remove', async (_e, id: unknown, options?: { deleteWorktree?: unknown }) => {
      const removed = sessions().get(text(id, 'a session'))
      const result = await sessions().remove(text(id, 'a session'), { deleteWorktree: options?.deleteWorktree === true })
      // The ADE reopens its last folder at launch, which would make the session again.
      const settings = store.getSettings().eaonCode
      if (result.ok && removed && settings.lastCwd && path.resolve(settings.lastCwd) === path.resolve(removed.cwd)) {
        store.patchSettings({ eaonCode: { ...settings, lastCwd: null } })
      }
      return result
    })

    ipcMain.handle('ade:rename', (_e, id: unknown, title: unknown) => sessions().rename(text(id, 'a session'), typeof title === 'string' ? title.slice(0, 200) : ''))

    // Opening a session: its folder is the ADE's, and its project is a recent one.
    ipcMain.handle('ade:open', (_e, id: unknown) => {
      const session = sessions().get(text(id, 'a session'))
      if (!session) throw new Error('That session isn’t in the ADE any more.')
      return remember(recents, session)
    })

    // A folder opened from the picker or the recents: its own session, made if it has none.
    ipcMain.handle('ade:open-folder', async (_e, folder: unknown) => {
      const dir = path.resolve(text(folder, 'a folder'))
      if (!isDir(dir)) throw new Error(`${dir} isn’t a folder Eaon can open.`)
      const session = await sessions().ensureFolder(dir)
      return { session, recents: remember(recents, session) }
    })

    // Claude Code and Codex file conversations on the machine they ran on; a remote session's aren't here.
    ipcMain.handle('ade:conversations', (_e, cwd: unknown) => (isRemote(text(cwd, 'a folder')) ? [] : conversationsIn(text(cwd, 'a folder'))))
    ipcMain.handle('ade:changes', (_e, cwd: unknown) => changesIn(text(cwd, 'a folder')))

    // SSH hosts and sessions on them.
    ipcMain.handle('ade:hosts', () => sshHosts.list())
    ipcMain.handle('ade:add-host', (_e, input: ManualHostInput) => sshHosts.add(input ?? { hostname: '' }))
    ipcMain.handle('ade:remove-host', (_e, id: unknown) => sshHosts.remove(text(id, 'a host')))
    ipcMain.handle('ade:create-remote', async (_e, req: NewRemoteSessionRequest): Promise<NewRemoteSessionResult> => {
      const host = await sshHosts.find(text(req?.hostId, 'a host'))
      if (!host) return { ok: false, error: 'Pick a host first.' }
      const folder = await resolveRemoteFolder(host, typeof req.path === 'string' ? req.path : '~')
      if (!folder.ok) return folder
      const cwd = remoteCwd(host.id, folder.path)
      const repo = await remoteRepo(cwd)
      const title = typeof req.title === 'string' && req.title.trim() ? req.title.trim().slice(0, 200) : null
      // A cloud environment's copy: filed under the project here, keeping where it came from for Bring back.
      const place = req.place && req.place.folder === cwd && typeof req.place.source === 'string' && !isRemote(req.place.source) ? req.place : null
      return {
        ok: true,
        session: sessions().addRemote({ cwd, host: hostLabel(host), title, branch: repo?.branch ?? null, repo: repo?.repo ?? false, ...(place ? { project: place.source, place } : {}) })
      }
    })

    // A folder on a host for a Chat project: checked and made absolute, with no session made for it.
    ipcMain.handle('ade:resolve-remote', async (_e, req: NewRemoteSessionRequest): Promise<RemoteFolderResult> => {
      const host = await sshHosts.find(text(req?.hostId, 'a host'))
      if (!host) return { ok: false, error: 'Pick a host first.' }
      const folder = await resolveRemoteFolder(host, typeof req.path === 'string' ? req.path : '~')
      return folder.ok ? { ok: true, cwd: remoteCwd(host.id, folder.path), label: hostLabel(host) } : folder
    })

    // Review: only ever in a session's own folder, or the folder Chat's agent works in (its Git panel).
    const sessionCwd = async (cwd: unknown): Promise<string> => {
      const dir = text(cwd, 'a folder')
      if (sessions().byCwd(dir)) return dir
      if (await allowed(dir).then(() => true, () => false)) return dir
      throw new Error('That folder isn’t one of the ADE’s sessions.')
    }
    ipcMain.handle('ade:review', async (_e, cwd: unknown) => reviewState(run, await sessionCwd(cwd)))
    // The sidebar asks once per project every few minutes, from every window: one gh for all of them.
    const branchPrs = new Map<string, { at: number; prs: Promise<Record<string, BranchPr> | null> }>()
    const projectPrs = (dir: string): Promise<Record<string, BranchPr> | null> => {
      const kept = branchPrs.get(dir)
      if (kept && Date.now() - kept.at < BRANCH_PRS_FOR_MS) return kept.prs
      const prs = branchPullRequests(run, dir).catch(() => null)
      branchPrs.set(dir, { at: Date.now(), prs })
      return prs
    }
    ipcMain.handle('ade:branch-prs', async (_e, cwd: unknown) => projectPrs(await sessionCwd(cwd)))
    // Settings → ADE → "Clean up merged worktrees": whether a session's worktree is merged and safe to remove
    // (shared/adeCleanup.ts). The window removes it as Remove session would, terminals first.
    ipcMain.handle('ade:merged', async (_e, id: unknown): Promise<MergedVerdict> => {
      const session = sessions().get(text(id, 'a session'))
      if (!session) return { merged: false, why: 'That session isn’t in the ADE any more.' }
      if (isRemote(session.cwd) || !isDir(session.cwd)) return { merged: false, why: 'Its folder isn’t on this computer.' }
      return mergedVerdict(session, {
        prs: () => projectPrs(isDir(session.project) ? session.project : session.cwd),
        clean: () => isClean(session.cwd),
        has: (oid) => hasCommit(session.cwd, oid),
        fetchPr: (pr) => fetchOrigin(session.cwd, `pull/${pr}/head`),
        within: (oid) => headWithin(session.cwd, oid),
        active: () => terminalsActiveIn(session.cwd, QUIET_FOR_MS)
      })
    })
    ipcMain.handle('ade:commit', async (_e, cwd: unknown, message: unknown) => commitAll(run, await sessionCwd(cwd), typeof message === 'string' ? message.slice(0, 20_000) : ''))
    ipcMain.handle('ade:push', async (_e, cwd: unknown) => push(run, await sessionCwd(cwd)))
    /** A branch name to hand git or gh: never something they would read as an option. */
    const branchName = (value: unknown): string | undefined =>
      typeof value === 'string' && /^[\w.][\w./-]{0,250}$/.test(value) && !value.includes('..') ? value : undefined
    /** A path in the repository, as git lists it: relative, never climbing out. */
    const repoPath = (value: unknown): string => {
      const file = text(value, 'a file')
      if (file.startsWith('/') || file.startsWith('-') || file.split(/[\\/]/).includes('..')) throw new Error('Expected a file in the repository.')
      return file
    }
    ipcMain.handle('ade:create-pr', async (_e, cwd: unknown, req: { title?: unknown; body?: unknown; draft?: unknown; base?: unknown }) =>
      createPullRequest(run, await sessionCwd(cwd), {
        title: typeof req?.title === 'string' ? req.title.slice(0, 500) : '',
        body: typeof req?.body === 'string' ? req.body.slice(0, 60_000) : '',
        draft: req?.draft === true,
        base: branchName(req?.base)
      })
    )
    ipcMain.handle('ade:base-branches', async (_e, cwd: unknown) => baseBranches(run, await sessionCwd(cwd)))
    ipcMain.handle('ade:pr-from-commits', async (_e, cwd: unknown, base: unknown) => {
      const name = branchName(base)
      return name ? pullRequestText(run, await sessionCwd(cwd), name) : { error: 'Pick a branch to compare with.' }
    })
    ipcMain.handle('ade:check-log', async (_e, cwd: unknown, check: { url?: unknown; name?: unknown; workflow?: unknown }) =>
      checkLog(run, await sessionCwd(cwd), {
        url: typeof check?.url === 'string' && /^https:\/\//.test(check.url) ? check.url : null,
        name: typeof check?.name === 'string' ? check.name.slice(0, 300) : '',
        workflow: typeof check?.workflow === 'string' ? check.workflow.slice(0, 300) : ''
      })
    )
    ipcMain.handle('ade:pr-feedback', async (_e, cwd: unknown, url: unknown) => prFeedback(run, await sessionCwd(cwd), url))
    ipcMain.handle('ade:update-from-base', async (_e, cwd: unknown) => updateFromBase(run, await sessionCwd(cwd)))
    ipcMain.handle('ade:conflict-file', async (_e, cwd: unknown, file: unknown) => readConflictFile(run, await sessionCwd(cwd), repoPath(file)))
    ipcMain.handle('ade:write-conflict-file', async (_e, cwd: unknown, file: unknown, content: unknown) => {
      if (typeof content !== 'string' || content.length > 20_000_000) throw new Error('Expected the file’s text.')
      return writeConflictFile(run, await sessionCwd(cwd), repoPath(file), content)
    })
    ipcMain.handle('ade:mark-resolved', async (_e, cwd: unknown, file: unknown) => markResolved(run, await sessionCwd(cwd), repoPath(file)))
    ipcMain.handle('ade:finish-merge', async (_e, cwd: unknown) => finishMerge(run, await sessionCwd(cwd)))
    ipcMain.handle('ade:abort-merge', async (_e, cwd: unknown) => abortMerge(run, await sessionCwd(cwd)))
    ipcMain.handle('ade:merge', async (_e, cwd: unknown, method: unknown) =>
      mergePullRequest(run, await sessionCwd(cwd), method === 'merge' || method === 'rebase' ? method : 'squash')
    )
    ipcMain.handle('ade:import-scan', () => importCandidates())
    ipcMain.handle('ade:import', (_e, folders: unknown) => {
      const list = (Array.isArray(folders) ? folders : [])
        .filter((f): f is { cwd: string; at: number } => typeof f?.cwd === 'string' && typeof f?.at === 'number')
        .slice(0, 500)
      return sessions().importFolders(list)
    })
    // With the home folder as ~, for reading: the same paths the session's folders get.
    ipcMain.handle('ade:worktrees-root', () => ({ path: worktreesRoot(), home: os.homedir() }))
  }
}

/** What Eaon Remote (features/rc) reads about the ADE's sessions. */
export const adeForRemote = {
  // Archived sessions are out of the way, here as in the sidebar.
  list: (): AdeSession[] => sessions().list().filter((s) => s.archivedAt === undefined),
  changes: changesIn
}
