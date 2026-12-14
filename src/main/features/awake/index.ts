import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { app, powerMonitor, powerSaveBlocker } from 'electron'
import type { Feature } from '../types'
import { store } from '../../store'
import { onPath } from '../../shellEnv'
import { systemLidKeeper } from './lid'
import { AwakeKeeper, type AwakeReason, type AwakeStatus, type Battery } from './keeper'

/**
 * Keeping the computer awake while work runs (keeper.ts): through a locked
 * screen, and with Settings → General → Keep working with the lid closed,
 * with its lid shut too, so the work carries on and Eaon Remote can reach it.
 * Chats, workers, the ADE's terminals and Eaon Remote say when they have work
 * going with `keepAwakeFor`.
 */

let keeper: AwakeKeeper | null = null
/** What was said before the keeper started, handed to it when it does. */
const early = new Map<AwakeReason, boolean>()

/** Says whether `reason` has work going now. */
export function keepAwakeFor(reason: AwakeReason, on: boolean): void {
  if (keeper) keeper.set(reason, on)
  else early.set(reason, on)
}

const lidSetting = (): boolean => store.getSettings().general.lidAwake === true

/** The battery's charge: macOS from pmset, Linux from sysfs; elsewhere, or unreadable, null. */
async function batteryPercent(): Promise<number | null> {
  try {
    if (process.platform === 'darwin') {
      const out = await new Promise<string>((resolve) => execFile('/usr/bin/pmset', ['-g', 'batt'], { timeout: 5000 }, (_e, stdout) => resolve(String(stdout ?? ''))))
      const match = /(\d{1,3})%/.exec(out)
      return match ? Number(match[1]) : null
    }
    if (process.platform === 'linux') {
      const dir = '/sys/class/power_supply'
      const battery = (await readdir(dir)).find((name) => /^BAT/i.test(name))
      if (!battery) return null
      const value = Number((await readFile(path.join(dir, battery, 'capacity'), 'utf8')).trim())
      return Number.isFinite(value) ? value : null
    }
  } catch {
    /* no battery to read */
  }
  return null
}

async function battery(): Promise<Battery> {
  // The CLI's stand-in for Electron has no battery to ask.
  const onBattery = typeof powerMonitor.isOnBatteryPower === 'function' ? powerMonitor.isOnBatteryPower() : false
  return { onBattery, percent: await batteryPercent() }
}

export const awakeFeature: Feature = {
  id: 'awake',
  register: (ctx) => {
    keeper = new AwakeKeeper({
      lid: systemLidKeeper(path.join(app.getPath('userData'), 'lid-awake-held'), async (bin) => onPath(bin)),
      enabled: lidSetting,
      battery,
      blockIdle: () => {
        const id = powerSaveBlocker.start('prevent-app-suspension')
        return () => powerSaveBlocker.stop(id)
      },
      onChange: (status) => ctx.send('awake:status', status)
    })
    for (const [reason, on] of early) keeper.set(reason, on)
    early.clear()
    void keeper.start()
    // Plugged in or unplugged: the battery's say changes.
    powerMonitor.on('on-ac', () => keeper?.settingsChanged())
    powerMonitor.on('on-battery', () => keeper?.settingsChanged())

    ctx.ipcMain.handle('awake:status', (): AwakeStatus | null => keeper?.status() ?? null)
    /** Turns the setting on: the one-time setup first (macOS asks for a password), then on. */
    ctx.ipcMain.handle('awake:enable', async (): Promise<{ ok: true } | { ok: false; error: string }> => {
      if (!keeper) return { ok: false, error: 'Eaon is still starting. Try again in a moment.' }
      const ready = keeper.status().ready ? ({ ok: true } as const) : await keeper.setUp()
      if (!ready.ok) return ready
      store.patchSettings({ general: { ...store.getSettings().general, lidAwake: true } })
      keeper.settingsChanged()
      return { ok: true }
    })
    ctx.ipcMain.handle('awake:disable', (): AwakeStatus | null => {
      store.patchSettings({ general: { ...store.getSettings().general, lidAwake: false } })
      keeper?.settingsChanged()
      return keeper?.status() ?? null
    })
  },
  dispose: () => {
    keeper?.stop()
  }
}
