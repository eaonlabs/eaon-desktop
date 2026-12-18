import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type JSX } from 'react'
import { transitView } from '@shared/runTransit'
import { RunTransit, useTick } from '../../ui/eaon/RunTransit'
import { transits } from './transits'
import { terminals } from './registry'
import { boxIsClear, bestSpot, cellsUnder, settlePlacement, type Placement } from './transitPlace'
import { AgentMark } from './TerminalWorkspace'

/**
 * The run transit card over a shell pane (transits.ts follows the trip),
 * placed where it hides nothing (transitPlace.ts): the top right corner when
 * the rows there are empty or short, else the bottom right below the output,
 * else a one-line strip in the pane's header. It looks again a few times a
 * second as output arrives and the pane is resized, and moves only once a
 * change has lasted. Under the find bar when that is open.
 *
 * It counts its time pill down once a second while the command runs; once it
 * lands it lingers a moment with Show (where the result went) and then gets
 * out of the way.
 */

/** The card's box in the pane, as terminal.css places it. */
const CARD_MAX_W = 420
const EDGE = 12
const TOP = 40
const TOP_UNDER_FIND = 84
/** Until the card has been drawn once, how tall it is taken to be. */
const CARD_H_GUESS = 132
/** How often the screen is looked at again while the card is up. */
const LOOK_MS = 250

interface HeaderRoom {
  left: number
  right: number
  top: number
  height: number
  /** The stretch's width: too little and the strip isn't drawn at all. */
  width: number
}

/** Narrower than this, a header has no room even for the strip's time pill. */
const STRIP_MIN_W = 64

export function TerminalTransit({ paneId, finding }: { paneId: string; finding: boolean }): JSX.Element | null {
  useSyncExternalStore(transits.subscribe, transits.getVersion)
  const current = transits.of(paneId)
  const running = current !== null && current.transit.endedAt === null
  // Ticks while it runs (the pill counts), and while a landed card waits to go.
  const now = useTick(current !== null, running ? 1000 : 500)
  const [missing, setMissing] = useState<string | null>(null)
  const anchor = useRef<HTMLSpanElement>(null)
  const dock = useRef<HTMLDivElement>(null)
  const cardHeight = useRef(CARD_H_GUESS)
  const [placement, setPlacement] = useState<Placement | null>(null)
  const [header, setHeader] = useState<HeaderRoom | null>(null)
  const shown = current !== null

  // Looks at the screen: which spot hides nothing now, and how much room the header has.
  const look = useRef<() => void>(() => undefined)
  look.current = () => {
    const pane = anchor.current?.closest('.term-pane') as HTMLElement | null
    const grid = terminals.screenGrid(paneId)
    if (!pane || !grid) return
    const box = pane.getBoundingClientRect()
    const screen = grid.screen
    if (dock.current && placement && placement.spot !== 'header') cardHeight.current = Math.max(60, dock.current.getBoundingClientRect().height)
    const width = Math.min(CARD_MAX_W, box.width - 2 * EDGE)
    const right = Math.max(0, EDGE - (box.right - screen.right))
    const inScreen = (paneTop: number): number => paneTop - (screen.top - box.top)
    const height = cardHeight.current
    const boxes = {
      top: cellsUnder({ top: inScreen(finding ? TOP_UNDER_FIND : TOP), height, right, width }, screen, grid),
      bottom: cellsUnder({ top: inScreen(box.height - EDGE - height), height, right, width }, screen, grid)
    }
    const best = bestSpot(grid, boxes)
    setPlacement((previous) => {
      const covering = previous !== null && previous.spot !== 'header' && !boxIsClear(grid, boxes[previous.spot])
      return settlePlacement(previous, best, covering, Date.now())
    })
    // The header's free stretch: its spacer, between the pane's name and its buttons.
    const spacer = pane.querySelector('.term-pane__head > .term-pane__spacer')?.getBoundingClientRect()
    const head = pane.querySelector('.term-pane__head')?.getBoundingClientRect()
    if (spacer && head) {
      const room = { left: Math.round(spacer.left - box.left + 6), right: Math.round(box.right - spacer.right + 4), top: Math.round(head.top - box.top + (head.height - 22) / 2), height: 22, width: Math.round(spacer.width - 10) }
      setHeader((was) => (was && was.left === room.left && was.right === room.right && was.top === room.top && was.width === room.width ? was : room))
    }
  }

  // Placed before it is first painted, so it never flashes up over text.
  useLayoutEffect(() => {
    if (shown) look.current()
    else setPlacement(null)
  }, [shown])
  useEffect(() => {
    if (!shown) return
    const timer = window.setInterval(() => look.current(), LOOK_MS)
    return () => window.clearInterval(timer)
  }, [shown])
  // The find bar opening or closing changes what the top corner covers.
  useEffect(() => {
    if (shown) look.current()
  }, [finding, shown])

  if (!current) return <span ref={anchor} hidden />
  const { transit, folder } = current
  const view = transitView(transit, Math.max(now, transit.endedAt ?? 0))
  const output = transit.plan.output && folder ? joinPath(folder, transit.plan.output) : null
  const action =
    transit.state === 'done' && output && missing !== output
      ? {
          label: 'Show',
          title: `Show ${transit.plan.to.name} in ${window.api.platform === 'darwin' ? 'Finder' : 'the file manager'}`,
          onClick: () => void window.api.app.showItem(output).then((shown) => !shown && setMissing(output))
        }
      : null
  const spot = placement?.spot ?? 'top'
  const strip = spot === 'header'
  // A header too short for even the time pill gets nothing rather than a card over the output.
  if (strip && (!header || header.width < STRIP_MIN_W)) return <span ref={anchor} hidden />
  const style: CSSProperties | undefined = strip && header ? { left: header.left, right: header.right, top: header.top, height: header.height, width: 'auto' } : undefined
  return (
    <>
      <span ref={anchor} hidden />
      <div
        // A new spot is a new arrival: it fades in there rather than sliding across the output.
        key={spot}
        ref={dock}
        className="term-transit"
        data-spot={spot}
        data-finding={finding || undefined}
        data-placing={placement === null || undefined}
        style={style}
        onMouseDown={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onDragStart={(e) => e.preventDefault()}
      >
        <RunTransit
          plan={transit.plan}
          view={view}
          mark={<AgentMark agent="shell" program={transit.plan.tool} size={12} />}
          action={action}
          onDismiss={() => transits.dismiss(paneId)}
          variant={strip ? 'strip' : 'dock'}
        />
      </div>
    </>
  )
}

/** A folder and a path in it; an absolute path stays as it is. */
function joinPath(folder: string, path: string): string {
  if (/^(?:\/|[A-Za-z]:[\\/]|~)/.test(path)) return path
  const sep = folder.includes('\\') && !folder.includes('/') ? '\\' : '/'
  return `${folder.replace(/[\\/]+$/, '')}${sep}${path.replace(/^\.[\\/]/, '')}`
}
