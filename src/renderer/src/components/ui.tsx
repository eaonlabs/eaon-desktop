import {
  Children,
  createContext,
  isValidElement,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject
} from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, ChevronRight, Search, X } from './icons'

/* ------------------------------------------------------------------ Popover */

export type Placement = 'bottom-start' | 'bottom-end' | 'top-start' | 'top-end' | 'right-start' | 'left-start'

interface PopoverProps {
  anchor: RefObject<HTMLElement>
  open: boolean
  onClose: () => void
  placement?: Placement
  offset?: number
  width?: number
  children: ReactNode
  className?: string
  /**
   * A side placement sits against the edge of the nearest ancestor matching
   * this selector — by default its parent menu. The sidebar's usage card
   * opens against the sidebar's edge, clear of the sidebar.
   */
  against?: string
  /**
   * A side placement that is not a submenu: it closes on an outside click
   * and Escape like any menu, rather than leaving that to a parent menu.
   */
  standalone?: boolean
}

/** How far down the window's top row reaches, where its own buttons are: the title bar and the gap above the panels. */
function windowTopRow(): number {
  const css = getComputedStyle(document.documentElement)
  return (parseFloat(css.getPropertyValue('--titlebar-h')) || 0) + (parseFloat(css.getPropertyValue('--sidebar-gap')) || 0)
}

