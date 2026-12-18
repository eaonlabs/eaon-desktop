import { useEffect, useRef, useState, type CSSProperties, type JSX, type MutableRefObject } from 'react'
import { isVideoWallpaper, type SeeThroughStyle, type WallpaperFrame } from '@shared/types'
import { useApp } from '../state/store'
import { liveWallpaperOf, wallpaperSource, wallpaperVideoUrl } from '@shared/wallpaper'
import {
  filterOf,
  LEGIBLE_CONTRAST,
  legibleWash,
  luminanceAt,
  LIFT_CONTRAST,
  LIFT_TO,
  DIM_TO,
  MOST_DIM,
  MOST_LIFT,
  QUIET_CONTRAST,
  READABLE_WORST_SHARE,
  softening,
  statsOf,
  UNADJUSTED,
  type Adjustment,
  type Rgb
} from '@shared/seeThroughLegibility'
import { renderStyle, styleInfo, type Paint } from './seeThrough/styles'
import { startLiquidGlass } from './seeThrough/liquidGlass'
import { startLiveWallpaper, type LiveWallpaper } from './seeThrough/liveWallpaper'
import '../styles/seeThrough.css'

/**
 * See-through (Settings → Appearance): the desktop's picture drawn behind the
 * whole app, lined up with the screen as the window moves, so the window
 * reads as glass over the desktop. Over it lies the theme's own colour, as
 * strongly as the tint setting says. The picture can be drawn as it is or in
 * one of the styles (seeThrough/styles.ts): halftone, characters, dither,
 * mosaic and the rest. The app's panels frost over all of it (seeThrough.css).
 *
 * The picture can also be one of Eaon's own, in its dark or light version
 * with the theme. A wallpaper of the user's own can be a video. It plays muted and looping,
 * as it is or redrawn in the style a few times a second, and holds still
 * while the window is hidden, with Reduce motion on, or when its Play switch
 * is off. Some of Eaon's own are live (seeThrough/liveWallpaper.ts): scenes
 * of characters on tiles, drawn here as they move, which play and hold still
 * as a video does. They are characters already, so no style redraws them.
 *
 * The picture is drawn once, at the display's size, into a layer that only
 * ever slides: a move is one transform on the compositor, never a redraw and
 * never a React render. On macOS the window server drags a window without
 * telling the app until it is let go, so while see-through is on the title
 * bars drag through main instead (features/wallpaper.ts), which reports the
 * window's place every frame — the picture keeps up with the window.
 *
 * The picture comes from main, which only reads the wallpaper's file; nothing
 * here can see other windows.
 */

/** A video's styles are drawn at one device pixel a point: a frame is redrawn many times a second. */
const VIDEO_SCALE = 1

/** The picture is read at this many spots a side: enough to tell how bright it is behind the text. */
const SAMPLE = 32

/** A moving picture (a video, or a style redrawn as it plays) is read again this often. */
const RESAMPLE_MS = 2000

/** The picture is measured for its adjustment at this many spots across: a spot is a few points of the screen, about a letter. */
const MEASURE = 160

/** The Blur setting at 100, in points: the wallpaper as soft as frosted glass, little left of it but its colours. */
const MOST_BLUR = 48

/** The Blur setting (0–100) in points of blur, in half points. */
const blurOf = (setting: number | undefined): number => Math.round((Math.min(100, Math.max(0, setting ?? 0)) / 100) * MOST_BLUR * 2) / 2

/** A setting dragged along a slider redraws the picture once it comes to rest, not at every step. */
const SETTLE_MS = 160

/** No picture back from main: asked for again after this long, twice as long each time after, up to the most. */
const ASK_AGAIN_MS = 2000
const MOST_ASK_AGAIN_MS = 30_000

type Plate = HTMLCanvasElement | HTMLVideoElement

/**
 * A canvas drawn on the CPU. The picture is drawn into these once (its
 * style, its adjustment, Fade out's blurred steps), and a canvas on the GPU
 * kept its own copies there, and the blurs' scratch surfaces with them, for
 * as long as it lived: hundreds of megabytes in the GPU process for one
 * still picture. Drawn here, the compositor holds only what is on screen.
 */
function cpuCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D | null } {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  return { canvas, ctx: canvas.getContext('2d', { willReadFrequently: true }) }
}

const sizeOf = (plate: Plate): { width: number; height: number } =>
  plate instanceof HTMLVideoElement ? { width: plate.videoWidth, height: plate.videoHeight } : { width: plate.width, height: plate.height }

/**
 * Draws `plate` into `ctx` at w × h with an adjustment. A blur reaches past
 * the picture's edge into nothing, which would darken its border; drawn a
 * little larger than the canvas, the border is picture all the way out.
 */
function drawAdjusted(ctx: CanvasRenderingContext2D, plate: Plate, w: number, h: number, adjust: Adjustment, pxPerPoint: number): void {
  const pad = adjust.blur * pxPerPoint * 2
  ctx.filter = filterOf(adjust, pxPerPoint)
  ctx.drawImage(plate, -pad, -pad, w + pad * 2, h + pad * 2)
  ctx.filter = 'none'
}

