/**
 * Eaon's own GitHub sign-in (main/githubAccount.ts), as the pages see it: who
 * is signed in and, while a sign-in runs, the code to type on GitHub. The
 * token itself stays in main.
 */
export interface GithubAccountStatus {
  /** Whether Eaon can sign in to GitHub itself: false until its GitHub app is registered. */
  available: boolean
  /** Signed in with Eaon's own GitHub sign-in (not the GitHub CLI). */
  signedIn: boolean
  /** The account, when GitHub said who it is. */
  login?: string
  state: 'idle' | 'pending' | 'error'
  /** While a sign-in runs: the code to type and the page to type it on. */
  prompt?: { url: string; code: string; message?: string }
  /** Why the last sign-in didn't finish. */
  error?: string
}

/** How a sign-in ended: signed in, or not (with why, unless it was cancelled). */
export type GithubSignInResult = { ok: true; login?: string } | { ok: false; error?: string }