/** Menu surface anchored to a trigger, kept inside the viewport. */
export function Popover({
  anchor,
  open,
  onClose,
  placement = 'bottom-start',
  offset = 6,
  width,
  children,
  className,
  against = '.menu',
  standalone = false
}: PopoverProps): JSX.Element | null {
  const ref = useRef<HTMLDivElement>(null)
  const [style, setStyle] = useState<CSSProperties>({ opacity: 0, top: 0, left: 0 })

  useLayoutEffect(() => {
    if (!open) return
    const margin = 8
    // The window's own buttons are in its top row (the traffic lights on a
    // Mac, the caption buttons elsewhere), and a menu pushed up against the
    // top edge covered them. Nothing opens over that row.
    const ceiling = Math.max(margin, windowTopRow())
    const place = (): void => {
      const trigger = anchor.current?.getBoundingClientRect()
      const surface = ref.current
      if (!trigger || !surface) return
      // offsetWidth/Height, not getBoundingClientRect: the open animation starts
      // at scale(0.94), and a client rect reports the *transformed* size — so
      // measuring mid-animation under-reported the height and the flip below
      // decided it fit when it did not. ResizeObserver cannot rescue this
      // either, since a transform never changes the border-box it observes.
      // Measured without the height it was last limited to, so the choice of
      // side is made on its whole height every time, never on its own clipping.
      const w = width ?? surface.offsetWidth
      const limited = surface.style.maxHeight
      surface.style.maxHeight = ''
      const h = surface.offsetHeight
      surface.style.maxHeight = limited
      let top: number
      let left: number
      let maxHeight: number | undefined

      // A side placement is a submenu: it sits against its parent menu's
      // edge, not the row's, and flips to the other side when this one has no
      // room — never back over the parent, where it hid the rows people were
      // trying to reach.
      const side = placement === 'right-start' || placement === 'left-start'
      const parent = side ? (anchor.current?.closest(against)?.getBoundingClientRect() ?? trigger) : trigger

      switch (placement) {
        case 'bottom-end':
          top = trigger.bottom + offset
          left = trigger.right - w
          break
        case 'top-start':
          top = trigger.top - h - offset
          left = trigger.left
          break
        case 'top-end':
          top = trigger.top - h - offset
          left = trigger.right - w
          break
        case 'right-start':
          top = trigger.top - 5
          left = parent.right + offset
          break
        case 'left-start':
          top = trigger.top - 5
          left = parent.left - w - offset
          break
        default:
          top = trigger.bottom + offset
          left = trigger.left
      }

      const floor = window.innerHeight - margin
      if (side) {
        // A submenu stays level with its row, moved up only as far as it has to, and scrolls when even the window is too short.
        const room = floor - ceiling
        if (h > room) maxHeight = room
        top = Math.min(Math.max(ceiling, top), floor - Math.min(h, room))
      } else {
        // The side asked for if it fits there, else the side it fits on, else
        // the roomier one, scrolling: never pushed off its trigger, over the
        // window's buttons or off the bottom.
        const below = floor - (trigger.bottom + offset)
        const above = trigger.top - offset - ceiling
        const fitsBelow = h <= below
        const fitsAbove = h <= above
        const down = placement.startsWith('top') ? !fitsAbove && (fitsBelow || below > above) : fitsBelow || (!fitsAbove && below >= above)
        const room = down ? below : above
        if (h > room) maxHeight = room
        top = down ? trigger.bottom + offset : trigger.top - offset - Math.min(h, room)
      }
      if (side) {
        const roomRight = window.innerWidth - margin - (parent.right + offset)
        const roomLeft = parent.left - offset - margin
        const fitsRight = roomRight >= w
        const fitsLeft = roomLeft >= w
        if (placement === 'right-start' && !fitsRight && (fitsLeft || roomLeft > roomRight)) left = parent.left - w - offset
        if (placement === 'left-start' && !fitsLeft && (fitsRight || roomRight > roomLeft)) left = parent.right + offset
        left = Math.min(Math.max(margin, left), window.innerWidth - w - margin)
      } else if (left + w > window.innerWidth - margin) left = Math.max(margin, trigger.right - w)
      if (left < margin) left = margin

      // Runs on every scroll anywhere in the window — including the thread
      // following a streaming reply — so only a real move re-renders the menu.
      setStyle((prev) =>
        prev.top === top && prev.left === left && prev.width === width && prev.maxHeight === maxHeight && prev.opacity === 1
          ? prev
          : { top, left, ...(width ? { width } : {}), ...(maxHeight !== undefined ? { maxHeight } : {}), opacity: 1 }
      )
    }
    place()
    const observer = new ResizeObserver(place)
    if (ref.current) observer.observe(ref.current)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open, placement, offset, width, anchor, against])

  const submenu = !standalone && (placement === 'right-start' || placement === 'left-start')

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        // Marked as used, so other Escape listeners (an approval's Deny) leave it alone.
        event.preventDefault()
        onClose()
      }
    }
    // A submenu hears Escape first (capture) and keeps it, so Escape closes
    // the innermost menu rather than every menu at once.
    document.addEventListener('keydown', onKey, submenu)
    return () => document.removeEventListener('keydown', onKey, submenu)
  }, [open, onClose, submenu])

  // Keyboard use. Opening moves focus into the menu (its first item, unless
  // something inside, a search field, already took it), and closing puts it
  // back on the trigger, so a keyboard user is never left on <body>. A
  // submenu opens on hover, so it leaves focus where it is.
  useLayoutEffect(() => {
    if (!open || submenu) return
    const surface = ref.current
    const trigger = anchor.current
    if (surface && !surface.contains(document.activeElement)) {
      const first = surface.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')
      ;(first ?? surface).focus({ preventScroll: true })
    }
    return () => {
      const active = document.activeElement
      // Only when focus is still ours to give back: a menu item that opened a
      // dialog has already moved it there.
      if (trigger?.isConnected && (!active || active === document.body || surface?.contains(active))) trigger.focus({ preventScroll: true })
    }
  }, [open, submenu, anchor])

  const onMenuKey = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (event.defaultPrevented) return
    const surface = ref.current
    if (!surface) return
    if (event.key === 'Tab' && !submenu) {
      // Tab leaves the menu as it would leave the trigger: close, put focus
      // back on the trigger, and let the browser move on from there.
      onClose()
      anchor.current?.focus({ preventScroll: true })
      return
    }
    const target = event.target as HTMLElement
    // Arrows walk the items; a search field or other control inside keeps its own keys.
    if (target !== surface && target.getAttribute('role') !== 'menuitem') return
    const items = [...surface.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)')]
    if (items.length === 0) return
    const index = items.indexOf(target)
    let next: HTMLElement | undefined
    if (event.key === 'ArrowDown') next = items[(index + 1) % items.length]
    else if (event.key === 'ArrowUp') next = items[(index - 1 + items.length) % items.length]
    else if (event.key === 'Home') next = items[0]
    else if (event.key === 'End') next = items[items.length - 1]
    if (next) {
      event.preventDefault()
      next.focus()
    }
  }

  if (!open) return null
  // A search field stays where it is and the list scrolls under it in a body
  // of its own (controls.css), rather than the whole menu scrolling.
  const parts = Children.toArray(children)
  const search = parts.filter((part) => isValidElement(part) && part.type === MenuSearch)
  return createPortal(
    <>
      {/* A submenu has no click-catcher of its own: the parent menu's layer
          already closes everything on an outside click, and a second layer
          would cover the parent, so its other rows could not be hovered or
          clicked while the submenu was open. */}
      {!submenu && <div className="layer layer--transparent" onMouseDown={onClose} onContextMenu={onClose} />}
      <div
        ref={ref}
        className={`menu ${className ?? ''}`}
        style={style}
        role="menu"
        tabIndex={-1}
        onKeyDown={onMenuKey}
        data-search={search.length > 0 || undefined}
      >
        {search.length > 0 ? (
          <>
            {search}
            <div className="menu__body">{parts.filter((part) => !search.includes(part))}</div>
          </>
        ) : (
          children
        )}
      </div>
    </>,
    document.body
  )
}

