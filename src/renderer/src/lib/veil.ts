/** A veil's strength eases to a new value over this long (chat.css: `.scroll-veil`'s transition on `--veil`), and a little more. */
const EASED_MS = 360

const resting = new WeakMap<HTMLElement, number>()

/**
 * Sets a scroll veil's strength, 0 to 1 (chat.css `.scroll-veil`). Once it
 * has eased out to 0 its blur layers come off the page (`data-resting`):
 * blurring nothing, each still held a copy of what lay behind it on the GPU,
 * six full-width layers a veil, and the foot's sits at 0 whenever a chat is
 * read at its end. Any strength above 0 puts them back at once.
 */
export function setVeil(el: HTMLElement | null, value: string): void {
  if (!el) return
  el.style.setProperty('--veil', value)
  const timer = resting.get(el)
  if (timer !== undefined) {
    window.clearTimeout(timer)
    resting.delete(el)
  }
  if (Number(value) > 0) {
    el.removeAttribute('data-resting')
    return
  }
  if (el.hasAttribute('data-resting')) return
  resting.set(
    el,
    window.setTimeout(() => {
      resting.delete(el)
      el.setAttribute('data-resting', '')
    }, EASED_MS)
  )
}
