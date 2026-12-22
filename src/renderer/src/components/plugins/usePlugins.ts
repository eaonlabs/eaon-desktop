import { useCallback, useEffect, useMemo, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { MCP_CATALOG, type McpCatalogEntry } from '@shared/mcpCatalog'
import type { McpServer, McpServerStatus } from '@shared/types'
import type { SkillInfo } from '@shared/skills'
import { codeFolder, useApp } from '../../state/store'

/** Live MCP server statuses, kept current by the main process's `mcp:status` events. */
export function useMcpStatuses(): McpServerStatus[] {
  const [statuses, setStatuses] = useState<McpServerStatus[]>([])
  useEffect(() => {
    let live = true
    void window.api.mcp.statuses().then((s) => live && setStatuses(s))
    const off = window.api.mcp.onStatus(setStatuses)
    return () => {
      live = false
      off()
    }
  }, [])
  return statuses
}

/**
 * Connecting or disconnecting a plugin rewrites mcp.json in the main process;
 * this pulls the new rows into the store so every surface (the composer tray,
 * Settings → MCP Servers) sees the change without a reload.
 */
export async function refreshServers(): Promise<void> {
  useApp.setState({ mcpServers: await window.api.mcp.get() })
}

export interface ConnectedPlugin {
  entry: McpCatalogEntry
  server: McpServer
}

/** Catalog plugins that have a server row, in catalog order. */
export function useConnectedPlugins(): ConnectedPlugin[] {
  const servers = useApp(useShallow((s) => s.mcpServers))
  return useMemo(() => {
    const byPlugin = new Map(servers.filter((s) => s.pluginId).map((s) => [s.pluginId!, s]))
    return MCP_CATALOG.filter((entry) => byPlugin.has(entry.id)).map((entry) => ({ entry, server: byPlugin.get(entry.id)! }))
  }, [servers])
}

export const pluginServerId = (pluginId: string): string => `plugin-${pluginId}`

/** Skills visible from the folder of the chat's project, re-read whenever `version` changes. */
export function useSkills(version = 0): { skills: SkillInfo[]; loaded: boolean; reload: () => void } {
  const cwd = useApp((s) => codeFolder(s))
  const [skills, setSkills] = useState<SkillInfo[]>([])
  const [loaded, setLoaded] = useState(false)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let live = true
    void window.api.pluginAuth.skills.list(cwd).then((list) => {
      if (!live) return
      setSkills(list)
      setLoaded(true)
    })
    return () => {
      live = false
    }
  }, [cwd, version, tick])
  const reload = useCallback(() => setTick((t) => t + 1), [])
  return { skills, loaded, reload }
}

const cleanError = (err: unknown): string =>
  (err instanceof Error ? err.message : String(err)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

/**
 * Connect a catalog plugin in place: one click for public servers, the browser
 * for sign-ins, Composio's sign-in for the apps it covers. Shared by the
 * catalog's items and a worker's card asking for a plugin (ConnectAction).
 */
export function useQuickConnect(entry: McpCatalogEntry): {
  phase: 'idle' | 'busy' | 'waiting'
  error: string | null
  enable: () => Promise<void>
  signIn: (onNeedsClient: () => void) => Promise<void>
  viaComposio: () => Promise<void>
  cancel: () => void
} {
  const [phase, setPhase] = useState<'idle' | 'busy' | 'waiting'>('idle')
  const [error, setError] = useState<string | null>(null)
  const settle = async (): Promise<void> => {
    try {
      await refreshServers()
    } catch {
      /* the items keep what they had */
    } finally {
      setPhase('idle')
    }
  }
  const enable = async (): Promise<void> => {
    setError(null)
    setPhase('busy')
    try {
      await window.api.pluginAuth.enable(entry.id)
    } catch (err) {
      setError(cleanError(err))
    } finally {
      await settle()
    }
  }
  const signIn = async (onNeedsClient: () => void): Promise<void> => {
    setError(null)
    setPhase('waiting')
    try {
      const result = await window.api.pluginAuth.signIn({ pluginId: entry.id })
      if (result.needsClientId) onNeedsClient()
      // Cancelling is a choice, not a failure: nothing to report.
      else if (!result.ok && !/cancel/i.test(result.error ?? '')) setError(result.error ?? 'Sign-in failed')
    } catch (err) {
      const text = cleanError(err)
      if (!/cancel/i.test(text)) setError(text)
    } finally {
      await settle()
    }
  }
  // Through Composio: its sign-in opens in the browser and Eaon waits for it to come back ACTIVE.
  const [route, setRoute] = useState<'direct' | 'composio'>('direct')
  const viaComposio = async (): Promise<void> => {
    setError(null)
    setRoute('composio')
    setPhase('waiting')
    try {
      const result = await window.api.pluginAuth.connectComposio(entry.id)
      if (!result.ok && result.status !== 'CANCELLED') {
        setError(result.status === 'TIMED_OUT' ? 'The sign-in took too long. Try again when you’re ready.' : (result.error ?? 'The sign-in didn’t finish.'))
      }
    } catch (err) {
      setError(cleanError(err))
    } finally {
      await settle()
    }
  }
  const cancel = (): void =>
    void (route === 'composio' ? window.api.pluginAuth.cancelComposio(entry.id) : window.api.pluginAuth.cancelSignIn({ pluginId: entry.id }))
  return { phase, error, enable, signIn: async (onNeedsClient) => { setRoute('direct'); await signIn(onNeedsClient) }, viaComposio, cancel }
}
