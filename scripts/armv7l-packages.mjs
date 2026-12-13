// For the 32-bit Arm build (.github/workflows/linux.yml, armv7l): swaps the
// per-processor packages npm installed for the x64 machine doing the build
// for their 32-bit Arm builds, so the package ships the ones a 32-bit
// Raspberry Pi OS loads. Only sharp (which baileys uses) ships a native part
// per processor at run time; node-pty is compiled for armv7l separately, and
// the Agent SDK's per-processor copies of Claude Code aren't shipped at all.
//
// Each comes from the registry at the exact version package-lock.json pins,
// and is checked against the lockfile's integrity hash before it goes in.
//
//   node scripts/armv7l-packages.mjs
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const SWAPS = [
  ['@img/sharp-linux-x64', '@img/sharp-linux-arm'],
  ['@img/sharp-libvips-linux-x64', '@img/sharp-libvips-linux-arm']
]

const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'))
const tmp = mkdtempSync(join(tmpdir(), 'eaon-armv7l-'))
try {
  for (const [from, to] of SWAPS) {
    const entry = lock.packages[`node_modules/${to}`]
    if (!entry?.version || !entry.integrity) throw new Error(`package-lock.json has no ${to}`)
    // `npm pack` prints the tarball's file name last.
    const name = execFileSync('npm', ['pack', `${to}@${entry.version}`, '--pack-destination', tmp, '--silent'], { encoding: 'utf8' }).trim().split('\n').pop()
    const tarball = join(tmp, name)
    const [algorithm, expected] = entry.integrity.split('-')
    const actual = createHash(algorithm).update(readFileSync(tarball)).digest('base64')
    if (actual !== expected) throw new Error(`${to}@${entry.version} doesn't match package-lock.json's integrity`)
    const dir = join('node_modules', to)
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(dir, { recursive: true })
    execFileSync('tar', ['-xzf', tarball, '-C', dir, '--strip-components=1'])
    if (existsSync(join('node_modules', from))) rmSync(join('node_modules', from), { recursive: true, force: true })
    console.log(`[armv7l] ${from} → ${to}@${entry.version}`)
  }
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
