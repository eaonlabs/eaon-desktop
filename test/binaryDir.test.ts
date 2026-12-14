import { test } from 'node:test'
import assert from 'node:assert/strict'
import { binaryArch, binaryDir } from '../src/main/binaryDir'

/**
 * Where the bundled tools for a machine are: the folder names the build
 * writes (electron-builder's ${arch}), whatever Node calls the processor.
 */

test('each processor Eaon builds for finds its own folder', () => {
  assert.equal(binaryDir('linux', 'x64'), 'linux-x64')
  assert.equal(binaryDir('linux', 'arm64'), 'linux-arm64')
  // Node says `arm` on 32-bit Raspberry Pi OS; the build says armv7l.
  assert.equal(binaryDir('linux', 'arm'), 'linux-armv7l')
  assert.equal(binaryDir('win32', 'arm64'), 'win32-arm64')
  assert.equal(binaryDir('darwin', 'x64'), 'darwin-x64')
})

test('a processor Eaon has no build for looks where x64’s are, as before', () => {
  assert.equal(binaryArch('ia32'), 'x64')
  assert.equal(binaryArch(), binaryArch(process.arch))
})
