import { PageHeader } from '../PageHeader'
import { useEffect, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useApp } from '../../../state/store'
import { Card, Popover, Row, Section, Segmented, Select, Slider, Switch, useDisclosure } from '../../ui'
import { Check, ChevronDown, Folder, Search } from '../../icons'
import { isVideoWallpaper, type AppIcon, type EffortStyle, type Glass, type LiquidLook, type Settings, type ThemeMode } from '@shared/types'
import { GLASS_CLEAR_BLUR, GLASS_DEFAULT } from '@shared/glass'
import { THEMES, releaseAde, themePatch, type Palette, type Theme } from '../../../lib/themes'
import { isMac } from '../../../lib/platform'
import { desktopKnown as knowsDesktop, liveWallpaperOf, wallpaperOf, wallpaperSource, wallpaperVideoUrl } from '@shared/wallpaper'
import { styleInfo } from '../../seeThrough/styles'
import { EaonWallpapers, WallpaperStyles } from './WallpaperStyles'
import defaultIcon from '../../../assets/app-icons/default.png'
import agentIcon from '../../../assets/app-icons/agent.png'
import lightIcon from '../../../assets/app-icons/light.png'
import oceanIcon from '../../../assets/app-icons/ocean.png'
import sunsetIcon from '../../../assets/app-icons/sunset.png'
import forestIcon from '../../../assets/app-icons/forest.png'
import grapeIcon from '../../../assets/app-icons/grape.png'
import auroraIcon from '../../../assets/app-icons/aurora.png'
import peaksIcon from '../../../assets/app-icons/peaks.png'

/** Built from resources/Eaon.icon and EaonAgent.icon by scripts/make-icon.py; the backgrounds are its VARIANTS. */
const APP_ICONS: { id: AppIcon; label: string; image: string }[] = [
  { id: 'default', label: 'Eaon', image: defaultIcon },
  { id: 'agent', label: 'Agent', image: agentIcon },
  { id: 'light', label: 'Light', image: lightIcon },
  { id: 'ocean', label: 'Ocean', image: oceanIcon },
  { id: 'sunset', label: 'Sunset', image: sunsetIcon },
  { id: 'forest', label: 'Forest', image: forestIcon },
  { id: 'grape', label: 'Grape', image: grapeIcon },
  { id: 'aurora', label: 'Aurora', image: auroraIcon },
  { id: 'peaks', label: 'Peaks', image: peaksIcon }
]

const GROUPS: { id: Theme['group']; label: string }[] = [
  { id: 'neutral', label: 'Neutral' },
  { id: 'coloured', label: 'Coloured' }
]

/**
 * Which appearance the theme previews should be painted in. `system` follows the
 * OS, so the previews show what picking a theme would actually look like right
 * now rather than an arbitrary half.
 */
export function useResolvedTone(mode: ThemeMode): 'light' | 'dark' {
  const [systemDark, setSystemDark] = useState(
    () => window.matchMedia('(prefers-color-scheme: dark)').matches
  )
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (): void => setSystemDark(media.matches)
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])
  return mode === 'system' ? (systemDark ? 'dark' : 'light') : mode
}

