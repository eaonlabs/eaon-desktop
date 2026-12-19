import { ipcRenderer } from 'electron'
import type { GithubAccountStatus, GithubSignInResult } from '@shared/githubAccount'

/**
 * Renderer bridge for the github-account feature: Eaon's own GitHub sign-in.
 * Exposed as `window.api.githubAccount`.
 */
export const githubAccountApi = {
  status: (): Promise<GithubAccountStatus> => ipcRenderer.invoke('github-account:status'),
  /** Starts a sign-in; resolves when it finishes, fails, or is cancelled. The code to type comes in `onStatus`. */
  signIn: (): Promise<GithubSignInResult> => ipcRenderer.invoke('github-account:sign-in'),
  cancel: (): Promise<void> => ipcRenderer.invoke('github-account:cancel'),
  signOut: (): Promise<GithubAccountStatus> => ipcRenderer.invoke('github-account:sign-out'),
  /** Opens GitHub's page for the running sign-in's code. */
  open: (): Promise<void> => ipcRenderer.invoke('github-account:open'),
  onStatus: (handler: (status: GithubAccountStatus) => void): (() => void) => {
    const listener = (_e: unknown, payload: GithubAccountStatus): void => handler(payload)
    ipcRenderer.on('github-account:status', listener)
    return () => ipcRenderer.removeListener('github-account:status', listener)
  }
}
