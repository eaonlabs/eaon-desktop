import type { Provider } from '@shared/types'
import { LONG_LIMIT_MS, type ProviderIssue } from '@shared/providers'
import { retryAfterFrom } from './adapters/types'
import { redactSecrets } from './redact'
import { RedirectRefusedError } from './safeFetch'
import { goesToEaonGateway, hideEaonAddress } from '../eaonAddress'
import { signsGatewayRequests } from '../gatewaySignature'
import { githubSignInAvailable } from '../githubAccount'
import { FREE_PROVIDER_ID } from '@shared/freeCredits'

/**
 * Provider failures as something a person can act on.
 *
 * Adapters, listings and sign-in flows fail in a dozen shapes: a
 * `ProviderHttpError` with a status, the Anthropic SDK's `APIError`, Node's
 * "fetch failed" with the real reason in `cause.code`, a `TimeoutError`, or a
 * sentence from one of Eaon's own sign-in flows. `classifyProviderError`
 * turns any of them into a `ProviderIssue`: which of a fixed set of things
 * went wrong, one sentence saying what to do, the button that does it, and
 * the provider's own words (secrets scrubbed) for "Copy details".
 *
 * The order of the rules matters: a 429 that says "insufficient_quota" is
 * out of credit, not a rate limit; a 403 that names a country is a region
 * block, not a permission problem; a 401 on a browser sign-in is an expired
 * session, never "invalid API key"; and none of them is "model unavailable".
 */

type ProviderLike = Pick<Provider, 'id' | 'name' | 'auth' | 'local' | 'baseUrl'>

/** Where the failure happened: a model request, or reading the provider's model list. */
export type FailureContext = 'request' | 'listing'

/** An Error that already knows what it is. `refreshModels` throws these. */
export class ProviderIssueError extends Error {
  constructor(readonly issue: ProviderIssue) {
    super(issue.message)
    this.name = 'ProviderIssueError'
  }
}

export { redactSecrets }

const NETWORK_CODES = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'EHOSTUNREACH', 'ECONNREFUSED', 'ECONNRESET', 'EPIPE', 'UND_ERR_SOCKET', 'ENETDOWN'])
const TIMEOUT_CODES = new Set(['ETIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT', 'ESOCKETTIMEDOUT'])
const OFFLINE_CODES = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'ENETDOWN'])

/**
 * Certificate failures. On a school or company network these almost always
 * mean a filter (GoGuardian, Securly, Zscaler) re-signing the connection with
 * a root this computer doesn't pass on; otherwise a clock set far off makes
 * every certificate look expired or not yet valid. Either way it is not a
 * dropped connection, and retrying won't help.
 */
const CERT_CODE = /^(CERT_|ERR_TLS_CERT|UNABLE_TO_(GET|VERIFY|DECRYPT)|DEPTH_ZERO_SELF_SIGNED|SELF_SIGNED_CERT|ERR_SSL_)|SELF_SIGNED/
const CERT_TEXT = /self[- ]signed certificate|unable to (get|verify) (local issuer|the first|issuer) certificate|certificate has expired|certificate is not yet valid|certificate (chain|signature|verify)|Hostname\/IP does not match certificate/i

interface Facts {
  status: number | undefined
  /** The error's message and its cause's, joined; what the regexes read. */
  text: string
  /** The first error code found on the error or its causes. */
  code: string | undefined
  /** The code the provider's error body gave (ProviderHttpError), which its message leaves out. */
  bodyCode: string | undefined
  name: string | undefined
  retryAfterMs: number | undefined
}

function facts(error: unknown): Facts {
  const e = error as { status?: unknown; message?: unknown; name?: unknown; code?: unknown; cause?: unknown; retryAfterMs?: unknown; error?: unknown } | null
  const messages: string[] = []
  let code: string | undefined
  let bodyCode: string | undefined
  let name: string | undefined
  let cursor: unknown = error
  for (let depth = 0; cursor && depth < 4; depth++) {
    const c = cursor as { message?: unknown; code?: unknown; bodyCode?: unknown; name?: unknown; cause?: unknown }
    if (typeof c.message === 'string') messages.push(c.message)
    else if (typeof cursor === 'string') messages.push(cursor)
    if (!code && typeof c.code === 'string') code = c.code
    if (!bodyCode && typeof c.bodyCode === 'string') bodyCode = c.bodyCode
    if (!name && typeof c.name === 'string' && c.name !== 'Error') name = c.name
    cursor = c.cause
  }
  // The SDK's parsed body (`APIError.error`) often says more than its message.
  if (e?.error && typeof e.error === 'object') messages.push(JSON.stringify(e.error))
  const text = messages.join(' — ')
  let status = typeof e?.status === 'number' ? e.status : undefined
  // Our own errors carry the status as their first word ("401: …", "503 Service Unavailable").
  if (status === undefined) {
    const lead = /^(?:Error:\s*)?(\d{3})\b/.exec(text)
    if (lead) status = Number(lead[1])
  }
  return {
    status,
    text,
    code,
    bodyCode,
    name,
    retryAfterMs: typeof e?.retryAfterMs === 'number' ? e.retryAfterMs : retryAfterOf((error as { headers?: unknown } | null)?.headers)
  }
}

