import { matchesSearch } from './searchWords'
import type { SettingsRowEntry } from './settingsIndex'

/**
 * The single settings a Settings search finds (shared/settingsIndex.ts), best
 * first: a name that has every word searched for, then the heading it sits
 * under, then its description. A row is never found by its page's name alone,
 * so "appearance" lists the Appearance page, not each of its 27 rows; "voice
 * speed" still finds Speed on the Voice page.
 *
 * `pageLabel` names a row's page, or says it is hidden (Eaon Work off, or an
 * organization's policy), and its rows with it.
 */
export function findSettings(query: string, rows: readonly SettingsRowEntry[], pageLabel: (page: string) => string | undefined, limit = 30): SettingsRowEntry[] {
  const q = query.trim()
  // One letter begins a word in nearly every description.
  if (q.replace(/\s/g, '').length < 2) return []
  const deep = q.length >= 3
  const hits: { row: SettingsRowEntry; rank: number; order: number }[] = []
  const seen = new Set<string>()
  rows.forEach((row, order) => {
    const label = pageLabel(row.page)
    if (label === undefined) return
    const key = settingKey(row)
    if (seen.has(key)) return
    const named = `${row.title} ${row.section}`
    const rank = matchesSearch(q, row.title)
      ? // "blur" finds Blur before Wallpaper blur.
        row.title.toLowerCase().startsWith(q.toLowerCase())
        ? 0
        : 0.5
      : matchesSearch(q, named)
        ? 1
        : deep && matchesSearch(q, `${named} ${row.description}`)
          ? 2
          : deep && !matchesSearch(q, label) && matchesSearch(q, `${named} ${row.description} ${label}`)
            ? 3
            : -1
    if (rank < 0) return
    seen.add(key)
    hits.push({ row, rank, order })
  })
  return hits
    .sort((a, b) => a.rank - b.rank || a.order - b.order)
    .slice(0, limit)
    .map((hit) => hit.row)
}

/** One setting, for a key or for finding it again: a page can use one name under two headings (Blur, under Glass and under ADE background). */
export const settingKey = (row: Pick<SettingsRowEntry, 'page' | 'section' | 'title'>): string => `${row.page}\n${row.section}\n${row.title}`

/**
 * `text` in pieces, with the start of each word a search found marked, so a
 * result shows why it is there: "smoo" marks "Smoo" in "Font smoothing".
 */
export function markWords(text: string, query: string): { text: string; hit: boolean }[] {
  const asked = query
    .toLowerCase()
    .replace(/[’']/g, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
  // A plural finds its singular, as in matchesSearch.
  const forms = asked.flatMap((word) => (word.length > 3 && word.endsWith('s') && !word.endsWith('ss') ? [word, word.slice(0, -1)] : [word]))
  const parts: { text: string; hit: boolean }[] = []
  const push = (piece: string, hit: boolean): void => {
    if (!piece) return
    const last = parts[parts.length - 1]
    if (last && last.hit === hit) last.text += piece
    else parts.push({ text: piece, hit })
  }
  for (const [piece] of text.matchAll(/[\p{L}\p{N}’']+|[^\p{L}\p{N}’']+/gu)) {
    const word = piece.toLowerCase().replace(/[’']/g, '')
    const form = /[\p{L}\p{N}]/u.test(piece) ? forms.filter((f) => word.startsWith(f)).sort((a, b) => b.length - a.length)[0] : undefined
    if (!form) push(piece, false)
    // With an apostrophe in it the letters don't line up with the search's; the whole word is marked.
    else if (/[’']/.test(piece)) push(piece, true)
    else {
      push(piece.slice(0, form.length), true)
      push(piece.slice(form.length), false)
    }
  }
  return parts
}