/** The picture's pixels (RGBA) at w × h as adjusted, or null when there is nothing to read yet, or the browser won't read it back. */
function pixelsOf(plate: Plate, w: number, h: number, adjust: Adjustment, pxPerPoint: number): Uint8ClampedArray | null {
  if (plate instanceof HTMLVideoElement && plate.readyState < 2) return null
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  try {
    drawAdjusted(ctx, plate, w, h, adjust, pxPerPoint)
    return ctx.getImageData(0, 0, w, h).data
  } catch {
    // A picture from another origin can't be read back: the Tint setting stands.
    return null
  }
}

const spotsOf = (data: Uint8ClampedArray): Rgb[] => {
  const spots: Rgb[] = []
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 0) spots.push([data[i], data[i + 1], data[i + 2]])
  return spots
}

/** The picture's colours at SAMPLE × SAMPLE as shown (with `adjust` when it is applied as a filter rather than drawn in), or null. */
function sampleOf(plate: Plate, adjust: Adjustment = UNADJUSTED, displayWidth = SAMPLE): Rgb[] | null {
  const data = pixelsOf(plate, SAMPLE, SAMPLE, adjust, SAMPLE / displayWidth)
  const spots = data ? spotsOf(data) : []
  return spots.length > 0 ? spots : null
}

/**
 * How the picture should be drawn so text over it reads well
 * (seeThroughLegibility.ts): a photo softened as much as it is busy, its colour
 * calmed if it is loud, then dimmed under light text (or lifted under dark)
 * until its bright (or dark) end sits where only a little wash is left to
 * add. Measured on the picture as the screen shows it, a spot about a letter.
 */
function adjustmentFor(plate: Plate, light: boolean, displayWidth: number, soften: boolean, leastBlur: number): Adjustment {
  const { width, height } = sizeOf(plate)
  if (!width || !height) return UNADJUSTED
  const w = MEASURE
  const h = Math.max(1, Math.round((MEASURE * height) / width))
  const pxPerPoint = w / displayWidth
  const raw = pixelsOf(plate, w, h, UNADJUSTED, pxPerPoint)
  if (!raw) return UNADJUSTED
  // A drawn style (characters, halftone, mosaic) is texture on purpose: softened it would smear, so it is only toned.
  // The Blur setting is a floor either way: asked for, the picture is that soft at least.
  const auto = soften ? softening(statsOf(raw, w, h)) : { blur: 0, saturate: 1 }
  const soft = { ...auto, blur: Math.max(auto.blur, leastBlur) }
  const endOf = (contrast: number, brightness: number): number | null => {
    const data = pixelsOf(plate, w, h, { ...soft, contrast, brightness }, pxPerPoint)
    return data ? luminanceAt(spotsOf(data), light ? 0.03 : 0.97) : null
  }
  let brightness = 1
  let contrast = 1
  if (light) {
    // A picture too dark at its dark end for dark text: its contrast eased first, then lifted.
    if ((endOf(1, 1) ?? 1) < LIFT_TO) contrast = LIFT_CONTRAST
    while (brightness < MOST_LIFT && (endOf(contrast, brightness) ?? 1) < LIFT_TO) brightness = Math.round((brightness + 0.05) * 100) / 100
  } else {
    while (brightness > MOST_DIM && (endOf(1, brightness) ?? 0) > DIM_TO) brightness = Math.round((brightness - 0.05) * 100) / 100
  }
  return { ...soft, contrast, brightness }
}

/** A picture's plate with its adjustment drawn in, once; a softened one smaller (a quarter, very soft), which nobody can tell blurred. */
function bake(plate: HTMLCanvasElement, adjust: Adjustment, displayWidth: number): HTMLCanvasElement {
  const scale = adjust.blur >= 16 ? 0.25 : adjust.blur >= 4 ? 0.5 : 1
  const { canvas: out, ctx } = cpuCanvas(Math.max(1, Math.round(plate.width * scale)), Math.max(1, Math.round(plate.height * scale)))
  out.className = plate.className
  if (!ctx) return plate
  drawAdjusted(ctx, plate, out.width, out.height, adjust, out.width / displayWidth)
  return out
}

/**
 * One pixel to paint a colour on and read it back, kept on the CPU. A canvas
 * of the GPU's has to wait for the GPU to catch up before a pixel can be read,
 * and with a live wallpaper moving under the glass that was most of a second,
 * every two seconds: the window froze, and a page opening then stopped half drawn.
 */
let pixel: CanvasRenderingContext2D | null | undefined

/** A CSS colour as the browser paints it, sRGB 0–255, whatever form the theme wrote it in. */
function colourOf(css: string): Rgb | null {
  if (pixel === undefined) {
    const canvas = document.createElement('canvas')
    canvas.width = 1
    canvas.height = 1
    pixel = canvas.getContext('2d', { willReadFrequently: true })
  }
  if (!pixel) return null
  pixel.clearRect(0, 0, 1, 1)
  // A colour it can't read leaves the last one standing: start from black, as a new canvas does.
  pixel.fillStyle = '#000'
  pixel.fillStyle = css
  pixel.fillRect(0, 0, 1, 1)
  const [r, g, b] = pixel.getImageData(0, 0, 1, 1).data
  return [r, g, b]
}