/** The SDK's errors keep the response headers (a `Headers`, or a plain record in older versions). */
function retryAfterOf(headers: unknown): number | undefined {
  if (!headers || typeof headers !== 'object') return undefined
  if (headers instanceof Headers) return retryAfterFrom(headers)
  const record = headers as Record<string, unknown>
  const value = record['retry-after-ms'] ?? record['retry-after']
  return typeof value === 'string' ? retryAfterFrom(new Headers({ [record['retry-after-ms'] ? 'retry-after-ms' : 'retry-after']: value })) : undefined
}

/** The error and each `cause` below it. */
function causeChain(error: unknown): unknown[] {
  const chain: unknown[] = []
  for (let cursor: unknown = error; cursor && chain.length < 5; cursor = (cursor as { cause?: unknown }).cause) chain.push(cursor)
  return chain
}

const issue = (
  provider: ProviderLike,
  kind: ProviderIssue['kind'],
  message: string,
  action: ProviderIssue['action'],
  f: Facts,
  extra: Partial<ProviderIssue> = {}
): ProviderIssue => ({
  kind,
  // The gateway's address is never shown (eaonAddress.ts), even in the raw error.
  message: hideEaonAddress(message),
  action,
  providerId: provider.id,
  ...(f.text ? { detail: hideEaonAddress(redactSecrets(f.text)).slice(0, 600) } : {}),
  ...extra
})

/** A wait in words: "20 s", "45 min", "18 h" (a day's limit in minutes read as 1086 min). */
const seconds = (ms: number): string =>
  ms < 60_000 ? `${Math.max(1, Math.round(ms / 1000))} s` : ms < 90 * 60_000 ? `${Math.round(ms / 60_000)} min` : `${Math.round(ms / 3_600_000)} h`

/**
 * What Eaon's gateway said, from "429: <its message>" or its JSON error body.
 * Its refusals are written for people already: "Daily limit reached. This
 * gateway allows 20 requests a day per user.", or for an event code "You've
 * used today's 50 requests from the code "Hack". They start over at 00:00 UTC."
 */
function gatewayReason(text: string): string {
  let said = text.replace(/^(?:Error:\s*)?\d{3}\b[:\s-]*/, '').trim()
  if (said.startsWith('{')) {
    try {
      const body = JSON.parse(said) as { error?: { message?: unknown } | string; message?: unknown }
      const message = typeof body.error === 'string' ? body.error : body.error?.message ?? body.message
      said = typeof message === 'string' ? message.trim() : ''
    } catch {
      return ''
    }
  }
  // Only a sentence of its own; a status line or an empty body says nothing.
  if (!/[a-z]{3}/i.test(said) || /^too many requests$/i.test(said)) return ''
  return /[.!?]$/.test(said) ? said : `${said}.`
}

/** A certificate failure anywhere in the error's causes: a filtering network, a Wi-Fi sign-in page or a wrong clock. */
export function isCertificateError(error: unknown): boolean {
  const f = facts(error)
  return (f.code !== undefined && CERT_CODE.test(f.code)) || (!f.status && CERT_TEXT.test(f.text))
}

/**
 * The request was longer than the model takes. Eaon's own count is an
 * estimate, so a long chat can still get here; the loop then summarises the
 * older messages and sends it again. Each provider words it its own way:
 * Anthropic "prompt is too long", OpenAI and OpenRouter "maximum context
 * length is", Gemini "input token count … exceeds", Mistral "too large for
 * model with … maximum context length", llama.cpp "exceeds the available
 * context size", Ollama and LM Studio "context length/window … exceeded".
 */
