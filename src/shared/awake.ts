/** Who has work going, for keeping the computer awake (main/features/awake): a chat's reply, a worker's job, anything at work in an ADE terminal, or Eaon Remote linked so the web can reach it. */
export type AwakeReason = 'chat' | 'workers' | 'ade' | 'remote'

/** Settings → General → Keep working with the lid closed, as it stands. */
export interface AwakeStatus {
  /** Where keeping it awake with the lid closed works at all. */
  supported: boolean
  /** The setting is on. */
  enabled: boolean
  /** On and set up (macOS: the password was given). */
  ready: boolean
  /** Held awake with the lid closed right now. */
  holding: boolean
  /** What is keeping it awake now. */
  reasons: AwakeReason[]
  /** Let sleep for a low battery. */
  lowBattery: boolean
}
