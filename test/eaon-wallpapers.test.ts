import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { LIVE_WALLPAPERS, liveWallpaperOf, PICTURE_WALLPAPERS, WALLPAPERS, wallpaperFile, wallpaperOf, wallpaperSource } from '../src/shared/wallpaper'

/**
 * Eaon's own wallpapers for See-through: each picture ships dark and light,
 * the live ones are drawn rather than shipped, and the picture comes from
 * the desktop only where the OS says what it shows.
 */

test('every Eaon wallpaper that is a picture ships in a dark and a light version', () => {
  const dir = join(process.cwd(), 'resources', 'wallpapers')
  const missing = PICTURE_WALLPAPERS.flatMap(({ id }) => [wallpaperFile(id, false), wallpaperFile(id, true)]).filter((file) => !existsSync(join(dir, file)))
  assert.deepEqual(missing, [])
})

test('the live wallpapers are among Eaon’s, and only they are live', () => {
  assert.deepEqual([...LIVE_WALLPAPERS], ['reef', 'shoal'])
  for (const id of LIVE_WALLPAPERS) assert.ok(WALLPAPERS.some((w) => w.id === id), id)
  assert.equal(liveWallpaperOf('reef'), 'reef')
  assert.equal(liveWallpaperOf('shoal'), 'shoal')
  assert.equal(liveWallpaperOf('dusk'), null)
  // Unknown or unset is the first, a picture.
  assert.equal(liveWallpaperOf(undefined), null)
  assert.equal(liveWallpaperOf('gone'), null)
  assert.equal(PICTURE_WALLPAPERS.length + LIVE_WALLPAPERS.length, WALLPAPERS.length)
  // A live one names no file of its own: never one that isn't there.
  assert.equal(wallpaperFile('reef', true), `${WALLPAPERS[0].id}-light.jpg`)
})

test('an unknown or unset wallpaper is the first', () => {
  assert.equal(wallpaperOf(undefined).id, WALLPAPERS[0].id)
  assert.equal(wallpaperOf('gone').id, WALLPAPERS[0].id)
  assert.equal(wallpaperFile('tide', true), 'tide-light.jpg')
  assert.equal(wallpaperFile('../x', false), `${WALLPAPERS[0].id}-dark.jpg`)
})

test('the picture comes from the desktop only where the OS says which it is', () => {
  const desktop = { source: 'desktop' as const, custom: null }
  assert.equal(wallpaperSource(desktop, 'darwin'), 'desktop')
  assert.equal(wallpaperSource(desktop, 'win32'), 'desktop')
  assert.equal(wallpaperSource(desktop, 'linux'), 'eaon')
  assert.equal(wallpaperSource({ source: 'eaon', custom: null }, 'darwin'), 'eaon')
  assert.equal(wallpaperSource({ source: 'custom', custom: '/w/wallpaper-1.jpg' }, 'linux'), 'custom')
  // Custom with nothing chosen yet shows what it would without it.
  assert.equal(wallpaperSource({ source: 'custom', custom: null }, 'darwin'), 'desktop')
  assert.equal(wallpaperSource({ source: 'custom', custom: null }, 'linux'), 'eaon')
})
