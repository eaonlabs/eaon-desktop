import type { JSX } from 'react'
import { formatBinding } from '@shared/keybindings'
import { formatShortcut, isMacPlatform, type Shortcut } from '../../lib/keys'

/**
 * A key, or a whole combo, as one chip: ⇧⌘K on a Mac, Ctrl+Shift+K elsewhere.
 * Give it a saved binding (`binding`, as Settings → Keyboard shortcuts stores
 * it), a shortcut from lib/keys (`shortcut`), or the text itself (`keys`).
 * The chip takes its colours from what's around it, so it reads on a menu, a
 * tooltip or a filled button alike.
 */
export function Kbd({
  binding,
  shortcut,
  keys,
  size = 'md',
  className
}: {
  binding?: string | null
  shortcut?: Pick<Shortcut, 'modifiers' | 'key' | 'otherModifiers'>
  keys?: string
  size?: 'sm' | 'md'
  className?: string
}): JSX.Element | null {
  const mac = isMacPlatform()
  const text = keys ?? (shortcut ? formatShortcut(shortcut, mac) : binding ? formatBinding(binding, mac) : '')
  if (!text) return null
  return (
    <kbd className={`kbd${className ? ` ${className}` : ''}`} data-size={size}>
      {text}
    </kbd>
  )
}
