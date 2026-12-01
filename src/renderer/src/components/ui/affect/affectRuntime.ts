import { useInsertionEffect } from 'react'

/**
 * What React 19 does for affectUI's components and React 18 doesn't.
 *
 * The files in this folder are affectUI's free components (MIT, affectui.com),
 * fetched from its MCP server and ported by a script that changes two things
 * and nothing else, so they look and move exactly as published:
 *
 * - `<style href precedence>`, which React 19 hoists into <head> once however
 *   many cards render, becomes `<AffectStyle>`, which does the same here.
 * - `inert={bool}`, a boolean prop React 19 knows, becomes `{...inert(bool)}`:
 *   React 18 drops unknown attributes given `true`, and renders `inert=""`.
 *
 * Re-fetch a component rather than editing it; keep Eaon's wiring outside.
 */

const inserted = new Set<string>()

/** Puts a component's stylesheet in <head> the first time any instance renders. */
export function AffectStyle({ id, css }: { id: string; css: string }): null {
  useInsertionEffect(() => {
    if (inserted.has(id) || document.head.querySelector(`style[data-affect="${id}"]`)) {
      inserted.add(id)
      return
    }
    const style = document.createElement('style')
    style.dataset.affect = id
    style.textContent = css
    document.head.appendChild(style)
    inserted.add(id)
  }, [id, css])
  return null
}

/** `inert` as React 18 renders it: present when true, absent otherwise. */
export function inert(on: boolean | undefined): { inert?: '' } {
  return on ? ({ inert: '' } as { inert?: '' }) : {}
}
