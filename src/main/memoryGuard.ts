import { execFile } from 'node:child_process'
import { totalmem } from 'node:os'
import { app, Notification } from 'electron'
import { logCrash } from './crashGuard'

/**
 * Keeps what Eaon starts from taking the Mac down with it.
 *
 * macOS charges every process Eaon starts to Eaon: the agent's commands,
 * worker jobs, terminal sessions and whatever those start in turn. On
 * 2026-12-02 an agent started a Chromium build with `nohup … &` inside
 * run_command. The shell returned at once, so Eaon forgot it, and the build's
 * compilers grew to 27.7 GB on a 24 GB Mac until the system froze and had to
 * be restarted. Nothing in Eaon watched memory, and a detached build is not
 * even a descendant of Eaon any more: it is reparented to launchd.
 *
 * So, every few seconds:
 * - Eaon's family is measured: its own descendants, plus every process group
 *   its agent ever started (`trackProcessGroup`; a detached build keeps its
 *   group), plus their descendants.
 * - On macOS memory is the physical footprint `top` reports, the number the
 *   Force Quit window shows (compressed memory included, clean file-backed
 *   pages such as a mapped model excluded). It is read only when the cheap
 *   `ps` reading or the kernel's pressure level says it may matter.
 * - If the family passes `HARD_CAP` of physical memory, or the kernel reports
 *   critical pressure while the family holds a large share, the heaviest
 *   killable unit is stopped (SIGTERM, then SIGKILL a few seconds later),
 *   logged to crashes.log, and the user is told what was stopped and why.
 *
 * Killable units are an agent's command or job (its whole process group and
 * descendants), a job running inside a terminal (the shell itself stays), and
 * any other program Eaon started directly, such as llama-server. Eaon's own
 * Electron processes are never killed here.
 */

/** Share of physical memory Eaon's family may use before something is stopped. */
export const HARD_CAP = 0.75
/** Under critical pressure, the family must hold at least this share for Eaon to act. */
export const CRITICAL_SHARE = 0.35
/** A unit smaller than this share is not worth killing; the memory is elsewhere. */
export const MIN_VICTIM_SHARE = 0.04
const TICK_MS = 5_000
const COOLDOWN_MS = 20_000
const KILL_GRACE_MS = 4_000

export interface ProcRow {
  pid: number
  ppid: number
  pgid: number
  /** Kilobytes: RSS from ps, replaced by the footprint from top when that is read. */
  kb: number
  comm: string
}

/** One unit the guard may stop. */
export interface Unit {
  label: string
  pids: number[]
  /** A process group to signal as a whole, for an agent command. */
  pgid?: number
  kb: number
}

export interface Reading {
  /** 1 normal, 2 warning, 4 critical (kern.memorystatus_vm_pressure_level); 0 unknown. */
  pressure: number
  totalKb: number
  familyKb: number
  units: Unit[]
}

export type Decision = { kill: Unit; reason: string } | { kill: null; reason: string | null }

/* ----------------------------------------------------------- parsing */

/** `ps -axo pid=,ppid=,pgid=,rss=,comm=` lines. */
export function parsePs(text: string): ProcRow[] {
  const rows: ProcRow[] = []
  for (const line of text.split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/.exec(line)
    if (m) rows.push({ pid: +m[1], ppid: +m[2], pgid: +m[3], kb: +m[4], comm: m[5].trim() })
  }
  return rows
}

/** top's MEM column ("1200K", "43M+", "2.1G") in kilobytes; null if it is not one. */
export function parseMem(value: string): number | null {
  const m = /^([\d.]+)([BKMGT])?[+-]?$/.exec(value.trim())
  if (!m) return null
  const n = parseFloat(m[1])
  const scale = { B: 1 / 1024, K: 1, M: 1024, G: 1024 ** 2, T: 1024 ** 3 }[(m[2] ?? 'B') as 'B' | 'K' | 'M' | 'G' | 'T']
  return Math.round(n * scale)
}

/** `top -l 1 -stats pid,mem` output as pid → footprint in kilobytes. */
export function parseTop(text: string): Map<number, number> {
  const out = new Map<number, number>()
  for (const line of text.split('\n')) {
    const m = /^\s*(\d+)\s+(\S+)\s*$/.exec(line)
    if (!m) continue
    const kb = parseMem(m[2])
    if (kb !== null) out.set(+m[1], kb)
  }
  return out
}

