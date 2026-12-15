import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * scripts/install.sh, the one-line Linux installer: which package it picks
 * for which system. EAON_DRY_RUN=1 makes it say instead of do, and the
 * EAON_TEST_* settings stand in for the machine it would ask.
 */

const SCRIPT = join(process.cwd(), 'scripts', 'install.sh')

interface System {
  osRelease: string
  machine: string
  bits?: '32' | '64'
  dpkgArch?: string
  manager?: string
  root?: boolean
  sudo?: boolean
  libc?: 'glibc' | 'musl'
  fuse?: boolean
  format?: string
  /** A release feed (latest-linux*.yml) to pick the package from. */
  manifest?: string
  /** The commands the system has, in place of this machine's PATH. */
  path?: string
}

function run(system: System): { code: number; out: string; err: string } {
  const dir = mkdtempSync(join(tmpdir(), 'eaon-install-'))
  try {
    const release = join(dir, 'os-release')
    writeFileSync(release, system.osRelease)
    const env: Record<string, string> = {
      PATH: system.path ?? process.env.PATH ?? '/usr/bin:/bin',
      HOME: dir,
      EAON_DRY_RUN: '1',
      EAON_TEST_OS_RELEASE: release,
      EAON_TEST_KERNEL: 'Linux',
      EAON_TEST_MACHINE: system.machine,
      EAON_TEST_BITS: system.bits ?? (/arm(v7|v8|hf)|armv6/.test(system.machine) ? '32' : '64'),
      EAON_TEST_DPKG_ARCH: system.dpkgArch ?? '',
      EAON_TEST_MANAGER: system.manager ?? '',
      EAON_TEST_ROOT: system.root ? '0' : '1000',
      EAON_TEST_LIBC: system.libc ?? 'glibc',
      EAON_TEST_FUSE: system.fuse === false ? 'no' : 'yes'
    }
    if (!system.root) env.EAON_TEST_SUDO = system.sudo === false ? 'none' : 'sudo'
    if (system.format) env.EAON_FORMAT = system.format
    if (system.manifest) {
      env.EAON_TEST_MANIFEST = join(dir, 'feed.yml')
      writeFileSync(env.EAON_TEST_MANIFEST, system.manifest)
    }
    const result = spawnSync('sh', [SCRIPT], { env, encoding: 'utf8' })
    return { code: result.status ?? -1, out: result.stdout.trim(), err: result.stderr.trim() }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** The installer's answer as fields. */
function picked(system: System): Record<string, string> {
  const { code, out, err } = run(system)
  assert.equal(code, 0, err)
  return Object.fromEntries(
    out
      .replace(/^system=.*? family=/, 'family=')
      .split(' ')
      // At the first =: a checksum ends in base64's own.
      .map((pair) => [pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)] as [string, string])
  )
}

const RASPBIAN_BOOKWORM = 'PRETTY_NAME="Debian GNU/Linux 12 (bookworm)"\nID=debian\nVERSION_CODENAME=bookworm\n'
const RASPBIAN_OLD = 'PRETTY_NAME="Raspbian GNU/Linux 11 (bullseye)"\nID=raspbian\nID_LIKE=debian\n'
const UBUNTU = 'PRETTY_NAME="Ubuntu 24.04 LTS"\nID=ubuntu\nID_LIKE=debian\n'
const MINT = 'PRETTY_NAME="Linux Mint 22"\nID=linuxmint\nID_LIKE="ubuntu debian"\n'
const FEDORA = 'PRETTY_NAME="Fedora Linux 41"\nID=fedora\n'
const ROCKY = 'PRETTY_NAME="Rocky Linux 9"\nID="rocky"\nID_LIKE="rhel centos fedora"\n'
const OPENSUSE = 'PRETTY_NAME="openSUSE Tumbleweed"\nID="opensuse-tumbleweed"\nID_LIKE="opensuse suse"\n'
const ARCH = 'PRETTY_NAME="Arch Linux"\nID=arch\n'
const MANJARO = 'PRETTY_NAME="Manjaro Linux"\nID=manjaro\nID_LIKE=arch\n'
const GENTOO = 'PRETTY_NAME="Gentoo Linux"\nID=gentoo\n'
const ALPINE = 'PRETTY_NAME="Alpine Linux v3.20"\nID=alpine\n'

test('the script is valid POSIX sh', () => {
  execFileSync('sh', ['-n', SCRIPT])
})

test('Raspberry Pi OS: the .deb for its system, 32-bit even on a 64-bit kernel', () => {
  assert.deepEqual(
    { ...picked({ osRelease: RASPBIAN_BOOKWORM, machine: 'aarch64', bits: '64', dpkgArch: 'arm64', manager: 'apt' }) },
    { family: 'debian', arch: 'arm64', format: 'deb', manager: 'apt', feed: 'latest-linux-arm64.yml', sudo: 'sudo', fuse: 'yes' }
  )
  // 32-bit Raspberry Pi OS on a Pi 4 or 5 runs a 64-bit kernel.
  const pi32 = picked({ osRelease: RASPBIAN_BOOKWORM, machine: 'aarch64', bits: '32', dpkgArch: 'armhf', manager: 'apt' })
  assert.equal(pi32.arch, 'armv7l')
  assert.equal(pi32.format, 'deb')
  assert.equal(pi32.feed, 'latest-linux-armv7l.yml')
  // A Pi 2 or 3 on 32-bit Raspberry Pi OS, as the older releases named it.
  const pi3 = picked({ osRelease: RASPBIAN_OLD, machine: 'armv7l', manager: 'apt' })
  assert.equal(pi3.family, 'debian')
  assert.equal(pi3.arch, 'armv7l')
})

test('each family gets its own package and manager', () => {
  const cases: [string, string, string, string, string][] = [
    [UBUNTU, 'x86_64', 'apt', 'deb', 'latest-linux.yml'],
    [MINT, 'x86_64', 'apt', 'deb', 'latest-linux.yml'],
    [FEDORA, 'aarch64', 'dnf', 'rpm', 'latest-linux-arm64.yml'],
    [ROCKY, 'x86_64', 'dnf', 'rpm', 'latest-linux.yml'],
    [OPENSUSE, 'x86_64', 'zypper', 'rpm', 'latest-linux.yml'],
    [ARCH, 'x86_64', 'pacman', 'pacman', 'latest-linux.yml'],
    [MANJARO, 'aarch64', 'pacman', 'pacman', 'latest-linux-arm64.yml']
  ]
  for (const [osRelease, machine, manager, format, feed] of cases) {
    const got = picked({ osRelease, machine, manager })
    assert.equal(got.format, format, `${osRelease.split('\n')[0]}: ${format}`)
    assert.equal(got.manager, manager)
    assert.equal(got.feed, feed)
  }
})

test('the AppImage for anything else, without sudo, or where the family’s manager is missing', () => {
  assert.equal(picked({ osRelease: GENTOO, machine: 'x86_64' }).format, 'appimage')
  assert.equal(picked({ osRelease: UBUNTU, machine: 'x86_64', manager: 'apt', sudo: false }).format, 'appimage')
  assert.equal(picked({ osRelease: FEDORA, machine: 'x86_64', manager: '' }).format, 'appimage')
  // Root needs no sudo.
  const root = picked({ osRelease: UBUNTU, machine: 'x86_64', manager: 'apt', root: true, sudo: false })
  assert.equal(root.format, 'deb')
  assert.equal(root.sudo, 'none')
})

test('32-bit Arm has no .rpm or .pacman: the AppImage instead, or a plain answer when one is asked for', () => {
  assert.equal(picked({ osRelease: FEDORA, machine: 'armv7l', manager: 'dnf' }).format, 'appimage')
  assert.equal(picked({ osRelease: ARCH, machine: 'armv7l', manager: 'pacman' }).format, 'appimage')
  const asked = run({ osRelease: ARCH, machine: 'armv7l', manager: 'pacman', format: 'pacman' })
  assert.notEqual(asked.code, 0)
  assert.match(asked.err, /no \.pacman for 32-bit Arm/)
})

test('EAON_FORMAT picks the package, and a system package without sudo says what to do', () => {
  assert.equal(picked({ osRelease: UBUNTU, machine: 'x86_64', manager: 'apt', format: 'appimage' }).format, 'appimage')
  const nosudo = run({ osRelease: GENTOO, machine: 'x86_64', sudo: false, format: 'deb' })
  assert.notEqual(nosudo.code, 0)
  assert.match(nosudo.err, /needs root, sudo or doas/)
  const unknown = run({ osRelease: UBUNTU, machine: 'x86_64', format: 'snap' })
  assert.notEqual(unknown.code, 0)
  assert.match(unknown.err, /appimage, deb, rpm or pacman/)
})

test('it says plainly what it can’t run on', () => {
  const zero = run({ osRelease: RASPBIAN_OLD, machine: 'armv6l', manager: 'apt' })
  assert.notEqual(zero.code, 0)
  assert.match(zero.err, /Raspberry Pi Zero or Pi 1/)
  const alpine = run({ osRelease: ALPINE, machine: 'x86_64', libc: 'musl' })
  assert.notEqual(alpine.code, 0)
  assert.match(alpine.err, /musl/)
  const old = run({ osRelease: UBUNTU, machine: 'i686' })
  assert.notEqual(old.code, 0)
  assert.match(old.err, /32-bit Intel/)
  const mac = spawnSync('sh', [SCRIPT], { env: { PATH: process.env.PATH ?? '', HOME: tmpdir(), EAON_DRY_RUN: '1', EAON_TEST_KERNEL: 'Darwin' }, encoding: 'utf8' })
  assert.notEqual(mac.status, 0)
  assert.match(mac.stderr, /for Linux/)
})

/** A release feed as electron-builder writes it (this one is v2026.7.9's for x64, shortened). */
const FEED = `version: 2026.7.9
files:
  - url: Eaon-2026.7.9.AppImage
    sha512: 8NknOmpALaUAkJ8VekP8igFdq5EkTp8SONL7090hA+XuvJM5LwXq/pidtePmvdVww98Gn4Bk6dBcYdPvzsN0Uw==
    size: 197107031
    blockMapSize: 205659
  - url: eaon-desktop_2026.7.9_amd64.deb
    sha512: TX9j7LPf6wVCKe+QlsKKzR8MrsT4PiYjEHKBR0H1kpXA2GOlXRvc6sLJDMHvudq3J5gCVakraU2ZsCW1qydMDg==
    size: 166414764
  - url: eaon-desktop-2026.7.9.pacman
    sha512: 3RC5CQCWcctS4SJTz095fLBXUd34HBJmeSSPJBRRpy5ELPrHx5KRUnNFdEL3hyPeH02EzWd5RATZBCDDwBQRcA==
    size: 152736460
  - url: eaon-desktop-2026.7.9.x86_64.rpm
    sha512: 5QRE0uYRf3vs3ijYh97wXbJj8S7Q7h62W63lOL3BTrOc9kOtX6h8qEPefvcI4t4Wzk3bAKdi18aJrs+u4zPkNA==
    size: 148272885
path: Eaon-2026.7.9.AppImage
sha512: 8NknOmpALaUAkJ8VekP8igFdq5EkTp8SONL7090hA+XuvJM5LwXq/pidtePmvdVww98Gn4Bk6dBcYdPvzsN0Uw==
releaseDate: '2026-12-06T19:30:53.837Z'
`

test('it takes the package and its own checksum from the release feed', () => {
  const expect: [System, string, string][] = [
    [{ osRelease: UBUNTU, machine: 'x86_64', manager: 'apt' }, 'eaon-desktop_2026.7.9_amd64.deb', 'TX9j7LPf'],
    [{ osRelease: FEDORA, machine: 'x86_64', manager: 'dnf' }, 'eaon-desktop-2026.7.9.x86_64.rpm', '5QRE0uYR'],
    [{ osRelease: ARCH, machine: 'x86_64', manager: 'pacman' }, 'eaon-desktop-2026.7.9.pacman', '3RC5CQCW'],
    [{ osRelease: GENTOO, machine: 'x86_64' }, 'Eaon-2026.7.9.AppImage', '8NknOmpA']
  ]
  for (const [system, file, sha] of expect) {
    const got = picked({ ...system, manifest: FEED })
    assert.equal(got.package, file)
    assert.ok(got.sha512.startsWith(sha) && got.sha512.endsWith('=='), `${file}'s own SHA-512, whole (${got.sha512})`)
  }
})

test('the feed is read without awk, which a minimal openSUSE doesn’t have', () => {
  // Every command this machine has, but no awk of any kind.
  const bin = mkdtempSync(join(tmpdir(), 'eaon-noawk-'))
  try {
    // The first of each name on PATH, as the shell would find it.
    const seen = new Set<string>()
    for (const dir of (process.env.PATH ?? '/usr/bin:/bin').split(':')) {
      if (!dir || !existsSync(dir)) continue
      for (const name of readdirSync(dir)) {
        if (/awk$/.test(name) || seen.has(name)) continue
        seen.add(name)
        symlinkSync(join(dir, name), join(bin, name))
      }
    }
    const got = picked({ osRelease: OPENSUSE, machine: 'x86_64', manager: 'zypper', manifest: FEED, path: bin })
    assert.equal(got.package, 'eaon-desktop-2026.7.9.x86_64.rpm')
    assert.ok(got.sha512.startsWith('5QRE0uYR') && got.sha512.endsWith('=='), got.sha512)
  } finally {
    rmSync(bin, { recursive: true, force: true })
  }
})

test('no FUSE is noticed, so the AppImage is unpacked rather than left unable to start', () => {
  assert.equal(picked({ osRelease: GENTOO, machine: 'x86_64', fuse: false }).fuse, 'no')
})
