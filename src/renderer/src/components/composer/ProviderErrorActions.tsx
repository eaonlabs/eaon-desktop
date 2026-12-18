import { useState, type JSX } from 'react'
import type { ProviderIssue } from '@shared/providers'
import { useApp } from '../../state/store'
import { CLIPBOARD_FAILED, copyText } from '../../lib/clipboard'
import { notify } from '../Notice'
import { GithubSignInProgress, useGithubAccount } from '../GithubSignIn'
import { actionLabel } from './ModelPicker'
import { useSetupAction } from './setupActions'

/**
 * The fix for a failed reply, under its error: "Sign in again" for an
 * expired session, "Fix key" for a rejected one, "Choose a model" when the
 * model is gone, "Try again" for a passing failure, and "Copy details" with
 * the provider's own words (secrets already scrubbed in main).
 *
 * A failure with no known fix (an error nothing recognised, or one saved
 * before failures carried an issue) still offers Try again: a reply that
 * failed before saying anything has no action bar to ask again from.
 */
export function ProviderErrorActions({ issue, retryId }: { issue: ProviderIssue | undefined; retryId: string | null }): JSX.Element | null {
  const runAction = useSetupAction()
  const openModelMenu = useApp((s) => s.openModelMenu)
  const retryReply = useApp((s) => s.retryReply)
  const onRetry = retryId ? () => retryReply(retryId) : undefined
  const [copied, setCopied] = useState(false)
  const action = issue?.action ?? (onRetry ? 'retry' : null)
  const run = (): void => {
    if (action === 'retry') onRetry?.()
    else if (action === 'choose-model') openModelMenu()
    // Stars it through the GitHub CLI and asks again; without the CLI its page opens to star there.
    else if (action === 'star-repo')
      void window.api.star.answer('star').then((result) => {
        if (result?.starred) onRetry?.()
        else notify('Star Eaon on the page that opened, then try again.')
      })
    else if (action) runAction(action, issue?.providerId ?? null)
  }
  const showAction = action && (action !== 'retry' || onRetry)
  const detail = issue?.detail
  if (!showAction && !detail) return null
  return (
    <span className="msg__error-actions">
      {/* Signs in right here, with the code under the error, and asks again once it's done. */}
      {action === 'github-sign-in' ? (
        <GithubSignInAction onRetry={onRetry} />
      ) : (
        showAction && (
          <button className="btn btn--sm" onClick={run}>
            {actionLabel(action)}
          </button>
        )
      )}
      {detail && (
        <button
          className="btn btn--sm btn--ghost"
          onClick={() =>
            // The clipboard refuses while the window isn't focused; that says so rather than doing nothing.
            void copyText(detail).then((ok) => {
              if (!ok) return notify(CLIPBOARD_FAILED, 'error')
              setCopied(true)
              setTimeout(() => setCopied(false), 1500)
            })
          }
        >
          {copied ? 'Copied' : 'Copy details'}
        </button>
      )}
    </span>
  )
}

/**
 * "Sign in with GitHub" for an Eaon Lite model that asks who you are on
 * GitHub, without the GitHub CLI: Eaon's own sign-in, its code shown under the
 * error, and the reply asked for again once GitHub says yes.
 */
function GithubSignInAction({ onRetry }: { onRetry: (() => void) | undefined }): JSX.Element {
  const status = useGithubAccount()
  const [started, setStarted] = useState(false)
  const start = (): void => {
    setStarted(true)
    void window.api.githubAccount.signIn().then((result) => {
      setStarted(false)
      if (result.ok) {
        if (onRetry) onRetry()
        else notify(result.login ? `Signed in to GitHub as ${result.login}. Try again.` : 'Signed in to GitHub. Try again.')
      } else if (result.error) notify(result.error, 'error')
    })
  }
  if (started && status?.state === 'pending')
    return (
      <span className="msg__error-signin">
        <GithubSignInProgress status={status} />
      </span>
    )
  return (
    <button className="btn btn--sm" disabled={started} onClick={start}>
      {actionLabel('github-sign-in')}
    </button>
  )
}
