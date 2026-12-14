import { execFile, spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir, userInfo } from 'node:os'
import path from 'node:path'

/**
 * Keeping the computer awake with its lid closed (Settings → General → Keep
 * working with the lid closed). An app can hold off idle sleep, but closing
 * the lid sleeps the computer whatever apps ask, so this goes to the system:
 *
 * - macOS: `pmset -a disablesleep 1`, which only root may run. Turning the
 *   setting on asks for an administrator's password once, to allow exactly
 *   `pmset -a disablesleep 1` and `… 0` for this user without one
 *   (/etc/sudoers.d/eaon-lid-awake); from then on Eaon sets it while work
 *   runs and clears it when it stops. If Eaon ends without clearing it (a
 *   crash, a force quit), a small watcher it left clears it, and so does
 *   the next launch.
 * - Linux: a systemd-logind inhibitor on the lid switch and sleep, held by a
 *   child that ends with Eaon.
 * - Windows: not yet.
 */

export type LidPlatform = 'mac' | 'linux'

export interface LidKeeper {
  /** Where it works at all: null on a system it doesn't support. */
  readonly platform: LidPlatform | null
  /** Set up and allowed (macOS: the password was given and the rule is in place). */
  ready(): Promise<boolean>
  /** The one-time setup: macOS asks for an administrator's password. */
  setup(): Promise<{ ok: true } | { ok: false; error: string }>
  /** Holds the computer awake with the lid closed, or lets it sleep as usual again. */
  hold(on: boolean): Promise<void>
  /** At quit: lets it sleep again now, without waiting. */
  releaseNow(): void
  /** At launch: clears a hold an earlier run left behind (it crashed before clearing it). */
  recoverStale(): Promise<void>
}

export interface RunResult {
  code: number
  stdout: string
  stderr: string
}

/** What it runs, so a test can see the commands without running them. */
export interface LidDeps {
  platform: NodeJS.Platform
  pid: number
  /** Where it notes that it holds the computer awake, for the next launch to clear after a crash. */
  markerFile: string
  run: (cmd: string, args: string[]) => Promise<RunResult>
  runSync: (cmd: string, args: string[]) => void
  /** Starts a child that lives on its own; returns it, to end it. */
  spawnDetached: (cmd: string, args: string[], detached: boolean) => ChildProcess | null
  onPath: (bin: string) => Promise<string | null>
  username: () => string
  /** Writes the rule to a private temporary file; returns its path and how to remove it. */
  stageRule: (text: string) => { file: string; remove: () => void }
  exists: (file: string) => boolean
  writeMarker: (file: string) => void
  removeMarker: (file: string) => void
}

const PMSET = '/usr/bin/pmset'
const SUDO = '/usr/bin/sudo'
const RULE_FILE = '/etc/sudoers.d/eaon-lid-awake'
/** A sudoers user name: nothing that could widen the rule. */
const SAFE_USER = /^[A-Za-z0-9._-]{1,64}$/

/** The rule: this user may run exactly these two, as root, without a password. */
export function sudoersRule(user: string): string {
  return [
    '# Written by Eaon (Settings > General > Keep working with the lid closed):',
    '# lets it keep this Mac awake with its lid closed while work runs, and let it sleep again.',
    `${user} ALL=(root) NOPASSWD: ${PMSET} -a disablesleep 1, ${PMSET} -a disablesleep 0`,
    ''
  ].join('\n')
}

/** The AppleScript that checks the staged rule and installs it, behind the system's password prompt. */
export function installScript(staged: string): string {
  if (!/^[\w./-]+$/.test(staged)) throw new Error('unexpected temporary path')
  const shell = `/usr/sbin/visudo -cf '${staged}' && /usr/bin/install -m 0440 -o root -g wheel '${staged}' ${RULE_FILE}`
  return `do shell script "${shell}" with prompt "Eaon wants to keep your Mac awake with its lid closed while work runs." with administrator privileges`
}

/** A child that waits for Eaon (`pid`) to end, then runs `then`: a shell loop, so it needs nothing else installed. */
export function afterExit(pid: number, then: string): string[] {
  return ['-c', `while kill -0 ${pid} 2>/dev/null; do sleep 5; done${then ? `; ${then}` : ''}`]
}

export function createLidKeeper(deps: LidDeps): LidKeeper {
  if (deps.platform === 'darwin') return macKeeper(deps)
  if (deps.platform === 'linux') return linuxKeeper(deps)
  return {
    platform: null,
    ready: async () => false,
    setup: async () => ({ ok: false, error: 'Keeping the computer awake with its lid closed isn’t available on this system yet.' }),
    hold: async () => undefined,
    releaseNow: () => undefined,
    recoverStale: async () => undefined
  }
}