/** The page's own colours as the theme gives them right now: its canvas, its primary text, and its quietest grey (labels, placeholders). */
function themeColours(): { canvas: Rgb; text: Rgb; quiet: Rgb } | null {
  const probe = document.createElement('div')
  probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;background:var(--canvas)'
  document.body.append(probe)
  const paint = (css: string): string => {
    const span = document.createElement('span')
    span.style.color = css
    probe.append(span)
    return getComputedStyle(span).color
  }
  const canvas = colourOf(getComputedStyle(probe).backgroundColor)
  const text = colourOf(paint('var(--text)'))
  const quiet = colourOf(paint('var(--text-4)'))
  probe.remove()
  return canvas && text && quiet ? { canvas, text, quiet } : null
}

/** The title bars: where a press drags the window. Their buttons, fields and tabs don't. */
const DRAG = '.chat-header, .titlebar, .drag, .dock__bar, .page__bar, .settings__titlebar, .settings__nav-top, .browser__tabs, .crash-screen__drag'
const NO_DRAG = 'button, a, input, textarea, select, [role="button"], [role="tab"], [role="menuitem"], [contenteditable="true"], .no-drag'

export function SeeThrough(): JSX.Element | null {
  const options = useApp((s) => s.settings?.appearance.seeThrough)
  // Where the desktop doesn't say what it shows, one of Eaon's stands in.
  const from = options ? wallpaperSource(options, window.api.platform) : 'desktop'
  const custom = from === 'custom'
  const on = Boolean(options?.enabled)
  const light = useLightTheme()
  /** Which picture: a new choice reloads it. */
  const source = custom ? options?.custom : from === 'eaon' ? `eaon:${options?.wallpaper ?? ''}` : 'desktop'
  const video = custom && isVideoWallpaper(options?.custom) ? (options?.custom ?? null) : null
  /** One of Eaon's live wallpapers, drawn here rather than a picture from main. */
  const liveId = from === 'eaon' ? liveWallpaperOf(options?.wallpaper) : null
  const style: SeeThroughStyle = options?.style ?? (options?.texture === false ? 'photo' : 'halftone')
  const tint = Math.min(100, Math.max(0, options?.tint ?? 55))
  const stillness = useReducedMotion()
  const plays = options?.videoPlays !== false && !stillness

  /** The display the window is on: only a change of display reloads the picture. */
  const [display, setDisplay] = useState<WallpaperFrame['display'] | null>(null)
  const [picture, setPicture] = useState<string | null>(null)
  /** The video wallpaper, once it has a frame to show. */
  const [clip, setClip] = useState<HTMLVideoElement | null>(null)
  /** A live wallpaper, as it is drawn. */
  const [scene, setScene] = useState<LiveWallpaper | null>(null)
  /** Whether what's behind changes as it plays (a video or a live wallpaper), rather than holding still. */
  const moving = clip !== null || scene !== null
  /** The picture in its style, or the video (as it is, or a canvas it is redrawn into), before it is adjusted for the text. */
  const [base, setBase] = useState<Plate | null>(null)
  /** What the layer shows: `base` as adjusted (drawn in for a picture, a filter over a video), and the adjustment. */
  const [plate, setPlate] = useState<Plate | null>(null)
  const [adjust, setAdjust] = useState<Adjustment>(UNADJUSTED)
  const readable = options?.readable !== false
  const blur = useSettled(blurOf(options?.blur), SETTLE_MS)
  const layer = useRef<HTMLDivElement>(null)
  /** Draws Fade out's baked steps for where the picture is now (FadeCanvas), when there are some. */
  const drawFade = useRef<((dx: number, dy: number) => void) | null>(null)
  const latest = useRef<WallpaperFrame | null>(null)

  /** Slides the layer so the picture's corner sits on the display's, wherever the window is. */
  const place = (): void => {
    const el = layer.current
    const f = latest.current
    if (!el || !f) return
    // Hanging past the screen's edge, the picture stops at its own edge
    // rather than running off into black.
    const dx = Math.min(0, Math.max(window.innerWidth - f.display.width, f.display.x - f.content.x))
    const dy = Math.min(0, Math.max(window.innerHeight - f.display.height, f.display.y - f.content.y))
    el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`
    drawFade.current?.(dx, dy)
  }

  // The window's place on the screen, as it moves: straight onto the layer.
  useEffect(() => {
    if (!on) return
    let live = true
    const receive = (f: WallpaperFrame): void => {
      latest.current = f
      setDisplay((current) =>
        current && current.id === f.display.id && current.width === f.display.width && current.height === f.display.height ? current : f.display
      )
      place()
    }
    void window.api.wallpaper.watch(true).then((f) => live && f && receive(f))
    const off = window.api.wallpaper.onFrame(receive)
    window.addEventListener('resize', place)
    return () => {
      live = false
      off()
      window.removeEventListener('resize', place)
      void window.api.wallpaper.watch(false)
    }
    // `place` reads refs only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on])

  // The display's picture: again when the window changes display, and on
  // coming back to the app, in case the wallpaper changed meanwhile. One of
  // Eaon's again when the theme turns, for its other version. A video or a
  // live wallpaper has no picture to ask main for.
  const displayId = display?.id
  useEffect(() => {
    if (!on || video || liveId || displayId === undefined) return
    let live = true
    let again: number | undefined
    let wait = ASK_AGAIN_MS
    // No picture back (macOS too busy to say which it is yet, or main couldn't make one just then)
    // leaves the one up as it is: dropping it only had the same picture come back as new on the
    // next ask, and drawn all over again. It is asked for again a little later, then less often,
    // so it comes as soon as it can without waiting for the window to come forward.
    const load = (): void => {
      window.clearTimeout(again)
      void window.api.wallpaper.picture(displayId, light).then((url) => {
        if (!live) return
        if (url) {
          wait = ASK_AGAIN_MS
          setPicture((current) => (current === url ? current : url))
          return
        }
        again = window.setTimeout(load, wait)
        wait = Math.min(wait * 2, MOST_ASK_AGAIN_MS)
      })
    }
    load()
    window.addEventListener('focus', load)
    return () => {
      live = false
      window.clearTimeout(again)
      window.removeEventListener('focus', load)
    }
  }, [on, video, liveId, displayId, source, light])

  // A picture's plate: drawn once, in its style.
  useEffect(() => {
    if (!on || video || liveId || !picture || !display) return
    let live = true
    const image = new Image()
    image.onload = () => {
      if (!live) return
      const { canvas: next, ctx } = cpuCanvas(image.naturalWidth, image.naturalHeight)
      next.className = 'see-through__picture'
      if (!ctx) return
      renderStyle(style, ctx, (c, w, h) => c.drawImage(image, 0, 0, w, h), next.width / display.width, light)
      setBase(next)
    }
    image.src = picture
    return () => {
      live = false
    }
  }, [on, video, liveId, picture, style, light, display])

  // One of Eaon's live wallpapers: drawn at the display's size, a point at up
  // to two pixels so its characters are crisp, again for a new display or theme.
  useEffect(() => {
    if (!on || !liveId || !display) return
    const live = startLiveWallpaper(liveId, display.width, display.height, Math.min(2, window.devicePixelRatio || 1), light)
    live.canvas.className = 'see-through__picture see-through__live'
    // The picture before it is let go, so going back to it later loads it again.
    setPicture(null)
    setScene(live)
    setBase(live.canvas)
    return () => {
      live.stop()
      setScene(null)
      setBase(null)
    }
  }, [on, liveId, display, light])

  // It plays while the window is on screen, unless it's meant to hold still, as a video does.
  useEffect(() => {
    if (!scene) return
    const sync = (): void => scene.setPlaying(plays && document.visibilityState === 'visible')
    sync()
    document.addEventListener('visibilitychange', sync)
    return () => {
      document.removeEventListener('visibilitychange', sync)
      scene.setPlaying(false)
    }
  }, [scene, plays])

  // A video wallpaper: one element per file, ready once its first frame is in.
  useEffect(() => {
    if (!on || !video) return
    const el = document.createElement('video')
    el.muted = true
    el.loop = true
    el.playsInline = true
    el.preload = 'auto'
    // Its frames are drawn into the styles' canvas and read back, so it comes with CORS.
    el.crossOrigin = 'anonymous'
    el.className = 'see-through__picture see-through__video'
    const ready = (): void => setClip(el)
    el.addEventListener('loadeddata', ready, { once: true })
    el.src = wallpaperVideoUrl(video)
    return () => {
      el.removeEventListener('loadeddata', ready)
      el.pause()
      el.removeAttribute('src')
      el.load()
      setClip(null)
      setBase(null)
    }
  }, [on, video])

  // The video as it is, or redrawn in its style as it plays: a few times a
  // second, at most each new frame, and once more whenever it stops on one.
  useEffect(() => {
    if (!clip || !display) return
    if (style === 'photo') {
      setBase(clip)
      return
    }
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(display.width * VIDEO_SCALE)
    canvas.height = Math.round(display.height * VIDEO_SCALE)
    canvas.className = 'see-through__picture'
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const paint = coverOf(clip)
    const every = 1000 / styleInfo(style).fps
    let last = -Infinity
    let stopped = false
    let handle = 0
    const draw = (): void => renderStyle(style, ctx, paint, VIDEO_SCALE, light)
    const tick = (now: number): void => {
      if (stopped) return
      if (now - last >= every - 4) {
        last = now
        draw()
      }
      schedule()
    }
    const schedule = (): void => {
      handle = 'requestVideoFrameCallback' in clip ? clip.requestVideoFrameCallback(tick) : requestAnimationFrame(tick)
    }
    draw()
    setBase(canvas)
    schedule()
    // Paused on a frame (or moved to one): that frame, in the style.
    clip.addEventListener('seeked', draw)
    clip.addEventListener('pause', draw)
    return () => {
      stopped = true
      if ('cancelVideoFrameCallback' in clip) clip.cancelVideoFrameCallback(handle)
      else cancelAnimationFrame(handle)
      clip.removeEventListener('seeked', draw)
      clip.removeEventListener('pause', draw)
    }
  }, [clip, style, light, display])

  // It plays while the window is on screen, unless it's meant to hold still.
  useEffect(() => {
    if (!clip) return
    const sync = (): void => {
      if (plays && document.visibilityState === 'visible') void clip.play().catch(() => undefined)
      else clip.pause()
    }
    sync()
    document.addEventListener('visibilitychange', sync)
    return () => document.removeEventListener('visibilitychange', sync)
  }, [clip, plays])

  // Adjusted for the text (or not, with Keep text readable off) and blurred as asked: a picture once,
  // drawn in; a video from its first frames, as a filter the compositor applies as it plays.
  useEffect(() => {
    if (!base || !display) {
      setPlate(null)
      return
    }
    // A live wallpaper is characters on purpose, as a style is: toned, never softened.
    const next = readable ? adjustmentFor(scene ? scene.still() : base, light, display.width, style === 'photo' && !scene, blur) : blur > 0 ? { ...UNADJUSTED, blur } : UNADJUSTED
    setAdjust(next)
    if (moving) {
      base.style.filter = next === UNADJUSTED ? '' : filterOf(next)
      setPlate(base)
    } else {
      setPlate(next === UNADJUSTED || !(base instanceof HTMLCanvasElement) ? base : bake(base, next, display.width))
    }
    // `moving` follows `clip` and `scene`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, clip, scene, readable, light, display, style, blur])

  // The plate goes into the layer once; from then on only the layer moves.
  useEffect(() => {
    const el = layer.current
    if (!el || !plate || !display) return
    el.style.width = `${display.width}px`
    el.style.height = `${display.height}px`
    el.replaceChildren(plate)
    place()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plate, display])

  // Fade out over a picture that holds still: its steps blurred once, here,
  // rather than by frosted layers the compositor blurs again on every frame
  // anything moves over them (bakeFade). A video changes under them: live.
  const fading = Boolean(options?.fade)
  const [fadeCopies, setFadeCopies] = useState<HTMLCanvasElement[] | null>(null)

  // Off, it lets go of its pictures, and the GPU of its copies of them; on again, it draws them again.
  useEffect(() => {
    if (on) return
    setPicture(null)
    setBase(null)
  }, [on])
  useEffect(() => {
    setFadeCopies(fading && !moving && plate instanceof HTMLCanvasElement && display ? bakeFade(plate, display.width) : null)
  }, [fading, moving, plate, display])
  useEffect(() => {
    if (fadeCopies) place()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fadeCopies])

  // The page drops its own background while the picture is behind it.
  const ready = on && plate !== null
  useEffect(() => {
    if (ready) document.body.dataset.seeThrough = 'on'
    else delete document.body.dataset.seeThrough
    // The cards over the picture turn to liquid glass: their rims bend it (seeThrough/liquidGlass.ts).
    const stopGlass = ready ? startLiquidGlass() : null
    return () => {
      stopGlass?.()
      delete document.body.dataset.seeThrough
    }
  }, [ready])

  // How bright the picture is behind the text: over a bright one the wash
  // rises past the Tint setting, only as far as the text needs (seeThroughLegibility.ts).
  // After the page takes its see-through colours, so the greys measured are the ones shown.
  const [legible, setLegible] = useState<number | null>(null)
  useEffect(() => {
    if (!ready || !plate) {
      setLegible(null)
      return
    }
    const measure = (): void => {
      const colours = themeColours()
      // A video's (or a live wallpaper's) adjustment is a filter over it, not in its frames: measured with it applied.
      // A live wallpaper is read from its small copy on the CPU (LiveWallpaper.still): reading its own canvas waits on the GPU.
      const picture = sampleOf(scene ? scene.still() : plate, moving ? adjust : UNADJUSTED, display?.width)
      setLegible(
        colours && picture
          ? legibleWash(
              washOf(tint, light),
              colours.canvas,
              picture,
              [
                { colour: colours.text, contrast: LEGIBLE_CONTRAST },
                { colour: colours.quiet, contrast: QUIET_CONTRAST }
              ],
              readable ? READABLE_WORST_SHARE : undefined
            )
          : null
      )
    }
    measure()
    // A video, a style redrawn as it plays, or a live wallpaper changes what lies behind the text.
    const timer = moving ? window.setInterval(measure, RESAMPLE_MS) : undefined
    return () => {
      if (timer !== undefined) window.clearInterval(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, plate, scene, moving, tint, light, adjust, readable, display])

  // An entry animation that keeps its last frame (`both`, `forwards`) leaves
  // its element with a live opacity or transform effect, and Chromium makes
  // such an element a backdrop root: frosted glass anywhere inside it blurs
  // nothing and shows the picture sharp behind it. Once one ends, it lets go
  // of its last frame wherever that changes nothing on screen.
  useEffect(() => {
    if (!ready) return
    const release = (animation: Animation): void => {
      const effect = animation.effect
      if (!(animation instanceof CSSAnimation) || animation.playState !== 'finished' || !(effect instanceof KeyframeEffect)) return
      const fill = effect.getTiming().fill
      const target = effect.target
      if ((fill !== 'forwards' && fill !== 'both') || !(target instanceof Element)) return
      const props = [...new Set(effect.getKeyframes().flatMap((k) => Object.keys(k)))].filter((p) => !KEYFRAME_META.has(p)).map(cssName)
      const read = (): string[] => {
        const style = getComputedStyle(target, effect.pseudoElement)
        return props.map((p) => settled(p, style.getPropertyValue(p)))
      }
      const held = read()
      effect.updateTiming({ fill: 'none' })
      if (read().some((value, i) => value !== held[i])) effect.updateTiming({ fill })
    }
    const onEnd = (event: AnimationEvent): void => {
      const target = event.target as Element | null
      target?.getAnimations().forEach(release)
    }
    document.getAnimations().forEach(release)
    document.addEventListener('animationend', onEnd, true)
    return () => document.removeEventListener('animationend', onEnd, true)
  }, [ready])

  // While a part of the page fades, Chromium blurs only what lies inside it,
  // so frosted glass in it showed the picture sharp until the fade was over:
  // every page and settings pane opened with clear panels for a moment. Its
  // motion alone doesn't do that, so an entrance with glass inside keeps its
  // motion and drops the fade. That happens as the page's new parts go in,
  // before the first frame: the fade runs on the compositor, and by the time
  // `animationstart` reaches a page busy opening, much of it has played.
  // Glass that arrives during a fade (a pane's cards once their data is in)
  // drops it then.
  useEffect(() => {
    if (!ready) return
    const seen = new WeakSet<Animation>()
    const fading = new Set<CSSAnimation>()
    const unfade = (animation: CSSAnimation): void => {
      fading.delete(animation)
      const effect = animation.effect as KeyframeEffect
      effect.setKeyframes(effect.getKeyframes().map((frame) => Object.fromEntries(Object.entries(frame).filter(([p]) => !FADES.has(p)))))
    }
    const consider = (animation: Animation): void => {
      if (seen.has(animation)) return
      seen.add(animation)
      const effect = animation.effect
      if (!(animation instanceof CSSAnimation) || animation.playState === 'finished' || !(effect instanceof KeyframeEffect)) return
      const target = effect.target
      if (!(target instanceof Element) || effect.pseudoElement || effect.getTiming().iterations === Infinity) return
      if (!effect.getKeyframes().some((frame) => Object.keys(frame).some((p) => FADES.has(p)))) return
      if (glassIn(target)) unfade(animation)
      else fading.add(animation)
    }
    // An entrance started some other way than by new elements (a class put on one).
    const onStart = (event: AnimationEvent): void => {
      const target = event.target as Element | null
      target?.getAnimations().forEach(consider)
    }
    const observer = new MutationObserver((records) => {
      // Asking for them brings the page's style up to date, which starts the new parts' entrances.
      document.getAnimations().forEach(consider)
      if (fading.size === 0) return
      for (const animation of fading) if (animation.playState === 'finished' || animation.playState === 'idle') fading.delete(animation)
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (!(node instanceof Element)) continue
          for (const animation of fading) {
            if ((animation.effect as KeyframeEffect).target?.contains(node) && (frosted(node) || glassIn(node))) unfade(animation)
          }
        }
      }
    })
    document.getAnimations().forEach(consider)
    document.addEventListener('animationstart', onStart, true)
    observer.observe(document.body, { childList: true, subtree: true })
    return () => {
      document.removeEventListener('animationstart', onStart, true)
      observer.disconnect()
    }
  }, [ready])

  // macOS: the title bars drag through main, so the picture keeps up (see above).
  useEffect(() => {
    if (!ready || window.api.platform !== 'darwin') return
    const onDown = (event: PointerEvent): void => {
      const target = event.target as Element | null
      if (event.button !== 0 || !target?.closest(DRAG) || target.closest(NO_DRAG)) return
      event.preventDefault()
      if (event.detail === 2) {
        window.api.wallpaper.titleDoubleClick()
        return
      }
      window.api.wallpaper.drag('start')
      const end = (): void => {
        window.api.wallpaper.drag('end')
        window.removeEventListener('pointerup', end, true)
        window.removeEventListener('pointercancel', end, true)
        window.removeEventListener('blur', end)
      }
      window.addEventListener('pointerup', end, true)
      window.addEventListener('pointercancel', end, true)
      window.addEventListener('blur', end)
    }
    document.addEventListener('pointerdown', onDown, true)
    return () => document.removeEventListener('pointerdown', onDown, true)
  }, [ready])

  if (!on) return null
  const wash = legible ?? washOf(tint, light)
  return (
    <div className="see-through" data-ready={ready || undefined} style={{ '--see-tint': wash } as CSSProperties} aria-hidden="true">
      <div ref={layer} className="see-through__layer" />
      {fadeCopies && display && <FadeCanvas copies={fadeCopies} display={display} draw={drawFade} />}
      <div className="see-through__tint" />
      {fading && <FadeOut baked={fadeCopies !== null} />}
    </div>
  )
}

/** Where Fade out begins, as a share of the window's height, and how far down each step of it reaches its full blur. */
const FADE_FROM = 30
const FADE_STEP = 10
/** Its steps' blurs, in points: each blurs what the one above it already blurred, so the bottom is about 37pt soft. */
const FADE_BLURS = [1, 2, 4, 8, 16, 32]

/**
 * Fade out (SeeThrough.fade): the wallpaper stays sharp at the top of the
 * window and blurs, and dims a little, toward the bottom, where the text and
 * the box are. A stack of frosted layers, each starting a step lower and
 * blurring more, eased in over its step, so the blur grows smoothly rather
 * than in bands; and a veil of the page's colour over the lower part. It
 * belongs to the window, not the picture, so it stays put as the picture
 * slides. Over a still picture the steps are baked (FadeCanvas) and only the
 * veil is here.
 */
function FadeOut({ baked }: { baked: boolean }): JSX.Element {
  return (
    <div className="see-through__fade" style={{ '--fade-from': FADE_FROM, '--fade-step': FADE_STEP } as CSSProperties}>
      {!baked &&
        FADE_BLURS.map((blur, i) => <span key={blur} style={{ '--fade-i': i, '--fade-blur': `${blur}px` } as CSSProperties} />)}
      <i />
    </div>
  )
}

/**
 * Fade out's steps over a still picture, in one canvas the size of the
 * window: each step a copy of the picture already as soft as the frosted
 * layer would leave it (bakeFade), drawn where the picture is now and eased
 * in over its step, as the frosted layers' masks did. Frosted layers behind
 * the page were blurred again on every frame of a scroll, and the six masked
 * copies that replaced them kept a window's worth of GPU memory each, with
 * every mask; this is one small picture, drawn again only when the window
 * moves or changes size (SeeThrough's `place`, which also slides the
 * picture). Under the tint, where the frosted layers sat: the tint is one
 * colour all over, so blurring it changes nothing.
 */
function FadeCanvas({
  copies,
  display,
  draw
}: {
  copies: HTMLCanvasElement[]
  display: WallpaperFrame['display']
  draw: MutableRefObject<((dx: number, dy: number) => void) | null>
}): JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const el = canvas.current
    if (!el) return
    draw.current = (dx, dy) => composeFade(el, copies, display, dx, dy)
    return () => {
      draw.current = null
    }
  }, [copies, display, draw])
  return <canvas ref={canvas} className="see-through__faded" />
}

/** A band of one step, eased in from its top: reused, as it is drawn many times a second while the window moves. */
let band: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D | null } | null = null

/**
 * Fade out's steps over the window, at a point a pixel (they are blurred a
 * point and more): from FADE_FROM down, each step eases in over FADE_STEP of
 * the window's height and is whole below that, until the next step is whole
 * over it. `dx`, `dy` are where the picture's corner is, as the layer is slid.
 */
function composeFade(el: HTMLCanvasElement, copies: HTMLCanvasElement[], display: WallpaperFrame['display'], dx: number, dy: number): void {
  const w = Math.max(1, Math.round(window.innerWidth))
  const h = Math.max(1, Math.round(window.innerHeight))
  if (el.width !== w || el.height !== h) {
    el.width = w
    el.height = h
  }
  const ctx = el.getContext('2d', { willReadFrequently: true })
  if (!ctx) return
  ctx.clearRect(0, 0, w, h)
  const step = (h * FADE_STEP) / 100
  const bandH = Math.max(1, Math.ceil(step))
  if (!band || band.canvas.width !== w || band.canvas.height !== bandH) band = cpuCanvas(w, bandH)
  const b = band.ctx
  if (!b) return
  copies.forEach((copy, i) => {
    const top = (h * (FADE_FROM + i * FADE_STEP)) / 100
    const whole = top + step
    const until = i === copies.length - 1 ? h : whole + step
    // Whole, from the end of its ease until the next step is whole over it.
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, whole, w, until - whole)
    ctx.clip()
    ctx.drawImage(copy, dx, dy, display.width, display.height)
    ctx.restore()
    // Its ease: the band of picture, then only as much of it as the gradient keeps.
    b.globalCompositeOperation = 'copy'
    b.drawImage(copy, dx, dy - top, display.width, display.height)
    b.globalCompositeOperation = 'destination-in'
    const ease = b.createLinearGradient(0, 0, 0, step)
    ease.addColorStop(0, 'rgba(0,0,0,0)')
    ease.addColorStop(1, '#000')
    b.fillStyle = ease
    b.fillRect(0, 0, w, bandH)
    b.globalCompositeOperation = 'source-over'
    ctx.drawImage(band!.canvas, 0, top)
  })
}

/**
 * Fade out's steps for a still picture, blurred once. Each frosted layer
 * blurs what the ones above it already blurred, so a step is the picture
 * blurred by all of them together: blurs add as their squares. The soft
 * steps are drawn at half a pixel a point, which nobody can tell, and the
 * picture's edge is carried on past it first, so a blur there finds picture
 * rather than nothing (which would darken the border).
 */
function bakeFade(plate: HTMLCanvasElement, displayWidth: number): HTMLCanvasElement[] {
  const platePerPoint = plate.width / displayWidth
  let squares = 0
  return FADE_BLURS.map((step) => {
    squares += step * step
    const blur = Math.sqrt(squares)
    const perPoint = Math.min(platePerPoint, blur >= 4 ? 0.5 : 1)
    const { canvas: out, ctx } = cpuCanvas(Math.max(1, Math.round((plate.width * perPoint) / platePerPoint)), Math.max(1, Math.round((plate.height * perPoint) / platePerPoint)))
    if (!ctx) return out
    const pad = Math.ceil(blur * perPoint * 3)
    ctx.filter = `blur(${blur * perPoint}px)`
    ctx.drawImage(edged(plate, out.width, out.height, pad), -pad, -pad)
    ctx.filter = 'none'
    return out
  })
}

/** The picture at w × h, its outermost pixels carried `pad` further out on every side. */
function edged(plate: HTMLCanvasElement, w: number, h: number, pad: number): HTMLCanvasElement {
  const { canvas: out, ctx } = cpuCanvas(w + pad * 2, h + pad * 2)
  if (!ctx) return out
  const [sw, sh] = [plate.width, plate.height]
  ctx.drawImage(plate, pad, pad, w, h)
  // Its outer rows and columns, stretched outward; a corner pixel fills each corner.
  ctx.drawImage(plate, 0, 0, sw, 1, pad, 0, w, pad)
  ctx.drawImage(plate, 0, sh - 1, sw, 1, pad, pad + h, w, pad)
  ctx.drawImage(plate, 0, 0, 1, sh, 0, pad, pad, h)
  ctx.drawImage(plate, sw - 1, 0, 1, sh, pad + w, pad, pad, h)
  ctx.drawImage(plate, 0, 0, 1, 1, 0, 0, pad, pad)
  ctx.drawImage(plate, sw - 1, 0, 1, 1, pad + w, 0, pad, pad)
  ctx.drawImage(plate, 0, sh - 1, 1, 1, 0, pad + h, pad, pad)
  ctx.drawImage(plate, sw - 1, sh - 1, 1, 1, pad + w, pad + h, pad, pad)
  return out
}

/** What getKeyframes() reports beside the animated properties. */
const KEYFRAME_META = new Set(['offset', 'computedOffset', 'easing', 'composite'])

/** Animated properties that keep frosted glass inside an element from blurring the picture while they run. */
const FADES = new Set(['opacity', 'filter', 'clipPath'])

/** Past this many elements, a part of the page is taken to have glass in it rather than searched. */
const GLASS_SEARCH = 4000

/** Whether this element is frosted glass itself. */
const frosted = (el: Element): boolean => getComputedStyle(el).backdropFilter !== 'none'

/** Whether any frosted glass lies inside this element. */
function glassIn(root: Element): boolean {
  const inside = root.getElementsByTagName('*')
  if (inside.length > GLASS_SEARCH) return true
  for (let i = 0; i < inside.length; i++) if (frosted(inside[i])) return true
  return false
}

/** `cssFloat`, `backgroundColor` → `float`, `background-color`. */
function cssName(prop: string): string {
  return prop === 'cssFloat' ? 'float' : prop.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)
}

/** A computed value with the do-nothing forms of a motion folded into `none`, so a held last frame that moves nothing compares equal to no frame. */
function settled(prop: string, value: string): string {
  const v = value.trim()
  if (prop === 'transform' && v !== 'none') {
    try {
      return new DOMMatrixReadOnly(v).isIdentity ? 'none' : v
    } catch {
      return v
    }
  }
  if ((prop === 'translate' && /^0(px)?( 0(px)?){0,2}$/.test(v)) || (prop === 'scale' && /^1( 1){0,2}$/.test(v)) || (prop === 'rotate' && /^0(deg)?$/.test(v))) return 'none'
  if ((prop === 'filter' || prop === 'backdrop-filter') && /^(blur\(0px\)|brightness\(1\)|saturate\(1\))$/.test(v)) return 'none'
  return v
}

/**
 * How strongly the theme's colour covers the picture. Dark text on a light
 * wash needs more of it than light text on a dark one: the same setting
 * starts higher in light mode, so the quiet greys stay readable over a busy
 * wallpaper, and still reaches fully opaque at 100.
 */
export function washOf(tint: number, light: boolean): number {
  const t = tint / 100
  return light ? 0.3 + 0.7 * t : t
}

/** Whether the app is painted light right now, following theme changes. */
export function useLightTheme(): boolean {
  const [light, setLight] = useState(() => document.documentElement.dataset.theme === 'light')
  useEffect(() => {
    const observer = new MutationObserver(() => setLight(document.documentElement.dataset.theme === 'light'))
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => observer.disconnect()
  }, [])
  return light
}

/** Draws a video's current frame to fill a display-shaped area, cropped like a cover, centred. */
function coverOf(clip: HTMLVideoElement): Paint {
  return (ctx, width, height) => {
    const vw = clip.videoWidth
    const vh = clip.videoHeight
    if (!vw || !vh) return
    const want = width / height
    let sw = vw
    let sh = vh
    if (vw / vh > want) sw = vh * want
    else sh = vw / want
    ctx.drawImage(clip, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, width, height)
  }
}

/** `value`, once it has stayed the same for `ms`. */
function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), ms)
    return () => window.clearTimeout(timer)
  }, [value, ms])
  return settled
}

/** Whether motion is turned down: Settings → Appearance → Reduce motion, or the system's when it follows that. */
function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => document.body.dataset.reduceMotion === 'on')
  useEffect(() => {
    const observer = new MutationObserver(() => setReduced(document.body.dataset.reduceMotion === 'on'))
    observer.observe(document.body, { attributes: true, attributeFilter: ['data-reduce-motion'] })
    return () => observer.disconnect()
  }, [])
  return reduced
}
