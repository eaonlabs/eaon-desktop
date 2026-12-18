/**
 * Run transit, the reading: how far along a command is, from what it prints.
 *
 * Every tool says it its own way: git counts objects by phase, curl draws a
 * table of numbers, docker a bar per layer, pip a line of bars with sizes,
 * ollama a bar per blob, cargo a bar of crates, wget a bar with an ETA. Each
 * has a reader here; the generic one after them finds what most others print
 * (a percentage, a drawn bar, "12/40", "3.1 MB/12 MB", "4.5 MB/s", "eta 12s").
 *
 * The text is what the command has printed since it started, as the screen
 * shows it: a terminal pane's lines read off xterm, or a chat command's output
 * with its carriage returns played out (`plainLines`). Only the bottom of it
 * is read, so the newest line a bar redraws wins. Pure and synchronous, so it
 * runs on every chunk of output and in the unit tests alike.
 */

export interface Reading {
  /** How far along, 0 to 1, when the output says. */
  fraction: number | null
  /** Bytes carried so far, and of how many when that is known. */
  bytes: { done: number; total: number | null } | null
  /** Things carried (objects, layers, crates, files), counted. */
  items: { done: number; total: number; noun: string } | null
  /** Bytes a second, as the tool reports it. */
  rate: number | null
  /** Seconds left, as the tool reports it. */
  eta: number | null
  /** What it says it is doing now: "Receiving objects", "Compiling serde". */
  step: string | null
  /** It said it finished. */
  finished: boolean
  /** It said it failed: the line that says why. */
  error: string | null
  /** Its last line asks for something typed: a password, a yes or no. */
  asking: string | null
  /**
   * The fraction comes from a bar the tool draws or a counter of its own, not
   * a bare number: safe to show for a command no rule knows (a test run's
   * coverage table is full of percentages that are not progress).
   */
  barred: boolean
}

export const EMPTY_READING: Reading = { fraction: null, bytes: null, items: null, rate: null, eta: null, step: null, finished: false, error: null, asking: null, barred: false }

/* ------------------------------------------------------------------ text */

// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;?<>=!]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[PX^_][\s\S]*?\x1b\\|\x1b[()][\w]|\x1b[@-Z\\-_]/g

/**
 * Raw output as a screen would show it: escape sequences gone, and on each
 * line only what its last carriage return left (a bar redrawn a hundred times
 * is one line). Trailing blank lines are dropped.
 */
export function plainLines(text: string): string[] {
  const lines = text
    .replace(ANSI, '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => {
      // What the last \r left on screen: later text over the start of the earlier.
      if (!line.includes('\r')) return line.trimEnd()
      let shown = ''
      for (const part of line.split('\r')) shown = part + shown.slice(part.length)
      return shown.trimEnd()
    })
  // eslint-disable-next-line no-control-regex
  const clean = lines.map((line) => line.replace(/[\x00-\x08\x0b-\x1f\x7f]/g, ''))
  while (clean.length > 0 && clean.at(-1) === '') clean.pop()
  return clean
}

/** The bit of an xterm buffer this reads (terminalSearch.ts has the same shape). */
export interface ScreenBuffer {
  length: number
  getLine(y: number): { isWrapped: boolean; translateToString(trimRight?: boolean): string } | undefined
}

/**
 * A terminal's lines from buffer row `from` to row `to`, as the screen shows
 * them: a line the terminal wrapped is read as one, and rows that only
 * continue a line begun before `from` (the rest of a long command line) are
 * left out. At most `max` lines, the newest.
 */
export function screenLines(buffer: ScreenBuffer, from: number, to: number, max = 200): string[] {
  const out: string[] = []
  let row = Math.max(0, from)
  while (row <= to && buffer.getLine(row)?.isWrapped) row++
  for (; row <= to && row < buffer.length; row++) {
    const line = buffer.getLine(row)
    if (!line) continue
    const text = line.translateToString(!buffer.getLine(row + 1)?.isWrapped)
    if (line.isWrapped && out.length > 0) out[out.length - 1] += text
    else out.push(text)
  }
  const trimmed = out.map((line) => line.trimEnd())
  while (trimmed.length > 0 && trimmed.at(-1) === '') trimmed.pop()
  return trimmed.length > max ? trimmed.slice(-max) : trimmed
}

/* ------------------------------------------------------------------ units */

/**
 * Bytes from a number and its unit as tools print them. Units with an `i`
 * (MiB) and bare letters (curl's and wget's `M`) are binary; `MB` and `kB`
 * (pip, docker, ollama) decimal.
 */
export function toBytes(amount: string, unit: string): number | null {
  const n = Number(amount.replace(/,/g, ''))
  if (!Number.isFinite(n)) return null
  const u = unit.trim()
  if (u === '' || /^b(ytes?)?$/i.test(u)) return n
  const letter = u[0].toUpperCase()
  const power = 'KMGTP'.indexOf(letter) + 1
  if (power === 0) return null
  const binary = /i/i.test(u) || u.length === 1
  return n * (binary ? 1024 : 1000) ** power
}

const SIZE = String.raw`(\d[\d,]*(?:\.\d+)?)\s?([kKMGTP]i?B|[kKMGTP]|B|bytes)`

/** "12.3 MB" → bytes. */
export function parseSize(text: string): number | null {
  const m = new RegExp(`^${SIZE}$`).exec(text.trim())
  return m ? toBytes(m[1], m[2]) : null
}

/** "0:00:11", "00:05", "1:02:03", "58s", "1m30s", "2h3m", "1.2s"; null for "--:--" and the like. */
export function parseDuration(text: string): number | null {
  const t = text.trim().replace(/^~/, '')
  const clock = /^(\d+):(\d{1,2})(?::(\d{1,2}))?$/.exec(t)
  if (clock) return clock[3] !== undefined ? Number(clock[1]) * 3600 + Number(clock[2]) * 60 + Number(clock[3]) : Number(clock[1]) * 60 + Number(clock[2])
  const units = /^(?:(\d+)\s?d)?\s?(?:(\d+)\s?h)?\s?(?:(\d+)\s?m(?!s))?\s?(?:(\d+(?:\.\d+)?)\s?s)?$/i.exec(t)
  if (units && t.length > 0 && (units[1] || units[2] || units[3] || units[4])) {
    return Number(units[1] ?? 0) * 86400 + Number(units[2] ?? 0) * 3600 + Number(units[3] ?? 0) * 60 + Number(units[4] ?? 0)
  }
  return null
}

