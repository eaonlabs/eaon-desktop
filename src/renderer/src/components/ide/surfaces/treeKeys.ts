/**
 * The keys of the file tree (FilesView), as an editor's explorer has them:
 * ↑ ↓ move a row, Home and End to the first and last, → opens a folder and
 * then goes into it, ← closes one or goes up to the folder a row is in.
 * Enter and Space are the rows' own (they are buttons).
 */

/** A row on screen, top to bottom. `level` is 1 at the top of the tree. */
export interface TreeRowInfo {
  level: number
  dir: boolean
  open: boolean
}

export type TreeMove = { kind: 'focus'; index: number } | { kind: 'toggle' }

export function treeKey(rows: readonly TreeRowInfo[], at: number, key: string): TreeMove | null {
  const row = rows[at]
  if (!row) return null
  const focus = (index: number): TreeMove | null => (index >= 0 && index < rows.length && index !== at ? { kind: 'focus', index } : null)
  switch (key) {
    case 'ArrowDown':
      return focus(at + 1)
    case 'ArrowUp':
      return focus(at - 1)
    case 'Home':
      return focus(0)
    case 'End':
      return focus(rows.length - 1)
    case 'ArrowRight':
      if (!row.dir) return null
      if (!row.open) return { kind: 'toggle' }
      return (rows[at + 1]?.level ?? 0) > row.level ? focus(at + 1) : null
    case 'ArrowLeft':
      if (row.dir && row.open) return { kind: 'toggle' }
      for (let i = at - 1; i >= 0; i--) if (rows[i].level < row.level) return focus(i)
      return null
    default:
      return null
  }
}

/** The folder a path is in, either separator. */
export function parentOf(path: string): string {
  return path.slice(0, Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')))
}

/** Whether `path` is somewhere inside the folder `dir`. */
export function isInside(path: string, dir: string): boolean {
  return path.length > dir.length && path.startsWith(dir) && (path[dir.length] === '/' || path[dir.length] === '\\')
}

/** Whether a row for `path` is on screen: every folder between it and `root` is open. */
export function isShown(path: string, root: string, expanded: ReadonlySet<string>): boolean {
  if (!isInside(path, root)) return false
  for (let dir = parentOf(path); dir !== root; dir = parentOf(dir)) {
    if (!expanded.has(dir) || dir.length <= root.length) return false
  }
  return true
}

/** The row at the top of the tree that `path` is in (or is). */
export function topLevel(path: string, root: string): string {
  let at = path
  while (parentOf(at) !== root && parentOf(at).length > root.length) at = parentOf(at)
  return at
}
