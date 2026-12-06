import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type JSX,
  type KeyboardEvent,
  type RefObject
} from 'react'
import type { FileGitState } from '@shared/chatCode'
import { useShallow } from 'zustand/react/shallow'
import { ChevronRight, ChevronsDownUp, Folder as FolderShut, FolderOpen, RotateCw, Search, X } from 'lucide-react'
import { useApp } from '../../../state/store'
import { motionReduced, spring } from '../../../lib/spring'
import { FileIcon, splitPath } from '../../agent/FileIcon'
import { useDockPlace } from '../dockPlace'
import { joinPath, touchedFiles } from '../paths'
import { isInside, isShown, topLevel, treeKey, type TreeRowInfo } from './treeKeys'

/**
 * The folder the agent works in, as a tree: "Search files" finds any file in
 * it by name, the folders open one at a time, and a file opens in a tab of
 * its own. In Chat, files the agent changed in this chat carry a dot.
 * Files git sees as changed, new or untracked are coloured with a letter,
 * and so are the folders they are in. `compact` is the tree beside an open
 * file, the editor's project panel.
 *
 * Folders spring open and shut, a line runs down beside what an open folder
 * holds, and one highlight glides to the row picked last (the open file's,
 * when a tab is switched to). The keys are an explorer's: see treeKeys.ts.
 */
export function FilesView({ compact = false }: { compact?: boolean }): JSX.Element {
  const place = useDockPlace()
  const { store } = place
  const { root, refresh } = store(useShallow((s) => ({ root: s.root, refresh: s.refresh })))
  const touched = useTouched(root, place.id === 'chat')
  const git = useGitStates()
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const rows = useRef<HTMLDivElement>(null)
  const glide = useRef<HTMLDivElement>(null)

  // The row picked last: clicked, reached with the keys, or the file whose tab was switched to.
  const activePath = store((s) => s.surfaces.find((x) => x.id === s.activeSurface)?.path ?? null)
  const [selected, setSelected] = useState<string | null>(activePath)
  useEffect(() => {
    if (activePath) setSelected(activePath)
  }, [activePath])

  // The one row Tab lands on: the picked one while it's on screen, else the first.
  const expanded = store((s) => s.expanded)
  const first = store((s) => (root ? (s.entries.get(root)?.find((e) => !HIDDEN.has(e.name))?.path ?? null) : null))
  const tabStop = selected && root && isShown(selected, root, expanded) ? selected : first

  const toggle = useCallback(
    (path: string): void => {
      const ide = store.getState()
      // Shutting the folder the picked row is in picks the folder, as an explorer does.
      if (ide.expanded.has(path)) setSelected((s) => (s && isInside(s, path) ? path : s))
      void ide.toggleDir(path)
    },
    [store]
  )
  const nav = useMemo<TreeNav>(() => ({ selected, tabStop, select: setSelected, toggle }), [selected, tabStop, toggle])
  useGlide(rows, glide, selected, q)

  const onKey = (event: KeyboardEvent<HTMLDivElement>): void => {
    const list = rows.current
    if (!list) return
    const shown = [...list.querySelectorAll<HTMLElement>('[data-path]')].filter((r) => !r.closest('[data-closing]'))
    const at = shown.indexOf((event.target as HTMLElement).closest<HTMLElement>('[data-path]')!)
    if (at < 0) return
    const move = treeKey(shown.map(rowInfo), at, event.key)
    if (!move) return
    event.preventDefault()
    if (move.kind === 'toggle') return toggle(shown[at].dataset.path!)
    const row = shown[move.index]
    setSelected(row.dataset.path!)
    row.focus()
  }

  return (
    <GitStates.Provider value={git}>
      <Nav.Provider value={nav}>
        <div className="files-view" data-compact={compact || undefined}>
          <div className="files-view__bar">
            <button type="button" className="files-view__tool" onClick={() => void refresh()} title="Read the folder again" aria-label="Refresh">
              <RotateCw size={14} strokeWidth={1.9} />
            </button>
            <label className="files-view__search">
              <Search size={13} strokeWidth={2} className="files-view__search-icon" aria-hidden />
              <input
                value={query}
                placeholder={compact ? 'Search' : 'Search files'}
                spellCheck={false}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setQuery('')
                  // ↓ from the search goes to the first file found.
                  const row = e.key === 'ArrowDown' ? rows.current?.querySelector<HTMLElement>('[data-path]') : null
                  if (!row) return
                  e.preventDefault()
                  setSelected(row.dataset.path!)
                  row.focus()
                }}
              />
              {query && (
                <button type="button" className="files-view__clear" onClick={() => setQuery('')} aria-label="Clear the search">
                  <X size={12} strokeWidth={2.2} />
                </button>
              )}
            </label>
            <button
              type="button"
              className="files-view__tool"
              title="Collapse all folders"
              aria-label="Collapse all folders"
              onClick={() => {
                if (!root) return
                setSelected((s) => (s && isInside(s, root) ? topLevel(s, root) : s))
                store.setState({ expanded: new Set([root]) })
              }}
            >
              <ChevronsDownUp size={14} strokeWidth={1.9} />
            </button>
          </div>
          <nav className="files-view__tree scroll" aria-label="Files">
            {!root ? (
              <div className="files-view__empty">{place.missing ? `${place.missing}.` : 'Reading the folder…'}</div>
            ) : (
              <div ref={rows} className="files-view__rows" role="tree" aria-label={q ? 'Files found' : 'Project files'} onKeyDown={onKey}>
                <div ref={glide} className="files-view__glide" data-hidden="" aria-hidden />
                {q ? <Found query={q} root={root} touched={touched} /> : <Folder path={root} depth={0} touched={touched} />}
              </div>
            )}
          </nav>
        </div>
      </Nav.Provider>
    </GitStates.Provider>
  )
}

