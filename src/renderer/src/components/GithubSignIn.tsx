import { useEffect, useState, type JSX } from 'react'
import { Copy, ExternalLink, Loader2 } from './icons'
import type { GithubAccountStatus } from '@shared/githubAccount'
import { CLIPBOARD_FAILED, copyText } from '../lib/clipboard'
import { notify } from './Notice'

/**
 * Eaon's own GitHub sign-in (main/githubAccount.ts) as the pages see it, for
 * the Eaon Lite models that ask who someone is on GitHub when the GitHub CLI
 * isn't there: a failed reply's "Sign in with GitHub", and Settings → Model
 * providers → Eaon Lite.
 */
export function useGithubAccount(): GithubAccountStatus | null {
  const [status, setStatus] = useState<GithubAccountStatus | null>(null)
  useEffect(() => {
    let live = true
    void window.api.githubAccount.status().then((next) => {
      if (live) setStatus(next)
    })
    const off = window.api.githubAccount.onStatus(setStatus)
    return () => {
      live = false
      off()
    }
  }, [])
  return status
}

/** A sign-in under way: the code to type on GitHub, a button that copies it and opens the page, and Cancel. */
export function GithubSignInProgress({ status }: { status: GithubAccountStatus }): JSX.Element {
  const prompt = status.prompt
  const [copied, setCopied] = useState(false)
  const copy = async (): Promise<boolean> => {
    if (!prompt) return false
    const ok = await copyText(prompt.code)
    if (!ok) notify(CLIPBOARD_FAILED, 'error')
    setCopied(ok)
    return ok
  }
  return (
    <div className="github-signin" role="group" aria-label="Sign in with GitHub">
      {prompt && (
        <>
          <span className="github-signin__message">{prompt.message ?? 'Enter this code on GitHub.'}</span>
          <span className="github-signin__code">
            <span className="github-signin__code-value">{prompt.code}</span>
            <button className="icon-btn" aria-label="Copy code" onClick={() => void copy()}>
              <Copy size={14} strokeWidth={1.9} />
            </button>
          </span>
        </>
      )}
      <span className="github-signin__waiting" aria-live="polite">
        <Loader2 size={13} strokeWidth={2} className="spinner" />
        {prompt ? (copied ? 'Code copied. Paste it on the page that opened, then approve Eaon.' : 'Waiting for you to enter the code…') : 'Asking GitHub for a code…'}
      </span>
      <span className="github-signin__actions">
        {prompt && (
          <button className="btn btn--sm" onClick={() => void copy().then(() => window.api.githubAccount.open())}>
            Copy code and open GitHub
            <ExternalLink size={12} strokeWidth={2} />
          </button>
        )}
        <button className="btn btn--sm btn--ghost" onClick={() => void window.api.githubAccount.cancel()}>
          Cancel
        </button>
      </span>
    </div>
  )
}
