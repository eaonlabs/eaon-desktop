import { memo, useEffect, useRef, useState, type JSX } from 'react'
import { Ban, Check, Copy, FolderOpen, ImagePlus, Sparkles, TriangleAlert } from '../icons'
import type { ChatToolPart } from '@shared/types'
import { aspectRatio } from '@shared/images'
import { fileName, fileUrl, revealLabel } from '../../lib/files'
import { CLIPBOARD_FAILED, copyText } from '../../lib/clipboard'
import { notify } from '../Notice'
import { generatedPaths, madeWith } from './imageResults'
import { DotField } from './DotField'
import { Modal } from '../ui'
import '../../styles/imagegen.css'

/**
 * A `generate_image` call in the transcript: one quiet line saying what is
 * happening, and under it, while it runs, one tile per image at the shape
 * that was asked for, each a dark field of fine dots with light washing
 * across them; when it is done
 * each picture develops through those same dots (DotField), so nothing
 * jumps. Click one to look at it full size; the corner buttons copy its path
 * or show it in the file manager (Finder on macOS).
 */

const clock = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

/** Seconds since the card first showed, ticking while the call runs. */
function useElapsed(running: boolean): number {
  const started = useRef(Date.now())
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [running])
  return Math.max(0, Math.floor((now - started.current) / 1000))
}

function Tile({
  path,
  index,
  ratio,
  prompt,
  onOpen
}: {
  path: string | null
  index: number
  ratio: number
  prompt: string
  onOpen: () => void
}): JSX.Element {
  const [picture, setPicture] = useState<HTMLImageElement | null>(null)
  const [revealed, setRevealed] = useState(false)
  const [copied, setCopied] = useState(false)
  const developing = path === null
  // Only a tile that waited for its picture develops it through the dots; one
  // that opens with the picture already there (an earlier conversation) just shows it.
  const [waited] = useState(developing)
  const state = developing ? 'developing' : !picture ? 'loading' : waited && !revealed ? 'revealing' : 'shown'
  return (
    <div
      className="imggen__tile"
      data-state={state}
      data-reveal={waited ? 'dots' : 'fade'}
      style={{ aspectRatio: String(ratio), ['--i' as string]: index }}
    >
      {waited && !revealed && <DotField index={index} picture={picture} onRevealed={() => setRevealed(true)} />}
      {path && (
        <>
          <button className="imggen__open" onClick={onOpen} aria-label={`Open ${fileName(path)}`} title={prompt || undefined}>
            <img
              src={fileUrl(path)}
              alt=""
              draggable={false}
              onLoad={(e) => setPicture(e.currentTarget)}
              // A picture that won't load mustn't leave the dots running for ever.
              onError={() => setRevealed(true)}
            />
          </button>
          <span className="imggen__actions">
            <button
              className="imggen__action"
              title={copied ? 'Copied' : 'Copy path'}
              aria-label="Copy path"
              onClick={() =>
                void copyText(path).then((ok) => {
                  if (!ok) return notify(CLIPBOARD_FAILED, 'error')
                  setCopied(true)
                  setTimeout(() => setCopied(false), 1400)
                })
              }
            >
              {copied ? <Check size={13} strokeWidth={2.2} /> : <Copy size={13} strokeWidth={2} />}
            </button>
            <button className="imggen__action" title={revealLabel()} aria-label={revealLabel()} onClick={() => void window.api.app.showItem(path).then((shown) => shown || notify("That file isn't there any more.", 'error'))}>
              <FolderOpen size={13} strokeWidth={2} />
            </button>
          </span>
        </>
      )}
    </div>
  )
}

export const ImageGeneration = memo(function ImageGeneration({ part }: { part: ChatToolPart }): JSX.Element {
  const running = part.status === 'running'
  const prompt = typeof part.input.prompt === 'string' ? part.input.prompt : ''
  const editing = Array.isArray(part.input.edit) && part.input.edit.length > 0
  const asked = Math.min(4, Math.max(1, Math.round(Number(part.input.count)) || 1))
  const paths = part.status === 'done' ? generatedPaths(part.output) : []
  const tiles = part.status === 'done' ? paths.length : asked
  const ratio = aspectRatio(part.input.aspect)
  const elapsed = useElapsed(running)
  const [viewing, setViewing] = useState<string | null>(null)

  const title = running
    ? `${editing ? 'Editing' : 'Creating'} ${asked === 1 ? 'image' : `${asked} images`}`
    : part.status === 'done'
      ? `${editing ? 'Edited' : 'Generated'} ${paths.length === 1 ? 'image' : `${paths.length} images`}`
      : part.status === 'denied'
        ? 'Image not generated'
        : "Couldn't generate the image"
  const failed = part.status === 'error' || part.status === 'denied'
  const reason =
    part.status === 'denied' ? 'You declined it, so nothing was billed.' : (part.output ?? '').replace(/^Error:\s*/, '').trim() || 'The provider gave no reason.'

  // What it's doing right now, for a hover over the line (the line itself stays one short phrase).
  const stage = running ? part.progress ?? 'Starting…' : undefined
  const meta = running ? clock(elapsed) : madeWith(part.output)

  return (
    <div className="imggen" data-status={part.status} data-count={tiles || 1}>
      {/* One quiet line, as the tiles are the thing to look at: what's happening and for how long. The prompt is on a hover over a picture and in its full-size view. */}
      <div className="imggen__head" title={stage}>
        <span className="imggen__glyph">
          {running ? (
            <Sparkles size={14} strokeWidth={1.9} />
          ) : failed ? (
            part.status === 'denied' ? <Ban size={14} strokeWidth={2} /> : <TriangleAlert size={14} strokeWidth={2} />
          ) : (
            <ImagePlus size={14} strokeWidth={1.9} />
          )}
        </span>
        <span className={`imggen__title${running ? ' step-shimmer' : ''}`}>{title}</span>
        {meta && <span className="imggen__meta">{meta}</span>}
      </div>

      {failed ? (
        <p className="imggen__error">{reason}</p>
      ) : (
        <div className="imggen__grid">
          {Array.from({ length: tiles }, (_, i) => (
            <Tile key={i} index={i} path={paths[i] ?? null} ratio={ratio} prompt={prompt} onOpen={() => setViewing(paths[i])} />
          ))}
        </div>
      )}

      <Modal
        open={viewing !== null}
        onClose={() => setViewing(null)}
        title={viewing ? fileName(viewing) : ''}
        width={820}
        actions={
          viewing && (
            <>
              <button className="btn btn--ghost" onClick={() => void navigator.clipboard.writeText(viewing)}>
                <Copy size={14} strokeWidth={1.9} />
                Copy path
              </button>
              <button className="btn" onClick={() => void window.api.app.showItem(viewing)}>
                <FolderOpen size={14} strokeWidth={1.9} />
                {revealLabel()}
              </button>
            </>
          )
        }
      >
        {viewing && (
          <div className="imggen-view">
            <img src={fileUrl(viewing)} alt={prompt} />
            {prompt && <p className="imggen-view__prompt">{prompt}</p>}
          </div>
        )}
      </Modal>
    </div>
  )
})