export function AppearancePage(): JSX.Element {
  const { settings, patchSettings } = useApp(useShallow((s) => ({ settings: s.settings, patchSettings: s.patchSettings })))
  const a = settings?.appearance
  const tone = useResolvedTone(a?.mode ?? 'dark')
  if (!settings || !a) return <></>

  return (
    <>
      <PageHeader title="Appearance" lede={<>Light or dark, the app’s colours, the window, and the text.</>} />

      <Section label="Theme">
        <Card>
          <Row title="Appearance" description="Light, dark, or whichever your system is using">
            <Segmented
              value={a.mode}
              options={[
                { value: 'system', label: 'System' },
                { value: 'light', label: 'Light' },
                { value: 'dark', label: 'Dark' }
              ]}
              onChange={(mode: ThemeMode) => void patchSettings({ appearance: { mode }, ...releaseAde(settings) })}
            />
          </Row>
          <Row title="Colour theme" description="The app’s colours, in light and dark alike">
            <ThemePicker current={a.light.preset} tone={tone} onPick={(theme) => void patchSettings(themePatch(theme, settings))} />
          </Row>
        </Card>
      </Section>

      <SeeThroughSection />

      <GlassSection />

      <AdeBackgroundSection />

      <Section label="Preferences">
        <Card>
          <Row
            title="App icon"
            description={
              isMac
                ? 'Shown in the Dock while Eaon is running'
                : "Shown on Eaon's windows and taskbar button"
            }
          />
          <div className="app-icon-picker" role="radiogroup" aria-label="App icon">
            {APP_ICONS.map((icon) => (
              <button
                key={icon.id}
                className="app-icon-choice"
                role="radio"
                aria-checked={a.appIcon === icon.id}
                data-active={a.appIcon === icon.id}
                onClick={() => void patchSettings({ appearance: { appIcon: icon.id } })}
              >
                <img className="app-icon-choice__image" src={icon.image} alt="" width={56} height={56} />
                <span className="app-icon-choice__label">{icon.label}</span>
              </button>
            ))}
          </div>
          <Row title="Use pointer cursors" description="Change the cursor to a pointer when hovering over interactive elements">
            <Switch
              label="Use pointer cursors"
              checked={a.pointerCursors}
              onChange={(on) => void patchSettings({ appearance: { pointerCursors: on } })}
            />
          </Row>
          <Row title="Reduce motion" description="Reduce animations or match your system">
            <Segmented
              value={a.reduceMotion}
              onChange={(reduceMotion) => void patchSettings({ appearance: { reduceMotion } })}
              options={[
                { value: 'system', label: 'System' },
                { value: 'on', label: 'On' },
                { value: 'off', label: 'Off' }
              ]}
            />
          </Row>
          <Row title="UI font size" description="Adjust the base size used for the app UI">
            <span className="stepper">
              <FontSizeInput value={a.fontSize} onChange={(fontSize) => void patchSettings({ appearance: { fontSize } })} />
              px
            </span>
          </Row>
          {/* Weight only: the typeface is always the system's own, the way
              ChatGPT's is — a picker of novelty faces made the app look
              less like a tool and more like a theme demo. */}
          <Row title="Text weight" description="How heavy text looks across the app">
            <Select
              width={116}
              value={a[tone].fontWeight}
              onChange={(fontWeight) =>
                void patchSettings({ appearance: { light: { fontWeight }, dark: { fontWeight } } })
              }
              options={[
                { value: 'Light', label: 'Light' },
                { value: 'Regular', label: 'Regular' },
                { value: 'Medium', label: 'Medium' }
              ]}
            />
          </Row>
          <Row title="Reasoning slider" description="How the model menu’s reasoning track looks">
            <Select
              width={130}
              value={a.effortStyle ?? 'stepped'}
              onChange={(effortStyle) => void patchSettings({ appearance: { effortStyle } })}
              options={EFFORT_STYLES}
            />
          </Row>
          {/* macOS-only: font smoothing is a WebKit switch only macOS
              honours. Elsewhere the switch would do nothing. */}
          {isMac && (
            <Row title="Font smoothing" description="Use native macOS font anti-aliasing">
              <Switch
                label="Font smoothing"
                checked={a.fontSmoothing}
                onChange={(on) => void patchSettings({ appearance: { fontSmoothing: on } })}
              />
            </Row>
          )}
        </Card>
      </Section>
    </>
  )
}

const FONT_MIN = 11
const FONT_MAX = 20

/**
 * Clamping on every keystroke made most sizes impossible to type: "1" became
 * 11 and the "6" after it made 116, so 20. What is typed stays as typed; an
 * in-range value applies at once and anything else is clamped on blur or Enter.
 */
function FontSizeInput({ value, onChange }: { value: number; onChange: (size: number) => void }): JSX.Element {
  const [draft, setDraft] = useState(String(value))
  useEffect(() => setDraft(String(value)), [value])
  const commit = (): void => {
    const size = Math.min(FONT_MAX, Math.max(FONT_MIN, Math.round(Number(draft)) || value))
    setDraft(String(size))
    if (size !== value) onChange(size)
  }
  return (
    <input
      type="number"
      aria-label="UI font size"
      min={FONT_MIN}
      max={FONT_MAX}
      value={draft}
      onChange={(e) => {
        setDraft(e.target.value)
        const size = Number(e.target.value)
        if (Number.isInteger(size) && size >= FONT_MIN && size <= FONT_MAX && size !== value) onChange(size)
      }}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit()
      }}
    />
  )
}

/**
 * The colour theme as a dropdown: the one in use, by name with its miniature,
 * and on a click every theme in a list, neutral ones first, each painted in
 * the light or dark it would show now.
 */