/* ----------------------------------------------------------- the family */

const isShell = (comm: string): boolean => /(^|\/)-?(ba|z|fi|k|tc|da|c)?sh$/.test(comm)

function childrenOf(rows: ProcRow[]): Map<number, ProcRow[]> {
  const kids = new Map<number, ProcRow[]>()
  for (const row of rows) {
    if (row.pid === row.ppid) continue
    const list = kids.get(row.ppid)
    if (list) list.push(row)
    else kids.set(row.ppid, [row])
  }
  return kids
}

function subtree(roots: number[], kids: Map<number, ProcRow[]>, skip: Set<number>): Set<number> {
  const seen = new Set<number>()
  const stack = [...roots]
  while (stack.length) {
    const pid = stack.pop()!
    if (seen.has(pid) || skip.has(pid)) continue
    seen.add(pid)
    for (const kid of kids.get(pid) ?? []) stack.push(kid.pid)
  }
  return seen
}

/**
 * Splits Eaon's family into the units the guard may stop, heaviest first.
 * `own` are Eaon's Electron processes (counted, never killed); `tracked` are
 * the process groups the agent started, with what they ran.
 */
export function unitsOf(rows: ProcRow[], rootPid: number, own: Set<number>, tracked: Map<number, string>): { familyKb: number; units: Unit[] } {
  const byPid = new Map(rows.map((row) => [row.pid, row]))
  const kids = childrenOf(rows)
  const claimed = new Set<number>([rootPid])
  const units: Unit[] = []
  const sum = (pids: Iterable<number>): number => {
    let kb = 0
    for (const pid of pids) kb += byPid.get(pid)?.kb ?? 0
    return kb
  }

  // An agent's command or job: its group and everything under it, wherever it was reparented.
  for (const [pgid, label] of tracked) {
    const members = rows.filter((row) => row.pgid === pgid && !own.has(row.pid)).map((row) => row.pid)
    if (members.length === 0) continue
    const pids = [...subtree(members, kids, own)].filter((pid) => !claimed.has(pid))
    pids.forEach((pid) => claimed.add(pid))
    if (pids.length) units.push({ label, pids, pgid, kb: sum(pids) })
  }

  // Everything else Eaon started directly: a terminal's jobs, llama-server, an MCP server.
  for (const child of kids.get(rootPid) ?? []) {
    if (own.has(child.pid) || claimed.has(child.pid)) continue
    if (isShell(child.comm)) {
      claimed.add(child.pid)
      for (const job of kids.get(child.pid) ?? []) {
        const pids = [...subtree([job.pid], kids, own)].filter((pid) => !claimed.has(pid))
        pids.forEach((pid) => claimed.add(pid))
        if (pids.length) units.push({ label: `${baseName(job.comm)} (in a terminal)`, pids, kb: sum(pids) })
      }
    } else {
      const pids = [...subtree([child.pid], kids, own)].filter((pid) => !claimed.has(pid))
      pids.forEach((pid) => claimed.add(pid))
      if (pids.length) units.push({ label: baseName(child.comm), pids, kb: sum(pids) })
    }
  }

  const family = new Set<number>([...subtree([rootPid], kids, new Set()), ...claimed, ...own])
  units.sort((a, b) => b.kb - a.kb)
  return { familyKb: sum(family), units }
}

const baseName = (comm: string): string => comm.split('/').pop() || comm

/* ----------------------------------------------------------- deciding */

export const gb = (kb: number): string => `${(kb / 1024 ** 2).toFixed(1)} GB`

/** Whether to stop something now, and what. Pure, so the thresholds are tested. */
export function decide(reading: Reading): Decision {
  const { pressure, totalKb, familyKb, units } = reading
  const share = familyKb / totalKb
  let reason: string | null = null
  if (share >= HARD_CAP) reason = `Eaon and what it started were using ${gb(familyKb)} of ${gb(totalKb)} memory`
  else if (pressure >= 4 && share >= CRITICAL_SHARE) reason = `the Mac was running out of memory and Eaon and what it started held ${gb(familyKb)}`
  if (!reason) return { kill: null, reason: null }
  const victim = units[0]
  if (!victim || victim.kb / totalKb < MIN_VICTIM_SHARE) return { kill: null, reason: `${reason}, but no single process Eaon started is large enough to stop` }
  return { kill: victim, reason }
}

/* ----------------------------------------------------------- tracking */

