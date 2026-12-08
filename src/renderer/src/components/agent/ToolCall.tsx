import { memo, useMemo, useState, type JSX } from 'react'
import {
  BookOpen,
  FilePenLine,
  FilePlus2,
  FolderTree,
  Globe,
  Search,
  SquareTerminal,
  Trash2,
  FileText,
  Monitor,
  AppWindow,
  CalendarClock,
  Sparkles,
  Send,
  Users,
  Eye,
  HeartPulse,
  Activity,
  UserPlus,
  Repeat,
  Target,
  CircleHelp,
  Bell,
  Hourglass,
  Mail,
  MailOpen,
  Reply,
  Wallet,
  CandlestickChart,
  Receipt,
  MessagesSquare,
  ImagePlus
} from '../icons'
import type { ChatToolPart } from '@shared/types'
import type { ActivityCall } from './Activity'
import { FileDiff } from './FileDiff'
import { splitPath } from './FileIcon'
import type { FileChange } from './FilesChanged'
import { ImageGeneration } from './ImageGeneration'
import { CommandCard, EditCard } from './StepCards'
import { SwarmCard, ToolImages } from './WorkBits'
import { workerApp } from '@shared/workerApps'
import { ToolCallCard, type ToolCallStatus } from '../ui/affect/tool-call-card-clean'
import { isPatchCall, patchChanges } from '../chatCode/changes/patch'
import { livePhrase, pluginSteps, renderPhrase } from '../chat/pluginSteps'
import { PluginLogo } from '../plugins/PluginLogo'
import { refusalDetail, refusalLabel } from '@shared/refusals'

/**
 * One tool call in the transcript.
 *
 * Collapsed by default and summarised down to the one argument that says what
 * the call actually did — the path, the command, the query. A coding turn makes
 * dozens of these, and a list that shows every argument and every result in
 * full buries the reply they were in service of. The orb spins only while the
 * call is in flight, so the row that is still working is the one that moves.
 */

const ICONS: Record<string, typeof Search> = {
  read_file: BookOpen,
  list_dir: FolderTree,
  grep: Search,
  codebase_search: Search,
  find_file: Search,
  find_symbol: Search,
  edit_file: FilePenLine,
  write_file: FilePlus2,
  apply_patch: FilePenLine,
  delete_file: Trash2,
  run_command: SquareTerminal,
  web_search: Globe,
  web_fetch: Globe,
  computer: Monitor,
  browser: AppWindow,
  schedule: CalendarClock,
  load_skill: Sparkles,
  list_workers: Users,
  message_worker: Send,
  check_worker: Eye,
  set_heartbeat: HeartPulse,
  set_status: Activity,
  create_worker: UserPlus,
  add_routine: Repeat,
  remove_routine: Repeat,
  set_goal: Target,
  update_notes: FileText,
  ask_user: CircleHelp,
  notify_user: Bell,
  web_browser: AppWindow,
  wait: Hourglass,
  email_inbox: Mail,
  email_read: MailOpen,
  email_send: Send,
  email_reply: Reply,
  trading_account: Wallet,
  trading_quote: CandlestickChart,
  trading_history: CandlestickChart,
  trading_order: Receipt,
  trading_cancel: Receipt,
  trading_session: CalendarClock,
  send_chat_message: MessagesSquare,
  generate_image: ImagePlus,
  list_sessions: SquareTerminal,
  read_session: Eye,
  ask_session: MessagesSquare,
  open_session: SquareTerminal,
  close_session: SquareTerminal
}

/** Tools whose detail is a sentence, not a path or a command — set in the UI face, not mono. */
const PROSE = new Set([
  'message_worker',
  'check_worker',
  'set_status',
  'set_heartbeat',
  'create_worker',
  'add_routine',
  'set_goal',
  'update_notes',
  'ask_user',
  'notify_user',
  'wait',
  'email_send',
  'email_reply',
  'trading_order',
  'trading_session',
  'send_chat_message',
  'generate_image',
  'ask_session'
])

