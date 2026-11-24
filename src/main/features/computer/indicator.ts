/**
 * The always-on-top pill shown while an agent is using the computer
 * (session.ts owns the window): its page, and where its window goes.
 *
 * The window is sized to the pill, which is as wide as what it says: a
 * chat's name runs up to 28 characters, and on Windows the stop keys are
 * words. A pill wider than its window lost both ends, the agent's name on the
 * left and Stop on the right. The page has no script, so it can't measure
 * itself; the window is told its size by Electron's preferred-size mode
 * instead, and only the name gives way, ending in "…", if even the screen is
 * too narrow for it.
 */

/** What the agent last saw, for the pill's drop-down: a small copy of the screenshot and where it came from. */
export interface Look {
  /** A small JPEG of the screenshot the agent was shown. */
  jpeg: Buffer
  /** "Main display", "Display 2". */
  where: string
  /** "Whole display" or "Zoomed in". */
  view: string
  /** Pixels of the screen it was taken from. */
  size: string
  at: number
}

export interface IndicatorView {
  /** Who holds the computer; null while runs only look at the screen. */
  controlling: { name: string; waiting: number } | null
  /** The drop-down with what it last saw is open. */
  expanded: boolean
  look: Look | null
  /** The stop shortcut as separate keys: ⌃ ⌥ ⌘ . on a Mac, Ctrl Alt Shift . elsewhere. */
  keys: string[]
  /** The most the pill may take: what the screen leaves (indicatorMaxWidth). */
  maxWidth: number
}

/** The pill's row, and the drop-down under it. */
export const INDICATOR_H = 46
export const CARD_H = 176
/** Room left at either side of the screen, and the pill's own margin for its shadow. */
const SCREEN_EDGE = 16

/** The widest the pill's window may be on a screen this wide. */
export const indicatorMaxWidth = (area: { width: number }): number => Math.max(1, area.width - SCREEN_EDGE * 2)

/** The window for a pill whose page wants `width`: centred under the menu bar, never wider than the screen allows. */
export function indicatorBounds(area: { x: number; y: number; width: number }, width: number, expanded: boolean): { x: number; y: number; width: number; height: number } {
  // Two points of slack: the page's width comes back whole and its text isn't, and a pill a fraction too wide ends its name in "…".
  const w = Math.ceil(Math.min(width + 2, indicatorMaxWidth(area)))
  return { x: Math.round(area.x + (area.width - w) / 2), y: area.y + 6, width: w, height: INDICATOR_H + (expanded ? CARD_H : 0) }
}

export const escapeHtml = (text: string): string => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

