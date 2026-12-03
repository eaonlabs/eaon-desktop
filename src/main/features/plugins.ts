import { shell } from 'electron'
import type { McpServer, McpServerStatus } from '@shared/types'
import type { PluginSignInResult } from '@shared/plugins'
import { COMPOSIO_PLUGIN_ID, EAON_CONNECT_URL, type ComposioConnectResult } from '@shared/composio'
import { MCP_CATALOG, mcpCatalogEntry, type McpCatalogEntry } from '@shared/mcpCatalog'
import { store } from '../store'
import { secrets } from '../secrets'
import { getStatuses, reconnectMcpServer, syncMcpServers } from '../mcp'
import { cancelSignIn, ClientIdRequiredError, signIn, signOut, storedClientId } from '../mcpOAuth'
import {
  COMPOSIO_DEVICE_SECRET,
  connectComposio,
  connectComposioApp,
  disconnectComposio,
  disconnectComposioApp,
  newDeviceKey,
  type ComposioDeps,
  type ComposioSaved
} from '../composio'
import type { Feature } from './types'

/**
 * Catalog plugins: connecting one writes an ordinary MCP server row (plus a
 * vault entry for its credentials), so from then on the tool loop, status
 * reporting and settings treat it like any other server. What differs per
 * plugin is only how it authenticates — none, a pasted token, a browser
 * sign-in, or Composio (shared/composio.ts): with the Composio key connected,
 * a plugin Composio covers signs in through Composio and its row is that
 * app's own Composio session.
 */

const serverIdFor = (pluginId: string): string => `plugin-${pluginId}`

function catalogEntry(pluginId: string): McpCatalogEntry {
  const entry = mcpCatalogEntry(pluginId)
  if (!entry) throw new Error(`Unknown plugin "${pluginId}"`)
  return entry
}

/**
 * Composio: the user's own key, or this install's Eaon Connect device key
 * (made the first time an app connects), both in the vault; and the sessions
 * opened with them (composio.json, nothing secret).
 */
const composioDeps: ComposioDeps = {
  key: () => secrets.get(`plugin:${COMPOSIO_PLUGIN_ID}`) || undefined,
  setKey: (key) => secrets.set(`plugin:${COMPOSIO_PLUGIN_ID}`, key),
  device: () => {
    if (!EAON_CONNECT_URL) return undefined
    const kept = secrets.get(COMPOSIO_DEVICE_SECRET)
    if (kept) return kept
    const made = newDeviceKey()
    secrets.set(COMPOSIO_DEVICE_SECRET, made)
    return made
  },
  load: () => store.getJson<ComposioSaved>('composio.json', {}),
  save: (saved) => store.setJson('composio.json', saved)
}

/** Composio sign-ins waiting on the browser, by plugin id, so Cancel can stop the wait. */
const composioSignIns = new Map<string, AbortController>()

/**
 * Writes (or replaces) the server row for a catalog plugin. `url` is a
 * session's address for one that opens sessions; `via` marks a plugin reached
 * through Composio.
 */
function upsertRow(entry: McpCatalogEntry, url = entry.endpoint, via?: 'composio'): void {
  const servers = store.getMcpServers().filter((server) => server.pluginId !== entry.id)
  servers.push({
    id: serverIdFor(entry.id),
    name: entry.displayName,
    transport: 'http',
    command: '',
    args: [],
    env: {},
    url,
    enabled: true,
    official: true,
    pluginId: entry.id,
    ...(via ? { via } : {})
  })
  store.saveMcpServers(servers)
}

function removeRow(pluginId: string): void {
  store.saveMcpServers(store.getMcpServers().filter((server) => server.pluginId !== pluginId))
}

/** Ids of catalog plugins that are connected (have a server row). Never credentials. */
function connectedIds(): string[] {
  const rows = new Set(store.getMcpServers().map((server) => server.pluginId).filter(Boolean))
  return MCP_CATALOG.filter((entry) => rows.has(entry.id)).map((entry) => entry.id)
}