/** The single argument worth putting next to the tool's name. */
function summarise(name: string, input: Record<string, unknown>): string {
  const first = (...keys: string[]): string => {
    for (const key of keys) {
      const value = input[key]
      if (typeof value === 'string' && value.length > 0) return value
    }
    return ''
  }
  if (name === 'run_command') return first('command')
  // A search is named by what it looked for, not where.
  if (name === 'grep' || name === 'codebase_search' || name === 'find_symbol' || name === 'find_file') return first('pattern', 'query', 'name', 'path')
  if (name === 'spawn_agents') return Array.isArray(input.agents) ? `${input.agents.length} agents` : ''
  if (name === 'move_file') return [first('from'), first('to')].filter(Boolean).join(' → ')
  if (name === 'apply_patch') return Array.isArray(input.files) ? input.files.filter((f): f is string => typeof f === 'string').join(', ') : ''
  // Workers' own tools read as sentences: "Messaged Pixel", "Every 30 min".
  if (name === 'message_worker') return first('to')
  if (name === 'set_status') return first('activity')
  if (name === 'ask_user') return first('question')
  if (name === 'notify_user') return first('title', 'message')
  if (name === 'set_goal') return first('goal')
  if (name === 'update_notes') return first('add') || 'rewrote them'
  if (name === 'add_routine') return [first('name'), first('daily') ? `daily ${first('daily')}` : input.every_minutes ? `every ${input.every_minutes} min` : ''].filter(Boolean).join(' · ')
  if (name === 'web_browser') return [first('action'), first('url', 'text', 'key', 'ref')].filter(Boolean).join(' ')
  if (name === 'wait') return [input.minutes ? `${input.minutes} min` : '', first('reason')].filter(Boolean).join(' · ')
  if (name === 'email_send') return [Array.isArray(input.to) ? input.to.join(', ') : '', first('subject')].filter(Boolean).join(' — ')
  if (name === 'trading_quote') return Array.isArray(input.symbols) ? input.symbols.join(', ') : ''
  if (name === 'trading_history') return [first('symbol'), first('range')].filter(Boolean).join(' · ')
  if (name === 'trading_order') {
    const size = input.qty ? `${input.qty}` : input.notional ? `$${input.notional} of` : ''
    return [first('side'), size, first('symbol')].filter(Boolean).join(' ')
  }
  if (name === 'trading_session') return first('action')
  if (name === 'send_chat_message') return first('chat')
  // The user's coding sessions (main/features/workers/sessions.ts): what was asked, the project a new one opened in.
  if (name === 'ask_session') return first('message')
  if (name === 'open_session') return first('project')
  if (name === 'list_sessions') return first('project')
  // A linked app by its name ("DoorDash"), not its id.
  if (name === 'open_app' || name === 'app_signed_in' || name === 'request_sign_in') return workerApp(first('app'))?.name ?? first('app')
  if (name === 'sign_in_saved') return first('site')
  if (name === 'hue') return input.action === 'set' ? first('target') || 'the lights' : ''
  if (name === 'lists') return input.action === 'all' || input.action === 'show' ? '' : first('list')
  if (name === 'route') return first('to')
  if (name === 'home') return first('entity', 'search')
  if (name === 'household') return first('title')
  if (name === 'tesla') return input.action === 'command' ? first('command').replace(/_/g, ' ') : ''
  if (name === 'show_card' || name === 'show_ui') return first('title', 'kind')
  if (name === 'generate_image') return first('prompt')
  if (name === 'set_heartbeat') {
    if (input.stop === true) return 'stopped'
    const every = Number(input.every_minutes)
    const once = Number(input.in_minutes)
    const when = every > 0 ? `every ${every} min` : once > 0 ? `in ${once} min` : ''
    return [when, first('note')].filter(Boolean).join(' · ')
  }
  return first('path', 'query', 'pattern', 'name', 'url', 'action', 'title')
}