function cardHtml(look: Look | null): string {
  if (!look) {
    return '<div class="card card--empty"><span class="eye-dim"></span><div><div class="where">Waiting for its first look</div><div class="meta">The screen it sees will show here.</div></div></div>'
  }
  const time = new Date(look.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' })
  return `<div class="card"><div class="shot"><img alt="What Eaon last saw" src="data:image/jpeg;base64,${look.jpeg.toString('base64')}"></div>
<div class="info"><div class="cap">Last saw</div><div class="where">${escapeHtml(look.where)}</div>
<div class="meta">${escapeHtml(look.view)}</div><div class="meta">${escapeHtml(look.size)}</div><div class="meta dim">at ${escapeHtml(time)}</div></div></div>`
}

const CHEVRON =
  '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>'

const EYE =
  '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12Z"/><circle cx="12" cy="12" r="2.8" fill="currentColor" stroke="none"/></svg>'

export function indicatorHtml({ controlling, expanded, look, keys, maxWidth }: IndicatorView): string {
  // The name is its own span: it's the part that gives way, so "is using your computer" always reads whole.
  const text = controlling
    ? `<span class="who">${escapeHtml(controlling.name)}</span><span class="what"> is using your computer</span>${controlling.waiting > 0 ? `<span class="hint"> · ${controlling.waiting} waiting</span>` : ''}`
    : '<span class="what">Eaon is looking at your screen</span>'
  const takeBack = controlling ? '<a class="quiet" href="https://eaon.invalid/take-back">Take back</a>' : ''
  const kbd = keys.map((key) => `<kbd>${escapeHtml(key)}</kbd>`).join('')
  return `<!doctype html><html><head><meta charset="utf-8"><title>Eaon</title><style>
:root { color-scheme: dark; --text: #f5f5f7; --muted: rgba(245, 245, 247, 0.55); --accent: #ff6b5f; --accent-soft: rgba(255, 107, 95, 0.16); }
html, body { margin: 0; height: 100%; background: transparent; overflow: hidden; -webkit-user-select: none; cursor: default;
  font: 500 12.5px/1 -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif; }
html { display: flex; justify-content: center; }
/* As wide as the pill (or the drop-down), which is what the window is sized to, up to what the screen leaves.
   A block, not a column flexbox, and capped in points, not in % or vw: Electron measures the page as if it had
   no width, where a column flexbox or a percentage measures as nothing, and a vw would hold the pill to the
   window it is in, which could then never grow for a longer name. */
body { width: max-content; max-width: ${maxWidth}px; padding: 6px ${SCREEN_EDGE}px 0; box-sizing: border-box; }
.pill { display: flex; align-items: center; gap: 12px; width: max-content; max-width: 100%; margin: 0 auto; box-sizing: border-box; height: 34px; padding: 0 5px 0 5px; border-radius: 999px; white-space: nowrap; color: var(--text);
  background: linear-gradient(180deg, rgba(44, 44, 48, 0.96), rgba(24, 24, 27, 0.96));
  box-shadow: 0 0 0 0.5px rgba(255, 255, 255, 0.16), inset 0 0.5px 0 rgba(255, 255, 255, 0.12), 0 8px 24px rgba(0, 0, 0, 0.38); }
.pill > * { flex: none; }
/* Only on a screen too narrow for it: the name gives way, ending in "…". The rest never shrinks (shrinking even a
   fraction ends it in "…" too); on a screen narrower still, it is cut off at the label's edge, not drawn over the keys. */
.pill > .label { flex: 0 1 auto; min-width: 0; display: flex; overflow: hidden; }
.who { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.what, .hint { flex: none; white-space: pre; }
.live { position: relative; display: grid; place-items: center; width: 26px; height: 26px; border-radius: 50%; color: var(--accent); background: var(--accent-soft); }
.live::after { content: ''; position: absolute; inset: 0; border-radius: 50%; box-shadow: 0 0 0 1px var(--accent); opacity: 0; animation: ping 2.2s ease-out infinite; }
@keyframes ping { 0% { transform: scale(1); opacity: 0.55; } 100% { transform: scale(1.7); opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .live::after { animation: none; } }
.label { letter-spacing: 0.005em; }
.hint { color: var(--muted); }
.keys { display: inline-flex; align-items: center; gap: 3px; color: var(--muted); }
kbd { display: inline-grid; place-items: center; min-width: 18px; height: 18px; padding: 0 5px; box-sizing: border-box; border-radius: 5px;
  font: 600 11px/1 -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif; color: rgba(245, 245, 247, 0.78);
  background: rgba(255, 255, 255, 0.08); box-shadow: inset 0 -1px 0 rgba(255, 255, 255, 0.08); }
a { display: inline-flex; align-items: center; height: 26px; padding: 0 13px; border-radius: 999px; background: var(--accent-soft);
  color: var(--accent); font-weight: 600; text-decoration: none; }
a:hover { background: rgba(255, 107, 95, 0.28); }
a.quiet { background: rgba(255, 255, 255, 0.1); color: var(--text); }
a.quiet:hover { background: rgba(255, 255, 255, 0.18); }
a.chev { width: 22px; height: 22px; padding: 0; justify-content: center; background: rgba(255, 255, 255, 0.08); color: var(--muted); margin-left: -4px; }
a.chev:hover { background: rgba(255, 255, 255, 0.16); color: var(--text); }
a.chev svg { transition: transform 200ms ease; transform: rotate(${expanded ? 180 : 0}deg); }
.card { display: flex; gap: 14px; align-items: stretch; width: 560px; max-width: 100%; margin: 8px auto 0; box-sizing: border-box; padding: 10px; border-radius: 16px; color: var(--text);
  background: linear-gradient(180deg, rgba(44, 44, 48, 0.97), rgba(24, 24, 27, 0.97));
  box-shadow: 0 0 0 0.5px rgba(255, 255, 255, 0.16), inset 0 0.5px 0 rgba(255, 255, 255, 0.1), 0 12px 32px rgba(0, 0, 0, 0.42);
  animation: card-in 220ms cubic-bezier(0.2, 0.8, 0.2, 1) both; }
@keyframes card-in { from { opacity: 0; transform: translateY(-6px) scale(0.98); } }
@media (prefers-reduced-motion: reduce) { .card { animation: none; } a.chev svg { transition: none; } }
.shot { flex: none; width: 262px; height: 147px; border-radius: 9px; overflow: hidden; background: #000; box-shadow: 0 0 0 0.5px rgba(255, 255, 255, 0.18); }
.shot img { display: block; width: 100%; height: 100%; object-fit: contain; }
.info { display: flex; flex-direction: column; justify-content: center; gap: 5px; min-width: 0; padding-right: 6px; }
.cap { font-size: 10.5px; letter-spacing: 0.06em; text-transform: uppercase; color: var(--accent); font-weight: 600; }
.where { font-size: 15px; font-weight: 600; letter-spacing: -0.005em; }
.meta { font-weight: 400; color: rgba(245, 245, 247, 0.7); }
.meta.dim { color: var(--muted); margin-top: 3px; }
.card--empty { align-items: center; height: 70px; }
.eye-dim { width: 10px; height: 10px; margin: 0 6px 0 8px; border-radius: 50%; background: var(--accent); opacity: 0.7; }
</style></head><body><div class="pill" role="status"><span class="live">${EYE}</span><span class="label">${text}</span>
<a class="chev" href="https://eaon.invalid/toggle" title="${expanded ? 'Hide' : 'Show'} what it is looking at" aria-label="${expanded ? 'Hide' : 'Show'} what it is looking at" aria-expanded="${expanded}">${CHEVRON}</a>
<span class="keys" title="Stop shortcut">${kbd}</span>${takeBack}<a href="https://eaon.invalid/stop">Stop</a></div>${expanded ? cardHtml(look) : ''}</body></html>`
}
