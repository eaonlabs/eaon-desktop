import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findGh, knownPlaces } from '../src/main/ghCli'

/** The GitHub CLI is found where its installers put it, also when an app's PATH leaves that folder out. */

const noPath = { PATH: '/nowhere', HOME: '/Users/alex' }

test('on a Mac, Homebrew’s gh is found off PATH', () => {
  assert.equal(findGh(noPath, 'darwin', (file) => file === '/opt/homebrew/bin/gh'), '/opt/homebrew/bin/gh')
  assert.equal(findGh(noPath, 'darwin', (file) => file === '/usr/local/bin/gh'), '/usr/local/bin/gh')
})

test('on Windows, the installer’s folder and the package managers’', () => {
  const env = { PATH: '', USERPROFILE: 'C:\\Users\\alex', ProgramFiles: 'C:\\Program Files', LOCALAPPDATA: 'C:\\Users\\alex\\AppData\\Local' }
  const places = knownPlaces(env, 'win32')
  assert.equal(places[0], 'C:\\Program Files\\GitHub CLI\\gh.exe')
  assert.ok(places.includes('C:\\Users\\alex\\scoop\\shims\\gh.exe'))
})

test('on Linux, the packages’ folder and Linuxbrew’s', () => {
  const places = knownPlaces(noPath, 'linux')
  assert.equal(places[0], '/usr/bin/gh')
  assert.ok(places.includes('/home/linuxbrew/.linuxbrew/bin/gh'))
})

test('none installed is null; EAON_GH_BIN wins when it is there', () => {
  assert.equal(findGh(noPath, 'darwin', () => false), null)
  assert.equal(findGh({ ...noPath, EAON_GH_BIN: '/tmp/stand-in/gh' }, 'darwin', () => true), '/tmp/stand-in/gh')
  assert.equal(findGh({ ...noPath, EAON_GH_BIN: '/tmp/missing/gh' }, 'darwin', () => false), null)
})
