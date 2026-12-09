import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import * as icons from '../src/renderer/src/components/icons'
import { GLYPHS, type GlyphNode } from '../src/renderer/src/components/icons/glyphs'

/*
 * Eaon's icons (components/icons): every one draws, its path data reads as
 * SVG reads it, and strokeWidth and fill change the drawing as they should.
 */

const ICONS = Object.entries(icons).filter(([, value]) => typeof value === 'object' && value !== null && 'render' in value) as [string, icons.IconComponent][]
const draw = (Icon: icons.IconComponent, props: icons.IconProps = {}): string => renderToStaticMarkup(createElement(Icon, props))

/** How many numbers each path command takes. */
const ARITY: Record<string, number> = { m: 2, l: 2, t: 2, h: 1, v: 1, c: 6, s: 4, q: 4, a: 7, z: 0 }

test('every icon draws an SVG on the 24 grid, at the size asked', () => {
  assert.ok(ICONS.length > 250, `${ICONS.length} icons`)
  for (const [name, Icon] of ICONS) {
    const svg = draw(Icon, { size: 15 })
    assert.match(svg, /^<svg[^>]* width="15" height="15" viewBox="0 0 24 24"/, name)
    assert.match(svg, /<(path|circle|rect|line|ellipse|polyline)\b/, `${name} draws something`)
    assert.doesNotMatch(svg, /NaN|undefined/, name)
  }
})

test('path data reads as SVG reads it: each command gets whole sets of numbers, none run together', () => {
  const paths: string[] = []
  const collect = (nodes: GlyphNode[]): void => {
    for (const [, attributes, children] of nodes) {
      if (attributes.d) paths.push(attributes.d)
      if (children) collect(children)
    }
  }
  for (const glyph of Object.values(GLYPHS)) {
    collect(glyph.o)
    if ('f' in glyph && glyph.f) collect(glyph.f)
  }
  for (const d of paths) {
    const tokens = d.match(/[A-Za-z]|[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g) ?? []
    assert.equal(tokens.join('').replace(/[\s,]/g, '').length, d.replace(/[\s,]/g, '').length, `nothing unread in ${d.slice(0, 40)}`)
    let command = ''
    let count = 0
    const check = (): void => {
      const arity = ARITY[command.toLowerCase()]
      if (command && arity) assert.equal(count % arity, 0, `${command} takes ${arity} at a time in ${d.slice(0, 60)}`)
    }
    for (const token of tokens) {
      if (/[A-Za-z]/.test(token)) {
        check()
        command = token
        count = 0
      } else count++
    }
    check()
  }
})

test('heavier lines: at 2 the shapes take an edge and the lines widen; at 1.5 the drawing is as made', () => {
  const at2 = draw(icons.Search, { strokeWidth: 2 })
  const at15 = draw(icons.Search, { strokeWidth: 1.5 })
  assert.match(at2, /stroke="currentColor" stroke-width="0.5"/)
  assert.doesNotMatch(at15, /stroke-width/)
  // A glyph drawn in lines (not shapes) widens its lines instead.
  assert.match(draw(icons.Plane, { strokeWidth: 2 }), /stroke-width="2"/)
  // No heavier than the drawings can take.
  assert.match(draw(icons.Search, { strokeWidth: 9 }), /stroke-width="1.2"/)
})

test('fill draws the solid version where there is one, and the outline when fill is none', () => {
  assert.notEqual(draw(icons.Star, { fill: 'currentColor' }), draw(icons.Star))
  assert.equal(draw(icons.Star, { fill: 'none' }), draw(icons.Star))
  assert.doesNotMatch(draw(icons.Play, { fill: 'currentColor' }), /stroke-width/, 'a solid shape takes no edge')
})

test('hidden from screen readers unless it is labelled', () => {
  assert.match(draw(icons.Check), /aria-hidden="true"/)
  assert.doesNotMatch(draw(icons.Check, { 'aria-label': 'Done', role: 'img' }), /aria-hidden/)
})

test('turned and mirrored icons are placed in a group; the chevrons a quarter larger', () => {
  assert.match(draw(icons.MoreVertical), /<g transform="rotate\(90 12 12\)">/)
  assert.match(draw(icons.Navigation), /<g transform="matrix\(-1 0 0 1 24 0\)">/)
  assert.match(draw(icons.ChevronDown), /<g transform="matrix\(1.25 0 0 1.25 -3 -3\)">/)
})

test('Eaon’s own drawings are lines at the same weight as the rest, and their dots solid', () => {
  assert.match(draw(icons.GitBranch, { strokeWidth: 2 }), /stroke-width="2"/)
  assert.match(draw(icons.GitBranch, { strokeWidth: 1.5 }), /stroke-width="1.5"/)
  assert.match(draw(icons.Bot, { strokeWidth: 1.5 }), /<circle[^>]*fill="currentColor"[^>]*stroke="none"/, 'its eyes take no line at the drawn weight')
  assert.match(draw(icons.CircleDashed), /stroke-dasharray/)
  assert.notEqual(draw(icons.MoreHorizontal), draw(icons.MoreVertical))
})