/** The tree's picked row, and what moves it. */
interface TreeNav {
  selected: string | null
  tabStop: string | null
  select: (path: string) => void
  toggle: (path: string) => void
}
const Nav = createContext<TreeNav>({ selected: null, tabStop: null, select: () => {}, toggle: () => {} })

function rowInfo(row: HTMLElement): TreeRowInfo {
  return { level: Number(row.getAttribute('aria-level')) || 1, dir: 'dir' in row.dataset, open: row.getAttribute('aria-expanded') === 'true' }
}

/** A row's own props: where it is in the tree, whether it is picked, and Tab's one stop. */
function rowProps(
  nav: TreeNav,
  path: string,
  depth: number
): { role: 'treeitem'; 'data-path': string; 'aria-level': number; 'aria-selected': boolean; tabIndex: number } {
  return {
    role: 'treeitem',
    'data-path': path,
    'aria-level': depth + 1,
    'aria-selected': nav.selected === path,
    tabIndex: nav.tabStop === path ? 0 : -1
  }
}

// One highlight for the whole tree, gliding from row to row; and folders that spring open.
const GLIDE = spring({ stiffness: 520, damping: 38 })
const OPEN = spring({ stiffness: 340, damping: 25 })
const SHUT = { duration: 170, easing: 'cubic-bezier(0.4, 0, 1, 1)' }

/**
 * Keeps the highlight on the picked row: gliding there when the pick moves,
 * and staying with it (no glide) when the rows move under it, a folder above
 * opening or shutting. Hidden while that row isn't on screen.
 */
function useGlide(rows: RefObject<HTMLDivElement | null>, glide: RefObject<HTMLDivElement | null>, selected: string | null, key: string): void {
  const last = useRef<{ path: string | null; top: number; height: number }>({ path: null, top: -1, height: 0 })
  useLayoutEffect(() => {
    const list = rows.current
    const mark = glide.current
    if (!list || !mark) return
    const place = (moved: boolean): void => {
      const row = selected ? list.querySelector<HTMLElement>(`[data-path="${CSS.escape(selected)}"]`) : null
      if (!row || row.closest('[data-closing]')) {
        mark.dataset.hidden = ''
        last.current = { path: null, top: -1, height: 0 }
        return
      }
      const top = row.getBoundingClientRect().top - list.getBoundingClientRect().top
      const height = row.offsetHeight
      const was = last.current
      if (!moved && was.path === selected && Math.abs(was.top - top) < 0.5 && was.height === height) return
      const glides = moved && was.path !== null && !motionReduced()
      mark.style.transition = glides ? `transform ${GLIDE.duration}ms ${GLIDE.easing}, height ${GLIDE.duration}ms ${GLIDE.easing}` : 'none'
      mark.style.transform = `translateY(${top}px)`
      mark.style.height = `${height}px`
      delete mark.dataset.hidden
      last.current = { path: selected, top, height }
    }
    place(last.current.path !== selected)
    const watch = new ResizeObserver(() => place(false))
    watch.observe(list)
    return () => watch.disconnect()
  }, [rows, glide, selected, key])
}

/** What git says of the folder's files, and of the folders they are in. */
interface GitMarks {
  files: Map<string, FileGitState>
  dirs: Set<string>
}
const NO_MARKS: GitMarks = { files: new Map(), dirs: new Set() }
const GitStates = createContext<GitMarks>(NO_MARKS)