const LABELS: Record<string, string> = {
  read_file: 'Read',
  list_dir: 'List',
  grep: 'Search',
  codebase_search: 'Search',
  find_file: 'Find',
  find_symbol: 'Find symbol',
  edit_file: 'Edit',
  write_file: 'Write',
  apply_patch: 'Edit',
  delete_file: 'Delete',
  run_command: 'Run',
  web_search: 'Web search',
  web_fetch: 'Read page',
  move_file: 'Move',
  update_plan: 'Update plan',
  present_plan: 'Present plan',
  spawn_agents: 'Swarm',
  goal_complete: 'Goal complete',
  goal_blocked: 'Goal blocked',
  plugin_tools: 'Plugin tools',
  use_plugin_tool: 'Plugin',
  computer: 'Computer',
  browser: 'Browser',
  schedule: 'Schedule',
  load_skill: 'Skill',
  list_workers: 'Looked at the team',
  message_worker: 'Messaged',
  check_worker: 'Checked on',
  set_heartbeat: 'Heartbeat',
  set_status: 'Status',
  create_worker: 'Created worker',
  add_routine: 'Routine',
  remove_routine: 'Removed routine',
  set_goal: 'Goal',
  update_notes: 'Notes',
  ask_user: 'Asked you',
  notify_user: 'Told you',
  web_browser: 'Browser',
  wait: 'Waited',
  email_inbox: 'Checked email',
  email_read: 'Read email',
  email_send: 'Emailed',
  email_reply: 'Replied',
  trading_account: 'Trading account',
  trading_quote: 'Quote',
  trading_history: 'Price history',
  trading_order: 'Order',
  trading_cancel: 'Cancelled order',
  trading_session: 'Trading session',
  send_chat_message: 'Posted',
  generate_image: 'Image',
  show_card: 'Card',
  show_ui: 'Card',
  react: 'Reaction',
  saved_logins: 'Saved logins',
  sign_in_saved: 'Signed in',
  request_sign_in: 'Sign-in request',
  app_signed_in: 'Checked sign-in',
  open_app: 'Opened',
  app_link: 'Link to confirm',
  hue: 'Lights',
  home: 'Smart home',
  household: 'Calendar',
  lists: 'List',
  instacart: 'Instacart list',
  route: 'Trip',
  bank: 'Bank accounts',
  tesla: 'Tesla'
}

/**
 * What a finished call did, and what a running one is doing, for the calls a
 * coding turn makes most: "Read snake.py", "Running npm test". Anything not
 * listed keeps its plain label.
 */
const PAST: Record<string, string> = {
  read_file: 'Read',
  list_dir: 'Listed',
  grep: 'Searched',
  codebase_search: 'Searched',
  find_file: 'Looked for',
  find_symbol: 'Looked for',
  delete_file: 'Deleted',
  move_file: 'Moved',
  run_command: 'Ran',
  web_search: 'Searched the web',
  web_fetch: 'Read',
  load_skill: 'Loaded skill'
}
const LIVE: Record<string, string> = {
  read_file: 'Reading',
  list_dir: 'Listing',
  grep: 'Searching',
  codebase_search: 'Searching',
  find_file: 'Looking for',
  find_symbol: 'Looking for',
  delete_file: 'Deleting',
  move_file: 'Moving',
  run_command: 'Running',
  web_search: 'Searching the web',
  web_fetch: 'Reading',
  load_skill: 'Loading skill'
}
/** The same calls when they failed: a skill that wasn't there read "Loaded skill list". */
const FAILED: Record<string, string> = {
  read_file: 'Couldn’t read',
  list_dir: 'Couldn’t list',
  grep: 'Couldn’t search',
  codebase_search: 'Couldn’t search',
  find_file: 'Couldn’t find',
  find_symbol: 'Couldn’t find',
  delete_file: 'Couldn’t delete',
  move_file: 'Couldn’t move',
  web_search: 'Couldn’t search the web',
  web_fetch: 'Couldn’t read',
  load_skill: 'Couldn’t load skill'
}

/** The call as its activity line counts it. */
export function describeToolPart(part: ChatToolPart): ActivityCall {
  return { name: part.name, status: part.status, label: LABELS[part.name] ?? part.name, detail: summarise(part.name, part.input) }
}

/** The edits a turn's finished edit, write and patch calls made, for the files-changed card. */
export function toolPartChanges(parts: ChatToolPart[]): FileChange[] {
  const changes: FileChange[] = []
  for (const part of parts) {
    if (isPatchCall(part)) {
      changes.push(...patchChanges(part))
      continue
    }
    if (part.status !== 'done' || typeof part.input.path !== 'string') continue
    if (part.name === 'edit_file' && typeof part.input.old_text === 'string' && typeof part.input.new_text === 'string') {
      changes.push({ file: part.input.path, before: part.input.old_text, after: part.input.new_text, ...(part.input.replace_all === true ? { replaceAll: true } : {}) })
    } else if (part.name === 'write_file' && typeof part.input.content === 'string') {
      // What it replaced, when that was recorded; an older call's is unknown and reads as a new file.
      changes.push({ file: part.input.path, before: part.before ?? '', after: part.input.content, write: true, created: typeof part.before !== 'string' })
    }
  }
  return changes
}

/**
 * Memoised on the part object. A Work turn can hold dozens of calls, and the
 * reply they sit in re-renders on every batch of streamed tokens; the stream
 * reducer only replaces the part that changed, so the rest — including any
 * open diff, which can run to a thousand rows — are skipped.
 */
