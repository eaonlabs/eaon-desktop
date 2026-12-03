import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { COLOR_LOGOS, MCP_CATALOG } from '../src/shared/mcpCatalog'

/** The plugins' colour logos: every one the catalog names is there, none is unused, and none can do anything but draw. */

// Tests run bundled from out/, from the repository root.
const DIR = join(process.cwd(), 'src', 'renderer', 'src', 'assets', 'app-logos')
const svgs = readdirSync(DIR).filter((f) => f.endsWith('.svg'))

test('every colour logo the catalog names exists, and every one there is used', () => {
  const ids = new Set(MCP_CATALOG.map((e) => e.id))
  for (const id of COLOR_LOGOS) {
    assert.ok(ids.has(id), `${id} is a plugin`)
    assert.ok(svgs.includes(`${id}.svg`), `${id}.svg exists`)
    assert.equal(MCP_CATALOG.find((e) => e.id === id)?.logoAssetName, `${id}.svg`)
  }
  for (const file of svgs) assert.ok(COLOR_LOGOS.has(file.replace(/\.svg$/, '')), `${file} belongs to a plugin`)
})

test('the logo files are plain drawings: no scripts, handlers, outside links or entities', () => {
  const danger = [/<script/i, /\son[a-z]+\s*=/i, /javascript:/i, /<foreignObject/i, /(?:xlink:)?href\s*=\s*["'](?!#|data:image\/)/i, /@import/i, /url\(\s*["']?(?!#|data:image\/)/i, /<!ENTITY/i, /<!DOCTYPE/i, /<iframe/i, /<embed/i, /<object/i]
  for (const file of svgs) {
    const text = readFileSync(join(DIR, file), 'utf8')
    assert.match(text.trimStart(), /^<svg[\s>]/i, `${file} starts with <svg>`)
    for (const pattern of danger) assert.doesNotMatch(text, pattern, `${file}: ${pattern}`)
    assert.ok(text.length < 128 * 1024, `${file} is small`)
  }
})