/* --------------------------------------------------------------- Menu items */

export function MenuItem({
  icon,
  title,
  description,
  hint,
  checked,
  submenu,
  disabled,
  onClick,
  open,
  ...rest
}: {
  icon?: ReactNode
  title: ReactNode
  description?: ReactNode
  hint?: ReactNode
  checked?: boolean
  submenu?: boolean
  disabled?: boolean
  open?: boolean
  onClick?: () => void
  onMouseEnter?: () => void
}): JSX.Element {
  return (
    <button
      type="button"
      role="menuitem"
      className={`menu__item ${description ? 'menu__item--tall' : ''}`}
      data-open={open || undefined}
      disabled={disabled}
      onClick={onClick}
      {...rest}
    >
      {icon !== undefined && <span className="menu__item-icon">{icon}</span>}
      <span className="menu__item-body">
        <span className="menu__item-title">{title}</span>
        {description && <span className="menu__item-desc">{description}</span>}
      </span>
      {hint !== undefined && <span className="menu__item-hint">{hint}</span>}
      {checked && (
        <span className="menu__item-check">
          <Check size={15} strokeWidth={2.2} />
        </span>
      )}
      {submenu && (
        <span className="menu__item-check">
          <ChevronRight size={15} strokeWidth={2} />
        </span>
      )}
    </button>
  )
}

export function MenuSeparator(): JSX.Element {
  return <div className="menu__sep" />
}

export function MenuSearch({
  value,
  onChange,
  placeholder,
  onKeyDown
}: {
  value: string
  onChange: (value: string) => void
  placeholder: string
  /** Runs first; a key it handles (preventDefault) skips the field's own ↓ and ⏎. */
  onKeyDown?: (event: React.KeyboardEvent<HTMLInputElement>) => void
}): JSX.Element {
  return (
    <div className="menu__search">
      <Search size={14} strokeWidth={2} />
      <input
        autoFocus
        value={value}
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(e) => onChange(e.target.value)}
        // The menu's arrow keys skip a search field, so from here ↓ steps
        // into the results and ⏎ picks the first one.
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          onKeyDown?.(e)
          if (e.defaultPrevented || (e.key !== 'ArrowDown' && e.key !== 'Enter')) return
          const first = e.currentTarget.closest('.menu')?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')
          if (!first) return
          e.preventDefault()
          if (e.key === 'ArrowDown') first.focus()
          else first.click()
        }}
        spellCheck={false}
      />
    </div>
  )
}

/* -------------------------------------------------------------------- Modal */

/** Open dialogs, innermost last: Escape and the Tab trap belong to the top one. */
const openModals: HTMLElement[] = []

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]'

/** What Tab can reach inside `root`, in order, skipping anything hidden. */
function focusablesIn(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement)
}

