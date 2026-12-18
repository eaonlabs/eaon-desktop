import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { findGh } from './ghCli'
import { forgetGithubToken, githubAccountToken } from './githubAccount'

/**
 * Who someone is on GitHub, for the gateway's models that ask (gateway.eaon.dev
 * → Models → Who can use it: a GitHub account, a star on Eaon's repository, an
 * account old enough).
 *
 * The token comes from Eaon's own GitHub sign-in when the person used it
 * (githubAccount.ts), or else from the GitHub CLI they already signed in (as
 * the Pull requests page and the star popup use). Only when the gateway
 * answers that a model needs GitHub does Eaon send that token, once, to the
 * gateway's POST /v1/eaon/github. The gateway asks GitHub who it is and what
 * they starred, keeps that answer (never the token), and hands back a pass
 * that lasts a day. The pass goes with each request to the gateway after
 * that, in X-Eaon-GitHub, and the token is not sent again until the pass runs
 * out.
 */

export const GITHUB_PASS_HEADER = 'X-Eaon-GitHub'

/** The gateway's answers that a GitHub sign-in may fix: none yet, or one from before a star. */
const FIXABLE = /"code"\s*:\s*"(github_required|star_required)"/

/** A request to the gateway that a sign-in may get past, by its answer. Reads a copy; the answer itself is left whole. */
export async function needsGithub(response: Response): Promise<'github_required' | 'star_required' | null> {
  if (response.status !== 403) return null
  try {
    return ((await response.clone().text()).match(FIXABLE)?.[1] as 'github_required' | 'star_required' | undefined) ?? null
  } catch {
    return null
  }
}

export type LinkOutcome = { ok: true; login: string } | { ok: false; reason: 'no-gh' | 'not-signed-in' | 'refused' | 'failed' }

/**
 * The person's GitHub token and where it came from: Eaon's own sign-in or the
 * GitHub CLI. `no-gh` with neither, `not-signed-in` when the CLI has none. Run
 * as a function so tests can stand in.
 */
export type TokenSource = () => Promise<{ token: string; from?: 'eaon' | 'gh' } | { reason: 'no-gh' | 'not-signed-in' }>

const exec = promisify(execFile)

export const ghToken: TokenSource = async () => {
  const gh = findGh()
  if (!gh) return { reason: 'no-gh' }
  try {
    // windowsHide: a console window would flash otherwise.
    const { stdout } = await exec(gh, ['auth', 'token'], { timeout: 10_000, windowsHide: true })
    const token = stdout.trim()
    return /^[A-Za-z0-9_]{20,255}$/.test(token) ? { token, from: 'gh' } : { reason: 'not-signed-in' }
  } catch {
    return { reason: 'not-signed-in' }
  }
}

/** Eaon's own GitHub sign-in first (the person chose that account for this), then the GitHub CLI's. */
export const githubToken: TokenSource = async () => {
  const own = githubAccountToken()
  return own ? { token: own, from: 'eaon' } : ghToken()
}

interface Pass {
  value: string
  expiresAt: number
}

let pass: Pass | null = null
let linking: Promise<LinkOutcome> | null = null
let lastLinkAt = 0
/** Set when the person starred something since the last sign-in, so the next one is worth it at once. */
let starsChanged = false

/** How soon after one sign-in another is asked for, unless a star came in between: a model that wants a star nobody gave shouldn't ask GitHub on every request. */
const RELINK_AFTER_MS = 60_000

/** The pass's header, while it lasts (a minute's margin for the clocks). */
export function githubPassHeaders(now = Date.now()): Record<string, string> {
  return pass && pass.expiresAt - 60_000 > now ? { [GITHUB_PASS_HEADER]: pass.value } : {}
}

/** The pass a request carries now, or '' for none. */
export const currentPass = (now = Date.now()): string => githubPassHeaders(now)[GITHUB_PASS_HEADER] ?? ''

/** Whether a sign-in now could change the answer: one under way, no pass yet, or one older than a star. */
export function worthLinking(why: 'github_required' | 'star_required', now = Date.now()): boolean {
  if (linking || starsChanged) return true
  if (why === 'github_required' && !githubPassHeaders(now)[GITHUB_PASS_HEADER]) return now - lastLinkAt > 5_000
  return now - lastLinkAt > RELINK_AFTER_MS
}

/** The person starred a repository (the star popup, or a model's "Star on GitHub"): the next sign-in should see it. */
export function noteStarChanged(): void {
  starsChanged = true
}

/** Someone signed in to GitHub in Eaon, or out: the pass named the account before, so it goes, and the next request signs in afresh. */
export function noteGithubAccountChanged(): void {
  pass = null
  starsChanged = true
}

/**
 * Signs in with GitHub at the gateway and keeps the pass. One at a time: every
 * request waiting on a sign-in shares it. `post` sends the signed request
 * (providerFetch), so the gateway knows it comes from Eaon.
 */
export function linkGithub(linkUrl: string, post: (url: string, init: RequestInit) => Promise<Response>, tokenSource: TokenSource = githubToken, now: () => number = Date.now): Promise<LinkOutcome> {
  if (linking) return linking
  linking = (async (): Promise<LinkOutcome> => {
    lastLinkAt = now()
    starsChanged = false
    const found = await tokenSource()
    if ('reason' in found) return { ok: false, reason: found.reason }
    let response: Response
    try {
      response = await post(linkUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: found.token }) })
    } catch {
      return { ok: false, reason: 'failed' }
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {})
      // GitHub didn't take Eaon's own token (revoked on github.com): it goes, and "Sign in with GitHub" starts over.
      if (response.status === 401 && found.from === 'eaon') forgetGithubToken(found.token)
      return { ok: false, reason: response.status === 401 || response.status === 403 ? 'refused' : 'failed' }
    }
    try {
      const body = (await response.json()) as { pass?: unknown; expires_at?: unknown; github?: { login?: unknown } }
      if (typeof body.pass !== 'string' || typeof body.expires_at !== 'number') return { ok: false, reason: 'failed' }
      pass = { value: body.pass, expiresAt: body.expires_at * 1000 }
      return { ok: true, login: typeof body.github?.login === 'string' ? body.github.login : '' }
    } catch {
      return { ok: false, reason: 'failed' }
    }
  })().finally(() => {
    linking = null
  })
  return linking
}

/** Where the gateway signs people in with GitHub, beside its /v1 routes. */
export function githubLinkUrl(requestUrl: string): string | null {
  try {
    const url = new URL(requestUrl)
    const at = url.pathname.indexOf('/v1/')
    if (at === -1) return null
    return `${url.origin}${url.pathname.slice(0, at)}/v1/eaon/github`
  } catch {
    return null
  }
}

/** Whether a request is the sign-in itself, which never waits on one. */
export const isGithubLink = (requestUrl: string): boolean => {
  try {
    return new URL(requestUrl).pathname.endsWith('/v1/eaon/github')
  } catch {
    return false
  }
}

/** Tests start from no pass and no recent sign-in. */
export function resetGithubPassForTests(): void {
  pass = null
  linking = null
  lastLinkAt = 0
  starsChanged = false
}