/**
 * Browser sign-in for a catalog plugin or a hand-added HTTP server. Returns a
 * result rather than throwing so the renderer can tell "this server needs a
 * client id" apart from an ordinary failure — IPC errors arrive as bare text.
 */
async function signInTo(
  target: { pluginId?: string; serverId?: string },
  client?: { clientId: string; clientSecret?: string }
): Promise<PluginSignInResult> {
  let serverId: string
  let url: string
  let headers: Record<string, string> = {}
  let entry: McpCatalogEntry | undefined
  if (target.pluginId) {
    entry = catalogEntry(target.pluginId)
    if (entry.authMode !== 'oauth') throw new Error(`${entry.displayName} does not use a browser sign-in`)
    serverId = serverIdFor(entry.id)
    url = entry.endpoint
    headers = entry.extraHeaders
  } else {
    const server = store.getMcpServers().find((s) => s.id === target.serverId)
    if (!server || server.transport !== 'http' || !server.url) throw new Error('Only HTTP servers can sign in')
    serverId = server.id
    url = server.url
  }

  try {
    await signIn(serverId, url, { client, headers })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (error instanceof ClientIdRequiredError) {
      return { ok: false, error: message, needsClientId: true, statuses: getStatuses() }
    }
    return { ok: false, error: message, statuses: getStatuses() }
  }

  // The row is only written once the sign-in has succeeded, so a cancelled
  // or failed attempt never leaves a broken server behind.
  if (entry) upsertRow(entry)
  const status = await reconnectMcpServer(serverId)
  if (status?.state !== 'ready') {
    return { ok: false, error: status?.error ?? 'Signed in, but the server did not connect', statuses: getStatuses() }
  }
  return { ok: true, statuses: getStatuses() }
}

/**
 * Disconnects a catalog plugin: removes its row and forgets its credentials.
 * One connected through Composio also loses its sign-in there; Composio itself
 * takes every plugin connected through it along, since they need its key.
 */
async function disconnectPlugin(pluginId: string): Promise<McpServerStatus[]> {
  const entry = catalogEntry(pluginId)
  const row = store.getMcpServers().find((server) => server.pluginId === pluginId)
  try {
    if (row?.via === 'composio') {
      await disconnectComposioApp(composioDeps, pluginId, entry.composio ?? '')
    } else if (entry.id === COMPOSIO_PLUGIN_ID) {
      // Apps connected with the user's own key go with it; those through Eaon Connect stay.
      const gone = new Set(await disconnectComposio(composioDeps))
      store.saveMcpServers(store.getMcpServers().filter((server) => !(server.via === 'composio' && server.pluginId && gone.has(server.pluginId))))
    } else {
      if (entry.authMode === 'oauth') await signOut(serverIdFor(pluginId), entry.endpoint)
      secrets.set(`plugin:${pluginId}`, '')
    }
  } finally {
    // Gone from Eaon even if Composio couldn't be reached to tidy up there.
    removeRow(pluginId)
    await syncMcpServers()
  }
  return getStatuses()
}

/**
 * Connects a plugin through Composio: Composio's sign-in in the browser if the
 * app isn't signed in there yet, then a session of its own as the plugin's
 * server. Resolves when that finishes, fails or is cancelled.
 */
