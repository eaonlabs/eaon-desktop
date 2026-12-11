import { useEffect, useMemo, useState, type JSX } from 'react'
import { ArrowUpRight, FolderOpen } from '../icons'
import { MAIN_THREAD, relativeTime, type Worker } from '@shared/workers'
import type { ChatToolPart } from '@shared/types'
import { toolPartChanges } from '../agent/ToolCall'
import { generatedPaths } from '../agent/imageResults'
import { FileIcon, splitPath } from '../agent/FileIcon'
import { fileUrl } from '../../lib/files'
import { outputKind, outputTitle, resolveIn } from './WorkerOutputs'

/**
 * Library: everything a worker has made, in one place. That covers the
 * files it wrote or changed and the pictures it generated, across its main
 * conversation and its other threads, newest first. Each opens in its own
 * app. Anything deleted since is left out, so the list matches what is on
 * disk. Read from its threads' messages, so work folded into a compacted
 * summary no longer shows.
 */
interface Made {
  path: string
  /** As the worker named it, for its title and kind. */
  file: string
  at: number
  picture: boolean
}

/** Its newest threads are read, not every one it ever had. */
const THREADS = 24

async function collect(worker: Worker): Promise<Made[]> {
  const ids = [MAIN_THREAD, ...worker.threads.slice(-THREADS).map((t) => t.id)]
  const threads = await Promise.all(ids.map((id) => window.api.workers.thread(worker.id, id).catch(() => null)))
  const found = new Map<string, Made>()
  const add = (path: string, file: string, at: number, picture: boolean): void => {
    const known = found.get(path)
    if (!known || known.at < at) found.set(path, { path, file, at, picture })
  }
  for (const thread of threads) {
    for (const message of thread?.messages ?? []) {
      if (message.role !== 'assistant') continue
      const at = message.finishedAt ?? message.createdAt
      const tools = message.parts.filter((part): part is ChatToolPart => part.type === 'tool')
      for (const change of toolPartChanges(tools)) add(resolveIn(worker.folder, change.file), change.file, at, false)
      for (const part of tools) {
        if (part.name !== 'generate_image' || part.status !== 'done') continue
        for (const path of generatedPaths(part.output ?? null)) add(path, path, at, true)
      }
    }
  }
  if (found.size === 0) return []
  const stats = await window.api.library.stat([...found.keys()]).catch(() => [])
  const there = new Set(stats.filter((s) => s.exists && !s.directory).map((s) => s.path))
  return [...found.values()].filter((m) => there.has(m.path)).sort((a, b) => b.at - a.at)
}

export function WorkerLibrary({ worker, now }: { worker: Worker; now: number }): JSX.Element {
  const [items, setItems] = useState<Made[] | null>(null)
  // Read again when it finishes a turn or gains a thread, not on every tick.
  const threadKey = worker.threads.map((t) => t.id).join('|')
  useEffect(() => {
    let live = true
    setItems(null)
    void collect(worker)
      .then((made) => live && setItems(made))
      .catch(() => live && setItems([]))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [worker.id, worker.folder, worker.lastRunAt, threadKey])
  const pictures = useMemo(() => (items ?? []).filter((m) => m.picture || outputKind(m.file) === 'Image'), [items])
  const files = useMemo(() => (items ?? []).filter((m) => !(m.picture || outputKind(m.file) === 'Image')), [items])

  if (items === null) {
    return (
      <section className="wd-section">
        <p className="wd-empty">Looking through what {worker.name} has made…</p>
      </section>
    )
  }
  if (items.length === 0) {
    return (
      <section className="wd-section">
        <div className="wd-card wd-library__empty">
          <FolderOpen size={20} strokeWidth={1.7} />
          <p className="wd-empty">
            Nothing yet. Files, pages and pictures {worker.name} makes collect here, newest first, so you never have to dig through the chat for them.
          </p>
        </div>
      </section>
    )
  }
  return (
    <>
      {pictures.length > 0 && (
        <section className="wd-section">
          <h3 className="wd-section__title">Pictures</h3>
          <div className="wd-library__grid">
            {pictures.map((m) => (
              <button
                key={m.path}
                className="wd-library__picture"
                onClick={() => void window.api.library.open(m.path).catch(() => {})}
                title={`${splitPath(m.path).name} · ${relativeTime(m.at, now)}`}
              >
                <img src={fileUrl(m.path)} alt={outputTitle(m.file)} loading="lazy" />
              </button>
            ))}
          </div>
        </section>
      )}
      {files.length > 0 && (
        <section className="wd-section">
          <h3 className="wd-section__title">Files</h3>
          <div className="wd-card">
            {files.map((m) => (
              <div key={m.path} className="wd-library__file">
                <button
                  className="wd-row wd-library__open"
                  onClick={() => void window.api.library.open(m.path).catch(() => {})}
                  title={`Open ${splitPath(m.path).name}`}
                >
                  <span className="wd-library__icon" aria-hidden="true">
                    <FileIcon file={m.file} size={20} />
                  </span>
                  <span className="wd-row__text">
                    <span className="wd-row__title">{outputTitle(m.file)}</span>
                    <span className="wd-row__sub">
                      {outputKind(m.file)} · {relativeTime(m.at, now)}
                    </span>
                  </span>
                  <ArrowUpRight size={14} strokeWidth={2} className="wd-library__arrow" />
                </button>
                <button
                  className="wd-library__reveal"
                  onClick={() => void window.api.library.reveal(m.path).catch(() => {})}
                  aria-label={`Show ${splitPath(m.path).name} in its folder`}
                  title="Show in its folder"
                >
                  <FolderOpen size={14} strokeWidth={1.9} />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </>
  )
}