function macKeeper(deps: LidDeps): LidKeeper {
  /** Eaon set it (not someone else, or another app): only then does it clear it. */
  let ours = false
  let watcher: ChildProcess | null = null
  const sleepDisabled = async (): Promise<boolean> => /\bSleepDisabled\s+1\b/.test((await deps.run(PMSET, ['-g'])).stdout)
  const set = (on: boolean): Promise<RunResult> => deps.run(SUDO, ['-n', PMSET, '-a', 'disablesleep', on ? '1' : '0'])
  const stopWatcher = (): void => {
    watcher?.kill()
    watcher = null
  }
  return {
    platform: 'mac',
    async ready() {
      // -k: not on the strength of a password typed in a terminal a few minutes ago, which runs out.
      return (await deps.run(SUDO, ['-k', '-n', '-l', PMSET, '-a', 'disablesleep', '1'])).code === 0
    },
    async setup() {
      const user = deps.username()
      if (!SAFE_USER.test(user)) return { ok: false, error: `Your user name (${user}) can’t be used in the system’s rule.` }
      const staged = deps.stageRule(sudoersRule(user))
      try {
        const res = await deps.run('/usr/bin/osascript', ['-e', installScript(staged.file)])
        if (res.code !== 0) {
          return { ok: false, error: /-128|cancel/i.test(res.stderr) ? 'Cancelled: it needs your password to keep your Mac awake with its lid closed.' : `macOS said: ${res.stderr.trim() || 'it couldn’t be set up.'}` }
        }
      } finally {
        staged.remove()
      }
      return (await this.ready()) ? { ok: true } : { ok: false, error: 'It was set up, but macOS still won’t let Eaon keep the Mac awake. Try turning it on again.' }
    },
    async hold(on) {
      if (on) {
        if (ours) return
        // Already off for something else (another app, or by hand): leave it to them.
        if (await sleepDisabled()) return
        if ((await set(true)).code !== 0) return
        ours = true
        deps.writeMarker(deps.markerFile)
        // Clears it if Eaon ends without doing so.
        watcher = deps.spawnDetached('/bin/sh', afterExit(deps.pid, `${SUDO} -n ${PMSET} -a disablesleep 0`), true)
        return
      }
      if (!ours) return
      ours = false
      stopWatcher()
      await set(false)
      deps.removeMarker(deps.markerFile)
    },
    releaseNow() {
      if (!ours) return
      ours = false
      stopWatcher()
      deps.runSync(SUDO, ['-n', PMSET, '-a', 'disablesleep', '0'])
      deps.removeMarker(deps.markerFile)
    },
    async recoverStale() {
      if (!deps.exists(deps.markerFile)) return
      await set(false)
      deps.removeMarker(deps.markerFile)
    }
  }
}

function linuxKeeper(deps: LidDeps): LidKeeper {
  let inhibitor: ChildProcess | null = null
  return {
    platform: 'linux',
    ready: async () => Boolean(await deps.onPath('systemd-inhibit')),
    setup: async () =>
      (await deps.onPath('systemd-inhibit')) ? { ok: true } : { ok: false, error: 'This system has no systemd-inhibit, which Eaon uses to keep it awake with its lid closed.' },
    async hold(on) {
      if (on === Boolean(inhibitor)) return
      if (!on) {
        inhibitor?.kill()
        inhibitor = null
        return
      }
      // The inhibitor lasts as long as its child, which ends with Eaon.
      inhibitor = deps.spawnDetached(
        'systemd-inhibit',
        ['--what=handle-lid-switch:sleep:idle', '--who=Eaon', '--why=Work is running', '--mode=block', '/bin/sh', ...afterExit(deps.pid, '')],
        false
      )
      inhibitor?.once('exit', () => (inhibitor = null))
    },
    releaseNow() {
      inhibitor?.kill()
      inhibitor = null
    },
    recoverStale: async () => undefined
  }
}

/** The keeper for this computer, running real commands. */
export function systemLidKeeper(markerFile: string, onPath: (bin: string) => Promise<string | null>): LidKeeper {
  return createLidKeeper({
    platform: process.platform,
    pid: process.pid,
    markerFile,
    run: (cmd, args) =>
      new Promise((resolve) => {
        execFile(cmd, args, { timeout: 120_000 }, (error, stdout, stderr) => {
          const code = error ? (typeof (error as { code?: unknown }).code === 'number' ? ((error as { code: number }).code) : 1) : 0
          resolve({ code, stdout: String(stdout ?? ''), stderr: String(stderr ?? '') })
        })
      }),
    runSync: (cmd, args) => {
      spawnSync(cmd, args, { timeout: 3000, stdio: 'ignore' })
    },
    spawnDetached: (cmd, args, detached) => {
      try {
        const child = spawn(cmd, args, { detached, stdio: 'ignore' })
        child.on('error', () => undefined)
        if (detached) child.unref()
        return child
      } catch {
        return null
      }
    },
    onPath,
    username: () => userInfo().username,
    stageRule: (text) => {
      const dir = mkdtempSync(path.join(tmpdir(), 'eaon-lid-'))
      const file = path.join(dir, 'rule')
      writeFileSync(file, text, { mode: 0o600 })
      return { file, remove: () => rmSync(dir, { recursive: true, force: true }) }
    },
    exists: existsSync,
    writeMarker: (file) => writeFileSync(file, String(Date.now())),
    removeMarker: (file) => {
      try {
        unlinkSync(file)
      } catch {
        /* already gone */
      }
    }
  })
}
