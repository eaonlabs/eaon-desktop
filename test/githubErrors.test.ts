import { test } from 'node:test'
import assert from 'node:assert/strict'
import { describeGhError } from '../src/main/github'

/**
 * Why the Pull requests page couldn't load, as the page reads it: missing
 * and signed out turn into setup steps there, anything else is what gh said.
 */

/** An error shaped as execFile's: the command line first, then gh's stderr. */
const failed = (stderr: string, code: unknown): Error =>
  Object.assign(new Error(`Command failed: gh search prs --author=@me --json url\n${stderr}`), { code, stderr })

test('signed out, by gh’s exit code whatever it says', () => {
  const signedOut = 'Not signed in to GitHub CLI. Run "gh auth login" in a terminal.'
  assert.equal(describeGhError(failed('To get started with GitHub CLI, please run:  gh auth login\n', 4)), signedOut)
  assert.equal(describeGhError(failed('not logged in\n', 4)), signedOut)
})

test('not installed', () => {
  assert.equal(describeGhError(Object.assign(new Error('spawn gh ENOENT'), { code: 'ENOENT' })), 'GitHub CLI (gh) is not installed.')
})

test('anything else is gh’s own first line, not the command line', () => {
  assert.equal(describeGhError(failed('\nHTTP 502: Bad Gateway (https://api.github.com/search/issues)\n', 1)), 'HTTP 502: Bad Gateway (https://api.github.com/search/issues)')
  assert.equal(describeGhError(new Error('Something broke')), 'Something broke')
})
