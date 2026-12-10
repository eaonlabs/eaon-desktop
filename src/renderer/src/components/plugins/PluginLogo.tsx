import type { CSSProperties, ReactNode } from 'react'
import './plugins.css'

// Bundled at build time and looked up by the catalog's `logoAssetName`, so the
// data stays a plain list of strings rather than dozens of import statements.
const LOGOS = import.meta.glob('../../assets/plugins/*', {
  eager: true,
  query: '?url',
  import: 'default'
}) as Record<string, string>

export function logoFor(name: string | undefined): string | undefined {
  if (!name) return undefined
  const path = Object.keys(LOGOS).find((key) => key.endsWith(`/${name}`))
  return path ? LOGOS[path] : undefined
}

// The apps workers use (DoorDash, Uber…) carry their real icons, in colour.
const APP_LOGOS = import.meta.glob('../../assets/app-logos/*', {
  eager: true,
  query: '?url',
  import: 'default'
}) as Record<string, string>

// The brand's own version for a dark page (white where the light one is black), for the few that have one.
const DARK_LOGOS = import.meta.glob('../../assets/app-logos/dark/*.svg', {
  eager: true,
  query: '?url',
  import: 'default'
}) as Record<string, string>

/**
 * Colour marks drawn mostly in black or a deep shade, on a clear ground, with
 * no version for a dark page: bare on one they would all but vanish, so there
 * they keep a white tile. Measured from the files (average luminance of the
 * drawn pixels under 0.36, little colour, no background of their own);
 * re-measure when a logo changes.
 */
const DARK_MARKS: ReadonlySet<string> = new Set([
  'launchdarkly.svg',
  'intercom.svg',
  'mercury.svg',
  'datadog.svg',
  'honeycomb.svg'
])

const find = (files: Record<string, string>, name: string): string | undefined => {
  const path = Object.keys(files).find((key) => key.endsWith(`/${name}`))
  return path ? files[path] : undefined
}

/** An app's own icon (WorkerApp.logo), drawn as it is rather than as a mask. */
export function appLogoFor(name: string | undefined): string | undefined {
  return name ? find(APP_LOGOS, name) : undefined
}

/** An app's icon for a dark page, when its brand draws one. */
export const darkLogoFor = (name: string | undefined): string | undefined => (name ? find(DARK_LOGOS, name) : undefined)

/**
 * A plugin's mark on a neutral tile. The assets are single-colour marks
 * (Simple Icons and vendor press kits), drawn through a CSS mask so they take
 * the theme's text colour — a white file shown as an <img> vanished on the
 * light theme's white tiles. Vendors without an official mark get a monogram
 * rather than an approximation of their logo. An app's own icon (appLogoFor)
 * fills the tile in its real colours instead.
 */
export function PluginLogo({
  logo,
  name,
  size = 34,
  icon,
  look = 'tile'
}: {
  logo?: string
  name: string
  size?: number
  /** Drawn when there is no mark, instead of the monogram (a bank's building). */
  icon?: ReactNode
  /**
   * tile: a vendor's colour mark on a white tile in both themes. bare: the mark
   * on its own, as an app icon reads (Connect apps): on a dark page the brand's
   * own dark version where it has one, and a white tile behind the few too dark
   * to read bare that have none.
   */
  look?: 'tile' | 'bare'
}): JSX.Element {
  const art = appLogoFor(logo)
  if (art && logo?.endsWith('.svg') && look === 'bare') {
    const dark = darkLogoFor(logo)
    return (
      // The white tile's inset in px (a percentage would be of the row's width, not the tile's).
      <span
        className="plugin-logo plugin-logo--bare"
        data-dark={DARK_MARKS.has(logo) || undefined}
        style={{ width: size, height: size, '--inset': `${Math.round(size * 0.17)}px` } as CSSProperties}
        aria-hidden="true"
      >
        <img src={art} alt="" draggable={false} data-for={dark ? 'light' : undefined} />
        {dark && <img src={dark} alt="" draggable={false} data-for="dark" />}
      </span>
    )
  }
  // A vendor's colour mark (an SVG with no background of its own) sits on a white tile, padded, in both themes:
  // black marks (GitHub, Notion) would vanish on the dark one.
  if (art && logo?.endsWith('.svg')) {
    return (
      // Padding in px: a percentage would be of the row's width, not the tile's.
      <span className="plugin-logo plugin-logo--color" style={{ width: size, height: size, padding: Math.round(size * 0.17) }} aria-hidden="true">
        <img src={art} alt="" draggable={false} />
      </span>
    )
  }
  if (art) {
    return (
      <span className="plugin-logo plugin-logo--art" style={{ width: size, height: size }} aria-hidden="true">
        <img src={art} alt="" draggable={false} />
      </span>
    )
  }
  const url = logoFor(logo)
  const style = {
    width: size,
    height: size,
    borderRadius: Math.max(4, Math.round(size * 0.26)),
    // Proportional at list size, but never so small a tray monogram is a speck.
    fontSize: Math.max(10, Math.round(size * 0.44)),
    ...(url ? { '--logo': `url("${url}")` } : {})
  } as CSSProperties
  return (
    <span className="plugin-logo" style={style} aria-hidden="true">
      {url ? <span className="plugin-logo__mark" /> : icon ?? <span className="plugin-logo__letter">{name.charAt(0).toUpperCase()}</span>}
    </span>
  )
}
