import type { AwakeReason, AwakeStatus } from '@shared/awake'
import type { LidKeeper } from './lid'

export type { AwakeReason, AwakeStatus }

/**
 * What keeps the computer awake, and how (features/awake). Each part of Eaon
 * says when it has work going (`set`), and this holds the computer awake for
 * as long as any of them does:
 *
 * - against idle sleep (a locked screen, nobody at the keyboard): always for
 *   an agent at work in an ADE terminal, as for a worker's job (which holds
 *   its own); for everything once the lid setting is on;
 * - with the lid closed, while Settings → General → Keep working with the
 *   lid closed is on: through the system (lid.ts). On battery it lets the
 *   computer sleep once the charge is down to 20%, and holds again once it
 *   is plugged in or back over 25%.
 */

export interface Battery {
  onBattery: boolean
  /** 0–100, or null where it can't be read. */
  percent: number | null
}

export interface AwakeKeeperDeps {
  lid: LidKeeper
  /** Settings → General → Keep working with the lid closed. */
  enabled: () => boolean
  battery: () => Promise<Battery>
  /** Holds idle sleep off (Electron's powerSaveBlocker, 'prevent-app-suspension'); returns how to let go. */
  blockIdle: () => () => void
  /** Told whenever the status changes. */
  onChange?: (status: AwakeStatus) => void
  /** How often to look at the battery while holding on battery. */
  batteryEveryMs?: number
}

export const LOW_BATTERY = 20
/** Back over this (or plugged in), it holds again: no flapping round 20%. */
export const RECOVERED_BATTERY = 25

export class AwakeKeeper {
  private readonly reasons = new Set<AwakeReason>()
  private releaseIdle: (() => void) | null = null
  private holding = false
  private ready = false
  private lowBattery = false
  /** The battery has been looked at since the hold was last wanted: until then it isn't taken. */
  private batteryKnown = false
  private batteryTimer: NodeJS.Timeout | null = null
  /** One change to the system at a time, in order. */
  private queue: Promise<void> = Promise.resolve()

  constructor(private readonly deps: AwakeKeeperDeps) {}

  /** Looks once at whether the lid setting is set up, and clears what a crashed run left. */
  async start(): Promise<void> {
    await this.deps.lid.recoverStale().catch(() => undefined)
    this.ready = this.deps.lid.platform !== null && (await this.deps.lid.ready().catch(() => false))
    this.update()
  }

  set(reason: AwakeReason, on: boolean): void {
    if (on === this.reasons.has(reason)) return
    if (on) this.reasons.add(reason)
    else this.reasons.delete(reason)
    this.update()
  }

  /** Turning the setting on: the one-time setup first (macOS asks for a password). */
  async setUp(): Promise<{ ok: true } | { ok: false; error: string }> {
    const result = await this.deps.lid.setup()
    if (result.ok) this.ready = true
    this.update()
    return result
  }

  /** The setting changed, or the computer was plugged in or unplugged. */
  settingsChanged(): void {
    this.update()
    if (this.batteryTimer) void this.checkBattery()
  }

  status(): AwakeStatus {
    return {
      supported: this.deps.lid.platform !== null,
      enabled: this.deps.enabled(),
      ready: this.ready,
      holding: this.holding,
      reasons: [...this.reasons],
      lowBattery: this.lowBattery
    }
  }

  /** At quit: let the computer sleep again, now. */
  stop(): void {
    if (this.batteryTimer) clearInterval(this.batteryTimer)
    this.batteryTimer = null
    this.releaseIdle?.()
    this.releaseIdle = null
    this.holding = false
    this.deps.lid.releaseNow()
  }

  private lidWanted(): boolean {
    return this.deps.enabled() && this.ready && this.reasons.size > 0
  }

  private update(): void {
    const lid = this.lidWanted()
    // Idle sleep: an ADE agent's work always holds it off; with the lid setting on, any work does.
    const idle = this.reasons.has('ade') || (this.deps.enabled() && this.reasons.size > 0)
    if (idle && !this.releaseIdle) this.releaseIdle = this.deps.blockIdle()
    else if (!idle && this.releaseIdle) {
      this.releaseIdle()
      this.releaseIdle = null
    }
    // The battery is looked at while the lid hold is wanted at all, so a low one lets go and a charged one takes hold again.
    if (lid && !this.batteryTimer) {
      this.batteryTimer = setInterval(() => void this.checkBattery(), this.deps.batteryEveryMs ?? 60_000)
      this.batteryTimer.unref?.()
      void this.checkBattery()
    } else if (!lid && this.batteryTimer) {
      clearInterval(this.batteryTimer)
      this.batteryTimer = null
      // A low battery stays low until it is plugged in or charged past 25%, work or no work.
      this.batteryKnown = false
    }
    // Not before the battery is known: a low one mustn't be held even for a moment.
    this.apply(lid && this.batteryKnown && !this.lowBattery)
  }

  private async checkBattery(): Promise<void> {
    const battery = await this.deps.battery().catch((): Battery => ({ onBattery: false, percent: null }))
    const was = this.lowBattery
    const first = !this.batteryKnown
    if (!battery.onBattery || battery.percent === null) this.lowBattery = false
    else if (battery.percent <= LOW_BATTERY) this.lowBattery = true
    else if (battery.percent >= RECOVERED_BATTERY) this.lowBattery = false
    // Stopped wanting it while the battery was read: nothing to take now.
    if (!this.batteryTimer) return
    this.batteryKnown = true
    if (first || was !== this.lowBattery) this.apply(this.lidWanted() && !this.lowBattery)
  }

  private apply(hold: boolean): void {
    this.queue = this.queue.then(async () => {
      if (hold !== this.holding) {
        await this.deps.lid.hold(hold).catch(() => undefined)
        this.holding = hold
      }
      this.deps.onChange?.(this.status())
    })
  }

  /** Waits for the changes asked for so far to reach the system (for tests). */
  settled(): Promise<void> {
    return this.queue
  }
}