export function Modal({
  open,
  onClose,
  title,
  children,
  actions,
  showClose = true,
  width,
  className,
  hideTitle = false,
  header
}: {
  open: boolean
  onClose: () => void
  title: string
  children?: ReactNode
  actions?: ReactNode
  showClose?: boolean
  width?: number
  /** A dialog with its own layout (Connect apps, What's new) styles itself from here. */
  className?: string
  /** The body draws its own heading; the title stays for screen readers. */
  hideTitle?: boolean
  /** Above the title: a banner, or a line that leads into it. */
  header?: ReactNode
}): JSX.Element | null {
  const dialog = useRef<HTMLDivElement>(null)
  const titleId = useRef(`modal-title-${Math.random().toString(36).slice(2)}`).current

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent): void => {
      const node = dialog.current
      // Only the dialog on top answers; one opened from another closes alone.
      if (!node || openModals[openModals.length - 1] !== node) return
      if (event.key === 'Escape') onClose()
      else if (event.key === 'Tab' && node.contains(document.activeElement)) {
        // Focus stays inside the dialog: Tab from the last control wraps to
        // the first, Shift+Tab from the first to the last.
        const items = focusablesIn(node)
        if (items.length === 0) return
        const first = items[0]
        const last = items[items.length - 1]
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault()
          first.focus()
        }
      }
    }
    // On window, after document: a menu open inside the dialog hears Escape first and keeps it,
    // so Escape closes that menu and leaves the dialog (and what was picked in it) open.
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  // Focus moves into the dialog when it opens (a field or button inside that
  // asked for it with autoFocus keeps it), and back to whatever had it before
  // when it closes, so keyboard and screen-reader users land where they were.
  useLayoutEffect(() => {
    const node = dialog.current
    if (!open || !node) return
    const before = document.activeElement as HTMLElement | null
    openModals.push(node)
    if (!node.contains(document.activeElement)) {
      const body = node.querySelector<HTMLElement>('.modal__body, .modal__actions')
      const target = (body && focusablesIn(body)[0]) ?? focusablesIn(node).find((el) => !el.classList.contains('modal__close'))
      ;(target ?? node).focus({ preventScroll: true })
    }
    return () => {
      openModals.splice(openModals.indexOf(node), 1)
      const active = document.activeElement
      if (before?.isConnected && (!active || active === document.body || node.contains(active))) before.focus({ preventScroll: true })
    }
  }, [open])

  if (!open) return null
  return createPortal(
    <div className="layer layer--scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={dialog}
        className={className ? `modal ${className}` : 'modal'}
        style={width ? { width } : undefined}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        {header}
        {showClose && (
          <button type="button" className="modal__close" onClick={onClose} aria-label="Close">
            <X size={16} strokeWidth={2} />
          </button>
        )}
        <h2 className={hideTitle ? 'modal__title modal__title--hidden' : 'modal__title'} id={titleId}>
          {title}
        </h2>
        {children && <div className="modal__body">{children}</div>}
        <div className="modal__actions">{actions}</div>
      </div>
    </div>,
    document.body
  )
}

/**
 * Asks before something that can't be undone. Cancel has focus, so a stray
 * Enter keeps things as they are.
 */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  danger = true,
  onConfirm,
  onClose
}: {
  open: boolean
  title: string
  children?: ReactNode
  confirmLabel: string
  danger?: boolean
  onConfirm: () => void
  onClose: () => void
}): JSX.Element | null {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      actions={
        <>
          <button type="button" className="btn btn--ghost" autoFocus onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className={`btn ${danger ? 'btn--danger' : 'btn--primary'}`}
            onClick={() => {
              onConfirm()
              onClose()
            }}
          >
            {confirmLabel}
          </button>
        </>
      }
    >
      {children}
    </Modal>
  )
}

/* ------------------------------------------------------------------ Controls */

export function Switch({
  checked,
  onChange,
  dimmed,
  disabled,
  label
}: {
  checked: boolean
  onChange: (next: boolean) => void
  dimmed?: boolean
  disabled?: boolean
  /** What it switches, for screen readers: a switch is only a knob, with no words of its own. */
  label: string
}): JSX.Element {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className="switch"
      data-on={checked}
      data-dimmed={dimmed || undefined}
      disabled={disabled}
      onClick={() => !disabled && onChange(!checked)}
    >
      <span className="switch__knob" />
    </button>
  )
}