function ThemePicker({ current, tone, onPick }: { current: string | undefined; tone: 'light' | 'dark'; onPick: (theme: Theme) => void }): JSX.Element {
  const anchor = useRef<HTMLButtonElement>(null)
  const menu = useDisclosure()
  const active = THEMES.find((theme) => theme.name === current) ?? THEMES[0]
  return (
    <>
      <button ref={anchor} type="button" className="theme-pick" data-open={menu.open || undefined} onClick={menu.toggle} aria-haspopup="listbox">
        <ThemeSwatch palette={active[tone]} tone={tone} />
        <span className="theme-pick__name">{active.name}</span>
        <ChevronDown size={14} strokeWidth={2} />
      </button>
      <Popover anchor={anchor} open={menu.open} onClose={menu.close} placement="bottom-end" width={320} className="theme-pick__menu">
        <div role="listbox" aria-label="Colour theme">
          {GROUPS.map((group) => (
            <div key={group.id} className="theme-pick__group">
              <div className="theme-pick__label">{group.label}</div>
              {THEMES.filter((theme) => theme.group === group.id).map((theme) => (
                <button
                  key={theme.name}
                  type="button"
                  role="option"
                  aria-selected={theme.name === active.name}
                  className="theme-pick__option"
                  onClick={() => {
                    onPick(theme)
                    menu.close()
                  }}
                >
                  <ThemeSwatch palette={theme[tone]} tone={tone} />
                  <span className="theme-pick__name">{theme.name}</span>
                  {theme.name === active.name && <Check size={14} strokeWidth={2.2} />}
                </button>
              ))}
            </div>
          ))}
        </div>
      </Popover>
    </>
  )
}

/**
 * Miniature of the app painted in a theme's own colours, mixed the way
 * tokens.css mixes the real thing: the page is `--canvas` (22% under the
 * background by night, the background itself by day) and the sidebar panel is
 * `--surface-1`, lifted toward the ink by the theme's own contrast.
 */
export function ThemeSwatch({ palette, tone }: { palette: Palette; tone: 'light' | 'dark' }): JSX.Element {
  const tint = (amount: number): string =>
    `color-mix(in srgb, ${palette.background}, ${palette.foreground} ${amount}%)`
  const page = tone === 'dark' ? `color-mix(in srgb, ${palette.background}, #000 22%)` : palette.background
  const side = tint((tone === 'dark' ? 1.6 : 1.5) * 0.055 * palette.contrast)

  return (
    <span className="theme-swatch__preview" style={{ background: page }}>
      <span className="theme-swatch__side" style={{ background: side }}>
        <span className="theme-swatch__dot" style={{ background: palette.accent }} />
        <span className="theme-swatch__bar" style={{ background: tint(34), width: '68%' }} />
        <span className="theme-swatch__bar" style={{ background: tint(22), width: '48%' }} />
      </span>
      <span className="theme-swatch__body">
        <span className="theme-swatch__bar" style={{ background: palette.foreground, width: '76%', opacity: 0.8 }} />
        <span className="theme-swatch__bar" style={{ background: tint(30), width: '92%' }} />
        <span className="theme-swatch__bar" style={{ background: tint(30), width: '60%' }} />
        <span className="theme-swatch__pill" style={{ background: palette.accent }} />
      </span>
    </span>
  )
}

/**
 * See-through: a picture behind the app (components/SeeThrough) — the
 * desktop's own wallpaper, one of Eaon's, or a picture or video the user
 * picks. The OS only says which picture the desktop shows on macOS and
 * Windows; anywhere, Eaon's and a chosen one work.
 */
/** The reasoning slider's looks. */
const EFFORT_STYLES: { value: EffortStyle; label: string }[] = [
  { value: 'stepped', label: 'Stepped' },
  { value: 'characters', label: 'Characters' },
  { value: 'dither', label: 'Dither' },
  { value: 'braille', label: 'Braille' },
  { value: 'blocks', label: 'Blocks' },
  { value: 'dots', label: 'Dots' }
]

