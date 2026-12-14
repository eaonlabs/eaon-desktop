/**
 * Where Eaon's bundled native tools for this machine are kept: llama-server,
 * whisper-server, the Eaon CLI and Cua Driver each sit in a folder named
 * `<platform>-<arch>` (resources/llama/linux-arm64 and so on), the arch as the
 * build names it: electron-builder's `${arch}`, which is x64, arm64 or armv7l.
 *
 * Node calls 32-bit Arm `arm`, so a 32-bit Raspberry Pi OS (or any armhf
 * system) looks in `linux-armv7l`. Anything else Node runs on that Eaon
 * doesn't build for (ia32) looks in x64's folder, as it always has: the tools
 * are absent there, and each feature says so rather than starting the wrong
 * binary.
 */
export type BinaryArch = 'x64' | 'arm64' | 'armv7l'

export function binaryArch(arch: string = process.arch): BinaryArch {
  if (arch === 'arm64') return 'arm64'
  if (arch === 'arm') return 'armv7l'
  return 'x64'
}

/** `<platform>-<arch>`, the folder this machine's tools are in. */
export function binaryDir(platform: string = process.platform, arch: string = process.arch): string {
  return `${platform}-${binaryArch(arch)}`
}
