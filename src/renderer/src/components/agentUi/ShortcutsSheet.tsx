import { useEffect, useMemo, useState, type JSX } from 'react'
import { create } from 'zustand'
import { BINDABLE, effectiveBinding } from '@shared/keybindings'
import { ADE_SHORTCUTS, COMPOSER_SHORTCUTS, isMacPlatform, type Shortcut } from '../../lib/keys'
import { useApp } from '../../state/store'
import { Modal, SearchField } from '../ui'
import { matchesSearch } from '@shared/searchWords'
import { Kbd } from './Kbd'

/**
 * Every keyboard shortcut on one sheet, with the keys as they are now (a key
 * changed in Settings → Keyboard shortcuts shows changed here too). `?` opens
 * it from anywhere a text field doesn't have the keyboard; so does the
 * palette's "Keyboard shortcuts".
 */
export const useShortcutsSheet = create<{ open: boolean; setOpen: (open: boolean) => void }>((set) => ({
  open: false,
  setOpen: (open) => set({ open })
}))

interface Row {
  id: string
  label: string
  binding?: string | null
  shortcut?: Shortcut
}

/** `?` with nothing typed into: not in a field, the terminal, or an open menu or dialog. */
function wantsSheet(event: KeyboardEvent): boolean {
  if (event.key !== '?' || event.metaKey || event.ctrlKey || event.altKey || event.repeat) return false
  const at = document.activeElement
  if (!(at instanceof HTMLElement)) return true
  if (at.isContentEditable || at.closest('input, textarea, select, .xterm, .term-wrapper, .cm-editor, [role="dialog"], [role="menu"], [role="listbox"]')) return false
  return true
}

export function ShortcutsSheet(): JSX.Element | null {
  const { open, setOpen } = useShortcutsSheet()
  const saved = useApp((s) => s.settings?.shortcuts)
  const [query, setQuery] = useState('')
  const mac = isMacPlatform()

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (!wantsSheet(event)) return
      event.preventDefault()
      useShortcutsSheet.getState().setOpen(!useShortcutsSheet.getState().open)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    if (!open) setQuery('')
  }, [open])

  const sections = useMemo(() => {
    const bound = (section: 'app' | 'chat'): Row[] =>
      BINDABLE.filter((entry) => entry.section === section).map((entry) => ({ id: entry.id, label: entry.label, binding: effectiveBinding(entry.id, saved, mac) }))
    const fixed = (list: Shortcut[]): Row[] => list.map((shortcut) => ({ id: shortcut.id, label: shortcut.label, shortcut }))
    const all: { title: string; rows: Row[] }[] = [
      { title: 'Everywhere', rows: [...bound('app'), { id: 'sheet', label: 'Show this list', shortcut: { id: 'sheet', label: '', modifiers: [], key: '?' } }] },
      { title: 'In a chat', rows: bound('chat') },
      { title: 'The message box', rows: fixed(COMPOSER_SHORTCUTS) },
      { title: 'The ADE', rows: fixed(ADE_SHORTCUTS) }
    ]
    return all
      .map((section) => ({ ...section, rows: section.rows.filter((row) => matchesSearch(query, `${row.label} ${section.title}`)) }))
      .filter((section) => section.rows.length > 0)
  }, [saved, mac, query])

  return (
    <Modal open={open} onClose={() => setOpen(false)} title="Keyboard shortcuts" width={520}>
      <div className="shortcut-sheet">
        <SearchField value={query} onChange={setQuery} placeholder="Find a shortcut" variant="sm" autoFocus />
        <div className="shortcut-sheet__list scroll">
          {sections.map((section) => (
            <section key={section.title} className="shortcut-sheet__section" aria-label={section.title}>
              <h3 className="shortcut-sheet__title">{section.title}</h3>
              {section.rows.map((row) => (
                <div key={row.id} className="shortcut-sheet__row">
                  <span className="shortcut-sheet__label">{row.label}</span>
                  {row.shortcut ? <Kbd shortcut={row.shortcut} /> : row.binding ? <Kbd binding={row.binding} /> : <span className="shortcut-sheet__none">No key</span>}
                </div>
              ))}
            </section>
          ))}
          {sections.length === 0 && <p className="shortcut-sheet__empty">No shortcut matches “{query.trim()}”.</p>}
        </div>
        <p className="shortcut-sheet__foot">
          Press <Kbd keys="?" size="sm" /> anywhere to open this list. Change a key in{' '}
          <button
            type="button"
            className="link-btn"
            onClick={() => {
              setOpen(false)
              useApp.getState().setSettingsPage('shortcuts')
            }}
          >
            Settings → Keyboard shortcuts
          </button>
        </p>
      </div>
    </Modal>
  )
}
