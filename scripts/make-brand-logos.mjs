// Builds the brand logos Eaon ships from each brand's own mark as an SVG.
// Usage: node scripts/make-brand-logos.mjs <folder holding the source SVGs>
//
// Every file is cleaned to a plain drawing (no scripts, handlers, comments,
// titles or outside links; ids made unique to the file) and written as:
//   assets/app-logos/<id>.svg        the colour mark, bare (PluginLogo)
//   assets/app-logos/dark/<id>.svg   its version for a dark page, where the brand has one
//   assets/providers/<id>.svg        the mark on a square tile (BrandIcon, the ADE)
//   assets/providers/marks/<id>.svg  the bare mark (ProviderMark); one-colour marks in white
//   assets/environments/<id>.svg     the mark for an environment tile
//   assets/apps, assets/brands       the rest, bare
// `crop` is a mark's drawn area in its own units, for files that leave a wide margin.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'

const SRC = process.argv[2]
if (!SRC) throw new Error('usage: node scripts/make-brand-logos.mjs <folder of source SVGs>')
const ASSETS = 'src/renderer/src/assets'

const CROP = {
  'calendly.svg': [192.12, 69.12, 456.88, 456.64],
  'cerebras.svg': [7.13, 2.71, 34.07, 44.59],
  'google-calendar.svg': [13, 8, 166, 164],
  'openai.svg': [105.31, 105.31, 400.39, 400.39],
  'openai_dark.svg': [105.31, 105.31, 400.39, 400.39],
  'perplexity.svg': [9.44, 4.5, 29.12, 39],
  'render_black.svg': [206, 194, 399.4, 399.25],
  'render_white.svg': [206, 194, 399.4, 399.25],
  'resend-icon-black.svg': [450, 450, 900, 900],
  'resend-icon-white.svg': [450, 450, 900, 900],
  'sanity-light.svg': [24, 36, 140, 116],
  'sanity-dark.svg': [24, 36, 140, 116],
  'xai_light.svg': [201.61, 56.91, 438.67, 481.45],
  'xai_dark.svg': [201.61, 56.91, 438.67, 481.45]
}

/** Plugin and app logos: id → [file for a light page, file for a dark page]. */
const APP_LOGOS = {
  gmail: ['gmail.svg'],
  github: ['github_light.svg', 'github_dark.svg'],
  googlecalendar: ['google-calendar.svg'],
  googledrive: ['drive.svg'],
  googlemeet: ['google-meet.svg'],
  googlesheets: ['google-sheets.svg'],
  googleslides: ['google-slides.svg'],
  outlook: ['microsoft-outlook.svg'],
  onedrive: ['microsoft-onedrive.svg'],
  excel: ['microsoft-excel.svg'],
  'microsoft-teams': ['microsoft-teams.svg'],
  sharepoint: ['microsoft-sharepoint.svg'],
  zoom: ['zoom.svg'],
  discord: ['discord.svg'],
  figma: ['figma.svg'],
  calendly: ['calendly.svg'],
  youtube: ['youtube.svg'],
  salesforce: ['salesforce.svg'],
  sentry: ['sentry.svg'],
  cloudflare: ['cloudflare.svg'],
  'cloudflare-docs': ['cloudflare.svg'],
  posthog: ['posthog.svg'],
  linear: ['linear.svg'],
  supabase: ['supabase.svg'],
  render: ['render_black.svg', 'render_white.svg'],
  neon: ['neon.svg'],
  datadog: ['datadog.svg'],
  resend: ['resend-icon-black.svg', 'resend-icon-white.svg'],
  notion: ['notion.svg'],
  vercel: ['vercel.svg', 'vercel_dark.svg'],
  slack: ['slack.svg'],
  clickup: ['clickup.svg'],
  trello: ['trello.svg'],
  asana: ['asana-logo.svg'],
  attio: ['attio-light.svg', 'attio-dark.svg'],
  gitlab: ['gitlab.svg'],
  dropbox: ['dropbox.svg'],
  atlassian: ['atlassian.svg'],
  canva: ['canva.svg'],
  netlify: ['netlify_light.svg', 'netlify_dark.svg'],
  webflow: ['webflow.svg'],
  paypal: ['paypal.svg'],
  cloudinary: ['cloudinary.svg'],
  todoist: ['todoist.svg'],
  prisma: ['prisma.svg', 'prisma_dark.svg'],
  sanity: ['sanity-light.svg', 'sanity-dark.svg'],
  postman: ['postman.svg'],
  railway: ['railway.svg', 'railway_dark.svg'],
  digitalocean: ['digitalocean.svg'],
  huggingface: ['hugging_face.svg'],
  granola: ['granola-light.svg', 'granola-dark.svg'],
  'aws-knowledge': ['aws_light.svg', 'aws_dark.svg']
}

