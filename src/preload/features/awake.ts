import { ipcRenderer } from 'electron'
import type { AwakeStatus } from '@shared/awake'

/** Renderer bridge for keeping the computer awake (Settings → General → Keep working with the lid closed). Exposed as `window.api.awake`. */
export const awakeApi = {
  status: (): Promise<AwakeStatus | null> => ipcRenderer.invoke('awake:status'),
  /** Turns it on; the first time, macOS asks for an administrator's password. */
  enable: (): Promise<{ ok: true } | { ok: false; error: string }> => ipcRenderer.invoke('awake:enable'),
  disable: (): Promise<AwakeStatus | null> => ipcRenderer.invoke('awake:disable'),
  onStatus: (handler: (status: AwakeStatus) => void): (() => void) => {
    const listener = (_e: unknown, status: AwakeStatus): void => handler(status)
    ipcRenderer.on('awake:status', listener)
    return () => ipcRenderer.removeListener('awake:status', listener)
  }
}