function SeeThroughSection(): JSX.Element | null {
  const { settings, patchSettings } = useApp(useShallow((s) => ({ settings: s.settings, patchSettings: s.patchSettings })))
  const see = settings?.appearance.seeThrough
  const [preview, setPreview] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [choosing, setChoosing] = useState(false)
  const hasCustom = see?.source === 'custom' && Boolean(see.custom)
  const video = hasCustom && isVideoWallpaper(see?.custom) ? (see?.custom ?? null) : null
  const onDesktop = Boolean(see?.enabled) && see !== undefined && wallpaperSource(see, window.api.platform) === 'desktop'
  // Whether the desktop's picture can be read: again on coming back to the app, in case it was changed meanwhile.
  const [desktop, setDesktop] = useState<{ name: string | null; readable: boolean } | null>(null)
  useEffect(() => {
    if (!onDesktop) return
    let live = true
    const check = (): void => void window.api.wallpaper.desktop().then((d) => live && setDesktop(d))
    check()
    window.addEventListener('focus', check)
    return () => {
      live = false
      window.removeEventListener('focus', check)
    }
  }, [onDesktop])

  // The chosen picture's thumbnail, once, when the page opens on it. A video plays instead.
  useEffect(() => {
    if (!hasCustom || video) return
    let live = true
    void window.api.wallpaper.preview().then((url) => live && setPreview(url))
    return () => {
      live = false
    }
  }, [hasCustom, video])

  if (!see) return null
  const style = see.style ?? (see.texture ? 'halftone' : 'photo')
  const desktopKnown = knowsDesktop(window.api.platform)
  const from = wallpaperSource(see, window.api.platform)
  /** One of Eaon's live wallpapers: it plays, and it is characters already, so it has no style. */
  const live = from === 'eaon' && liveWallpaperOf(see.wallpaper) !== null
  const set = (patch: Partial<typeof see>): void => void patchSettings({ appearance: { seeThrough: { ...see, ...patch } } })

  const choose = async (): Promise<void> => {
    setError(null)
    setChoosing(true)
    try {
      const picked = await window.api.wallpaper.choose()
      if (picked) {
        setPreview(picked.preview)
        set({ source: 'custom', custom: picked.path })
      }
    } catch (e) {
      setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e))
    } finally {
      setChoosing(false)
    }
  }

  return (
    <Section label="Window">
      <Card>
        <Row title="See-through" description="Show a wallpaper through the window, with the panels as frosted glass over it">
          <Switch label="See-through" checked={see.enabled} onChange={(enabled) => set({ enabled })} />
        </Row>
        {see.enabled && (
          <Row
            title="Wallpaper"
            description={
              from === 'custom'
                ? video
                  ? 'A video of your own, filling the screen'
                  : 'A picture of your own, filling the screen'
                : from === 'eaon'
                  ? live
                    ? 'One of Eaon’s, drawn live: creatures made of characters swim across it. Light or dark to go with the theme'
                    : 'One of Eaon’s, in its light or dark version to go with the theme'
                  : desktop && !desktop.readable
                    ? `Your desktop’s picture${desktop.name ? ` (${desktop.name})` : ''} can’t be found or read, so Eaon’s ${wallpaperOf(undefined).name} stands in. If an app draws your desktop, like a live wallpaper, choose Custom and pick its picture or video`
                    : 'Your desktop’s wallpaper, lined up with the screen'
            }
          >
            <Segmented
              value={from}
              onChange={(source) => {
                // Custom with nothing chosen yet goes straight to choosing one.
                if (source === 'custom' && !see.custom) void choose()
                else set({ source })
              }}
              options={[
                ...(desktopKnown ? [{ value: 'desktop' as const, label: 'Desktop' }] : []),
                { value: 'eaon' as const, label: 'Eaon' },
                { value: 'custom' as const, label: 'Custom' }
              ]}
            />
          </Row>
        )}
        {see.enabled && from === 'eaon' && <EaonWallpapers value={wallpaperOf(see.wallpaper).id} onChange={(wallpaper) => set({ source: 'eaon', wallpaper })} />}
        {see.enabled && see.source === 'custom' && (
          <Row title={video ? 'Video' : 'Picture'} description={error ?? 'A picture (JPEG, PNG, HEIC, WebP…) or a video (MP4, MOV, WebM). Eaon keeps its own copy'}>
            <div className="wallpaper-pick">
              {video ? (
                <video className="wallpaper-pick__thumb" src={wallpaperVideoUrl(video)} muted loop autoPlay playsInline aria-label="Chosen wallpaper video" />
              ) : (
                preview && <img className="wallpaper-pick__thumb" src={preview} alt="Chosen wallpaper" />
              )}
              <button className="btn btn--ghost" disabled={choosing} onClick={() => void choose()}>
                {see.custom ? 'Change…' : 'Choose…'}
              </button>
            </div>
          </Row>
        )}
        {video && see.enabled && (
          <Row title="Play the video" description="Muted, on a loop. It holds still while Eaon is hidden, and with Reduce motion on">
            <Switch label="Play the video" checked={see.videoPlays !== false} onChange={(videoPlays) => set({ videoPlays })} />
          </Row>
        )}
        {live && see.enabled && (
          <Row title="Play the animation" description="The creatures swim while Eaon is on screen. They hold still while Eaon is hidden, and with Reduce motion on">
            <Switch label="Play the animation" checked={see.videoPlays !== false} onChange={(videoPlays) => set({ videoPlays })} />
          </Row>
        )}
        {see.enabled && (
          <>
            <Row title="Keep text readable" description="Softens a busy wallpaper behind the text and tones down its brightest (or darkest) parts, only as much as it needs, so the text is always easy to read">
              <Switch label="Keep text readable" checked={see.readable !== false} onChange={(readable) => set({ readable })} />
            </Row>
            <Row title="Tint" description="How much of the theme’s colour lies over the wallpaper. Higher is easier to read. A bright wallpaper gets more on its own, so the text stays readable">
              <Slider label="Tint" value={see.tint} min={0} max={100} onChange={(tint) => set({ tint })} />
            </Row>
            <Row title="Wallpaper blur" description="How soft the wallpaper is behind the window, like frosted glass. At 0 it shows sharp">
              <Slider label="Wallpaper blur" value={see.blur ?? 0} min={0} max={100} onChange={(blur) => set({ blur })} />
            </Row>
            <Row title="Fade out" description="Keep the wallpaper sharp at the top of the window and blur it, a little darker, toward the bottom, where you read and type">
              <Switch label="Fade out" checked={see.fade === true} onChange={(fade) => set({ fade })} />
            </Row>
            {!live && (
              <>
                <Row title="Style" description={styleInfo(style).hint} />
                <WallpaperStyles
                  value={style}
                  tint={see.tint}
                  video={video}
                  source={from === 'custom' ? (see.custom ?? 'custom') : from === 'eaon' ? `eaon:${wallpaperOf(see.wallpaper).id}` : 'desktop'}
                  // `texture` follows along for builds from before `style`.
                  onChange={(next) => set({ style: next, texture: next === 'halftone' })}
                />
              </>
            )}
          </>
        )}
      </Card>
    </Section>
  )
}