/** Model provider and terminal tiles: id → [file, tile colour, mark size out of 40 (40 when the file is a tile itself)]. */
const TILES = {
  openai: ['openai.svg', '#ffffff', 30],
  anthropic: ['anthropic_black.svg', '#faf9f5', 22],
  azure: ['azure.svg', '#ffffff', 26],
  groq: ['groq.svg', '#f54f35', 40],
  xai: ['xai_dark.svg', '#000000', 22],
  huggingface: ['hugging_face.svg', '#ffffff', 28],
  ollama: ['ollama_light.svg', '#ffffff', 26],
  openrouter: ['openrouter_light.svg', '#ffffff', 24],
  mistral: ['mistral-ai_logo.svg', '#ffffff', 26],
  deepseek: ['deepseek.svg', '#ffffff', 26],
  cohere: ['cohere.svg', '#ffffff', 26],
  perplexity: ['perplexity.svg', '#ffffff', 26],
  cerebras: ['cerebras.svg', '#ffffff', 26],
  cloudflare: ['cloudflare.svg', '#ffffff', 28],
  kimi: ['kimi-icon.svg', '#000000', 40],
  codex: ['codex_light.svg', '#ffffff', 26],
  opencode: ['opencode-dark.svg', '#131010', 40],
  vercel: ['vercel_dark.svg', '#000000', 20],
  githubcopilot: ['copilot_dark.svg', '#000000', 24],
  grok: ['grok-dark.svg', '#000000', 24],
  cursor: ['cursor_dark.svg', '#000000', 24],
  kilocode: ['kilocode-dark.svg', '#000000', 26],
  kiro: ['kiro.svg', '#9046ff', 40],
  openclaw: ['openclaw.svg', '#000000', 26],
  warp: ['warp.svg', '#000000', 40]
}

/** Bare marks: id → file. One-colour marks are the brand's white version (ProviderMark darkens them on a light page; markFiles.ts MONO). */
const MARKS = {
  openai: 'openai_dark.svg',
  azure: 'azure.svg',
  gemini: 'gemini.svg',
  xai: 'xai_dark.svg',
  grok: 'grok-dark.svg',
  huggingface: 'hugging_face.svg',
  mistral: 'mistral-ai_logo.svg',
  ollama: 'ollama_dark.svg',
  openrouter: 'openrouter_dark.svg',
  deepseek: 'deepseek.svg',
  cohere: 'cohere.svg',
  perplexity: 'perplexity.svg',
  cerebras: 'cerebras.svg',
  cloudflare: 'cloudflare.svg',
  codex: 'codex_dark.svg',
  vercel: 'vercel_dark.svg',
  githubcopilot: 'copilot_dark.svg',
  cursor: 'cursor_dark.svg',
  pi: 'pi.svg',
  claudecode: 'claude-code.svg'
}

/** Other bare logos: path under assets → file. */
const BARE = {
  'providers/gemini.svg': 'gemini.svg',
  'providers/antigravity.svg': 'antigravity.svg',
  'apps/openclaw.svg': 'openclaw.svg',
  'brands/chrome.svg': 'chrome.svg',
  'environments/aws.svg': 'aws_dark.svg',
  'environments/gcp.svg': 'google-cloud.svg'
}

/** Environment marks drawn in one colour on the brand's tile: path → [file, colour]. */
const RECOLOURED = {
  'environments/digitalocean.svg': ['digitalocean.svg', '#ffffff']
}

const PRESENTATION = ['fill', 'fill-rule', 'clip-rule', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'opacity']
const num = (n) => +n.toFixed(2)

