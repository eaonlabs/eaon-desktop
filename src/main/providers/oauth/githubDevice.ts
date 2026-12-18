import type { ProviderAuthPrompt } from '@shared/providers'
import { providerFetch } from '../safeFetch'
import { abortableSleep } from './shared'

/**
 * GitHub's device flow (RFC 8628), shared by the Copilot sign-in and Eaon's
 * own GitHub sign-in (githubAccount.ts): GitHub hands out a code, the person
 * types it at github.com/login/device and approves the app, and the app,
 * polling all the while, gets a token. A device flow needs only the app's
 * client id, which is public: no secret ships in Eaon.
 */

/** Each request on its own; a hung one must not use up the code's 15 minutes. */
const REQUEST_TIMEOUT_MS = 15_000
/** The most extra wait between polls while GitHub can't be reached. */
const MAX_BACKOFF_MS = 30_000

export interface GithubDeviceOptions {
  clientId: string
  /** Space-separated scopes; empty asks for none (public information only). */
  scope: string
  userAgent: string
  /** Said over the code, in the sign-in UI. */
  message: string
  onPrompt: (prompt: ProviderAuthPrompt) => void
  signal: AbortSignal
  /** github.com, or a stand-in for it in tests. */
  web?: string
}

/** Signs in through the device flow and resolves with the GitHub token. */
export async function githubDeviceToken(options: GithubDeviceOptions): Promise<string> {
  const { clientId, scope, userAgent, message, onPrompt, signal } = options
  const web = (options.web ?? 'https://github.com').replace(/\/+$/, '')
  const headers = { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': userAgent }
  const deviceResponse = await providerFetch(`${web}/login/device/code`, {
    method: 'POST',
    headers,
    body: new URLSearchParams({ client_id: clientId, ...(scope ? { scope } : {}) }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)])
  })
  if (!deviceResponse.ok) throw new Error(`GitHub did not start the sign-in (${deviceResponse.status}).`)
  const device = (await deviceResponse.json().catch(() => ({}))) as {
    device_code?: string
    user_code?: string
    verification_uri?: string
    interval?: number
    expires_in?: number
    error?: string
    error_description?: string
  }
  // An app GitHub doesn't know, or one with its device flow switched off, answers 200 with an error.
  if (device.error === 'device_flow_disabled') throw new Error('Eaon’s GitHub app doesn’t take this sign-in yet.')
  if (!device.device_code || !device.user_code || !device.verification_uri)
    throw new Error(device.error ? `GitHub did not start the sign-in: ${device.error_description ?? device.error}` : 'GitHub returned an unexpected device-code response.')
  // Only ever send the person to an http(s) page.
  const verification = new URL(device.verification_uri)
  if (verification.protocol !== 'https:' && verification.protocol !== 'http:') throw new Error('GitHub returned an unexpected verification page.')

  onPrompt({ url: verification.href, code: device.user_code, message })

  // RFC 8628: poll no faster than `interval` (default 5s); `slow_down` adds 5s.
  let interval = Math.max(1, device.interval ?? 5) * 1000
  const deadline = Date.now() + (device.expires_in ?? 900) * 1000
  // Extra wait after a poll that got no proper answer, doubling to a cap.
  let backoff = 0
  for (;;) {
    if (Date.now() > deadline) throw new Error('The GitHub code expired before it was entered. Try again.')
    await abortableSleep(interval + backoff, signal)
    let response: Response
    let body: { access_token?: string; error?: string; error_description?: string; interval?: number }
    try {
      response = await providerFetch(`${web}/login/oauth/access_token`, {
        method: 'POST',
        headers,
        body: new URLSearchParams({ client_id: clientId, device_code: device.device_code, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)])
      })
      body = (await response.json().catch(() => ({}))) as typeof body
    } catch (error) {
      if (signal.aborted) throw error
      // Wi-Fi that drops for a moment, or a request that hung: the person may
      // still be typing the code, so keep polling until it expires.
      backoff = Math.min(MAX_BACKOFF_MS, backoff ? backoff * 2 : interval)
      continue
    }
    // A 5xx, a rate limit or a proxy's or Wi-Fi page's HTML says nothing
    // about the sign-in itself; only GitHub's own answer ends it.
    if (!body.access_token && !body.error) {
      backoff = Math.min(MAX_BACKOFF_MS, backoff ? backoff * 2 : interval)
      continue
    }
    backoff = 0
    if (body.access_token) return body.access_token
    if (body.error === 'authorization_pending') continue
    if (body.error === 'slow_down') interval = body.interval ? body.interval * 1000 : interval + 5000
    else if (body.error === 'access_denied') throw new Error('The GitHub sign-in was declined.')
    else if (body.error === 'expired_token') throw new Error('The GitHub code expired before it was entered. Try again.')
    else throw new Error(`GitHub sign-in failed: ${body.error_description ?? body.error ?? response.status}`)
  }
}
