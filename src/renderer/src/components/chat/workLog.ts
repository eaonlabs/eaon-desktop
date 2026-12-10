import type { ChatMessage, ChatToolPart } from '@shared/types'
import { activitySummary, type ActivityCall } from '../agent/Activity'
import type { FileChange } from '../agent/FilesChanged'
import { changeCounts, partEdits } from '../chatCode/changes/build'
import { livePhrase, pluginLine, type PluginApp, type PluginStep } from './pluginSteps'

/**
 * A reply as a work log, the way Chat lays it out: its sentences, each
 * thought on a line of its own, and between them each run of tool calls
 * folded to one line of what it did — "Read 2 files and ran 1 command",
 * "Changed 1 file" — that opens into the calls. In a worker's thread its
 * cards and events (a routine set up, a job handed on) are items of their
 * own. Kept free of React so the test harness can run it.
 */

export type LogItem =
  | { kind: 'text'; key: string; text: string }
  | { kind: 'thought'; key: string; text: string }
  | { kind: 'tools'; key: string; parts: ChatToolPart[] }
  /** A call whose result is something to look at, not a line: a swarm's agents, a generated picture. */
  | { kind: 'own'; key: string; part: ChatToolPart }
  /** A card: a worker's (show_card) or sign-in request in its thread, or one an agent laid out (show_ui) there or in Chat. */
  | { kind: 'card'; key: string; part: ChatToolPart }
  /** Something a worker did that reads as a line of its own: a routine created, a job handed to a colleague. */
  | { kind: 'event'; key: string; part: ChatToolPart }
  /** Stocks a worker looked up, drawn live as a card whether or not it drew one itself (see workLog). */
  | { kind: 'stocks'; key: string; symbols: string[]; range: string }

/** Calls another part of the screen already shows: the Plan panel above the composer, the plan card. */
const SHOWN_ELSEWHERE = new Set(['update_plan', 'present_plan'])
const OWN = new Set(['spawn_agents', 'generate_image'])
/** In a worker's thread: calls drawn as cards rather than folded into a run. */
export const CARD_TOOLS = new Set(['show_card', 'show_ui', 'request_sign_in'])
/** In Chat too: a card the agent laid out itself (agent/cardTool.ts). */
const CHAT_CARD_TOOLS = new Set(['show_ui'])
/** In a worker's thread: calls shown as a centred line ("Created routine ⏱ Overnight outbound"). */
export const EVENT_TOOLS = new Set(['add_routine', 'remove_routine', 'create_worker', 'hand_off', 'message_worker', 'post_to_room', 'save_playbook', 'set_goal'])

/**
 * The parts in order. A run of calls stays one item until a sentence or a
 * thought comes between; whitespace doesn't split it. A run keeps its first
 * call's key as it grows, so whether it is open survives streaming.
 */
export function workLog(parts: ChatMessage['parts'], worker = false): LogItem[] {
  const items: LogItem[] = []
  // A worker that looked a stock up shows it live (WorkerUi.tsx), once a turn, unless it drew one itself:
  // a smaller model answering "How's NVDA doing?" in a paragraph still gets the user a chart. It goes
  // after the run of calls it came from, so the run reads as one line.
  const shown = new Set(worker ? drawnStocks(parts) : [])
  let looked: Extract<LogItem, { kind: 'stocks' }> | null = null
  const push = (item: LogItem): void => {
    if (looked && item.kind !== 'tools') {
      items.push(looked)
      looked = null
    }
    items.push(item)
  }
  parts.forEach((part, index) => {
    if (part.type === 'text') {
      if (part.text.trim()) push({ kind: 'text', key: `t${index}`, text: part.text })
      return
    }
    if (part.type === 'reasoning') {
      if (part.text.trim()) push({ kind: 'thought', key: `r${index}`, text: part.text })
      return
    }
    if (part.type !== 'tool' || SHOWN_ELSEWHERE.has(part.name)) return
    // A worker's reaction is drawn on the user's bubble, not as a step.
    if (worker && part.name === 'react' && part.status !== 'error' && part.status !== 'denied') return
    // A card is drawn unless it was refused or failed; an event ("Created ● Vega") only once
    // it has happened, since one can wait for an approval first. Until then, and when
    // it fails, the call stays in the run, where its progress or error shows.
    if ((worker ? CARD_TOOLS : CHAT_CARD_TOOLS).has(part.name) && part.status !== 'error' && part.status !== 'denied') {
      push({ kind: 'card', key: part.id, part })
      return
    }
    if (worker && EVENT_TOOLS.has(part.name) && part.status === 'done') {
      push({ kind: 'event', key: part.id, part })
      return
    }
    if (OWN.has(part.name)) {
      push({ kind: 'own', key: part.id, part })
      return
    }
    const last = items[items.length - 1]
    if (last?.kind === 'tools') last.parts.push(part)
    else push({ kind: 'tools', key: part.id, parts: [part] })
    if (worker && LOOKUPS.has(part.name) && part.status === 'done') {
      const symbols = tickers(part.input.symbols).filter((s) => !shown.has(s)).slice(0, MAX_STOCK_CARDS)
      for (const s of symbols) shown.add(s)
      if (symbols.length) {
        if (looked) looked.symbols.push(...symbols.slice(0, MAX_STOCK_CARDS - looked.symbols.length))
        else looked = { kind: 'stocks', key: `${part.id}:stocks`, symbols, range: typeof part.input.range === 'string' ? part.input.range : '1d' }
      }
    }
  })
  if (looked) items.push(looked)
  return items
}