/** A source file as { viewBox, attrs (presentation attributes of its root), inner }, cleaned. */
function parse(file, prefix) {
  let s = readFileSync(join(SRC, file), 'utf8')
  s = s
    .replace(/<\?xml[\s\S]*?\?>/g, '')
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<script[^>]*\/>/gi, '')
    .replace(/<(title|desc|metadata)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
  const m = s.match(/^\s*<svg\b([^>]*)>([\s\S]*)<\/svg>\s*$/)
  if (!m) throw new Error(`${file}: not one <svg>`)
  const [, attrs, body] = m
  const attr = (name) => attrs.match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*"([^"]*)"`))?.[1]
  let viewBox = attr('viewBox')
  if (!viewBox) viewBox = `0 0 ${parseFloat(attr('width'))} ${parseFloat(attr('height'))}`
  if (CROP[file]) {
    // The drawn area plus a hair, so antialiased edges are not clipped.
    const [x, y, w, h] = CROP[file]
    const pad = Math.max(w, h) * 0.02
    viewBox = [x - pad, y - pad, w + 2 * pad, h + 2 * pad].map(num).join(' ')
  }
  let inner = body
  for (const id of new Set([...inner.matchAll(/\sid="([^"]+)"/g)].map((x) => x[1]))) {
    const esc = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    inner = inner
      .replace(new RegExp(`\\sid="${esc}"`, 'g'), ` id="${prefix}-${id}"`)
      .replace(new RegExp(`url\\(\\s*#${esc}\\s*\\)`, 'g'), `url(#${prefix}-${id})`)
      .replace(new RegExp(`href="#${esc}"`, 'g'), `href="#${prefix}-${id}"`)
  }
  // Nothing may point outside the file.
  inner = inner.replace(/\s(?:xlink:)?href\s*=\s*"(?!#|data:image\/)[^"]*"/gi, '')
  const keep = PRESENTATION.map((name) => [name, attr(name)]).filter(([, value]) => value !== undefined)
  return { viewBox, attrs: keep.map(([n, v]) => ` ${n}="${v}"`).join(''), inner: inner.trim() }
}

const xmlns = (inner) =>
  ` xmlns="http://www.w3.org/2000/svg"${/xlink:/.test(inner) ? ' xmlns:xlink="http://www.w3.org/1999/xlink"' : ''}`

function bare(file, prefix) {
  const { viewBox, attrs, inner } = parse(file, prefix)
  const [, , w, h] = viewBox.split(/[\s,]+/).map(Number)
  // A size in proportion, at least 64px on the long side, so an <img> without CSS sizing is not a speck.
  const scale = Math.max(1, 64 / Math.max(w, h))
  return `<svg${xmlns(inner)} viewBox="${viewBox}" width="${num(w * scale)}" height="${num(h * scale)}"${attrs}>${inner}</svg>\n`
}

function tile(file, prefix, bg, glyph) {
  const { viewBox, attrs, inner } = parse(file, prefix)
  const off = (40 - glyph) / 2
  return (
    `<svg${xmlns(inner)} viewBox="0 0 40 40" width="160" height="160">` +
    `<rect width="40" height="40" fill="${bg}"/>` +
    `<svg x="${off}" y="${off}" width="${glyph}" height="${glyph}" viewBox="${viewBox}"${attrs}>${inner}</svg></svg>\n`
  )
}

function write(path, text) {
  const full = join(ASSETS, path)
  mkdirSync(dirname(full), { recursive: true })
  writeFileSync(full, text)
  console.log('wrote', path)
}

for (const [id, [light, dark]] of Object.entries(APP_LOGOS)) {
  write(`app-logos/${id}.svg`, bare(light, id))
  if (dark) write(`app-logos/dark/${id}.svg`, bare(dark, `${id}-dark`))
}
for (const [id, [file, bg, glyph]] of Object.entries(TILES)) write(`providers/${id}.svg`, tile(file, id, bg, glyph))
for (const [id, file] of Object.entries(MARKS)) write(`providers/marks/${id}.svg`, bare(file, `${id}-mark`))
for (const [path, file] of Object.entries(BARE)) write(path, bare(file, path.replace(/\W+/g, '-')))
for (const [path, [file, colour]] of Object.entries(RECOLOURED)) {
  const text = bare(file, path.replace(/\W+/g, '-')).replace(/\sfill="(?!none)[^"]*"/g, ` fill="${colour}"`)
  write(path, text)
}