const clamp = (n: number): number => Math.min(1, Math.max(0, n))

/* ------------------------------------------------------------------ bars */

const BLOCKS = ' ▏▎▍▌▋▊▉█'

/**
 * How full a drawn bar is: `[=====>    ]`, `[#####-----]`, `|████▌    |`,
 * `▕████    ▏`. Null when the line has no bar long enough to be one.
 */
export function barFill(line: string): number | null {
  const ascii = /\[([=#>*\-. ]{8,})\]/.exec(line)
  if (ascii) {
    const inner = ascii[1]
    // An empty `[        ]` or `[--------]` is a bar at 0; `[=====>   ]` counts its head.
    const filled = (inner.match(/[=#>*]/g) ?? []).length
    if (!/[=#>*]/.test(inner) && !/^[-. ]+$/.test(inner)) return null
    return clamp(filled / inner.length)
  }
  const blocks = /[|▕]([█▉▊▋▌▍▎▏ ]{6,})[|▏]/.exec(line)
  if (blocks) {
    const inner = blocks[1]
    let filled = 0
    for (const c of inner) filled += Math.max(0, BLOCKS.indexOf(c)) / 8
    return clamp(filled / inner.length)
  }
  return null
}

/* ------------------------------------------------------------------ readers */

type Found = Partial<Reading> & { errorAt?: number; finishedAt?: number }

/** The bottom-most line matching, with its index. */
function last(lines: string[], re: RegExp): { m: RegExpExecArray; i: number } | null {
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = re.exec(lines[i])
    if (m) return { m, i }
  }
  return null
}

/** Each phase of a git transfer, and the part of the whole it stands for. */
const GIT_FETCH_PHASES: Record<string, [number, number]> = {
  'Counting objects': [0, 0.04],
  'Compressing objects': [0.04, 0.08],
  'Receiving objects': [0.08, 0.88],
  'Unpacking objects': [0.08, 0.88],
  'Resolving deltas': [0.88, 0.97],
  'Updating files': [0.97, 1],
  'Checking out files': [0.97, 1],
  'Filtering content': [0.97, 1]
}
const GIT_PUSH_PHASES: Record<string, [number, number]> = {
  'Counting objects': [0, 0.05],
  'Compressing objects': [0.05, 0.15],
  'Writing objects': [0.15, 1]
}

function readGit(lines: string[], push: boolean): Found {
  const phases = push ? GIT_PUSH_PHASES : GIT_FETCH_PHASES
  const found = last(lines, /^(?:remote: )?([A-Z][a-z]+ [a-z]+(?: [a-z]+)?):\s+(\d{1,3})% \((\d+)\/(\d+)\)(?:,\s*([\d.]+)\s*([KMGT]i?B|bytes)(?:\s*\|\s*([\d.]+)\s*([KMGT]i?B)\/s)?)?/)
  const out: Found = {}
  if (found) {
    const [, phase, pct, done, total, amount, unit, rate, rateUnit] = found.m
    const span = phases[phase]
    out.step = phase
    out.items = { done: Number(done), total: Number(total), noun: 'objects' }
    out.barred = true
    if (span) out.fraction = span[0] + (span[1] - span[0]) * (Number(pct) / 100)
    if (amount && unit) out.bytes = { done: toBytes(amount, unit) ?? 0, total: null }
    if (rate && rateUnit) out.rate = toBytes(rate, rateUnit)
  } else if (last(lines, /^(?:remote: )?Enumerating objects: \d+/)) {
    out.step = 'Enumerating objects'
    out.fraction = 0
  } else if (last(lines, /^Cloning into /)) out.step = 'Connecting'
  const lfs = last(lines, /^Downloading LFS objects:\s+(\d{1,3})% \((\d+)\/(\d+)\)(?:,\s*([\d.]+)\s*([KMGT]i?B))?/)
  if (lfs && (!found || lfs.i > found.i)) {
    out.step = 'Downloading LFS objects'
    out.fraction = Number(lfs.m[1]) / 100
    out.items = { done: Number(lfs.m[2]), total: Number(lfs.m[3]), noun: 'files' }
    out.barred = true
  }
  const error = last(lines, /^(?:fatal|error|ERROR): (.+)$|^ ! \[(?:rejected|remote rejected)\] (.+)$/)
  if (error) {
    out.error = (error.m[1] ?? error.m[2]).trim()
    out.errorAt = error.i
  }
  return out
}

function readCurl(lines: string[]): Found {
  const out: Found = {}
  const N = String.raw`([\d.]+[kMGTP]?)`
  const T = String.raw`([\d:-]+)`
  // Whatever trails the speed is left over from a longer row the carriage return didn't fully cover.
  const row = last(lines, new RegExp(String.raw`^\s*(\d{1,3})\s+${N}\s+(\d{1,3})\s+${N}\s+(\d{1,3})\s+${N}\s+${N}\s+${N}\s+${T}\s+${T}\s+${T}\s+${N}(?=\s|$)`))
  if (row) {
    const [, pct, total, , received, , , , , , , left, speed] = row.m
    const size = (v: string): number | null => toBytes(v.replace(/[kMGTP]$/, ''), /[kMGTP]$/.test(v) ? v.slice(-1) : '')
    const totalBytes = size(total)
    out.bytes = { done: size(received) ?? 0, total: totalBytes || null }
    // A total of 0 is an unknown length (a chunked reply): its percentage says nothing.
    if (totalBytes) {
      out.fraction = Number(pct) / 100
      out.barred = true
    }
    out.rate = size(speed)
    out.eta = parseDuration(left)
  }
  const hashes = last(lines, /^#+[#\s]*\s(\d{1,3}(?:\.\d)?)%$/)
  if (hashes && (!row || hashes.i > row.i)) {
    out.fraction = Number(hashes.m[1]) / 100
    out.barred = true
  }
  const error = last(lines, /^curl: \(\d+\) (.+)$/)
  if (error) {
    out.error = error.m[1]
    out.errorAt = error.i
  }
  return out
}

function readWget(lines: string[]): Found {
  const out: Found = {}
  const length = last(lines, /^Length: (\d+)/)
  const total = length ? Number(length.m[1]) : null
  const bar = last(lines, /(\d{1,3})%\[[=>\s]*\]\s+([\d.,]+)([KMGT]?)\s+(?:([\d.,]+)([KMG]?B)\/s|--\.-KB\/s)?\s*(?:eta\s+(.+?)|in\s+(.+?))?\s*$/)
  const dots = last(lines, /^\s*\d+[KMG]\s[\s.]+\s(\d{1,3})%\s+([\d.,]+)([KMG]?)\s*(?:=?([\d.hms]+))?\s*$/)
  if (bar && (!dots || bar.i >= dots.i)) {
    out.fraction = Number(bar.m[1]) / 100
    out.barred = true
    out.bytes = { done: toBytes(bar.m[2], bar.m[3]) ?? 0, total }
    if (bar.m[4]) out.rate = toBytes(bar.m[4], bar.m[5])
    if (bar.m[6]) out.eta = parseDuration(bar.m[6])
  } else if (dots) {
    out.fraction = Number(dots.m[1]) / 100
    out.barred = true
    out.rate = toBytes(dots.m[2], dots.m[3])
    if (dots.m[4]) out.eta = parseDuration(dots.m[4])
    if (total) out.bytes = { done: Math.round((total * Number(dots.m[1])) / 100), total }
  }
  const saved = last(lines, /saved \[\d+(?:\/\d+)?\]|‘.+’ saved|'.+' saved/)
  if (saved) {
    out.finished = true
    out.finishedAt = saved.i
  }
  const error = last(lines, /^(?:.*ERROR (\d{3}): (.+)|wget: (.+)|.*failed: (.+)\.)$/)
  if (error) {
    out.error = error.m[1] ? `${error.m[1]} ${error.m[2].replace(/\.$/, '')}` : (error.m[3] ?? error.m[4])
    out.errorAt = error.i
  }
  return out
}

/** Where a layer is, as a part of its pull (download is most of it) or push. */
const LAYER_DONE = new Set(['Pull complete', 'Already exists', 'Pushed', 'Layer already exists'])

function readDocker(lines: string[]): Found {
  const out: Found = {}
  const layers = new Map<string, { state: string; done: number | null; total: number | null }>()
  const layerRe = new RegExp(String.raw`^([0-9a-f]{12}): (Pulling fs layer|Waiting|Downloading|Verifying Checksum|Download complete|Extracting|Pull complete|Already exists|Pushing|Pushed|Layer already exists|Preparing|Mounted from \S+|Retrying in \d+ seconds?)(?:\s+\[[=>\s]*\]\s+${SIZE}\/${SIZE})?`)
  for (const line of lines) {
    const m = layerRe.exec(line)
    if (!m) continue
    const state = m[2].startsWith('Mounted') ? 'Pushed' : m[2]
    layers.set(m[1], { state, done: m[3] ? toBytes(m[3], m[4]) : null, total: m[5] ? toBytes(m[5], m[6]) : null })
  }
  if (layers.size > 0) {
    let sum = 0
    let complete = 0
    let downloading = 0
    let extracting = 0
    let pushing = 0
    for (const layer of layers.values()) {
      const part = layer.done !== null && layer.total ? clamp(layer.done / layer.total) : 0
      if (LAYER_DONE.has(layer.state)) {
        sum += 1
        complete++
      } else if (layer.state === 'Downloading') {
        sum += 0.8 * part
        downloading++
      } else if (layer.state === 'Verifying Checksum' || layer.state === 'Download complete') sum += 0.8
      else if (layer.state === 'Extracting') {
        sum += 0.8 + 0.2 * part
        extracting++
      } else if (layer.state === 'Pushing') {
        sum += part
        pushing++
      }
    }
    out.fraction = sum / layers.size
    out.barred = true
    out.items = { done: complete, total: layers.size, noun: 'layers' }
    out.step = pushing > 0 ? 'Pushing layers' : extracting > 0 ? 'Extracting layers' : downloading > 0 ? 'Downloading layers' : complete === layers.size ? 'Finishing' : 'Waiting for layers'
  }
  // BuildKit's header counts its steps; the classic builder numbers them.
  const kit = last(lines, /^\[\+\] (Building|Pulling|Running|Pushing|Exporting) [\d.]+s \((\d+)\/(\d+)\)( FINISHED)?|^\[\+\] (Pulling|Running|Building|Pushing) (\d+)\/(\d+)/)
  if (kit) {
    const done = Number(kit.m[2] ?? kit.m[6])
    const total = Number(kit.m[3] ?? kit.m[7])
    if (total > 0 && layers.size === 0) {
      out.fraction = done / total
      out.items = { done, total, noun: 'steps' }
      out.barred = true
    }
    if (kit.m[4]) {
      out.finished = true
      out.finishedAt = kit.i
    }
  }
  const step = last(lines, /^ ?=> (?:\[[^\]]+\] )?(.+?)(?:\s+[\d.]+s)?$|^#\d+ (?:\[[^\]]+\] )?(.+?)$|^Step (\d+)\/(\d+) : (.+)$/)
  if (step && layers.size === 0) {
    if (step.m[3]) {
      out.items = { done: Number(step.m[3]), total: Number(step.m[4]), noun: 'steps' }
      out.fraction = (Number(step.m[3]) - 1) / Number(step.m[4])
      out.barred = true
      out.step = step.m[5]
    } else out.step = (step.m[1] ?? step.m[2]).replace(/\s+DONE [\d.]+s$/, '').replace(/^naming to .*/, 'Naming the image')
  }
  const finished = last(lines, /^Status: (?:Downloaded newer image|Image is up to date) for |^[\w.-]+: digest: sha256:[0-9a-f]+ size: \d+|^Successfully (?:built|tagged) /)
  if (finished) {
    out.finished = true
    out.finishedAt = finished.i
  }
  const error = last(lines, /^(?:Error response from daemon|Error|ERROR|error): (.+)$|^(denied: .+|unauthorized: .+|manifest unknown.*)$/)
  if (error) {
    out.error = (error.m[1] ?? error.m[2]).trim()
    out.errorAt = error.i
  }
  return out
}

function readOllama(lines: string[]): Found {
  const out: Found = {}
  const blobs = new Map<string, { done: number; total: number; rate: number | null; eta: number | null }>()
  const blobRe = new RegExp(String.raw`^pulling ([0-9a-f]{6,})\.*:?\s+(\d{1,3})%\s*▕[^▏]*▏\s*${SIZE}(?:\s*\/\s*${SIZE})?(?:\s+${SIZE}\/s)?(?:\s+(\S+))?`)
  let lastBlob = -1
  for (let i = 0; i < lines.length; i++) {
    const m = blobRe.exec(lines[i])
    if (!m) continue
    lastBlob = i
    const first = toBytes(m[3], m[4]) ?? 0
    const total = m[5] ? (toBytes(m[5], m[6]) ?? first) : first
    const done = m[5] ? first : (total * Number(m[2])) / 100
    blobs.set(m[1], { done, total, rate: m[7] ? toBytes(m[7], m[8]) : null, eta: m[9] ? parseDuration(m[9]) : null })
  }
  if (blobs.size > 0) {
    let done = 0
    let total = 0
    for (const blob of blobs.values()) {
      done += blob.done
      total += blob.total
    }
    const newest = [...blobs.values()].at(-1)!
    out.bytes = { done, total }
    out.fraction = total > 0 ? done / total : null
    out.barred = true
    out.rate = newest.rate
    out.eta = newest.eta
    out.step = 'Downloading'
  }
  const phase = last(lines, /^(pulling manifest|verifying sha256 digest|writing manifest|removing any unused layers|pushing manifest|retrieving manifest|success)\s*$/)
  if (phase && phase.i > lastBlob) {
    out.step = phase.m[1] === 'success' ? 'Done' : phase.m[1][0].toUpperCase() + phase.m[1].slice(1)
    if (phase.m[1] === 'success') {
      out.finished = true
      out.finishedAt = phase.i
    }
  }
  const error = last(lines, /^Error: (.+)$/)
  if (error) {
    out.error = error.m[1]
    out.errorAt = error.i
  }
  return out
}

function readPip(lines: string[]): Found {
  const out: Found = {}
  // pip's bar draws done and to-do in one character, told apart only by colour, so the sizes say how far.
  const bar = last(lines, /^\s*[━╸╺─\-\s]*\s([\d.]+)\/([\d.]+)\s+([kMGT]?i?B)(?:\s+([\d.]+)\s+([kMGT]?i?B)\/s)?(?:\s+eta\s+([\d:]+|-:--:--))?\s*$/)
  if (bar) {
    const done = toBytes(bar.m[1], bar.m[3]) ?? 0
    const total = toBytes(bar.m[2], bar.m[3]) ?? 0
    out.bytes = { done, total }
    out.fraction = total > 0 ? done / total : null
    out.barred = true
    if (bar.m[4]) out.rate = toBytes(bar.m[4], bar.m[5])
    if (bar.m[6]) out.eta = parseDuration(bar.m[6])
  }
  // uv draws a line per package: "torch ------------------------------ 12.00 MiB/70.10 MiB".
  const uv = last(lines, new RegExp(String.raw`^\s*(\S+)\s+[-━─=]{6,}\s+${SIZE}\/${SIZE}\s*$`))
  if (uv && (!bar || uv.i > bar.i)) {
    const done = toBytes(uv.m[2], uv.m[3]) ?? 0
    const total = toBytes(uv.m[4], uv.m[5]) ?? 0
    out.bytes = { done, total }
    out.fraction = total > 0 ? done / total : null
    out.barred = true
    out.step = `Downloading ${uv.m[1]}`
  }
  const counted = last(lines, /^\s*\S?\s*(Preparing|Resolving|Building|Installing|Downloading|Uninstalling) (?:packages|dependencies)\.\.\. \((\d+)\/(\d+)\)/)
  if (counted && (!bar || counted.i > bar.i) && (!uv || counted.i > uv.i)) {
    out.items = { done: Number(counted.m[2]), total: Number(counted.m[3]), noun: 'packages' }
    out.fraction = Number(counted.m[2]) / Number(counted.m[3])
    out.barred = true
    out.step = `${counted.m[1]} packages`
  }
  const step = last(lines, /^\s*(Collecting|Downloading|Installing collected packages:|Building wheels? for|Building wheel for|Using cached|Obtaining|Preparing metadata|Resolved|Prepared|Installed|Uninstalled) ?(\S+)?/)
  if (step && !out.step) {
    const verb = step.m[1].replace(/:$/, '')
    const name = (step.m[2] ?? '').replace(/-\d[\w.]*-.*\.whl$|\.tar\.gz$|[<>=!~].*$/, '').replace(/,$/, '')
    out.step = verb === 'Installing collected packages' ? 'Installing packages' : verb === 'Using cached' ? `Using cached ${name}` : name && !/^\d/.test(name) ? `${verb} ${name}` : verb
  }
  const finished = last(lines, /^(Successfully (installed|downloaded|built) |Installed \d+ packages? in |Audited \d+ packages? in |Resolved \d+ packages? in .*\n?$)/)
  if (finished && !/^Resolved/.test(finished.m[1])) {
    out.finished = true
    out.finishedAt = finished.i
  }
  const error = last(lines, /^(?:ERROR|error): (.+)$|^\s*× (.+)$/)
  if (error) {
    out.error = (error.m[1] ?? error.m[2]).trim()
    out.errorAt = error.i
  }
  return out
}

const NPM_STAGE: Record<string, string> = {
  idealTree: 'Resolving packages',
  buildIdealTree: 'Resolving packages',
  fetchMetadata: 'Resolving packages',
  reify: 'Installing packages',
  reifyNode: 'Installing packages',
  extract: 'Downloading packages',
  fetch: 'Downloading packages',
  build: 'Building packages',
  preinstall: 'Running scripts',
  install: 'Running scripts',
  postinstall: 'Running scripts',
  audit: 'Auditing'
}

function readNode(lines: string[], tool: string): Found {
  const out: Found = {}
  // pnpm counts what it resolved, and how much of that is in place.
  const pnpm = last(lines, /^Progress: resolved (\d+), reused (\d+), downloaded (\d+), added (\d+)(, done)?/)
  if (pnpm) {
    const resolved = Number(pnpm.m[1])
    const added = Number(pnpm.m[4])
    out.items = { done: added, total: resolved, noun: 'packages' }
    out.fraction = resolved > 0 ? added / resolved : null
    out.barred = true
    out.step = pnpm.m[5] ? 'Linking' : Number(pnpm.m[3]) > 0 ? 'Downloading packages' : 'Resolving packages'
  }
  // Yarn classic's four stages, and the bar of the stage it is in.
  const stage = last(lines, /^\[(\d)\/(\d)\] (.+?)\.{0,3}$/)
  if (stage) {
    const n = Number(stage.m[1])
    const of = Number(stage.m[2])
    const bar = last(lines, /\[[#-]+\] (\d+)\/(\d+)/)
    const inner = bar && bar.i > stage.i ? Number(bar.m[1]) / Math.max(1, Number(bar.m[2])) : 0
    out.fraction = (n - 1 + inner) / of
    out.items = { done: n - 1, total: of, noun: 'stages' }
    out.barred = true
    out.step = stage.m[3].replace(/\.+$/, '')
  }
  // npm 6 and earlier: a bar of #s with the stage beside it.
  const old = last(lines, /^\[([#.\s]{8,})\]\s*[\\|/-]?\s*(\w+)(?::([@\w./-]+))?/)
  if (old && !pnpm && !stage) {
    const inner = old.m[1]
    out.fraction = (inner.match(/#/g) ?? []).length / inner.length
    out.barred = true
    out.step = NPM_STAGE[old.m[2]] ?? null
  }
  if (!out.step) {
    const timing = last(lines, /\b(idealTree|buildIdealTree|reify|reifyNode|fetchMetadata|extract|preinstall|postinstall|audit)\b(?::([@\w./-]+))?/)
    if (timing) out.step = NPM_STAGE[timing.m[1]] ?? null
  }
  if (tool === 'bun') {
    const resolving = last(lines, /^(Resolving dependencies|Resolved, downloaded and extracted \[(\d+)\]|Saved lockfile)/)
    if (resolving) out.step = resolving.m[2] ? `Extracted ${resolving.m[2]} packages` : resolving.m[1]
  }
  const finished = last(lines, /^(?:added|removed|changed|up to date|audited) .*\bin [\d.]+m?s$|^Done in [\d.]+m?s|^✨\s+Done in|^\s*\d+ packages? installed \[|^YN0000: · Done|^➤ YN0000: · Done|^Already up[- ]to[- ]date/)
  if (finished) {
    out.finished = true
    out.finishedAt = finished.i
  }
  // npm's first error line is its code ("npm error code E404"); the next says what happened.
  const errors = lines.map((line, i) => ({ m: /^npm (?:ERR!|error) (.+)$/.exec(line), i })).filter((x) => x.m && !/^(?:code|errno|A complete log|Log files|syscall)\b/.test(x.m[1]))
  const other = last(lines, /^\s*(?:ERR_PNPM_\w+|ERROR)\s+(.+)$|^error (.+)$|^error: (.+)$|^➤ YN0001: (.+)$/)
  if (errors.length > 0) {
    out.error = errors[0].m![1].trim()
    out.errorAt = errors.at(-1)!.i
  } else if (other) {
    out.error = (other.m[1] ?? other.m[2] ?? other.m[3] ?? other.m[4]).trim()
    out.errorAt = other.i
  }
  return out
}

function readCargo(lines: string[]): Found {
  const out: Found = {}
  const bar = last(lines, /^\s*Building \[[=> ]*\] (\d+)\/(\d+): (.+)$/)
  if (bar) {
    out.items = { done: Number(bar.m[1]), total: Number(bar.m[2]), noun: 'crates' }
    out.fraction = Number(bar.m[1]) / Number(bar.m[2])
    out.barred = true
    out.step = `Compiling ${bar.m[3].split(',')[0].trim()}`
  }
  const step = last(lines, /^\s+(Compiling|Downloaded|Downloading|Updating|Checking|Installing|Fetching|Locking|Adding|Documenting|Linking) (.+?)(?: v[\d.]+.*)?$/)
  if (step && (!bar || step.i > bar.i)) out.step = step.m[1] === 'Downloaded' ? `Downloaded ${step.m[2].split(' ')[0]}` : `${step.m[1]} ${step.m[2].split(' ')[0]}`
  const finished = last(lines, /^\s+Finished\s+|^\s+Installed package |^\s+Replaced package /)
  if (finished) {
    out.finished = true
    out.finishedAt = finished.i
  }
  const error = last(lines, /^error(?:\[E\d+\])?: (.+)$/)
  if (error) {
    // The last error says why it stopped ("could not compile"); the first says what is wrong.
    const first = lines.findIndex((line) => /^error(?:\[E\d+\])?: /.test(line))
    out.error = /^error(?:\[E\d+\])?: (.+)$/.exec(lines[first])![1]
    out.errorAt = error.i
  }
  return out
}

function readBrew(lines: string[]): Found {
  const out: Found = {}
  const hashes = last(lines, /^#+[#\s]*\s(\d{1,3}(?:\.\d)?)%$/)
  const step = last(lines, /^==> (Downloading|Fetching|Pouring|Installing|Upgrading|Verifying|Caveats|Summary|Running|Cleaning|Tapping|Updating Homebrew)(.*)$/)
  if (hashes && (!step || hashes.i > step.i)) {
    out.fraction = Number(hashes.m[1]) / 100
    out.barred = true
  }
  if (step) {
    const rest = step.m[2].trim()
    // ghcr.io/v2/homebrew/core/<name>/blobs/sha256:… and …/<name>/manifests/<version>: the formula's name.
    const ghcr = /\/([\w@.+-]+)\/(?:blobs|manifests)\//.exec(rest)
    const what = ghcr ? ghcr[1] : /^https?:\/\//.test(rest) ? (rest.split('/').filter(Boolean).at(-1) ?? '') : rest
    const clean = what.replace(/--[\d._]+.*\.bottle.*$/, '').replace(/^(dependencies for |dependency: )/, '')
    out.step = clean && !/^(Formulae|Casks)$/.test(clean) ? `${step.m[1]} ${clean}`.slice(0, 60) : step.m[1]
  }
  const finished = last(lines, /^🍺\s+\S|^==> Summary/)
  if (finished) {
    out.finished = true
    out.finishedAt = finished.i
  }
  const error = last(lines, /^Error: (.+)$/)
  if (error) {
    out.error = error.m[1]
    out.errorAt = error.i
  }
  return out
}

function readCopy(lines: string[], tool: string): Found {
  const out: Found = {}
  if (tool === 'rsync') {
    const row = last(lines, /^\s*([\d,]+)\s+(\d{1,3})%\s+([\d.]+)([kMG]?B)\/s\s+(\d+:\d{2}:\d{2})(?:\s+\(xfr#(\d+), (?:to-chk|ir-chk)=(\d+)\/(\d+)\))?/)
    if (row) {
      out.rate = toBytes(row.m[3], row.m[4])
      out.barred = true
      // --info=progress2 counts the whole transfer on every line, so its percentage is the one; with
      // --progress a line's percentage is its file's, and the files checked off say how far overall.
      const overall = row.m[6] !== undefined
      const checked = overall ? null : last(lines, /\(xfr#\d+, (?:to-chk|ir-chk)=(\d+)\/(\d+)\)/)
      if (overall) {
        out.fraction = Number(row.m[2]) / 100
        out.eta = parseDuration(row.m[5])
        out.items = { done: Number(row.m[8]) - Number(row.m[7]), total: Number(row.m[8]), noun: 'files' }
      } else if (checked) {
        const total = Number(checked.m[2])
        const done = total - Number(checked.m[1])
        out.items = { done, total, noun: 'files' }
        // Between files, the one in flight counts for its part.
        const current = checked.i < row.i ? Number(row.m[2]) / 100 : 0
        out.fraction = total > 0 ? Math.min(1, (done + current) / total) : null
      } else {
        out.fraction = Number(row.m[2]) / 100
        out.eta = parseDuration(row.m[5])
      }
    }
    const error = last(lines, /^rsync(?: error)?: (.+)$/)
    if (error) {
      out.error = error.m[1]
      out.errorAt = error.i
    }
  }
  if (tool === 'scp') {
    const row = last(lines, /^(\S.*?)\s+(\d{1,3})%\s+([\d.]+)([KMGT]?B)\s+([\d.]+)([KMGT]?B)\/s\s+(\d+:\d+(?::\d+)?|--:--)\s*(ETA)?/)
    if (row) {
      out.fraction = Number(row.m[2]) / 100
      out.barred = true
      out.rate = toBytes(row.m[5], row.m[6])
      out.eta = row.m[8] ? parseDuration(row.m[7]) : null
      out.step = `Copying ${row.m[1].trim()}`
    }
  }
  if (tool === 'aws') {
    const row = last(lines, /Completed ([\d.]+) (\w+)\/~?([\d.]+) (\w+) \(([\d.]+) (\w+)\/s\) with (\d+) file\(s\) remaining/)
    if (row) {
      const done = toBytes(row.m[1], row.m[2]) ?? 0
      const total = toBytes(row.m[3], row.m[4]) ?? 0
      out.bytes = { done, total }
      out.fraction = total > 0 ? done / total : null
      out.rate = toBytes(row.m[5], row.m[6])
      out.barred = true
    }
    const error = last(lines, /^(?:upload|download|copy) failed: (.+)$|^fatal error: (.+)$/)
    if (error) {
      out.error = error.m[1] ?? error.m[2]
      out.errorAt = error.i
    }
  }
  if (tool === 'rclone') {
    const row = last(lines, /^Transferred:\s+([\d.]+) ?(\w+) \/ ([\d.]+) ?(\w+), (\d{1,3})%, ([\d.]+) ?(\w+)\/s, ETA (\S+)/)
    if (row) {
      out.bytes = { done: toBytes(row.m[1], row.m[2]) ?? 0, total: toBytes(row.m[3], row.m[4]) }
      out.fraction = Number(row.m[5]) / 100
      out.rate = toBytes(row.m[6], row.m[7])
      out.eta = parseDuration(row.m[8])
      out.barred = true
    }
  }
  return out
}

function readTqdm(lines: string[]): Found {
  const out: Found = {}
  const tq = String.raw`(\d{1,3})%\|[^|]*\|\s*([\d.]+)([kMGTP]?)\/([\d.]+)([kMGTP]?)\s*\[([\d:]+)<([\d:?]+)(?:,\s*([^\]]+))?\]`
  const files = last(lines, new RegExp(String.raw`^Fetching (\d+) files:\s+${tq}`))
  const file = last(lines, new RegExp(String.raw`^(?!Fetching \d+ files)(.*?):?\s+${tq}`))
  if (file) {
    const [, name, pct, done, doneUnit, total, totalUnit, , left, speed] = file.m
    out.fraction = Number(pct) / 100
    out.barred = true
    if (doneUnit || totalUnit) out.bytes = { done: toBytes(done, doneUnit || 'B') ?? 0, total: toBytes(total, totalUnit || 'B') }
    out.eta = left === '?' ? null : parseDuration(left)
    const rate = speed ? new RegExp(`${SIZE}/s`).exec(speed) : null
    if (rate) out.rate = toBytes(rate[1], rate[2])
    if (name.trim()) out.step = `Downloading ${name.trim()}`
  }
  if (files) {
    // Groups after the file count: percent, done, its unit, total, its unit, elapsed, left, speed.
    const total = Number(files.m[1])
    const done = Number(files.m[3])
    out.items = { done, total, noun: 'files' }
    // The file in flight counts for its part when its own bar is newer.
    const current = file && file.i > files.i ? (out.fraction ?? 0) : 0
    out.fraction = total > 0 ? Math.min(1, (done + current) / total) : null
    out.barred = true
    out.eta = files.m[8] === '?' ? (out.eta ?? null) : parseDuration(files.m[8])
  }
  return out
}

function readVideo(lines: string[]): Found {
  const out: Found = {}
  const row = last(lines, new RegExp(String.raw`^\[download\]\s+([\d.]+)% of\s+~?\s*${SIZE}(?: at\s+(?:${SIZE}\/s|Unknown speed))?(?: ETA\s+(\S+))?(?: in (\S+))?`))
  if (row) {
    const total = toBytes(row.m[2], row.m[3])
    out.fraction = Number(row.m[1]) / 100
    out.barred = true
    out.bytes = total ? { done: (total * Number(row.m[1])) / 100, total } : null
    if (row.m[4]) out.rate = toBytes(row.m[4], row.m[5])
    if (row.m[6] && row.m[6] !== 'Unknown') out.eta = parseDuration(row.m[6])
    if (row.m[7]) {
      out.finished = true
      out.finishedAt = row.i
    }
  }
  const error = last(lines, /^ERROR: (.+)$/)
  if (error) {
    out.error = error.m[1]
    out.errorAt = error.i
  }
  return out
}

function readXcode(lines: string[]): Found {
  const out: Found = {}
  const counted = last(lines, /^\[(\d+)\/(\d+)\] (.+)$/)
  if (counted) {
    out.items = { done: Number(counted.m[1]), total: Number(counted.m[2]), noun: 'steps' }
    out.fraction = Number(counted.m[1]) / Number(counted.m[2])
    out.barred = true
    out.step = counted.m[3].slice(0, 60)
  }
  const step = last(lines, /^(?:Fetching|Fetched|Computing version for|Creating working copy for|Working copy of|Resolve Package Graph|Resolved source packages|CompileSwift|CompileC|Ld|CodeSign|ProcessInfoPlistFile|SwiftDriver|Building for)\b(.*)$/)
  if (step && (!counted || step.i > counted.i)) {
    const line = lines[step.i]
    const url = /(https?:\/\/\S+|git@\S+)/.exec(line)
    out.step = url ? `${line.split(' ')[0]} ${url[1].replace(/\.git$/, '').split(/[/:]/).pop()}` : line.split(/\s+/).slice(0, 3).join(' ').slice(0, 60)
  }
  const finished = last(lines, /^\*\* (BUILD|ARCHIVE|TEST|CLEAN) SUCCEEDED \*\*|^Build complete!|^resolved source packages|^Resolved source packages:/i)
  if (finished) {
    out.finished = true
    out.finishedAt = finished.i
  }
  const error = last(lines, /^\*\* (?:BUILD|ARCHIVE|TEST) FAILED \*\*$|^(?:.*: )?error: (.+)$/)
  if (error) {
    out.error = error.m[1] ?? 'The build failed'
    out.errorAt = error.i
  }
  return out
}

function readMisc(lines: string[], tool: string): Found {
  const out: Found = {}
  if (tool === 'apt' || tool === 'apt-get') {
    const row = last(lines, /^Progress: \[\s*(\d{1,3})%\]/)
    if (row) {
      out.fraction = Number(row.m[1]) / 100
      out.barred = true
    }
    const step = last(lines, /^(Get:\d+|Unpacking|Setting up|Preparing to unpack|Selecting previously unselected package) ?(\S+)?/)
    if (step) out.step = step.m[1].startsWith('Get') ? 'Downloading packages' : `${step.m[1]} ${(step.m[2] ?? '').replace(/:.*$/, '')}`.trim()
    const error = last(lines, /^E: (.+)$/)
    if (error) {
      out.error = error.m[1]
      out.errorAt = error.i
    }
  }
  if (tool === 'go') {
    const downloads = lines.filter((line) => /^go: downloading /.test(line))
    if (downloads.length > 0) out.step = `Downloading ${downloads.at(-1)!.split(' ')[2]?.split('/').pop() ?? 'modules'}`
    const error = last(lines, /^go: (.*(?:error|cannot|not found|unknown revision|invalid).*)$/i)
    if (error) {
      out.error = error.m[1]
      out.errorAt = error.i
    }
  }
  if (tool === 'gem' || tool === 'bundle' || tool === 'pod' || tool === 'composer') {
    const step = last(lines, /^\s*-?\s*(Fetching|Installing|Downloading|Analyzing|Generating|Using|Locking|Updating) ([\w./-]+)?/)
    if (step) out.step = `${step.m[1]}${step.m[2] ? ` ${step.m[2]}` : ''}`
    const finished = last(lines, /^Bundle complete!|^Pod installation complete!|^Successfully installed |^Generating (?:optimized )?autoload files|^\d+ gems? installed/)
    if (finished) {
      out.finished = true
      out.finishedAt = finished.i
    }
    const error = last(lines, /^ERROR: (.+)$|^\[!\] (.+)$|^\s*(Your requirements could not be resolved.*)$/)
    if (error) {
      out.error = error.m[1] ?? error.m[2] ?? error.m[3]
      out.errorAt = error.i
    }
  }
  if (tool === 'conda' || tool === 'mamba') {
    const row = last(lines, /^(\S+)\s*\|\s*([\d.]+ \w+)\s*\|\s*[#\s]*\|\s*(\d{1,3})%/)
    if (row) {
      out.fraction = Number(row.m[3]) / 100
      out.barred = true
      out.step = `Downloading ${row.m[1]}`
    }
  }
  return out
}

/** "3.1 MB/12 MB", or "4.1/13.7 MB" with one unit for both; never a speed ("4 MB/s"). */
function sizesIn(line: string): { done: number; total: number } | null {
  const two = new RegExp(String.raw`${SIZE}\s?\/\s?${SIZE}(?!\/s)`).exec(line)
  if (two) {
    const done = toBytes(two[1], two[2])
    const total = toBytes(two[3], two[4])
    return done !== null && total ? { done, total } : null
  }
  const shared = /(\d[\d,]*(?:\.\d+)?)\s?\/\s?(\d[\d,]*(?:\.\d+)?)\s?([kKMGTP]i?B)\b(?!\/s)/.exec(line)
  if (!shared) return null
  const done = toBytes(shared[1], shared[3])
  const total = toBytes(shared[2], shared[3])
  return done !== null && total ? { done, total } : null
}

/** Any tool: a percentage, a drawn bar, a count, sizes, a speed, an ETA, and lines that plainly fail. */
function readGeneric(lines: string[]): Found {
  const out: Found = {}
  const tail = lines.slice(-12)
  for (let i = tail.length - 1; i >= 0 && out.fraction === undefined; i--) {
    const line = tail[i]
    const fill = barFill(line)
    const pct = /(?:^|[\s([|])(\d{1,3}(?:\.\d+)?)\s?%(?![\w%])/.exec(line)
    if (pct && Number(pct[1]) <= 100) {
      out.fraction = Number(pct[1]) / 100
      out.barred = fill !== null
    } else if (fill !== null) {
      out.fraction = fill
      out.barred = true
    }
    const count = /[[(](\d+)\s?\/\s?(\d+)[\])]/.exec(line)
    if (count && Number(count[2]) > 0 && Number(count[1]) <= Number(count[2])) {
      out.items = { done: Number(count[1]), total: Number(count[2]), noun: 'steps' }
      if (out.fraction === undefined) {
        out.fraction = Number(count[1]) / Number(count[2])
        out.barred = true
      }
    }
    const amounts = sizesIn(line)
    if (amounts) {
      out.bytes = amounts
      if (out.fraction === undefined) out.fraction = clamp(amounts.done / amounts.total)
    }
    const rate = new RegExp(String.raw`${SIZE}\s?\/s\b`).exec(line)
    if (rate) out.rate ??= toBytes(rate[1], rate[2])
    const eta = /\beta:?\s+([\d:hms.]+)|([\d:]+)\s+ETA\b|\bETA:?\s+([\d:hms.]+)|<([\d:]+),/i.exec(line)
    if (eta) out.eta ??= parseDuration(eta[1] ?? eta[2] ?? eta[3] ?? eta[4])
  }
  if (out.fraction === undefined) delete out.fraction
  const error = last(lines, /^(?:error|fatal|ERROR|FATAL|Error)(?:\[[^\]]+\])?:\s*(.+)$|^(?:\S+: )?(?:command not found: (\S+)|(\S+): command not found)$/)
  if (error) {
    out.error = error.m[1] ?? (error.m[2] ?? error.m[3] ? `${error.m[2] ?? error.m[3]}: command not found` : null)
    out.errorAt = error.i
  }
  return out
}

/** The last line asks for something typed: a password, a passphrase, a yes or no. */
function readAsking(lines: string[]): string | null {
  const line = lines.at(-1)?.trim() ?? ''
  if (!line) return null
  if (line.length > 160) return null
  if (/\b(?:password|passphrase|passcode)\b.*:$/i.test(line)) return 'Waiting for a password'
  if (/^Username for '.+':$/.test(line)) return 'Waiting for a username'
  if (/\(yes\/no(?:\/\[fingerprint\])?\)\??$/i.test(line) || /\[[yY](?:es)?\/[nN]o?\]\??\s*:?$/.test(line) || /\(\[?[yY]\]?\/\[?[nN]\]?\)\??\s*:?$/.test(line)) return 'Waiting for a yes or no'
  if (/press (?:\[?enter\]?|return|any key)/i.test(line)) return 'Waiting for a key'
  if (/^Ok to proceed\? \(y\)\s*$/.test(line)) return 'Waiting for a yes or no'
  return null
}

const SPECIFIC: Record<string, (lines: string[], tool: string) => Found> = {
  git: (lines) => readGit(lines, false),
  gh: (lines) => readGit(lines, false),
  'git-push': (lines) => readGit(lines, true),
  curl: readCurl,
  wget: readWget,
  aria2c: readGeneric,
  docker: readDocker,
  podman: readDocker,
  ollama: readOllama,
  pip: readPip,
  pip3: readPip,
  uv: readPip,
  poetry: readPip,
  pipx: readPip,
  npm: readNode,
  pnpm: readNode,
  yarn: readNode,
  bun: readNode,
  cnpm: readNode,
  cargo: readCargo,
  brew: readBrew,
  rsync: readCopy,
  scp: readCopy,
  aws: readCopy,
  rclone: readCopy,
  gsutil: readGeneric,
  'huggingface-cli': readTqdm,
  hf: readTqdm,
  'yt-dlp': readVideo,
  'youtube-dl': readVideo,
  xcodebuild: readXcode,
  swift: readXcode,
  apt: readMisc,
  'apt-get': readMisc,
  go: readMisc,
  gem: readMisc,
  bundle: readMisc,
  pod: readMisc,
  composer: readMisc,
  conda: readMisc,
  mamba: readMisc
}

/** How many lines from the bottom are read: enough for docker's layer list, little enough to stay cheap. */
const READ_LINES = 160

/**
 * How far along a command is, from what it has printed (`lines`, as the
 * screen shows them: `plainLines` for raw output). `tool` picks the reader
 * that knows its output; `push` says a git command sends rather than fetches.
 */
export function readProgress(lines: string[], tool?: string, options: { push?: boolean } = {}): Reading {
  const tail = lines.length > READ_LINES ? lines.slice(-READ_LINES) : lines
  const key = tool === 'git' && options.push ? 'git-push' : (tool ?? '')
  const specific = SPECIFIC[key]?.(tail, key) ?? {}
  // A tool with a reader of its own counts by its own rules; the generic reader only fills gaps, and finds
  // what the tool's reader doesn't know to look for (a pip that died on `error: …`).
  const generic = readGeneric(tail)
  const keepOwn = SPECIFIC[key] !== undefined && specific.fraction !== undefined
  const pick = <K extends keyof Reading>(k: K): Reading[K] | undefined => (specific[k] !== undefined && specific[k] !== null ? specific[k] : keepOwn && (k === 'fraction' || k === 'barred') ? specific[k] : generic[k]) as Reading[K] | undefined
  const fraction = pick('fraction')
  let error = specific.error ?? generic.error ?? null
  const errorAt = specific.error ? (specific.errorAt ?? -1) : (generic.errorAt ?? -1)
  // An error the tool recovered from (a retry that worked) is behind its own finish line.
  if (error && specific.finished && (specific.finishedAt ?? -1) > errorAt) error = null
  return {
    fraction: fraction === undefined || fraction === null ? null : clamp(fraction),
    bytes: pick('bytes') ?? null,
    items: pick('items') ?? null,
    rate: pick('rate') ?? null,
    eta: pick('eta') ?? null,
    step: specific.step ?? null,
    finished: specific.finished ?? false,
    error: error ? error.slice(0, 200) : null,
    asking: readAsking(tail),
    barred: Boolean(fraction !== undefined && fraction !== null && (pick('barred') ?? false))
  }
}
