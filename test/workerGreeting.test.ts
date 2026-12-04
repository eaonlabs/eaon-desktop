import { test } from 'node:test'
import assert from 'node:assert/strict'
import { greeting } from '../src/renderer/src/components/workers/greeting'

/** A new worker's hello: by name, at its time of day, with what it can already use and do. */

const at = (hour: number): number => new Date(2026, 11, 3, hour, 14).getTime()
const base = { name: 'Gemma', purpose: '', access: 'autonomous' as const, user: 'Sanshray', apps: [] as string[], platform: 'darwin' }

test('it says hello by name, for the time of day it was made', () => {
  assert.match(greeting({ ...base, at: at(8) }).hello, /^Morning, Sanshray\. I’m Gemma, brand new/)
  assert.match(greeting({ ...base, at: at(14) }).hello, /^Hey Sanshray\. /)
  assert.match(greeting({ ...base, at: at(19) }).hello, /^Evening, Sanshray\. /)
  assert.match(greeting({ ...base, at: at(23) }).hello, /^Hey Sanshray, working late\? /)
  assert.match(greeting({ ...base, user: null, at: at(23) }).hello, /^Hey, working late\? /)
})

test('it says what it can already use, or that nothing is connected yet', () => {
  assert.match(greeting({ ...base, at: at(9) }).hello, /no apps connected yet\.$/)
  assert.match(greeting({ ...base, at: at(9), apps: ['Gmail'] }).hello, /can already use Gmail\.$/)
  assert.match(greeting({ ...base, at: at(9), apps: ['Gmail', 'Slack'] }).hello, /use Gmail and Slack\.$/)
  assert.match(greeting({ ...base, at: at(9), apps: ['Gmail', 'Slack', 'Notion', 'Linear'] }).hello, /use Gmail, Slack and 2 more\.$/)
})

test('what it offers follows its freedom, its job and the computer', () => {
  assert.match(greeting({ ...base, at: at(9) }).offer, /on your Mac, so I can go through your files and tidy them up/)
  assert.match(greeting({ ...base, at: at(9), access: 'read-only' }).offer, /look through your files.*I won’t change anything\.$/)
  assert.match(greeting({ ...base, at: at(9), platform: 'win32' }).offer, /on your PC/)
  assert.match(greeting({ ...base, at: at(9), purpose: 'Sorts my email.' }).offer, /^You set me up for this: “Sorts my email\.”/)
})
