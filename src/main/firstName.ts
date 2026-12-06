import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { userInfo } from 'node:os'

/**
 * The person's first name, for a worker to greet them by and call them by: the
 * account's full name (macOS's "Full Name", Linux's from passwd), its first
 * word. Null where there isn't one (Windows, an account with no full name).
 * It never leaves this computer except inside the workers' own prompts.
 *
 * Looked up once, at launch (`primeFirstName`), so the worker prompt can read
 * it without waiting and without changing between turns.
 */

let looked: Promise<string | null> | null = null
let known: string | null = null

export function firstName(): Promise<string | null> {
  looked ??= fullName()
    .catch(() => null)
    .then((full) => {
      const first = full?.trim().split(/\s+/)[0] ?? ''
      // A real name has a letter in it; "root" or an empty field is no use.
      known = /\p{L}/u.test(first) && first.toLowerCase() !== userInfo().username.toLowerCase() ? first : null
      return known
    })
  return looked
}

/** What the lookup found, once it has run; null before that. */
export function firstNameNow(): string | null {
  return known
}

export function primeFirstName(): void {
  void firstName()
}

function fullName(): Promise<string | null> {
  if (process.platform === 'darwin') return run('id', ['-F'])
  if (process.platform === 'linux') {
    const uid = String(userInfo().uid)
    return readFile('/etc/passwd', 'utf8').then((text) => {
      const entry = text.split('\n').find((line) => line.split(':')[2] === uid)
      return entry?.split(':')[4]?.split(',')[0]?.trim() || null
    })
  }
  return Promise.resolve(null)
}

function run(command: string, args: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(command, args, { timeout: 3000 }, (error, stdout) => resolve(error ? null : String(stdout).trim() || null))
  })
}
