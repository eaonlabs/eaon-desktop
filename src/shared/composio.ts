import type { McpServerStatus } from './types'

/**
 * Composio (composio.dev): one project API key, and then each app signs in
 * through Composio's own OAuth apps with a click, instead of a pasted token or
 * an OAuth app the user has to create. It is how Gmail, Google Calendar and
 * the rest of Google reach Eaon (Google runs no MCP server Eaon can register
 * with), and the first way offered for every other plugin Composio covers.
 *
 * - The `composio` plugin holds the key (the vault, `plugin:composio`) and an
 *   "any app" session, so the agent can still reach and connect apps that
 *   have no row of their own.
 * - A catalog entry with a `composio` toolkit slug connects through Composio
 *   while the key is connected; entries that also have a direct endpoint keep
 *   it as the fallback (and for connections made before).
 * - Each app connected this way is an ordinary plugin row whose server is
 *   that app's own Composio session (`McpServer.via === 'composio'`); mcp.ts
 *   sends the key with it, and only to composio.dev.
 *
 * See main/composio.ts for the API and main/features/plugins.ts for the wiring.
 */

export const COMPOSIO_PLUGIN_ID = 'composio'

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
