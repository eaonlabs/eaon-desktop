/**
 * Composio (composio.dev): one connection that gives the agent Gmail, Google
 * Calendar, Drive, Slack, Notion and Composio's other apps, each signed in
 * through Composio's own OAuth apps. Google has no hosted MCP server Eaon can
 * register with, so this is how Gmail and Calendar reach Chat and Workers
 * without a browser session.
 *
 * The user brings a Composio project API key (Settings → API Keys at
 * dashboard.composio.dev). Eaon opens one Composio session for this install
 * and adds its MCP endpoint as the `composio` plugin; each app is then
 * connected with a sign-in link the user finishes in their browser. Any app
 * not listed here can still be connected from Chat: the agent asks Composio
 * for a link.
 *
 * The key stays in the main process (the vault, `plugin:composio`); the
 * renderer only learns which apps are connected.
 */

export const COMPOSIO_PLUGIN_ID = 'composio'

/** An app offered on the Plugins page. `slug` is Composio's toolkit slug. */
export interface ComposioApp {
  slug: string
  name: string
  summary: string
  /** A file in renderer/src/assets/plugins (masked mark) or app-logos (full-colour icon). */
  logo?: string
}

export const COMPOSIO_APPS: ComposioApp[] = [
  { slug: 'gmail', name: 'Gmail', summary: 'Read, search, label, draft and send email.' },
  { slug: 'googlecalendar', name: 'Google Calendar', summary: 'Your events, free time, and new invites.', logo: 'googlecalendar.png' },
  { slug: 'googledrive', name: 'Google Drive', summary: 'Find, read and upload files.' },
  { slug: 'googledocs', name: 'Google Docs', summary: 'Read and write documents.' },
  { slug: 'googlesheets', name: 'Google Sheets', summary: 'Read and update spreadsheets.' },
  { slug: 'outlook', name: 'Outlook', summary: 'Microsoft mail and calendar.' },
  { slug: 'slack', name: 'Slack', summary: 'Messages, channels and threads.', logo: 'slack.svg' },
  { slug: 'notion', name: 'Notion', summary: 'Pages and databases.', logo: 'notion.svg' },
  { slug: 'github', name: 'GitHub', summary: 'Repos, issues and pull requests.', logo: 'github.svg' },
  { slug: 'linear', name: 'Linear', summary: 'Issues, projects and cycles.', logo: 'linear.svg' }
]

/** One of the user's connected Composio accounts. */
export interface ComposioConnection {
  /** Composio's connected account id. */
  id: string
  /** Toolkit slug, lower case ("gmail"). */
  toolkit: string
  /** Composio's status: ACTIVE once signed in; INITIATED while a sign-in is open; FAILED, EXPIRED, INACTIVE… otherwise. */
  status: string
}

/** What the Plugins page is told about Composio. Never the key. */
export interface ComposioState {
  connected: boolean
  connections: ComposioConnection[]
  /** Why the connections could not be read, if they could not. */
  error?: string
}

/** How an app's sign-in ended. */
export interface ComposioLinkResult {
  ok: boolean
  /** The account's last status (ACTIVE on success), or "CANCELLED" / "TIMED_OUT". */
  status: string
  error?: string
  state: ComposioState
}