async function connectThroughComposio(pluginId: string): Promise<ComposioConnectResult> {
  const entry = catalogEntry(pluginId)
  if (!entry.composio) throw new Error(`${entry.displayName} can’t be connected through Composio`)
  composioSignIns.get(pluginId)?.abort()
  const controller = new AbortController()
  composioSignIns.set(pluginId, controller)
  try {
    const result = await connectComposioApp(composioDeps, entry.id, entry.composio, {
      open: (url) => shell.openExternal(url),
      signal: controller.signal
    })
    if (!result.ok) return { ok: false, status: result.status, error: result.error, statuses: getStatuses() }
    upsertRow(entry, result.mcpUrl, 'composio')
    const status = await reconnectMcpServer(serverIdFor(pluginId))
    if (status?.state !== 'ready') {
      return { ok: false, status: 'ACTIVE', error: status?.error ?? 'Signed in, but Composio’s server for it didn’t connect', statuses: getStatuses() }
    }
    return { ok: true, status: 'ACTIVE', statuses: getStatuses() }
  } catch (error) {
    return { ok: false, status: 'FAILED', error: error instanceof Error ? error.message : String(error), statuses: getStatuses() }
  } finally {
    if (composioSignIns.get(pluginId) === controller) composioSignIns.delete(pluginId)
  }
}

export const pluginsFeature: Feature = {
  id: 'plugins',
  register: ({ ipcMain }) => {
    /**
     * Token plugins (and, kept for the older callers, the general "connect"):
     * the token goes into the encrypted vault and a server row is written. An
     * empty token disconnects.
     */
    ipcMain.handle('plugins:connect', async (_e, pluginId: string, token: string) => {
      const entry = catalogEntry(pluginId)
      if (!token) return disconnectPlugin(pluginId)
      if (entry.authMode === 'composio') throw new Error(`${entry.displayName} connects through Composio, not with a token`)
      if (entry.sessionEndpoint) {
        // Composio: the key is checked by opening a session with it, and only kept if that works.
        upsertRow(entry, await connectComposio(composioDeps, token))
        await reconnectMcpServer(serverIdFor(pluginId))
        return getStatuses()
      }
      if (entry.authMode === 'pastedToken') secrets.set(`plugin:${pluginId}`, token)
      upsertRow(entry)
      await reconnectMcpServer(serverIdFor(pluginId))
      return getStatuses()
    })

    ipcMain.handle('plugins:connected', (): string[] => connectedIds())

    /** One-click connect for plugins that need no credentials. */
    ipcMain.handle('plugins:enable', async (_e, pluginId: string): Promise<McpServerStatus[]> => {
      const entry = catalogEntry(pluginId)
      if (entry.authMode !== 'none') throw new Error(`${entry.displayName} needs credentials to connect`)
      upsertRow(entry)
      await reconnectMcpServer(serverIdFor(pluginId))
      return getStatuses()
    })

    ipcMain.handle(
      'plugins:sign-in',
      (_e, target: { pluginId?: string; serverId?: string }, client?: { clientId: string; clientSecret?: string }) =>
        signInTo(target, client)
    )

    ipcMain.handle('plugins:cancel-sign-in', (_e, target: { pluginId?: string; serverId?: string }) => {
      cancelSignIn(target.pluginId ? serverIdFor(target.pluginId) : String(target.serverId))
    })

    ipcMain.handle('plugins:disconnect', (_e, pluginId: string) => disconnectPlugin(pluginId))

    /** Signs a hand-added server out; it stays configured and shows "Sign in". */
    ipcMain.handle('plugins:sign-out-server', async (_e, serverId: string) => {
      const server: McpServer | undefined = store.getMcpServers().find((s) => s.id === serverId)
      if (server?.url) await signOut(serverId, server.url)
      await reconnectMcpServer(serverId)
      return getStatuses()
    })

    /** Connects a plugin through Composio (see connectThroughComposio). */
    ipcMain.handle('plugins:connect-composio', (_e, pluginId: string): Promise<ComposioConnectResult> => connectThroughComposio(String(pluginId)))

    ipcMain.handle('plugins:cancel-composio', (_e, pluginId: string) => {
      composioSignIns.get(String(pluginId))?.abort()
    })

    /** The client id previously typed for a plugin, to pre-fill the form. */
    ipcMain.handle('plugins:client-id', (_e, pluginId: string): string | null => {
      const entry = catalogEntry(pluginId)
      return storedClientId(serverIdFor(pluginId), entry.endpoint)
    })
  }
}
