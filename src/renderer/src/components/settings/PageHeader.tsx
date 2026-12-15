import { cloneElement, isValidElement, type JSX, type ReactElement, type ReactNode } from 'react'

/**
 * A Settings page's header: its name, a line on what it's for, a state
 * beside the name when it has one, and the page's own buttons on the right.
 */
export function PageHeader({ title, lede, actions, status }: { title: ReactNode; lede?: ReactNode; actions?: ReactNode; status?: ReactNode }): JSX.Element {
  return (
    <header className="page-head">
      <div className="page-head__text">
        <div className="page-head__title-row">
          <h1 className="settings__h1">{title}</h1>
          {status}
        </div>
        {lede && <p className="settings__lede">{lede}</p>}
      </div>
      {actions && <div className="page-head__actions">{actions}</div>}
    </header>
  )
}

/** A quiet square behind an icon, at the start of a row or an empty state. */
export function IconTile({ icon, size = 'md' }: { icon: ReactNode; size?: 'sm' | 'md' }): JSX.Element {
  const px = size === 'md' ? 16 : 14
  const glyph = isValidElement(icon) ? cloneElement(icon as ReactElement<{ size?: number; strokeWidth?: number }>, { size: px, strokeWidth: 1.8 }) : icon
  return (
    <span className={`icon-tile-quiet icon-tile-quiet--${size}`} aria-hidden="true">
      {glyph}
    </span>
  )
}

/** A state beside a title: a dot and a word ("On", "Running", "Off"). */
export function StatusPill({ tone, children }: { tone: 'on' | 'off' | 'warn' | 'error' | 'info'; children: ReactNode }): JSX.Element {
  return (
    <span className="status-pill" data-tone={tone}>
      <span className="status-pill__dot" aria-hidden="true" />
      {children}
    </span>
  )
}
