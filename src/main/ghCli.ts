import { accessSync, constants } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/**
 * Where the GitHub CLI is on this computer. On PATH first; then where its
 * installers put it, because an app opened from the Dock, Start or a
 * launcher often has a shorter PATH than a terminal (Homebrew's folder
 * isn't on a Mac app's). EAON_GH_BIN names a stand-in for the tests.
 */
export function findGh(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform, exists: (file: string) => boolean = executable): string | null {
  const pinned = env['EAON_GH_BIN']?.trim()
  if (pinned) return exists(pinned) ? pinned : null
  const names = platform === 'win32' ? ['gh.exe', 'gh.cmd'] : ['gh']
  const sep = platform === 'win32' ? ';' : ':'
  const join = platform === 'win32' ? path.win32.join : path.posix.join
  const onPath = (env['PATH'] ?? env['Path'] ?? '')
    .split(sep)
    .filter(Boolean)
    .flatMap((dir) => names.map((name) => join(dir, name)))
  return [...onPath, ...knownPlaces(env, platform)].find(exists) ?? null
}

/** Where the GitHub CLI's installers put it, by system. */
export function knownPlaces(env: NodeJS.ProcessEnv, platform: NodeJS.Platform): string[] {
  const home = env['HOME'] || env['USERPROFILE'] || os.homedir()
  if (platform === 'win32') {
    const programFiles = env['ProgramFiles'] || 'C:\\Program Files'
    const local = env['LOCALAPPDATA'] || path.win32.join(home, 'AppData', 'Local')
    return [
      path.win32.join(programFiles, 'GitHub CLI', 'gh.exe'),
      path.win32.join(local, 'Programs', 'GitHub CLI', 'gh.exe'),
      path.win32.join(home, 'scoop', 'shims', 'gh.exe'),
      path.win32.join(env['ProgramData'] || 'C:\\ProgramData', 'chocolatey', 'bin', 'gh.exe')
    ]
  }
  const common = ['/usr/local/bin/gh', path.join(home, '.local', 'bin', 'gh'), path.join(home, 'bin', 'gh')]
  if (platform === 'darwin') return ['/opt/homebrew/bin/gh', ...common, '/opt/local/bin/gh']
  return ['/usr/bin/gh', ...common, '/home/linuxbrew/.linuxbrew/bin/gh', '/snap/bin/gh']
}

function executable(file: string): boolean {
  try {
    accessSync(file, constants.X_OK)
    return true
  } catch {
    return false
  }
}
