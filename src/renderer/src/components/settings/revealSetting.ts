/**
 * Brings one setting into view on the Settings page just opened, for a search
 * result: its row scrolled to the middle and lit up for a moment. A page draws
 * some rows once its data comes in, so this looks again on each frame for a
 * while; a row in a folded section (General's Advanced agent controls) is
 * found by opening the folds still closed. A row that isn't drawn at all (a
 * state not shown now, like "Update ready") brings its heading into view
 * instead. Returns a function that stops looking.
 */

/** How long a page gets to draw the row. */
const WAIT_MS = 2500
/** When the closed folds are opened, if the row hasn't turned up yet. */
const FOLDS_AFTER_MS = 250
/** How long the row stays lit (the fade is in settings.css, .row[data-found]). */
const LIT_MS = 2400

const text = (el: Element | null | undefined): string => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()

/** The heading a row sits under, as the index records it (SETTINGS_ROWS' section). */
const headingOf = (row: Element): string => text(row.closest('.settings__section')?.querySelector(':scope > .settings__section-label, :scope > .settings__fold-head .settings__section-label'))

function findRow(root: HTMLElement, title: string, section: string): HTMLElement | null {
  const rows = [...root.querySelectorAll<HTMLElement>('.row')].filter((row) => {
    const name = text(row.querySelector(':scope > .row__body > .row__title'))
    // A badge after the name ("Beta") is part of the title's text on screen.
    return name === title || name.startsWith(`${title} `)
  })
  return rows.find((row) => headingOf(row) === section) ?? rows[0] ?? null
}

function findHeading(root: HTMLElement, section: string): HTMLElement | null {
  if (!section) return null
  const label = [...root.querySelectorAll('.settings__section-label')].find((el) => text(el) === section)
  return label?.closest<HTMLElement>('.settings__section') ?? null
}

function bringIntoView(el: HTMLElement): void {
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  el.scrollIntoView({ block: 'center', behavior: still ? 'auto' : 'smooth' })
  // What loads in above it after the scroll (a section waiting on its data) can push it back out of view.
  for (const after of [600, 1400]) {
    window.setTimeout(() => {
      const view = el.closest('.scroll, .settings__scroll')?.getBoundingClientRect()
      const box = el.getBoundingClientRect()
      if (el.isConnected && view && (box.top < view.top || box.bottom > view.bottom)) el.scrollIntoView({ block: 'center', behavior: 'auto' })
    }, after)
  }
}

export function revealSetting(root: HTMLElement, target: { title: string; section: string }): () => void {
  const started = performance.now()
  let foldsOpened = false
  let frame = 0
  const look = (): void => {
    const row = findRow(root, target.title, target.section)
    if (row) {
      bringIntoView(row)
      // Lit again from the start when the same setting is picked twice.
      delete row.dataset.found
      void row.offsetWidth
      row.dataset.found = 'true'
      // Not stopped with the looking: a row left lit would stay lit.
      window.setTimeout(() => delete row.dataset.found, LIT_MS)
      return
    }
    const waited = performance.now() - started
    if (!foldsOpened && waited > FOLDS_AFTER_MS) {
      foldsOpened = true
      for (const head of root.querySelectorAll<HTMLButtonElement>('.settings__fold:not([data-open]) > .settings__fold-head')) head.click()
    }
    if (waited > WAIT_MS) {
      const heading = findHeading(root, target.section)
      if (heading) bringIntoView(heading)
      return
    }
    frame = requestAnimationFrame(look)
  }
  frame = requestAnimationFrame(look)
  return () => cancelAnimationFrame(frame)
}