const tracked = new Map<number, string>()

/**
 * Records a process group the agent started (the pid of a `detached` spawn),
 * so the guard keeps measuring it after the shell returns: a `nohup … &`
 * build outlives its shell in the same group. Forgotten once the group is empty.
 */
export function trackProcessGroup(pgid: number | undefined, command: string): void {
  if (!pgid || process.platform === 'win32') return
  const oneLine = command.replace(/\s+/g, ' ').trim()
  tracked.set(pgid, oneLine.length > 80 ? `${oneLine.slice(0, 77)}…` : oneLine)
}

/** For tests. */
export function trackedGroups(): Map<number, string> {
  return tracked
}

/* ----------------------------------------------------------- running */

const run = (file: string, args: string[], timeout: number): Promise<string> =>
  new Promise((resolve) => {
    execFile(file, args, { timeout, maxBuffer: 16 * 1024 * 1024, windowsHide: true }, (error, stdout) => resolve(error && !stdout ? '' : stdout))
  })

function signalUnit(unit: Unit, signal: NodeJS.Signals): void {
  if (unit.pgid) {
    try {
      process.kill(-unit.pgid, signal)
    } catch {
      /* group gone */
    }
  }
  for (const pid of unit.pids) {
    try {
      process.kill(pid, signal)
    } catch {
      /* already gone */
    }
  }
}

let installed = false

export function installMemoryGuard(): void {
  if (installed || process.platform === 'win32') return
  installed = true
  const totalKb = Math.round(totalmem() / 1024)
  const darwin = process.platform === 'darwin'
  let busy = false
  let lastKill = 0

  const tick = async (): Promise<void> => {
    if (busy) return
    busy = true
    try {
      const [ps, level] = await Promise.all([
        run('/bin/ps', ['-axo', 'pid=,ppid=,pgid=,rss=,comm='], 4_000),
        darwin ? run('/usr/sbin/sysctl', ['-n', 'kern.memorystatus_vm_pressure_level'], 2_000) : Promise.resolve('')
      ])
      const rows = parsePs(ps)
      if (rows.length === 0) return
      const pressure = parseInt(level, 10) || 0
      const live = new Set(rows.map((row) => row.pgid))
      for (const pgid of tracked.keys()) if (!live.has(pgid)) tracked.delete(pgid)

      const own = new Set(app.getAppMetrics().map((metric) => metric.pid))
      let { familyKb, units } = unitsOf(rows, process.pid, own, tracked)
      // RSS is cheap but wrong both ways (it counts a mapped model, it misses
      // compressed memory), so it only decides whether to read the footprint.
      const worth = familyKb / totalKb >= HARD_CAP * 0.6 || pressure >= 2
      if (!worth) return
      if (darwin) {
        const footprint = parseTop(await run('/usr/bin/top', ['-l', '1', '-stats', 'pid,mem'], 8_000))
        if (footprint.size > 0) {
          for (const row of rows) row.kb = footprint.get(row.pid) ?? row.kb
          ;({ familyKb, units } = unitsOf(rows, process.pid, own, tracked))
        }
      }
      if (Date.now() - lastKill < COOLDOWN_MS) return
      const decision = decide({ pressure, totalKb, familyKb, units })
      if (!decision.reason) return
      const top = units
        .slice(0, 5)
        .map((unit) => `${gb(unit.kb)} ${unit.label}`)
        .join('; ')
      if (!decision.kill) {
        logCrash('memory guard', `${decision.reason}. Largest: ${top || 'none'}`)
        lastKill = Date.now()
        return
      }
      const victim = decision.kill
      lastKill = Date.now()
      logCrash('memory guard', `${decision.reason}; stopped "${victim.label}" (${gb(victim.kb)}, ${victim.pids.length} processes). Largest: ${top}`)
      signalUnit(victim, 'SIGTERM')
      setTimeout(() => signalUnit(victim, 'SIGKILL'), KILL_GRACE_MS).unref()
      if (Notification.isSupported()) {
        new Notification({
          title: 'Eaon stopped a process to keep your Mac running',
          body: `"${victim.label}" was using ${gb(victim.kb)} and ${darwin ? 'macOS' : 'the system'} was running out of memory.`
        }).show()
      }
    } catch (error) {
      logCrash('memory guard: tick failed', error)
    } finally {
      busy = false
    }
  }

  setInterval(() => void tick(), TICK_MS).unref()
}