/** Whether the system asks for less transparency (macOS: Accessibility → Display → Reduce transparency). */
function useReducedTransparency(): boolean {
  const [reduced, setReduced] = useState(() => window.matchMedia('(prefers-reduced-transparency: reduce)').matches)
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-transparency: reduce)')
    const onChange = (): void => setReduced(media.matches)
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])
  return reduced
}

/**
 * Frosted glass: how soft the page gets behind what floats over it (menus,
 * popovers, toasts, the see-through panels) and how much of it shows
 * through. The preview is drawn with the same tokens, so it moves with the
 * sliders.
 */
function GlassSection(): JSX.Element | null {
  const { settings, patchSettings } = useApp(useShallow((s) => ({ settings: s.settings, patchSettings: s.patchSettings })))
  const reduced = useReducedTransparency()
  const tone = useResolvedTone(settings?.appearance.mode ?? 'dark')
  const a = settings?.appearance
  if (!a) return null
  const glass = a.glass ?? GLASS_DEFAULT
  const set = (patch: Partial<Glass>): void => void patchSettings({ appearance: { glass: { ...glass, ...patch } } })
  const liquid = glass.liquid ?? GLASS_DEFAULT.liquid ?? 50
  const look = glass.liquidLook ?? GLASS_DEFAULT.liquidLook ?? 'frosted'
  const changed =
    glass.blur !== GLASS_DEFAULT.blur || glass.transparency !== GLASS_DEFAULT.transparency || liquid !== GLASS_DEFAULT.liquid || look !== GLASS_DEFAULT.liquidLook
  return (
    <Section label="Glass">
      <Card>
        <GlassPreview />
        <Row title="Blur" description="How soft the page gets behind menus, popovers and frosted panels">
          <Slider label="Blur" value={glass.blur} onChange={(blur) => set({ blur })} />
        </Row>
        <Row
          title="Transparency"
          description={
            reduced
              ? 'Solid while your system’s Reduce transparency is on'
              : glass.blur < GLASS_CLEAR_BLUR
                ? 'With little blur, glass stays nearly solid so the page’s text never shows through sharp'
                : 'How much of the page shows through them. Lower is easier to read'
          }
        >
          <Slider label="Transparency" value={glass.transparency} onChange={(transparency) => set({ transparency })} />
        </Row>
        {/* macOS-only: the window's vibrancy material. Elsewhere the switch would do nothing. */}
        {isMac && (
          <Row title="Translucent sidebar" description="Blur the desktop through the sidebar">
            <Switch
              label="Translucent sidebar"
              checked={a[tone].translucentSidebar}
              onChange={(on) => void patchSettings({ appearance: { light: { translucentSidebar: on }, dark: { translucentSidebar: on } } })}
            />
          </Row>
        )}
        <Row
          title="Liquid glass"
          description={
            liquid === 0
              ? 'Off: with See-through, cards, panels and controls are plain frosted glass'
              : 'With See-through on, how strongly the edges of cards, panels and controls curve the picture behind them, like thick glass, and how bright the light on them is. 0 turns it off'
          }
        >
          <Slider label="Liquid glass" value={liquid} onChange={(value) => set({ liquid: value })} />
        </Row>
        {liquid > 0 && (
          <Row title="Liquid look" description={LIQUID_LOOK_TEXT[look]}>
            <Segmented
              value={look}
              onChange={(liquidLook) => set({ liquidLook })}
              options={[
                { value: 'frosted' as const, label: 'Frosted' },
                { value: 'clear' as const, label: 'Clear' },
                { value: 'crystal' as const, label: 'Crystal' }
              ]}
            />
          </Row>
        )}
        {changed && (
          <Row title="Default glass" description="Blur, transparency and liquid glass as Eaon comes">
            <button className="btn btn--ghost" onClick={() => set(GLASS_DEFAULT)}>
              Reset
            </button>
          </Row>
        )}
      </Card>
    </Section>
  )
}