/**
 * A switch of a few choices: a sunken track with the chosen one raised in it
 * as a pill, which slides to a new choice (as the sidebar's tabs do). The
 * pill is drawn under the options, where the chosen one is measured to be,
 * so labels of any width line up; until it is measured the chosen option is
 * lit on its own (controls.css). Arrow keys move the choice, as in any tab row.
 */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  className
}: {
  value: T
  options: { value: T; label: ReactNode; title?: string }[]
  onChange: (value: T) => void
  /** What it switches, for screen readers. */
  label?: string
  className?: string
}): JSX.Element {
  const track = useRef<HTMLDivElement>(null)
  const [thumb, setThumb] = useState<{ x: number; w: number } | null>(null)
  // The pill slides only once it's on screen where it belongs, so it shows up in place.
  const [settled, setSettled] = useState(false)

  useLayoutEffect(() => {
    const el = track.current
    if (!el) return
    const place = (): void => {
      const on = el.querySelector<HTMLElement>(":scope > .segment__item[data-active='true']")
      setThumb((was) => {
        if (!on || !on.offsetWidth) return null
        return was && was.x === on.offsetLeft && was.w === on.offsetWidth ? was : { x: on.offsetLeft, w: on.offsetWidth }
      })
    }
    place()
    // Fonts landing, a label changing or the row being shown all move the chosen option.
    const watch = new ResizeObserver(place)
    watch.observe(el)
    for (const item of el.querySelectorAll(':scope > .segment__item')) watch.observe(item)
    return () => watch.disconnect()
  }, [value, options.length])

  useEffect(() => {
    if (!thumb || settled) return
    const frame = requestAnimationFrame(() => setSettled(true))
    return () => cancelAnimationFrame(frame)
  }, [thumb, settled])

  const move = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    const at = options.findIndex((o) => o.value === value)
    const to = e.key === 'Home' ? 0 : e.key === 'End' ? options.length - 1 : step ? (at + step + options.length) % options.length : -1
    if (to < 0 || to === at) return
    e.preventDefault()
    onChange(options[to].value)
    track.current?.querySelectorAll<HTMLElement>(':scope > .segment__item')[to]?.focus()
  }

  return (
    <div
      ref={track}
      className={className ? `segment ${className}` : 'segment'}
      role="tablist"
      aria-label={label}
      data-thumb={thumb ? '' : undefined}
      data-settled={settled ? '' : undefined}
      style={thumb ? ({ '--thumb-x': `${thumb.x}px`, '--thumb-w': `${thumb.w}px` } as CSSProperties) : undefined}
      onKeyDown={move}
    >
      <span className="segment__thumb" aria-hidden />
      {options.map((option, i) => (
        <button
          key={option.value}
          type="button"
          role="tab"
          aria-selected={option.value === value}
          tabIndex={option.value === value || (i === 0 && !options.some((o) => o.value === value)) ? 0 : -1}
          title={option.title}
          className="segment__item"
          data-active={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

/** A settings row's title, so the control in it is named after it for screen readers. */
const RowTitle = createContext<string | null>(null)

export function Select<T extends string>({
  value,
  options,
  onChange,
  icon,
  width,
  label
}: {
  value: T
  options: { value: T; label: string; icon?: ReactNode }[]
  onChange: (value: T) => void
  icon?: ReactNode
  width?: number
  /** What it picks, read out with the choice; a settings row's title when left out. */
  label?: string
}): JSX.Element {
  const anchor = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const current = options.find((o) => o.value === value)
  const rowTitle = useContext(RowTitle)
  const name = label ?? rowTitle
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className="select"
        aria-label={name ? `${name}: ${current?.label ?? value}` : undefined}
        aria-haspopup="menu"
        aria-expanded={open}
        data-open={open || undefined}
        style={width ? { width } : undefined}
        onClick={() => setOpen((v) => !v)}
      >
        {(current?.icon ?? icon) && <span className="chip__icon">{current?.icon ?? icon}</span>}
        <span style={{ flex: 1, textAlign: 'left', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {current?.label ?? value}
        </span>
        <span className="select__chevron">
          <ChevronDown size={14} strokeWidth={2} />
        </span>
      </button>
      <Popover
        anchor={anchor}
        open={open}
        onClose={() => setOpen(false)}
        placement="bottom-end"
        width={Math.max(width ?? 0, 168)}
      >
        {options.map((option) => (
          <MenuItem
            key={option.value}
            icon={option.icon}
            title={option.label}
            checked={option.value === value}
            onClick={() => {
              onChange(option.value)
              setOpen(false)
            }}
          />
        ))}
      </Popover>
    </>
  )
}

export function Slider({
  value,
  min = 0,
  max = 100,
  label,
  onChange
}: {
  value: number
  min?: number
  max?: number
  /** Its name for screen readers: the row's title. */
  label: string
  onChange: (value: number) => void
}): JSX.Element {
  // A range with nowhere to go (min = max) shows as full rather than empty.
  const fill = max > min ? ((value - min) / (max - min)) * 100 : 100
  return (
    <div className="slider">
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        value={value}
        style={{ '--fill': `${fill}%` } as CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <span className="slider__value">{value}</span>
    </div>
  )
}

export function SearchField({
  value,
  onChange,
  placeholder,
  variant,
  trailing,
  autoFocus
}: {
  value: string
  onChange: (value: string) => void
  placeholder: string
  variant?: 'sm' | 'pill'
  trailing?: ReactNode
  autoFocus?: boolean
}): JSX.Element {
  return (
    <div className={`search-field ${variant ? `search-field--${variant}` : ''}`}>
      <span className="search-field__icon">
        <Search size={variant ? 14 : 16} strokeWidth={2} />
      </span>
      <input
        value={value}
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(e) => onChange(e.target.value)}
        spellCheck={false}
        autoFocus={autoFocus}
      />
      {trailing}
    </div>
  )
}

/* --------------------------------------------------------- Settings helpers */

export function Card({ children, className }: { children: ReactNode; className?: string }): JSX.Element {
  return <div className={`card ${className ?? ''}`}>{children}</div>
}

export function Row({
  title,
  description,
  more,
  lead,
  children,
  onClick
}: {
  title: ReactNode
  description?: ReactNode
  /** The long version: folded away behind "Details" so the row stays one short line of text. */
  more?: ReactNode
  /** Before the text: an icon tile or a logo. */
  lead?: ReactNode
  children?: ReactNode
  onClick?: () => void
}): JSX.Element {
  return (
    <div className="row" onClick={onClick}>
      {lead && <span className="row__lead">{lead}</span>}
      <div className="row__body">
        <div className="row__title">{title}</div>
        {description && <div className="row__desc">{description}</div>}
        {more && <Details>{more}</Details>}
      </div>
      {children && (
        <div className="row__trail">
          <RowTitle.Provider value={typeof title === 'string' ? title : null}>{children}</RowTitle.Provider>
        </div>
      )}
    </div>
  )
}

export function Section({
  label,
  children
}: {
  label?: ReactNode
  children: ReactNode
}): JSX.Element {
  return (
    <section className="settings__section">
      {label && <div className="settings__section-label">{label}</div>}
      {children}
    </section>
  )
}

/** "Details": the fine print of a setting, one click away and closed by default. */
export function Details({ children, label = 'Details' }: { children: ReactNode; label?: string }): JSX.Element {
  const [open, setOpen] = useState(false)
  return (
    <div className="details" data-open={open || undefined}>
      <button type="button" className="details__toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        {label}
        <ChevronDown size={12} strokeWidth={2.2} aria-hidden />
      </button>
      {open && <div className="details__body">{children}</div>}
    </div>
  )
}

/**
 * A section that starts closed: a heading, a line saying how it is set, and
 * the settings under it once opened. For the rarely touched controls, so a
 * page lists what most people use and the rest is one click down.
 */
export function Fold({ label, summary, children, defaultOpen = false }: { label: ReactNode; summary?: ReactNode; children: ReactNode; defaultOpen?: boolean }): JSX.Element {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <section className="settings__section settings__fold" data-open={open || undefined}>
      <button type="button" className="settings__fold-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="settings__section-label">{label}</span>
        {summary && <span className="settings__fold-summary">{summary}</span>}
        <ChevronDown className="settings__fold-chevron" size={14} strokeWidth={2.2} aria-hidden />
      </button>
      {open && <div className="settings__fold-body">{children}</div>}
    </section>
  )
}

/* ------------------------------------------------------------ Error details */

/**
 * The original error behind a plain-language one, folded away until someone
 * needs it for a bug report, with a copy button.
 */
export function ErrorDetails({ detail }: { detail: string }): JSX.Element {
  const [copied, setCopied] = useState(false)
  return (
    <details className="error-details">
      <summary>Details</summary>
      <pre className="error-details__text">{detail}</pre>
      <button
        type="button"
        className="btn btn--ghost btn--sm"
        onClick={() =>
          void navigator.clipboard.writeText(detail).then(
            () => setCopied(true),
            () => setCopied(false)
          )
        }
      >
        {copied ? 'Copied' : 'Copy details'}
      </button>
    </details>
  )
}

/* -------------------------------------------------------------- Focus utils */

const MenuCloseContext = createContext<() => void>(() => {})
export const useMenuClose = (): (() => void) => useContext(MenuCloseContext)
export const MenuCloseProvider = MenuCloseContext.Provider

/** Small helper for controlled disclosure state on a trigger element. */
export function useDisclosure(): {
  open: boolean
  setOpen: (value: boolean) => void
  toggle: () => void
  close: () => void
} {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  const toggle = useCallback(() => setOpen((v) => !v), [])
  return { open, setOpen, toggle, close }
}
