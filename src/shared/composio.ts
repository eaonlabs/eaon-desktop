import type { McpServerStatus } from './types'

/**
 * Composio (composio.dev): each app signs in through Composio's own OAuth apps
 * with a click, instead of a pasted token or an OAuth app the user has to
 * create. It is how Gmail, Google Calendar and the rest of Google reach Eaon
 * (Google runs no MCP server Eaon can register with), and the first way
 * offered for every other plugin Composio covers.
 *
 * - By default through Eaon Connect (EAON_CONNECT_URL, cloud/connect): Eaon's
 *   own Composio project, reached with this install's device key, so there is
 *   nothing to sign up for or paste.
 * - Or through the user's own Composio project: the `composio` plugin holds
 *   their key (the vault, `plugin:composio`) and an "any app" session.
 * - A catalog entry with a `composio` toolkit slug connects through Composio;
 *   entries that also have a direct endpoint keep it as the fallback (and for
 *   connections made before).
 * - Each app connected this way is an ordinary plugin row whose server is
 *   that app's own Composio session (`McpServer.via === 'composio'`); mcp.ts
 *   sends the device key only to Eaon Connect and a user's own key only to
 *   composio.dev.
 *
 * See main/composio.ts for the API and main/features/plugins.ts for the wiring.
 */

export const COMPOSIO_PLUGIN_ID = 'composio'

/** Eaon Connect: Eaon's Composio, so apps sign in with no key of the user's own. Empty turns hosting off. */
export const EAON_CONNECT_URL = 'https://connect.eaon.dev'

/** One of the user's accounts at Composio. */
export interface ComposioConnection {
  /** Composio's connected account id. */
  id: string
  /** Toolkit slug, lower case ("gmail"). */
  toolkit: string
  /** Composio's status: ACTIVE once signed in; INITIATED while a sign-in is open; FAILED, EXPIRED, INACTIVE… otherwise. */
  status: string
}

/** How connecting a plugin through Composio ended. */
export interface ComposioConnectResult {
  ok: boolean
  /** "ACTIVE" on success; "CANCELLED", "TIMED_OUT", or Composio's status for the account otherwise. */
  status: string
  error?: string
  statuses: McpServerStatus[]
}