/** What each liquid glass look is, under the switch that picks it. */
const LIQUID_LOOK_TEXT: Record<LiquidLook, string> = {
  frosted: 'Frosted in the middle, so text on it always reads, with a lens at the edge',
  clear: 'Lets more of the picture through, lightly frosted, like clear glass',
  crystal: 'A thicker lens at the edge and brighter light on it'
}

/** A corner of a page with a project menu open over it, frosted the way the app frosts one. */
function GlassPreview(): JSX.Element {
  return (
    <div className="glass-preview" aria-hidden="true">
      <div className="glass-preview__page">
        <span className="glass-preview__glow" />
        <span className="glass-preview__title">What should we work on?</span>
      </div>
      <div className="glass-preview__menu">
        <span className="glass-preview__search">
          <Search size={12} strokeWidth={2} />
          Search projects
        </span>
        {['Desktop', 'Documents', 'Downloads'].map((name) => (
          <span key={name} className="glass-preview__row">
            <Folder size={13} strokeWidth={1.8} />
            {name}
          </span>
        ))}
      </div>
    </div>
  )
}

/** The ADE's terminal backgrounds: each theme's scene, and how soft it is. */
function AdeBackgroundSection(): JSX.Element | null {
  const { settings, patchSettings } = useApp(useShallow((s) => ({ settings: s.settings, patchSettings: s.patchSettings })))
  const ade = settings?.ade
  if (!ade) return null
  const set = (patch: Partial<typeof ade>): void => void patchSettings({ ade: { ...ade, ...patch } })
  return (
    <Section label="ADE background">
      <Card>
        <Row title="Scenes" description="Draw each terminal theme’s scene behind the text. Pick a theme from the ADE’s theme button">
          <Switch label="Scenes" checked={ade.scenes} onChange={(scenes) => set({ scenes })} />
        </Row>
        {ade.scenes && (
          <Row title="Blur" description="Soften the scene so it reads as a backdrop and the text stands out">
            <Switch label="Blur" checked={ade.blur} onChange={(blur) => set({ blur })} />
          </Row>
        )}
        {ade.scenes && ade.blur && (
          <Row title="Blur strength" description="How soft the scene gets">
            <Slider label="Blur strength" value={ade.blurAmount} min={2} max={30} onChange={(blurAmount) => set({ blurAmount })} />
          </Row>
        )}
      </Card>
    </Section>
  )
}
