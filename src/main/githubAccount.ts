import type { ProviderAuthPrompt } from '@shared/providers'
import { githubDeviceToken } from './providers/oauth/githubDevice'
import { tokenStore } from './providers/oauth/shared'
import { providerFetch } from './providers/safeFetch'

/**
 * Eaon's own GitHub sign-in, for people without the GitHub CLI. The gateway's
 * models that ask who someone is on GitHub (a star on Eaon's repository, an
 * account old enough) need a GitHub token to check it with
 * (gatewayGithub.ts); the GitHub CLI's is used when it's there, and this is
 * where one comes from when it isn't.
 *
 * GitHub's device flow, as `gh auth login` runs it: Eaon shows a code, the
 * person types it at github.com/login/device and approves Eaon, and GitHub
 * hands Eaon a token. It asks for no scopes, so the token reads only what is
 * public (who they are, what they starred) and can change nothing on their
 * account. It is kept in the encrypted vault, so the gateway's day-long pass
 * renews without asking again; signing out deletes it.
 */

/**
 * The client id of Eaon's GitHub OAuth app, with its device flow switched on.
 * Public, not a secret (a device flow needs none). Empty until the app is
 * registered: then Eaon offers no sign-in of its own, and a model that asks
 * for GitHub uses the GitHub CLI's account, as before.
 */
export const EAON_GITHUB_CLIENT_ID = ''

const USER_AGENT = 'Eaon-Desktop'

/** The client id in use; EAON_GITHUB_CLIENT_ID unless the environment names another (a test's, or a build before registration). */
export const githubClientId = (): string => process.env.EAON_GITHUB_CLIENT_ID?.trim() || EAON_GITHUB_CLIENT_ID

/** github.com and its API, or stand-ins for them in tests. */
const webBase = (): string => process.env.EAON_GITHUB_WEB_URL?.trim() || 'https://github.com'
const apiBase = (): string => (process.env.EAON_GITHUB_API_URL?.trim() || 'https://api.github.com').replace(/\/+$/, '')

interface Account {
  token: string
  login: string
}

const store = tokenStore<Account>('github-account')

/** Whether Eaon can sign in to GitHub itself. */
export const githubSignInAvailable = (): boolean => Boolean(githubClientId())

/** Who Eaon's own GitHub sign-in is, or null when nobody signed in through it. */
export function githubAccount(): { login: string } | null {
  const account = store.get()
  return account ? { login: account.login } : null
}

/** The signed-in account's token, for the gateway's sign-in only. */
export const githubAccountToken = (): string | null => store.get()?.token || null

/** Signs in through GitHub's device flow and keeps the token. `onPrompt` gets the code to show. */
export async function signInToGithub(onPrompt: (prompt: ProviderAuthPrompt) => void, signal: AbortSignal): Promise<{ login: string }> {
  const clientId = githubClientId()
  if (!clientId) throw new Error('This copy of Eaon can’t sign in to GitHub itself. Sign in with the GitHub CLI (gh auth login) instead.')
  const token = await githubDeviceToken({
    clientId,
    scope: '',
    userAgent: USER_AGENT,
    message: 'Enter this code on GitHub to sign in to Eaon.',
    onPrompt,
    signal,
    web: webBase()
  })
  // Who it is, for Settings; the sign-in stands without it.
  let login = ''
  try {
    const response = await providerFetch(`${apiBase()}/user`, {
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'User-Agent': USER_AGENT },
      signal: AbortSignal.any([signal, AbortSignal.timeout(8000)])
    })
    if (response.ok) {
      const found = ((await response.json()) as { login?: unknown }).login
      if (typeof found === 'string' && /^[A-Za-z0-9-]{1,39}$/.test(found)) login = found
    } else await response.body?.cancel().catch(() => {})
  } catch {
    /* shown as "signed in" without a name */
  }
  store.set({ token, login })
  return { login }
}

/** Forgets the account and its token. GitHub keeps Eaon listed under Settings → Applications until the person revokes it there. */
export function signOutOfGithub(): void {
  store.set(null)
}

/** The gateway turned this token down (revoked on GitHub, say): forgotten, so the next sign-in asks afresh. */
export function forgetGithubToken(token: string): void {
  if (store.get()?.token === token) store.set(null)
}