/** Looking a stock up (main/features/trading/tools.ts). */
const LOOKUPS = new Set(['trading_quote', 'trading_history'])
const MAX_STOCK_CARDS = 3
const tickers = (value: unknown): string[] =>
  (Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[\s,]+/) : [])
    .map((s) => String(s).trim().toUpperCase().replace(/^\$/, ''))
    .filter((s) => /^[A-Z][A-Z0-9.\-]{0,9}$/.test(s))

/** The stocks a turn's own show_ui cards already draw. */
function drawnStocks(parts: ChatMessage['parts']): string[] {
  const out: string[] = []
  for (const part of parts) {
    if (part.type !== 'tool' || part.name !== 'show_ui' || part.status === 'error' || part.status === 'denied') continue
    const blocks = Array.isArray(part.input.blocks) ? part.input.blocks : []
    const walk = (list: unknown[]): void => {
      for (const b of list) {
        const block = b as { type?: unknown; symbol?: unknown; tabs?: { blocks?: unknown[] }[] }
        if (block?.type === 'stock') out.push(...tickers([block.symbol]))
        if (block?.type === 'tabs' && Array.isArray(block.tabs)) for (const tab of block.tabs) walk(Array.isArray(tab?.blocks) ? tab.blocks : [])
      }
    }
    walk(blocks)
  }
  return out
}

/** What a run's line says it did, grouped by the kind of call. */
export type StepKind = 'read' | 'list' | 'search' | 'web' | 'page' | 'edit' | 'command' | 'skill' | 'browser' | 'computer' | 'agent' | 'other'

const KIND: Record<string, StepKind> = {
  read_file: 'read',
  read: 'read',
  list_dir: 'list',
  ls: 'list',
  grep: 'search',
  codebase_search: 'search',
  find_symbol: 'search',
  find_file: 'search',
  find: 'search',
  web_search: 'web',
  web_fetch: 'page',
  edit_file: 'edit',
  write_file: 'edit',
  delete_file: 'edit',
  move_file: 'edit',
  apply_patch: 'edit',
  edit: 'edit',
  write: 'edit',
  run_command: 'command',
  bash: 'command',
  powershell: 'command',
  load_skill: 'skill',
  browser: 'browser',
  web_browser: 'browser',
  computer: 'computer',
  subagent: 'agent',
  agent: 'agent'
}

export const stepKind = (name: string): StepKind => KIND[name] ?? 'other'

/** Kinds counted by what they touched (one file read twice is one file), not by calls. */
const BY_TARGET = new Set<StepKind>(['read', 'list', 'edit', 'page', 'skill'])
/** The kinds a line leads with: what changed things comes before what looked at them. */
const FIRST = new Set<StepKind>(['command', 'edit'])