const CONTEXT_OVERFLOW =
  /context_length_exceeded|prompt is too long|maximum context length|input token count.{0,40}exceeds|too large for model with|exceeds? (the )?(available |model'?s? )?context (size|window|length)|context (window|length|size).{0,40}(exceeded|too (long|large|small))|reduce the length of the (messages|input|prompt)/i

export function isContextOverflow(error: unknown): boolean {
  const f = facts(error)
  return (f.status === undefined || f.status === 400 || f.status === 413 || f.status === 422) && CONTEXT_OVERFLOW.test(f.text)
}

/** The host to name to an IT team: "api.openai.com". */
const hostOf = (url: string): string => {
  try {
    return new URL(url).host || url
  } catch {
    return url
  }
}

/** Where a local runtime is, for "Couldn't reach Ollama at http://127.0.0.1:11434". */
const where = (provider: ProviderLike): string => provider.baseUrl.replace(/\/v1\/?$/, '')

/** A provider failure in plain words, with the one action that fixes it. Never throws. */
export function classifyProviderError(error: unknown, provider: ProviderLike, context: FailureContext = 'request'): ProviderIssue {
  if (error instanceof ProviderIssueError) return error.issue
  const f = facts(error)
  const { status, text } = f
  const name = provider.name
  const oauth = provider.auth === 'oauth'

  // Refused by Eaon, not by the provider: the endpoint tried to send the request (and the key) elsewhere.
  // The Anthropic SDK wraps it as "Connection error." with the refusal as its cause, so look down the chain.
  const refusal = causeChain(error).find((e): e is RedirectRefusedError => e instanceof RedirectRefusedError)
  if (refusal) return issue(provider, 'other', redactSecrets(refusal.message), 'open-settings', f)

  // ---- the secure connection was refused before anything was sent
  if (isCertificateError(error)) {
    return issue(
      provider,
      'network',
      `A network filter, a Wi-Fi sign-in page or the computer’s clock blocked the secure connection to ${name}. Check the date and time, sign in to the Wi-Fi if it asks, or on a school or work network ask IT to allow ${hostOf(provider.baseUrl) || name}.`,
      null,
      f
    )
  }

  // ---- the request never got an answer
  const timedOut =
    f.name === 'TimeoutError' ||
    (f.code !== undefined && TIMEOUT_CODES.has(f.code)) ||
    status === 408 ||
    (!status && /\b(timed out|timeout)\b/i.test(text))
  if (timedOut) {
    return issue(provider, 'timeout', provider.local ? `${name} didn’t answer in time. It may still be loading the model; try again.` : `${name} didn’t answer in time. Try again.`, 'retry', f)
  }
  const network = (f.code !== undefined && NETWORK_CODES.has(f.code)) || (!status && /fetch failed|network error|socket hang up|Connection error|getaddrinfo|ECONNREFUSED|ENOTFOUND/i.test(text))
  if (network) {
    if (provider.local) return issue(provider, 'network', `Couldn’t reach ${name} at ${where(provider)}. Start it and try again.`, 'retry', f)
    if (f.code && OFFLINE_CODES.has(f.code)) return issue(provider, 'network', `Couldn’t reach ${name}. Check your internet connection and try again.`, 'retry', f)
    if (f.code === 'ECONNREFUSED') return issue(provider, 'network', `${name} refused the connection. Check its base URL.`, 'open-settings', f)
    return issue(provider, 'network', `The connection to ${name} dropped. Check your internet connection and try again.`, 'retry', f)
  }

  // ---- the provider answered with a refusal
  if (/unsupported_country|country,? region,? or territory|not available in your (country|region)|location is not supported|region is not supported|unsupported (region|location)/i.test(text)) {
    return issue(provider, 'region', `${name} isn’t available in your country or region.`, 'choose-model', f)
  }

  // Our own sign-in flows' words for a session that can't be refreshed.
  const signedOut = /^Sign in (to|with) .* first|sign in again|sign-in (has )?(expired|ended)/i.test(text)
  if (oauth && (status === 401 || signedOut || /invalid_grant|refresh[_ ]token|token (has )?(expired|revoked)|session (has )?expired/i.test(text))) {
    if (/revoked|invalidated|refresh_token_reused|signed out|^Sign in (to|with) .* first|ended/i.test(text)) {
      return issue(provider, 'auth-revoked', `You’re signed out of ${name}. Sign in again to keep using it.`, 'reconnect', f)
    }
    return issue(provider, 'auth-expired', `Your ${name} session expired. Sign in again.`, 'reconnect', f)
  }

  if (/usage[_ ]limit|usage_limit_reached|plan limit|reached your (usage|plan)/i.test(text)) {
    return issue(provider, 'quota', `You’ve reached your ${name} plan’s usage limit. It resets later, or choose another model.`, 'choose-model', f)
  }
  if (status === 402 || /insufficient_quota|exceeded your current quota|credit balance is too low|insufficient (credits|balance|funds)|payment required|out of credits|billing (hard )?limit|requires more credits/i.test(text)) {
    return issue(provider, 'quota', `${name} says the account is out of credit or over its quota. Add credit with ${name}, or use another key.`, 'fix-key', f)
  }

  // Eaon's gateway takes no key. Set to "Eaon apps only", it turns away a copy
  // of Eaon whose requests it can't verify (one from before signing, or one
  // whose app was switched off on its dashboard): updating is the fix. A
  // build made without the app's credentials can't sign at all, however new,
  // so it isn't told to update.
  if (goesToEaonGateway(provider) && /Eaon app|Eaon apps|signed request/i.test(text)) {
    if (/can.t be verified right now/i.test(text)) return issue(provider, 'outage', `${name} couldn’t check this copy of Eaon just now. Try again in a moment.`, 'retry', f)
    if (!signsGatewayRequests()) return issue(provider, 'insufficient-scope', `${name} isn’t available in this copy of Eaon right now. Choose another model for now.`, 'choose-model', f)
    return issue(provider, 'insufficient-scope', `${name} only answers up-to-date copies of Eaon. Update Eaon in Settings → General, or choose another model.`, 'choose-model', f)
  }

  // A model on the gateway that asks who you are on GitHub (gatewayGithub.ts
  // has already tried a sign-in by now): a star to give, a GitHub sign-in
  // (Eaon's own, githubAccount.ts, or else the GitHub CLI), an account too new,
  // or one the gateway's owner blocked. Its words name the model and the
  // repository; its code (kept apart from them by the adapter) names which.
  if (goesToEaonGateway(provider)) {
    const said = gatewayReason(text)
    const wants = f.bodyCode ? `${f.bodyCode} ${text}` : text
    if (/star_required/.test(wants)) return issue(provider, 'other', said || `This ${name} model is for people who starred Eaon on GitHub. Star it, then try again.`, 'star-repo', f)
    if (/github_required/.test(wants))
      return githubSignInAvailable()
        ? issue(provider, 'other', `This ${name} model needs your GitHub account. Sign in with GitHub, then try again.`, 'github-sign-in', f)
        : issue(provider, 'other', `This ${name} model needs your GitHub account. Sign in to GitHub on this computer with the GitHub CLI (gh auth login), then try again.`, 'retry', f)
    if (/github_account_too_new/.test(wants)) return issue(provider, 'other', `${said || `This ${name} model needs an older GitHub account.`} Choose another model for now.`, 'choose-model', f)
    if (/github_blocked/.test(wants)) return issue(provider, 'insufficient-scope', `Your GitHub account can’t use ${name}. Choose another model.`, 'choose-model', f)
    if (/model_daily_limit/.test(wants)) {
      const wait = f.retryAfterMs
      return issue(provider, 'rate-limit', `${said || `You’ve used today’s requests for this ${name} model.`} Choose another model to keep going.`, 'choose-model', f, wait ? { retryAfterMs: wait } : {})
    }
  }

  const keyWords = /invalid[_ ]api[_ ]key|incorrect api key|invalid x-api-key|api key not valid|API_KEY_INVALID|invalid authentication|authentication_error|invalid_api_key|no auth credentials|missing (api )?key|unauthenticated/i.test(text)
  // The gateway hands on the last provider's answer as it is, so a key that
  // provider turned down is the gateway's own key to a model, which nobody
  // using Eaon Lite or Eaon Event can fix: it's down for now. Its own refusals
  // name what it wants instead (the signature above, a gateway key, a code).
  if ((status === 401 || keyWords) && goesToEaonGateway(provider) && !/gateway API key|The code "|code_ended|code_not_started/i.test(text)) {
    return issue(provider, 'outage', `${name} is having problems right now. Try again in a few minutes.`, 'retry', f)
  }
  if (!oauth && (status === 401 || keyWords)) {
    return issue(provider, 'key-invalid', `${name} rejected the API key. Check it, or paste a new one.`, 'fix-key', f)
  }

  if (status === 403 || /permission|not allowed to|insufficient[_ ]scope|does not have access|access denied|forbidden|not authorized/i.test(text)) {
    // A model the key can't use reads as a permission problem on some hosts; name the model case when it says so.
    if (context === 'request' && /(no|not have|n[’']t have) access to (the |this )?model|not (allowed|permitted) to (use|access) (the |this )?model/i.test(text)) {
      return issue(provider, 'insufficient-scope', `Your ${name} ${oauth ? 'account' : 'key'} isn’t allowed to use this model. Choose another model, or check the ${oauth ? 'plan' : 'key’s permissions'}.`, 'choose-model', f)
    }
    return issue(
      provider,
      'insufficient-scope',
      oauth ? `Your ${name} account isn’t allowed to do this. Check your plan, or sign in again.` : `${name} accepted the key, but it isn’t allowed to do this. Check the key’s permissions or project.`,
      oauth ? 'reconnect' : 'fix-key',
      f
    )
  }

  if (status === 429 || /rate[_ ]limit|too many requests/i.test(text)) {
    const wait = f.retryAfterMs
    const extra = wait ? { retryAfterMs: wait } : {}
    // Eaon's gateway says why in words of its own: pass them on, and when the
    // limit is the day's, say how to keep going rather than to wait for it.
    // (Its words stay in the issue's detail, for Copy details.)
    const reason = goesToEaonGateway(provider) ? gatewayReason(text) : ''
    if (reason) {
      const long = (wait ?? 0) >= LONG_LIMIT_MS || /\b(daily|today|a day)\b/i.test(reason)
      // Eaon Lite's day is counted per network (the gateway goes by IP), so its
      // "20 requests a day per user" reads as nonsense at a venue to someone who
      // sent two: say it as the model picker and Settings do.
      if (long && provider.id !== FREE_PROVIDER_ID) {
        const after = wait ? ` Try again in ${seconds(wait)}, or` : ' To keep going,'
        return issue(provider, 'rate-limit', `${name}’s free requests are used up on this network for now.${after} redeem an event code in Settings → Model providers → Eaon Event, or choose another model.`, 'choose-model', f, extra)
      }
      // An event code's limits, and a minute's, are put well by the gateway itself.
      const when = wait && !/\b(try again|start over|resets?)\b/i.test(reason) ? ` Try again in ${seconds(wait)}` : ''
      const after = long ? `${when ? `${when}, or` : ' To keep going now,'} choose another model.` : when ? `${when}.` : ''
      return issue(provider, 'rate-limit', `${reason}${after}`, long ? 'choose-model' : 'retry', f, extra)
    }
    return issue(provider, 'rate-limit', `${name} is limiting how fast requests can be made.${wait ? ` Try again in ${seconds(wait)}.` : ' Wait a moment and try again.'}`, 'retry', f, extra)
  }

  if (context === 'listing' && status === 404) {
    return issue(provider, 'other', `${name}’s model list wasn’t found at its address. Check the base URL.`, 'open-settings', f)
  }
  if (status === 404 || /model[_ ]not[_ ]found|model .{0,80}(does not exist|not found|is not supported|not available)|unknown model|no such model|not a valid model|decommissioned|invalid model/i.test(text)) {
    return issue(provider, 'model-unavailable', `${name} doesn’t offer this model to your account. Choose another model.`, 'choose-model', f)
  }

  if ((status !== undefined && status >= 500) || /overloaded|service unavailable|bad gateway|internal server error|upstream error/i.test(text)) {
    return issue(provider, 'outage', `${name} is having problems right now${status ? ` (${status})` : ''}. Try again in a few minutes.`, 'retry', f)
  }

  // Nothing recognisable: the message itself, minus secrets, is the best there is.
  const plain = redactSecrets(text.replace(/^Error:\s*/, '')).slice(0, 300) || `${name} returned an error.`
  return issue(provider, 'other', plain, null, f)
}

/** The issue for a provider whose listing worked but offered nothing Eaon can use. */
export function noModelsIssue(provider: ProviderLike): ProviderIssue {
  return {
    kind: 'no-models',
    message: hideEaonAddress(`${provider.name} answered, but offers no chat models this account can use.`),
    action: 'open-settings',
    providerId: provider.id
  }
}
