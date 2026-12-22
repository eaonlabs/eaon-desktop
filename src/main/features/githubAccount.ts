import { shell } from 'electron'
import type { GithubAccountStatus, GithubSignInResult } from '@shared/githubAccount'
import { noteGithubAccountChanged } from '../gatewayGithub'
import { githubAccount, githubSignInAvailable, signInToGithub, signOutOfGithub } from '../githubAccount'
import type { Feature } from './types'

/**
 * Eaon's own GitHub sign-in (githubAccount.ts), for the gateway's models that
 * ask who someone is on GitHub when the GitHub CLI isn't there to say. Started
 * from a failed reply's "Sign in with GitHub" or Settings → Model providers →
 * Eaon Lite. The token never reaches the pages: they see who is signed in and,
 * while a sign-in runs, the code to type.
 *
 * Channels (all under `github-account:`): `status`, `sign-in`, `cancel`,
 * `sign-out`, `open`, and the `status` event pushed whenever it changes.
 */

let running: { controller: AbortController; status: GithubAccountStatus } | null = null

function idle(): GithubAccountStatus {
  const account = githubAccount()
  return { available: githubSignInAvailable(), signedIn: Boolean(account), ...(account?.login ? { login: account.login } : {}), state: 'idle' }
}

const current = (): GithubAccountStatus => running?.status ?? idle()

export const githubAccountFeature: Feature = {
  id: 'github-account',

  register({ ipcMain, send }) {
    const publish = (status: GithubAccountStatus): void => send('github-account:status', status)

    ipcMain.handle('github-account:status', (): GithubAccountStatus => current())

    /** Resolves when the sign-in finishes, fails or is cancelled; meanwhile the code goes out in status events. */
    ipcMain.handle('github-account:sign-in', async (): Promise<GithubSignInResult> => {
      running?.controller.abort()
      const entry = { controller: new AbortController(), status: { ...idle(), state: 'pending' as const } }
      running = entry
      publish(entry.status)
      try {
        // The code page opens from the page once the person has seen the code, as Copilot's does.
        const { login } = await signInToGithub((prompt) => {
          if (!prompt.code) return
          entry.status = { ...entry.status, prompt: { url: prompt.url, code: prompt.code, ...(prompt.message ? { message: prompt.message } : {}) } }
          if (running === entry) publish(entry.status)
        }, entry.controller.signal)
        noteGithubAccountChanged()
        if (running === entry) running = null
        publish(current())
        return { ok: true, ...(login ? { login } : {}) }
      } catch (error) {
        const cancelled = entry.controller.signal.aborted
        const message = error instanceof Error ? error.message : String(error)
        // Cancelled, or another sign-in took its place: nothing to say.
        if (cancelled || running !== entry) {
          if (running === entry) running = null
          publish(current())
          return { ok: false }
        }
        running = null
        publish({ ...idle(), state: 'error', error: message })
        return { ok: false, error: message }
      }
    })

    ipcMain.handle('github-account:cancel', () => running?.controller.abort())

    ipcMain.handle('github-account:sign-out', (): GithubAccountStatus => {
      running?.controller.abort()
      running = null
      signOutOfGithub()
      noteGithubAccountChanged()
      const status = idle()
      publish(status)
      return status
    })

    /** Opens the page the running sign-in's code goes on; nothing else, whatever the page asks. */
    ipcMain.handle('github-account:open', async () => {
      const url = running?.status.prompt?.url
      if (!url) return
      const parsed = new URL(url)
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') await shell.openExternal(parsed.href)
    })
  },

  dispose() {
    running?.controller.abort()
    running = null
  }
}