/** The letter beside a file, as editors show it. */
const GIT_LETTER: Record<FileGitState, string> = { modified: 'M', added: 'A', untracked: 'U', deleted: 'D', conflict: '!' }
const GIT_TITLE: Record<FileGitState, string> = {
  modified: 'Changed since the last commit',
  added: 'New, added to the next commit',
  untracked: 'New, not tracked by git yet',
  deleted: 'Deleted',
  conflict: 'In conflict'
}

/** Read again whenever the tree is (the agent changed something, the window came back), and when git's status moves. */
function useGitStates(): GitMarks {
  const place = useDockPlace()
  const listed = place.store((s) => s.entries)
  const [marks, setMarks] = useState<GitMarks>(NO_MARKS)
  const { folder, status } = place
  const repo = Boolean(status?.repo)
  useEffect(() => {
    if (!folder || !repo) return setMarks(NO_MARKS)
    let live = true
    void window.api.chatCode
      .fileStates(folder)
      .then((states) => {
        if (!live) return
        const files = new Map(Object.entries(states))
        const dirs = new Set<string>()
        // Each changed file's folders, up to the top (either separator: git's paths are joined the system's way).
        const cut = (path: string, from: number): number => Math.max(path.lastIndexOf('/', from), path.lastIndexOf('\\', from))
        for (const path of files.keys()) {
          for (let at = cut(path, path.length); at > 0; at = cut(path, at - 1)) {
            const dir = path.slice(0, at)
            if (dirs.has(dir)) break
            dirs.add(dir)
          }
        }
        setMarks({ files, dirs })
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [folder, repo, status, listed])
  return marks
}

const NONE: string[] = []

/** Paths the agent wrote or edited in the open chat, resolved against the folder; none outside Chat. */
function useTouched(root: string | null, chat: boolean): Set<string> {
  const paths = useApp(useShallow((s) => (chat ? touchedFiles(s.activeChat()?.messages ?? []) : NONE)))
  return useMemo(() => new Set(root ? paths.map((p) => joinPath(root, p)) : []), [paths, root])
}

/** Opens a file in a tab of its own in this dock. */
function useOpenFile(): (path: string) => void {
  const { store } = useDockPlace()
  return (path) => void store.getState().openSurface('file', { path })
}

/** Kept out of the tree, as an editor's explorer does. */
const HIDDEN = new Set(['.git', '.DS_Store'])

function Folder({ path, depth, touched }: { path: string; depth: number; touched: Set<string> }): JSX.Element | null {
  const listed = useDockPlace().store((s) => s.entries.get(path))
  const entries = useMemo(() => listed?.filter((e) => !HIDDEN.has(e.name)), [listed])
  if (!entries) return null
  if (entries.length === 0 && depth === 0) return <div className="files-view__empty">This folder is empty.</div>
  return (
    <>
      {entries.map((entry) =>
        entry.directory ? (
          <DirRow key={entry.path} path={entry.path} name={entry.name} depth={depth} touched={touched} />
        ) : (
          <FileRow key={entry.path} path={entry.path} name={entry.name} depth={depth} touched={touched.has(entry.path)} />
        )
      )}
    </>
  )
}

function DirRow({ path, name, depth, touched }: { path: string; name: string; depth: number; touched: Set<string> }): JSX.Element {
  const { store } = useDockPlace()
  const open = store((s) => s.expanded.has(path))
  const nav = useContext(Nav)
  const changed = useContext(GitStates).dirs.has(path)
  const Icon = open ? FolderOpen : FolderShut
  return (
    <>
      <button
        type="button"
        className="files-view__row"
        style={{ '--depth': depth } as CSSProperties}
        {...rowProps(nav, path, depth)}
        data-dir=""
        onClick={() => {
          nav.select(path)
          nav.toggle(path)
        }}
        aria-expanded={open}
        title={path}
        data-git={changed ? 'modified' : undefined}
      >
        <ChevronRight size={14} strokeWidth={2} className="files-view__chev" />
        <span className="files-view__icon">
          <Icon size={16} strokeWidth={1.8} />
        </span>
        <span className="files-view__name">{name}</span>
      </button>
      <Kids path={path} depth={depth} open={open} touched={touched} />
    </>
  )
}

/** What an open folder holds, springing open and shut, with a line down beside it. */
function Kids({ path, depth, open, touched }: { path: string; depth: number; open: boolean; touched: Set<string> }): JSX.Element | null {
  const ready = useDockPlace().store((s) => s.entries.has(path))
  const box = useRef<HTMLDivElement>(null)
  const shown = useFold(box, open, ready)
  if (!shown) return null
  return (
    <div ref={box} className="files-view__kids" role="group" style={{ '--depth': depth } as CSSProperties} data-closing={open ? undefined : ''}>
      <Folder path={path} depth={depth + 1} touched={touched} />
    </div>
  )
}

/**
 * Whether a folder's rows are in the tree: from the moment it opens (it then
 * springs from nothing to its full height, once what it holds has been read)
 * until it has finished shutting. Opening it again while it shuts, or the
 * other way round, carries on from the height it had got to.
 */
function useFold(box: RefObject<HTMLDivElement | null>, open: boolean, ready: boolean): boolean {
  const [shown, setShown] = useState(open)
  if (open && !shown) setShown(true)
  const at = useRef<'open' | 'shut'>(open && ready ? 'open' : 'shut')
  const running = useRef<Animation | null>(null)
  useLayoutEffect(() => {
    const el = box.current
    const want = open ? (ready ? 'open' : null) : 'shut'
    if (!el || !want || want === at.current) return
    at.current = want
    const mid = running.current
    const from = mid ? el.getBoundingClientRect().height : want === 'open' ? 0 : el.offsetHeight
    mid?.cancel()
    running.current = null
    if (motionReduced()) {
      if (want === 'shut') setShown(false)
      return
    }
    const to = want === 'open' ? el.scrollHeight : 0
    el.dataset.folding = ''
    const fold =
      want === 'open'
        ? el.animate([{ height: `${from}px`, opacity: mid ? 1 : 0 }, { height: `${to}px`, opacity: 1 }], { duration: OPEN.duration, easing: OPEN.easing })
        : el.animate([{ height: `${from}px`, opacity: 1 }, { height: '0px', opacity: 0 }], { ...SHUT, fill: 'forwards' })
    running.current = fold
    fold.onfinish = () => {
      if (running.current !== fold) return
      running.current = null
      delete el.dataset.folding
      if (want === 'shut') setShown(false)
    }
  }, [box, open, ready])
  useEffect(() => () => running.current?.cancel(), [])
  return shown
}

function FileRow({ path, name, depth, touched }: { path: string; name: string; depth: number; touched: boolean }): JSX.Element {
  const active = useDockPlace().store((s) => s.surfaces.find((x) => x.id === s.activeSurface)?.path === path)
  const nav = useContext(Nav)
  const openFile = useOpenFile()
  const git = useContext(GitStates).files.get(path)
  return (
    <button
      type="button"
      className="files-view__row"
      style={{ '--depth': depth } as CSSProperties}
      {...rowProps(nav, path, depth)}
      data-active={active || undefined}
      data-git={git}
      onClick={() => {
        nav.select(path)
        openFile(path)
      }}
      title={git ? `${path}\n${GIT_TITLE[git]}` : path}
    >
      <span className="files-view__icon">
        <FileIcon file={name} size={16} />
      </span>
      <span className="files-view__name">{name}</span>
      {touched && <span className="files-view__touched" aria-label="Changed by Eaon" />}
      {git && (
        <span className="files-view__git" aria-label={GIT_TITLE[git]}>
          {GIT_LETTER[git]}
        </span>
      )}
    </button>
  )
}

/** Files anywhere in the folder whose path has the words searched for, closest names first. */
function Found({ query, root, touched }: { query: string; root: string; touched: Set<string> }): JSX.Element {
  const { files, loadFiles } = useDockPlace()
  const nav = useContext(Nav)
  const openFile = useOpenFile()
  useEffect(() => loadFiles(), [loadFiles])
  const shown = useMemo(() => {
    if (!files) return null
    const hits = files.filter((p) => p.toLowerCase().includes(query))
    const score = (p: string): number => {
      const name = splitPath(p).name.toLowerCase()
      return name === query ? 0 : name.startsWith(query) ? 1 : name.includes(query) ? 2 : 3
    }
    return hits.sort((a, b) => score(a) - score(b) || a.length - b.length).slice(0, 200)
  }, [files, query])
  if (!shown) return <div className="files-view__empty">Looking through the folder…</div>
  if (shown.length === 0) return <div className="files-view__empty">No file matches “{query}”.</div>
  const paths = shown.map((rel) => joinPath(root, rel))
  const stop = nav.selected && paths.includes(nav.selected) ? nav.selected : paths[0]
  return (
    <>
      {shown.map((rel, i) => {
        const { name, folder } = splitPath(rel)
        const path = paths[i]
        return (
          <button
            key={rel}
            type="button"
            className="files-view__row files-view__row--hit"
            {...rowProps({ ...nav, tabStop: stop }, path, 0)}
            onClick={() => {
              nav.select(path)
              openFile(path)
            }}
            title={rel}
          >
            <span className="files-view__icon">
              <FileIcon file={name} size={16} />
            </span>
            <span className="files-view__name">{name}</span>
            {folder && <span className="files-view__dir">{folder}</span>}
            {touched.has(path) && <span className="files-view__touched" aria-label="Changed by Eaon" />}
          </button>
        )
      })}
    </>
  )
}