const n = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`

const LABEL: Record<Exclude<StepKind, 'other'>, (count: number) => string> = {
  read: (c) => `Read ${n(c, 'file')}`,
  list: (c) => `Listed ${n(c, 'folder')}`,
  search: (c) => (c === 1 ? 'Searched the code' : `Searched the code ${c} times`),
  web: (c) => (c === 1 ? 'Searched the web' : `Searched the web ${c} times`),
  page: (c) => `Read ${n(c, 'web page')}`,
  edit: (c) => `Changed ${n(c, 'file')}`,
  command: (c) => `Ran ${n(c, 'command')}`,
  skill: (c) => `Used ${n(c, 'skill')}`,
  browser: (c) => (c === 1 ? 'Used the browser' : `Used the browser ${c} times`),
  computer: (c) => (c === 1 ? 'Used the computer' : `Used the computer ${c} times`),
  agent: (c) => `Ran ${n(c, 'agent')}`
}

/** A change none of whose calls went through. */
const TRIED: Record<'edit' | 'command', (count: number) => string> = {
  edit: (c) => `Tried to change ${n(c, 'file')}`,
  command: (c) => `Tried to run ${n(c, 'command')}`
}

/** A call as the line counts it: its tool, how it ended, and what it touched. */
export interface StepCall {
  name: string
  status: ActivityCall['status']
  /** The file, folder or page it touched, when it has one. */
  target: string
  /** Its own row's words, for the calls this table doesn't name (a worker's tools). */
  label: string
  /** What a plugin call did, in words, and the app it reached (pluginSteps.ts); absent for every other call. */
  plugin?: PluginStep[] | null
}

export interface StepSummary {
  text: string
  /** Calls that failed. */
  failed: number
  /** Calls that were stopped or refused: nothing went wrong, they just didn't run. */
  skipped: number
  /** One kind for an icon, or 'mixed'. */
  kind: StepKind | 'mixed'
  /** When every call reached a plugin: the apps they used, for the line's logos. */
  apps: PluginApp[]
}

/**
 * A run's line: two kinds at most, those that changed things first ("Ran 2
 * commands and read 3 files"), with any other kinds counted after ("and 2
 * other steps"). Calls the table doesn't name read in their own words, the
 * way a worker's thread says "Messaged Pixel".
 */
export function stepSummary(calls: StepCall[]): StepSummary {
  const failed = calls.filter((c) => c.status === 'error').length
  const skipped = calls.filter((c) => c.status === 'denied').length
  const kinds = new Set(calls.map((c) => stepKind(c.name)))
  const kind: StepSummary['kind'] = kinds.size === 1 ? [...kinds][0] : 'mixed'
  const groups: { kind: StepKind; first: number; calls: StepCall[] }[] = []
  calls.forEach((call, index) => {
    const k = stepKind(call.name)
    const group = groups.find((g) => g.kind === k)
    if (group) group.calls.push(call)
    else groups.push({ kind: k, first: index, calls: [call] })
  })
  const named = groups.filter((g) => g.kind !== 'other')
  const other = groups.find((g) => g.kind === 'other')
  const chosen = [...named].sort((a, b) => Number(FIRST.has(b.kind)) - Number(FIRST.has(a.kind)) || a.first - b.first).slice(0, 2).sort((a, b) => a.first - b.first)
  const clauses = chosen.map((g) => {
    // A change refused (a read-only automation) or that failed didn't happen: it isn't "Changed 1 file".
    const happened = FIRST.has(g.kind) ? g.calls.filter((c) => c.status !== 'denied' && !(g.kind === 'edit' && c.status === 'error')) : g.calls
    const counted = happened.length > 0 ? happened : g.calls
    const targets = new Set(counted.map((c) => c.target).filter(Boolean))
    const count = BY_TARGET.has(g.kind) && targets.size > 0 ? targets.size : counted.length
    if (happened.length === 0) return TRIED[g.kind as keyof typeof TRIED](count)
    return LABEL[g.kind as Exclude<StepKind, 'other'>](count)
  })
  let extra = named.filter((g) => !chosen.includes(g)).reduce((sum, g) => sum + g.calls.length, 0)
  // A plugin call says what it did in its app ("Searched Gmail"), and a worker's own tools say
  // what they did too. Past two clauses they are counted with the rest.
  const plugins = (other?.calls ?? []).filter((c) => c.plugin && c.plugin.length > 0)
  const rest = (other?.calls ?? []).filter((c) => !c.plugin || c.plugin.length === 0)
  const line = plugins.length > 0 ? pluginLine(plugins.map((c) => ({ status: c.status, plugin: c.plugin! }))) : null
  if (line) {
    if (clauses.length < 2 && extra === 0) clauses.push(line.text)
    else extra += plugins.length
  }
  if (rest.length > 0) {
    if (clauses.length < 2 && extra === 0) clauses.push(activitySummary(rest.map((c) => ({ name: c.name, status: c.status, label: c.label, detail: c.target }))).text)
    else extra += rest.length
  }
  if (extra > 0) clauses.push(n(extra, 'other step'))
  const text = clauses.map((c, i) => (i === 0 ? c : c.charAt(0).toLowerCase() + c.slice(1))).join(clauses.length > 2 ? ', ' : ' and ')
  const apps = line && plugins.length === calls.length ? line.apps : []
  return { text: clauses.length > 2 ? text.replace(/, ([^,]*)$/, ', and $1') : text, failed, skipped, kind, apps }
}

/**
 * Lines a run's edits added and removed, for its line: each file counted
 * once, the way the reply's changed-files card counts them. What a command
 * changed isn't known call by call, so it isn't here; that card has it, from
 * the checkpoints.
 */
export function runLines(parts: ChatToolPart[]): { added: number; removed: number } {
  const byFile = new Map<string, FileChange[]>()
  for (const part of parts)
    for (const edit of partEdits(part, 0)) {
      const change: FileChange = { file: edit.path, before: edit.before, after: edit.after, ...(edit.kind === 'write' ? { write: true } : {}), ...(edit.replaceAll ? { replaceAll: true } : {}) }
      byFile.set(edit.path, [...(byFile.get(edit.path) ?? []), change])
    }
  let added = 0
  let removed = 0
  for (const changes of byFile.values()) {
    const counts = changeCounts(changes)
    added += counts.added
    removed += counts.removed
  }
  return { added, removed }
}

const LIVE: Partial<Record<StepKind, string>> = {
  read: 'Reading',
  list: 'Listing',
  search: 'Searching',
  web: 'Searching the web for',
  page: 'Reading',
  edit: 'Editing',
  command: 'Running',
  skill: 'Loading',
  browser: 'Using the browser',
  computer: 'Using the computer',
  agent: 'Running'
}

/** The line while a call runs: "Running npm test", "Editing src/app.ts". */
export function liveStep(call: StepCall): string {
  // "Searching Gmail": what it is doing in its app, past any lookup that came first.
  if (call.plugin && call.plugin.length > 0) return livePhrase((call.plugin.find((s) => !s.lookup) ?? call.plugin[0]).phrase)
  const kind = stepKind(call.name)
  if (call.name === 'write_file') return `Writing ${call.target}`.trim()
  const verb = LIVE[kind]
  if (!verb) return call.target ? `${call.label} ${call.target}` : call.label
  return call.target && kind !== 'browser' && kind !== 'computer' ? `${verb} ${call.target}` : verb
}

/** A thought as it opens: without the leading `**Title**` its line already shows. */
export function thoughtRest(text: string): string {
  const heading = /^\s*\*\*([^*\r\n]+)\*\*[ \t]*\r?(?:\n|$)/.exec(text)
  return heading ? text.slice(heading[0].length).trim() : text
}

/**
 * A thought's line: its summary's first `**Title**`, or else its first
 * sentence, as plain text.
 */
export function thoughtLine(text: string): string {
  const heading = /^\s*\*\*([^*\r\n]+)\*\*[ \t]*\r?(?:\n|$)/.exec(text)?.[1]
  const plain = (heading ?? text)
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^[ \t]*(?:#{1,6}|[-*+]|\d+\.)[ \t]+/gm, '')
    .replace(/`+|\*\*|~~/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (heading !== undefined) return plain
  const end = /[.?!]["'”’)]?(?=\s)/.exec(plain)
  return end ? plain.slice(0, end.index + end[0].length) : plain
}

/**
 * What a worker's thread shows of a turn: what it said, its cards, events and
 * stock cards, and a picture it made. Its thinking, its reads and runs, and
 * the code it wrote are left out; Activity keeps them.
 */
export function workerThreadItems(items: LogItem[]): LogItem[] {
  return items.filter((item) => item.kind === 'text' || item.kind === 'card' || item.kind === 'event' || item.kind === 'stocks' || (item.kind === 'own' && item.part.name === 'generate_image'))
}
