import { memo, useMemo, type JSX } from 'react'
import { ArrowUpRight } from '../icons'
import type { FileChange } from '../agent/FilesChanged'
import { FileIcon, splitPath } from '../agent/FileIcon'

/**
 * What a worker made in a turn, as things rather than code: one card per
 * file it wrote ("Sponsor tracker · Page"), opening in its own app. A
 * worker's thread reads like a conversation, so the diffs, the "Wrote" rows
 * and the Changed-files review a coding chat shows stay out of it; Activity
 * still has every step.
 */

/** What a file is, in a word a person uses. */
export function outputKind(file: string): string {
  const ext = file.split('.').pop()?.toLowerCase() ?? ''
  if (['html', 'htm'].includes(ext)) return 'Page'
  if (['md', 'markdown', 'txt', 'rtf', 'doc', 'docx', 'pdf', 'pages'].includes(ext)) return 'Document'
  if (['csv', 'tsv', 'xls', 'xlsx', 'numbers'].includes(ext)) return 'Spreadsheet'
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'heic'].includes(ext)) return 'Image'
  if (['ppt', 'pptx', 'key'].includes(ext)) return 'Slides'
  if (['mp3', 'wav', 'm4a', 'ogg'].includes(ext)) return 'Audio'
  if (['mp4', 'mov', 'webm'].includes(ext)) return 'Video'
  return 'File'
}

/** "sponsor-outreach_tracker.html" → "Sponsor outreach tracker". */
export function outputTitle(file: string): string {
  const name = splitPath(file).name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim()
  return name ? name.charAt(0).toUpperCase() + name.slice(1) : splitPath(file).name
}

/** A path as the worker wrote it, made absolute against its folder. */
export function resolveIn(folder: string | null | undefined, file: string): string {
  if (!folder || /^([a-zA-Z]:[\\/]|[\\/]|~)/.test(file)) return file
  const sep = folder.includes('\\') && !folder.includes('/') ? '\\' : '/'
  return `${folder.replace(/[\\/]+$/, '')}${sep}${file.replace(/^\.[\\/]/, '')}`
}

export const WorkerOutputs = memo(function WorkerOutputs({ changes, folder }: { changes: FileChange[]; folder?: string | null }): JSX.Element | null {
  // Each file once, in the order the turn first touched it.
  const files = useMemo(() => [...new Set(changes.map((c) => c.file))], [changes])
  if (files.length === 0) return null
  return (
    <div className="worker-outputs">
      {files.map((file) => {
        const path = resolveIn(folder, file)
        return (
          <button key={file} type="button" className="worker-output" onClick={() => void window.api.library.open(path)} title={`Open ${splitPath(file).name}`}>
            <span className="worker-output__icon" aria-hidden="true">
              <FileIcon file={file} size={22} />
            </span>
            <span className="worker-output__text">
              <span className="worker-output__title">{outputTitle(file)}</span>
              <span className="worker-output__kind">
                {outputKind(file)} · {splitPath(file).name}
              </span>
            </span>
            <ArrowUpRight size={15} strokeWidth={2} className="worker-output__open" />
          </button>
        )
      })}
    </div>
  )
})