export const ToolCall = memo(function ToolCall({ part }: { part: ChatToolPart }): JSX.Element {
  // A generated image is shown, not summarised, and so are an edit's diff and
  // a command's output: each has a card of its own.
  if (part.name === 'generate_image') return <ImageGeneration part={part} />
  if (part.name === 'edit_file' || part.name === 'write_file') return <EditCard part={part} />
  if (part.name === 'run_command') return <CommandCard part={part} />
  // A swarm is its Agent Tree: the lead and its sub-agents say more than the call that started them.
  if (part.name === 'spawn_agents' && part.agents && part.agents.length > 0) return <SwarmCard agents={part.agents} />
  return <ToolRow part={part} />
})

/** Calls whose detail is a path: the chip names the file, and the whole path is its tooltip. */
const PATH_DETAIL = new Set(['read_file', 'list_dir', 'delete_file'])

/** The lines a `read_file` asked for, when it asked: "L12–80". */
function lineRange(part: ChatToolPart): string {
  if (part.name !== 'read_file') return ''
  const start = Number(part.input.start_line)
  const end = Number(part.input.end_line)
  if (start > 0 && end >= start) return start === end ? `L${start}` : `L${start}–${end}`
  return start > 0 ? `L${start}` : ''
}

/** Eaon's four states as the card's three: a call you or the rules refused is not a success. */
const CARD_STATUS: Record<ChatToolPart['status'], ToolCallStatus> = { running: 'running', done: 'success', error: 'error', denied: 'error' }

/**
 * Every other call as affectUI's Tool Call Card: the tool's own name in mono,
 * what it did beside it ("Read snake.py · L12–80"), a live timer while it
 * runs, and the arguments and the result folded under it. A change that has a
 * diff shows it under the open card, as the honest rendering of an edit.
 */
const ToolRow = memo(function ToolRow({ part }: { part: ChatToolPart }): JSX.Element {
  // Followed, not driven, so the card still opens itself on a failure.
  const [open, setOpen] = useState(false)
  const Icon = ICONS[part.name] ?? SquareTerminal
  const running = part.status === 'running'
  // A plugin call reads as what it did in its app, under that app's logo and its tool's own name.
  const plugin = useMemo(() => pluginSteps(part.name, part.input), [part.name, part.input])
  const step = plugin?.find((s) => !s.lookup) ?? plugin?.[0]
  const label = (running ? LIVE[part.name] : part.status === 'error' ? (FAILED[part.name] ?? PAST[part.name]) : PAST[part.name]) ?? LABELS[part.name] ?? part.name
  const detail = summarise(part.name, part.input)
  const shown = PATH_DETAIL.has(part.name) ? splitPath(detail).name || detail : detail
  const range = lineRange(part)
  const summary = step
    ? [plugin!.length > 1 ? plugin!.map((s) => renderPhrase(s.phrase, 1)).join(', ') : running ? livePhrase(step.phrase) : renderPhrase(step.phrase, 1), step.detail].filter(Boolean).join(' · ')
    : [`${label}${shown ? ` ${shown}` : ''}`, range].filter(Boolean).join(' · ')
  const icon = step?.app ? <PluginLogo logo={step.app.logo} name={step.app.name} size={16} /> : <Icon size={16} strokeWidth={1.75} />

  const before = typeof part.input.old_text === 'string' ? part.input.old_text : null
  const after = typeof part.input.new_text === 'string' ? part.input.new_text : typeof part.input.content === 'string' ? part.input.content : null
  const failed = part.status === 'error' || part.status === 'denied'
  // While it runs, what it has printed so far; once it ends, what it returned.
  const result = running ? part.progress || undefined : part.output || undefined

  return (
    <div className="tool-card" data-status={part.status}>
      <ToolCallCard
        name={step ? step.tool : part.name}
        summary={summary}
        icon={icon}
        status={CARD_STATUS[part.status]}
        args={Object.keys(part.input).length > 0 ? part.input : undefined}
        result={failed ? undefined : result}
        error={failed ? (part.status === 'denied' ? `${refusalLabel(part.output)}: ${refusalDetail(part.output)}` : part.output || 'Failed') : undefined}
        onOpenChange={setOpen}
      />
      {open && after !== null && <FileDiff file={String(part.input.path ?? 'file')} before={before ?? ''} after={after} />}
      {part.agents && part.agents.length > 0 && <SwarmCard agents={part.agents} />}
      {part.images && part.images.length > 0 && <ToolImages images={part.images} />}
    </div>
  )
})
