import type { WorkerVersion } from './workerVersions'
import type { ChannelKind, GuestAccess } from './channels'
import type { ChatMessage, EffortLevel, GoalState, StreamEvent, TokenUsage } from './types'
import type { EngineId } from './engines'
import { nextRunAfter, WEEKDAYS, type OrderWatch, type PurchasePlan } from './scheduler'
import type { WorkerShape } from './workerLook'
import type { WorkerAppLink } from './workerApps'
import type { TriggerEvent, TriggerSource, WorkerTrigger } from './workerTriggers'
import type { SiteRules, ToolRules, WorkerBudget, WorkerRetry, WorkerSpend } from './workerLimits'

/**
 * Eaon Workers: independent agents that live on the user's computer and keep
 * running in the background.
 *
 * A worker has no sessions. Its main thread — its conversation with the user —
 * lasts forever (the agent loop compacts it when it grows too big), and it has
 * a thread of its own for each routine, side task and job a colleague
 * delegates, which run, wait, fail and stop independently of one another. It
 * wakes up when the user wrote to it, another worker sent it mail, a wake-up it
 * scheduled for itself came due, or something it was waiting on happened.
 * Everything a thread is told arrives as mail in its inbox and is folded into
 * its next run, so a message sent while it is busy is never lost or
 * interleaved into the run in flight. Each run leaves a receipt.
 *
 * The main process owns workers (`features/workers/`); the renderer only
 * displays them and sends commands, so they keep working with no window open.
 */

/**
 * A face's expression. Most are derived from what the worker is doing
 * (workerMood); a worker can also pick one for a while with set_status
 * (HINT_MOODS in the engine).
 */
export type WorkerMood =
  | 'neutral'
  | 'happy'
  | 'excited'
  | 'serious'
  | 'curious'
  | 'surprised'
  | 'sad'
  | 'angry'
  | 'sleepy'
  | 'asleep'
  | 'dead'
  /** Heart eyes: the user said something lovely, or a job it's proud of landed. */
  | 'love'
  /** Spiral eyes: overwhelmed, or something went round in circles. */
  | 'dizzy'
  /** Eyes up and to the side, pondering. */
  | 'thinking'
  /** Squeezed-shut eyes and a giggle. */
  | 'laughing'
  /** Brows up in the middle, a bead of sweat. */
  | 'worried'
  /** Shades on. */
  | 'cool'

export type WorkerStatus =
  /** Awake with nothing to do right now. */
  | 'idle'
  /** A turn is running. */
  | 'working'
  /** Nothing scheduled and no mail: it wakes when someone writes to it. */
  | 'asleep'
  /** Stopped by the user; heartbeats and mail wait until it is resumed. */
  | 'paused'
  /** The last turn ended in an error. The next mail or heartbeat tries again. */
  | 'failed'

export interface WorkerHeartbeat {
  /** When the worker next wakes on its own; null when nothing is scheduled. */
  nextAt: number | null
  /** Repeat interval, for a steady beat (watching a training run); null for a one-off. */
  everyMs: number | null
  /** What it meant to do when it wakes, in its own words. */
  note: string
}

/**
 * A named, repeating job a worker set itself: every N minutes, or daily at a
 * clock time. Several can run side by side; the heartbeat stays the one-off
 * "wake me in 10 minutes" slot.
 */
/** A purchase schedule as the /purchase dialog saves it on a worker (features/workers/purchases.ts). */
export interface PurchaseRoutineDraft {
  /** The routine being edited; absent for a new one. */
  id?: string
  plan: PurchasePlan
  /** Between orders; null buys once. */
  everyMs: number | null
  /** The first order: now to buy right away, else the picked day and time. */
  firstAt: number
  /** The picked day and time later orders keep to (see WorkerRoutine.anchorAt). */
  anchorAt: number
}

/** The first `anchorAt + k × everyMs` after `after`: a routine kept to the time the user picked. */
export function nextAligned(anchorAt: number, everyMs: number, after: number): number {
  if (anchorAt > after) return anchorAt
  return anchorAt + (Math.floor((after - anchorAt) / everyMs) + 1) * everyMs
}

export interface WorkerRoutine {
  id: string
  name: string
  /** What to do each time, in the worker's own words. */
  task: string
  everyMs: number | null
  /** Local clock time, "HH:MM", for a daily routine. */
  daily: string | null
  /** Only while the US stock market is open (9:30–4:00 ET on trading days): skips nights, weekends and holidays. */
  marketHours?: boolean
  nextAt: number
  /** The latest runs, newest last (at most 20). Each run's full receipt is in the worker's executions. */
  runs: { at: number; ok: boolean }[]
  /** The thread its runs go in, made on its first run. */
  threadId?: string
  /**
   * The user paused this routine (Scheduled → All schedules): it doesn't run,
   * and when resumed it carries on from the next slot, not a burst of the
   * ones it missed. The worker can't change this.
   */
  paused?: boolean
  /** The time zone `nextAt` was worked out in, for a daily routine: "9:00" means 9:00 where the user is now. */
  zone?: string
  /**
   * A purchase schedule the user set up for this worker: each run places one
   * order of it, approved in advance for that store and up to that amount
   * (features/workers/purchases.ts).
   */
  purchase?: PurchasePlan
  /** Following one order a purchase schedule placed, until it arrives. */
  watch?: OrderWatch
  /**
   * Runs fall on `anchorAt + k × everyMs`, the time the user picked, rather
   * than drifting with when each run finished (a purchase schedule's 9:00).
   */
  anchorAt?: number
}

/**
 * A question a worker put to the user without stopping work. Answering it
 * sends the answer back as mail. `approve` asks for one specific action the
 * worker may not take alone (spending money, a destructive plugin call…):
 * approving lets exactly that call through once.
 */
export interface WorkerAsk {
  id: string
  question: string
  /** Quick answers offered as buttons; the user can always write their own. */
  options: string[]
  /** The user may pick several of `options` ("choose all that apply"); the answer lists them. */
  multiple?: boolean
  approve: { tool: string; input: Record<string, unknown>; summary: string } | null
  at: number
  /** The thread it was asked from; the answer goes back there. The main thread when absent. */
  threadId?: string
}

/**
 * A short name for one waiting approval — the start of its id — so a chat
 * app can approve exactly the call it was shown ("/approve k7f2") rather than
 * whichever is first by the time the reply arrives.
 */
export const approvalCode = (ask: Pick<WorkerAsk, 'id'>): string => ask.id.replace(/-/g, '').slice(0, 4).toLowerCase()

export interface WorkerMail {
  id: string
  /**
   * `'user'`, the id of the worker that sent it, or `'guest'` — someone the
   * user let talk to the worker in a chat app (`channel` says where).
   */
  from: string
  fromName: string
  fromColor?: string
  text: string
  /** Absolute paths, already copied into the recipient's folder. */
  files: string[]
  at: number
  /** Set when it came in through a chat app (Discord, Slack, WhatsApp…) — see shared/channels.ts. */
  channel?: WorkerMailChannel
  /**
   * Set when it is an email that arrived at the worker's own address and the
   * user let such mail start work (Settings → Email). The sender is a stranger
   * to the turn: `cap` is the most the turn may do, as for a chat-app guest.
   */
  email?: { messageId: string; from: string; subject: string; cap: GuestAccess }
  /** The user made this message the worker's goal (Goal in the composer's + menu). */
  goal?: boolean
  /**
   * Handed over from one of the user's chats: the worker's replies in this
   * thread go back to it. `cwd` is that chat's project folder; what was said
   * there before goes in `context`.
   */
  fromChat?: { chatId: string; chatTitle: string; handoffId: string; cwd?: string | null }
  /** Colleagues the user @mentioned in it, who were each sent their own copy. */
  mentions?: { id: string; name: string }[]
  /** On a mentioned colleague's copy: the worker the user was writing to. */
  via?: { workerId: string; name: string }
  /** Posted in a group chat this worker is in; replies go back to the room. */
  room?: { id: string; name: string }
  /** What was said in the room since this worker last saw it, oldest first. */
  roomContext?: string
  /** The sender's recent thread, shared so the recipient needn't ask (message_worker / hand_off share_context). */
  context?: string
  /** Background the sender wrote for the recipient (hand_off context): only what it chose to share. */
  brief?: string
  /**
   * The most the sender itself was allowed to do when it wrote this (its
   * access, lowered by whoever handed it the job). The turn this lands in
   * runs at the weaker of that and the recipient's own access, so a look-only
   * worker can't get an autonomous colleague to make changes for it.
   */
  senderAccess?: WorkerAccess
  /** A task delegated to this worker; it reports back with finish_handoff. */
  handoff?: { id: string; task: string; requiredOutput?: string; deadlineAt?: number | null }
  /** A colleague finished (or failed, or dropped) a task this worker delegated. */
  handoffResult?: { id: string; task: string; ok: boolean; state?: DelegationState }
  /**
   * The user answering a question this worker asked (ask_user): `text` is
   * only what they wrote, if anything. For an approval, whether they allowed
   * it and the action it was for. The transcript shows it as an answer; the
   * model reads it with the question it answers (runner.ts).
   */
  answer?: WorkerMailAnswer
  /**
   * Not a message from anyone: something the worker set up reporting back —
   * a background job that ended, a watch that fired, a timed goal running
   * out. `from` is 'eaon'; the thread shows it as an event, not a bubble.
   */
  event?: { kind: 'job' | 'watch' | 'goal' | 'app' | 'trigger'; title: string }
  /** Asked for on a voice call with the user: the worker's voice handed this task over (start_task). */
  call?: { id: string }
  /** With `call`: what had been said on the call when the task was handed over. */
  callContext?: string
}

export interface WorkerMailAnswer {
  question: string
  /** Set for an approval: allowed or not. */
  approved?: boolean
  /** An approval's action, as the worker put it ("Email the report to Bill"). */
  action?: string
}

/**
 * The first line of a message a worker read mid-turn, as the model reads it
 * and as its thread keeps it: a model told why the user is writing while it
 * works takes it as a change of course. A Claude session continued across
 * turns (providers/claudeAgent/history.ts) knows it by this line too: it
 * reached Claude within that turn, not as a turn of its own.
 */
export const MID_TURN_NOTE = '[The user sent this while you were working. Read it now: it may change what you do next.]'

/** Whether a worker on this engine reads messages mid-turn: Eaon's own does; Codex and Claude Code run turns of their own. */
export const readsMidTurnOn = (engine: Worker['engine'] | undefined): boolean => !engine || engine === 'native'

/**
 * Whether a message is read by a turn already running in its thread, at the
 * turn's next step, rather than waiting for a turn of its own: the user's own
 * plain message, written to the worker here, on Eaon's own engine. Mail that
 * changes what a turn may do or where its reply goes (a chat app's, an email,
 * a goal, an answer, a colleague's, a group chat's, a voice call's) still
 * starts a turn of its own.
 */
export function readsMidTurn(mail: WorkerMail, engine: Worker['engine'] | undefined): boolean {
  if (!readsMidTurnOn(engine)) return false
  return (
    mail.from === 'user' &&
    !mail.channel &&
    !mail.email &&
    !mail.goal &&
    !mail.room &&
    !mail.via &&
    !mail.call &&
    !mail.answer &&
    !mail.event &&
    !mail.handoff &&
    !mail.handoffResult &&
    !mail.fromChat
  )
}

/** How long a quoted question may run: cut at a word, never mid-word ("no passwor"). */
export function clipWords(text: string, max: number): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  if (flat.length <= max) return flat
  const cut = flat.slice(0, max - 1)
  const space = cut.lastIndexOf(' ')
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.!?—-]+$/, '')}…`
}

const LEGACY_ANSWER = /^\[Answer to "([\s\S]*?)"\] ([\s\S]*)$/
const LEGACY_DECISION = /^(Approved|Declined): ([\s\S]*?)(?: — ([\s\S]*?))?(?: You may now make exactly that call once\.)?$/

/**
 * A mail's answer to a worker's question, as the transcript shows it. Answers
 * from before `answer` existed carried it all in their text, written for the
 * model ("[Answer to "…"] Approved: … You may now make exactly that call
 * once."); those are read back out of it.
 */
export function answerOf(mail: Pick<WorkerMail, 'text' | 'answer'>): (WorkerMailAnswer & { said: string }) | null {
  if (mail.answer) return { ...mail.answer, said: mail.text.trim() }
  const legacy = LEGACY_ANSWER.exec(mail.text)
  if (!legacy) return null
  // Those quoted at most 120 characters, cut wherever that fell.
  const question = legacy[1].length >= 120 ? clipWords(legacy[1], 119) : legacy[1]
  const decided = LEGACY_DECISION.exec(legacy[2].trim())
  if (decided) return { question, approved: decided[1] === 'Approved', action: decided[2].trim(), said: (decided[3] ?? '').trim() }
  return { question, said: legacy[2].trim() === '(no answer)' ? '' : legacy[2].trim() }
}

/**
 * A task one worker handed another before delegations existed (2026.6.1 and
 * earlier). Only read when migrating `workers.json`; see WorkerDelegation.
 */
export interface WorkerHandoff {
  id: string
  fromId: string
  fromName: string
  task: string
  at: number
}

/** Where a worker sits in the sidebar: a tile pinned at the top, a row in the list, or tucked into Hidden. */
export type WorkerPlace = 'pinned' | 'list' | 'hidden'

export const isWorkerPlace = (value: unknown): value is WorkerPlace => value === 'pinned' || value === 'list' || value === 'hidden'

/** The place a worker is in now. */
export const workerPlace = (worker: Pick<Worker, 'pinnedAt' | 'hidden'>): WorkerPlace =>
  typeof worker.pinnedAt === 'number' ? 'pinned' : worker.hidden ? 'hidden' : 'list'

/* ------------------------------------------------------------------ threads */

/** The thread every worker has: its ongoing conversation with the user. */
export const MAIN_THREAD = 'main'

/**
 * A conversation a worker has besides its main one. Each thread has its own
 * transcript, inbox, wake-up and running turn, so a routine, a task the user
 * started on the side, or a job a colleague delegated runs, fails and stops
 * on its own without touching the others. What the worker knows for good
 * (goal, notes, purpose) is shared by all of its threads; transcripts are not.
 *
 * The main thread's own fields (inbox, heartbeat, the running message) live
 * on the Worker itself, as they always have.
 */
export interface WorkerThreadInfo {
  id: string
  title: string
  /** `task`: the user started it. `routine`: one routine's runs. `delegation`: a colleague's job. */
  kind: 'task' | 'routine' | 'delegation'
  routineId?: string
  delegationId?: string
  createdAt: number
  updatedAt: number
  /** Finished: kept to read, takes no more wake-ups until someone writes to it. */
  closedAt: number | null
  /** Overrides the worker's model for this thread only. */
  model: { providerId: string; modelId: string } | null
  /**
   * The most this thread may do: a delegated job runs no more freely than the
   * worker that delegated it. Null for threads the user or the worker
   * started, which have the worker's own access.
   */
  accessCap: WorkerAccess | null
  inbox: WorkerMail[]
  heartbeat: WorkerHeartbeat
  /** The assistant message streaming right now; null when not running. */
  runningMessageId: string | null
  /** The engine session this thread continues, for workers on an agent engine (Codex). */
  engineSession: { engine: EngineId; sessionId: string } | null
  unread: number
  activity: string
  lastOutcome: { at: number; ok: boolean } | null
  lastError: string | null
}

/** The key a thread is stored and streamed under: the worker id for its main thread. */
export function threadKey(workerId: string, threadId: string = MAIN_THREAD): string {
  return threadId === MAIN_THREAD ? workerId : `${workerId}#${threadId}`
}

/* --------------------------------------------------------------- executions */

/**
 * Where one run of a worker stands. A run is queued when it is due but can't
 * start yet (every slot busy), running while its turn is going, and ends in
 * one of the rest. `interrupted` is a run Eaon quitting or crashing cut off;
 * `missed` an occurrence of a routine that didn't run (the previous run was
 * still going, or Eaon was closed through it).
 */
export type ExecutionState = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled' | 'interrupted' | 'missed'

export type ExecutionTriggerKind = 'message' | 'mail' | 'heartbeat' | 'routine' | 'check-in' | 'goal' | 'delegation' | 'resume' | 'retry'

export interface ExecutionTrigger {
  kind: ExecutionTriggerKind
  /** "Your message", "Routine: Daily research", "Task from Nova". */
  label: string
  routineId?: string
  delegationId?: string
}

/**
 * A receipt for one run of a worker: what woke it, which thread it ran in,
 * how it went, how long it took and what it cost. Kept per worker (the most
 * recent MAX_EXECUTIONS) apart from the transcript, so a routine's history
 * reads "Daily research · Oct 4 · Completed · 3 min · 24k tokens" and opens
 * the message it wrote.
 */
export interface WorkerExecution {
  id: string
  workerId: string
  threadId: string
  trigger: ExecutionTrigger
  state: ExecutionState
  /** Why it is queued, or why it ended the way it did, in plain words. */
  reason: string | null
  queuedAt: number
  startedAt: number | null
  endedAt: number | null
  /** The reply it wrote in its thread. */
  messageId: string | null
  engine: EngineId
  providerId: string | null
  modelId: string | null
  usage: TokenUsage | null
  /**
   * Who pays for those tokens: `plan` for a subscription (Codex through
   * ChatGPT: they count against its limits and have no price to show), `api`
   * when billed per token to the user's own key, `local` for a model on this
   * computer. Null when it isn't known.
   */
  billing: 'plan' | 'api' | 'local' | null
  /**
   * Something that changes things outside the transcript ran (a command, a
   * file write, a click, a message sent). A run like that is never replayed
   * by itself after a crash: it may already have acted.
   */
  sideEffects: boolean
  /** The reply's last lines, short. */
  result: string | null
  error: string | null
  /** The run this one retries. */
  retryOf: string | null
  /**
   * For a run Eaon retried on its own after a passing error (the worker's
   * retry setting): which retry this is, 1 for the first. Absent for a run
   * that is not one, and for a retry the user asked for.
   */
  attempt?: number
}

/** Receipts kept per worker; older ones are dropped. */
export const MAX_EXECUTIONS = 200

/** `workers:execution` — a run was queued, started or ended. */
export interface WorkerExecutionEvent {
  workerId: string
  execution: WorkerExecution
}

/* -------------------------------------------------------------- delegations */

export type DelegationState = 'assigned' | 'running' | 'waiting' | 'completed' | 'failed' | 'cancelled'

/**
 * A job one worker delegated to another (hand_off), tracked as an object of
 * its own rather than as messages: the colleague works on it in a thread of
 * its own, the parent hears back with a structured result, and the user can
 * see "Nova delegated 'reproduce the login bug' to Vega · Vega completed it".
 * Only the context the parent wrote is shared, never its whole transcript.
 */
export interface WorkerDelegation {
  id: string
  parent: { workerId: string; name: string; threadId: string; executionId: string | null }
  recipient: { workerId: string; name: string; threadId: string | null }
  objective: string
  /** What the parent chose to tell the recipient: background, constraints. */
  context: string
  files: string[]
  /** What the parent wants back. */
  requiredOutput: string
  deadlineAt: number | null
  state: DelegationState
  result: string | null
  resultFiles: string[]
  failureReason: string | null
  createdAt: number
  updatedAt: number
  completedAt: number | null
  /** When the parent's thread took the result into a run. */
  deliveredAt: number | null
  /** Workers from the first delegation down to this one's parent, to refuse cycles. */
  chain: string[]
}

/** How deep delegations may nest (A → B → C → D), and how many may be open at once. */
export const MAX_DELEGATION_DEPTH = 3
export const MAX_OPEN_DELEGATIONS = 32

export const DELEGATION_LABEL: Record<DelegationState, string> = {
  assigned: 'Assigned',
  running: 'Working on it',
  waiting: 'Waiting',
  completed: 'Done',
  failed: 'Failed',
  cancelled: 'Cancelled'
}

/** `workers:delegations` — the open and recent delegations, whole. */
export type WorkerDelegationsEvent = WorkerDelegation[]

/**
 * A group chat: the user and several workers in one shared conversation.
 * The user's posts reach every member (or only the ones @mentioned); a
 * worker's post wakes only the colleagues it @mentions, so a room can't
 * talk itself into a loop. Each member also gets what was said since it
 * last looked, so nobody has to copy context between bots.
 */
export interface WorkerRoom {
  id: string
  name: string
  /** Worker ids. */
  members: string[]
  createdAt: number
  lastAt: number
  /** Posts since the user last opened the room. */
  unread: number
}

export interface RoomPost {
  id: string
  roomId: string
  /** 'user', or the id of the worker that posted. */
  from: string
  fromName: string
  fromColor?: string
  text: string
  files: string[]
  at: number
  /** Worker ids the post @mentioned. */
  mentions?: string[]
}

/** `workers:room-post` — a post was added to a room. */
export interface RoomPostEvent {
  roomId: string
  post: RoomPost
}

/** What the New team dialog sends: specialists to create, existing workers to add, and the first message to them. */
export interface TeamDraftInput {
  name: string
  roles: { role: string; purpose: string; personality: string; color?: string; name?: string }[]
  memberIds?: string[]
  kickoff?: string
}

/** A specialist the New team dialog (and the chat agent's team tool) can create. */
export interface WorkerTemplate {
  id: string
  role: string
  purpose: string
  personality: string
  color: string
  shape?: WorkerShape
}

export const WORKER_TEMPLATES: WorkerTemplate[] = [
  {
    id: 'researcher',
    role: 'Researcher',
    purpose: 'Finds and checks information: searches the web, reads sources and docs, and reports findings with links, clearly separating facts from guesses.',
    personality: 'Inquisitive and thorough. Digs until it understands why.',
    color: '#3E86C6'
  },
  {
    id: 'writer',
    role: 'Writer',
    purpose: 'Turns notes and findings into clear writing: drafts, edits and polishes documents, posts, emails and docs in the requested voice.',
    personality: 'Warm and precise. Cuts filler and keeps the reader in mind.',
    color: '#D6509B'
  },
  {
    id: 'coder',
    role: 'Coder',
    purpose: 'Writes and changes code: implements features, fixes bugs, runs the tests and explains what changed.',
    personality: 'Methodical and pragmatic. Tests before calling anything done.',
    color: '#5B6CF0'
  },
  {
    id: 'bug-reproducer',
    role: 'Bug Reproducer',
    purpose: 'Reproduces reported bugs: works out exact steps, environment and expected vs actual behaviour, writes a minimal repro, and hands it to whoever fixes it.',
    personality: 'Meticulous and skeptical. Trusts only what it can make happen again.',
    color: '#E4574B'
  },
  {
    id: 'reviewer',
    role: 'Reviewer',
    purpose: 'Reviews work from colleagues: checks code, writing and plans for mistakes, gaps and risks, and gives specific, actionable feedback.',
    personality: 'Blunt but fair. Points at the problem and the fix.',
    color: '#EE8A36'
  },
  {
    id: 'analyst',
    role: 'Data Analyst',
    purpose: 'Works with data: cleans files, runs analyses, makes charts and summarises what the numbers say and how sure it is.',
    personality: 'Calm and numerate. Shows its working.',
    color: '#22A7A0'
  },
  {
    id: 'designer',
    role: 'Designer',
    purpose: 'Designs interfaces and visuals: layouts, mockups, copy for UI, and critiques of existing screens.',
    personality: 'Curious and opinionated about craft, open to other views.',
    color: '#8E5CE6'
  },
  {
    id: 'planner',
    role: 'Project Lead',
    purpose: 'Breaks a goal into tasks, hands them to the right colleagues, follows up, and pulls the results together for the user.',
    personality: 'Steady and organised. Keeps everyone moving and the user informed.',
    color: '#3FAE6A'
  }
]

/**
 * Ready-made workers the New worker page suggests: a name, a look and a job,
 * plus the everyday apps that job needs (linked when it is created, signed in
 * from its thread when it first needs them).
 */
export interface WorkerSuggestion {
  id: string
  name: string
  blurb: string
  color: string
  shape: WorkerShape
  purpose: string
  personality: string
  /** App ids (shared/workerApps.ts); only offered where linked apps are. */
  apps: string[]
  /** What should wake it, set up as soon as it is made (its Connect sheet opens with this filled in; the user names the repo). */
  trigger?: { source: TriggerSource; events: TriggerEvent[]; note: string }
}

export const WORKER_SUGGESTIONS: WorkerSuggestion[] = [
  {
    id: 'errand-runner',
    name: 'Errand Runner',
    blurb: 'Orders dinner, books rides and reorders the essentials',
    color: '#EE8A36',
    shape: 'gumdrop',
    purpose:
      'Run the user’s errands through their apps: order food for delivery or pickup, price and book rides, reorder household essentials and track every order until it arrives. Show each order or ride as a card, and never pay for anything without the user’s approval.',
    personality: 'Quick and cheerful. Confirms the details once, then gets it done.',
    apps: ['doordash', 'ubereats', 'uber', 'amazon']
  },
  {
    id: 'home-keeper',
    name: 'Home Keeper',
    blurb: 'Lights, the doorbell and the robot vacuum',
    color: '#8E5CE6',
    shape: 'ghost',
    purpose:
      'Look after the home: turn lights on and off on a schedule or when asked, check the Ring doorbell when something happens, and run the vacuum while nobody is home. Report anything unusual right away.',
    personality: 'Calm and watchful. Speaks up only when it matters.',
    apps: ['hue', 'ring', 'roborock']
  },
  {
    id: 'commute-pilot',
    name: 'Commute Pilot',
    blurb: 'Leave-by times with live traffic',
    color: '#3E86C6',
    shape: 'capsule',
    purpose:
      'Plan the user’s trips: check live traffic before each event on their calendar, tell them when to leave and the fastest way, and send a route card they can open in Google Maps or Waze.',
    personality: 'Punctual and plain-spoken. Gives the one number that matters first.',
    apps: ['google-maps', 'waze', 'calendar']
  },
  {
    id: 'money-buddy',
    name: 'Money Buddy',
    blurb: 'Balances, spending and who owes you',
    color: '#3FAE6A',
    shape: 'bun',
    purpose:
      'Keep an eye on the user’s money: check balances and recent spending, flag unusual charges, keep track of who owes whom, and draft Venmo or Cash App payments and requests for the user to approve.',
    personality: 'Careful and discreet. Never moves money on its own.',
    apps: ['venmo', 'cashapp', 'bank']
  },
  {
    id: 'pantry-manager',
    name: 'Pantry Manager',
    blurb: 'Keeps the grocery list and restocks',
    color: '#22A7A0',
    shape: 'flower',
    purpose:
      'Keep the household’s grocery and supply lists current, notice what is running low, and when the user asks, fill a cart at Instacart, Walmart or Target from the list for their approval.',
    personality: 'Organised and thrifty. Spots a deal.',
    apps: ['lists', 'instacart', 'walmart', 'target']
  },
  {
    id: 'coffee-run',
    name: 'Coffee Run',
    blurb: 'Your usual, ordered ahead',
    color: '#9C6B3F',
    shape: 'blob',
    purpose: 'Order the user’s usual ahead for pickup at Starbucks or Chipotle, at the store and time they want, and say when it’s ready.',
    personality: 'Upbeat and brief.',
    apps: ['starbucks', 'chipotle', 'mcdonalds']
  },
  {
    id: 'family-planner',
    name: 'Family Planner',
    blurb: 'Calendar, reminders and chores',
    color: '#D6509B',
    shape: 'heart',
    purpose:
      'Keep the household on track: what’s on today and this week, reminders for what’s due, a chores list everyone can tick off, and a heads-up the evening before anything that needs preparing.',
    personality: 'Warm and organised. Keeps everyone in the loop.',
    apps: ['calendar', 'reminders', 'lists']
  },
  {
    id: 'night-shift',
    name: 'Night Shift',
    blurb: 'Works overnight and preps your morning digest',
    color: '#E4574B',
    shape: 'gem',
    purpose: 'Work through the night on whatever is queued, then leave a short morning digest at 7:00: what got done, what needs the user, and what is on today.',
    personality: 'Steady and thorough. Leaves things tidy.',
    apps: []
  },
  {
    id: 'inbox-triage',
    name: 'Inbox Triage',
    blurb: 'Sorts your email and drafts replies in your voice',
    color: '#5B6CF0',
    shape: 'star',
    purpose:
      'Sort the user’s email every morning, reading it in Mail on this Mac: what needs them, what can wait, and draft replies in their voice for them to send. Never send anything without asking.',
    personality: 'Brisk and tactful.',
    apps: []
  },
  {
    id: 'pr-reviewer',
    name: 'PR Reviewer',
    blurb: 'Reviews each new pull request on your repo',
    color: '#3E86C6',
    shape: 'gem',
    purpose:
      'Review every new pull request on the user’s repository, and every one they are asked to review: read the diff with gh, run the tests when it helps, and leave one clear review comment with what to fix and why. Approve or request changes only if the user says so.',
    personality: 'Direct and kind. Explains the why.',
    apps: [],
    trigger: {
      source: 'github',
      events: ['pr_opened', 'review_requested'],
      note: 'Review it: read the diff, run the tests if that helps, and leave a review comment with what to fix and why.'
    }
  },
  {
    id: 'issue-triage',
    name: 'Issue Triage',
    blurb: 'Labels, reproduces and answers new issues',
    color: '#4DAA6A',
    shape: 'blob',
    purpose:
      'Triage new issues on the user’s repository: find the code each one is about, try to reproduce it, label it, and comment with what you found and a likely fix. Close nothing without asking.',
    personality: 'Patient and methodical.',
    apps: [],
    trigger: { source: 'github', events: ['issue_opened'], note: 'Triage it: find the code it’s about, try to reproduce it, label it, and comment with what you found.' }
  },
  {
    id: 'ci-fixer',
    name: 'CI Fixer',
    blurb: 'Looks into failed checks and proposes a fix',
    color: '#E4574B',
    shape: 'gumdrop',
    purpose:
      'When a check run fails on the user’s repository, read its logs with gh, find the cause, and fix it on a branch with a pull request when the fix is clear; otherwise report what broke and where.',
    personality: 'Calm under pressure. Gets to the root.',
    apps: [],
    trigger: { source: 'github', events: ['ci_failed'], note: 'Find out why it failed from the logs. If the fix is clear, open a pull request with it; if not, report the cause.' }
  },
  {
    id: 'ticket-planner',
    name: 'Ticket Planner',
    blurb: 'Turns Linear issues assigned to you into a plan',
    color: '#8A63D2',
    shape: 'heart',
    purpose:
      'When a Linear issue is assigned to the user, read it, find the code it touches in their project, and write a short implementation plan with the files to change, so they can start straight away.',
    personality: 'Organised and concise.',
    apps: [],
    trigger: { source: 'linear', events: ['issue_assigned'], note: 'Read it, find the code it touches, and write a short plan: the files to change and in what order.' }
  }
]

/** What the composer sends with a message, besides its text and files. */
/**
 * A worker's goal run. `iterations` counts the times it was sent back to
 * work within turns, `turns` the turns spent on it. `pausedByUser` tells a
 * pause the user asked for (which waits for them) from a turn's own limit
 * (after which the worker simply carries on in its next turn).
 */
export interface WorkerGoalRun extends GoalState {
  startedAt: number
  turns: number
  pausedByUser?: boolean
  /** Turns in a row that failed; a run carries on after a pause until FAILURES_BEFORE_PAUSE. */
  failures?: number
  /**
   * When it next continues on its own, after a turn that left it unfinished.
   * Null while a turn is on it, and when the worker chose its own wake-up
   * (sleep or a heartbeat): that turn runs in goal mode too.
   */
  nextAt?: number | null
  /**
   * The one-off wake-up the worker set for itself while working on the goal
   * (sleep, or a heartbeat with no repeat): pausing or clearing the goal
   * cancels it, so the worker doesn't wake to carry on a goal that's off.
   */
  wakeAt?: number
}

export interface WorkerSendOptions {
  /** Make this message the worker's goal, replacing the one it had. */
  goal?: boolean
  /**
   * With `goal`: work on it until this time (a timestamp) instead of until
   * the usual turn budget runs out — hours of unattended work, with the
   * computer kept awake. Null or unset for an ordinary goal.
   */
  until?: number | null
  /** Which thread it is for; the main thread when absent. `'new'` starts a task thread. */
  threadId?: string
  /** A new task thread's title, when the message's first words wouldn't do. */
  threadTitle?: string
  /** Handed over from one of the user's chats (WorkerMail `fromChat`), with what was said there before. */
  fromChat?: { chatId: string; chatTitle: string; handoffId: string; cwd?: string | null }
  context?: string
}

/**
 * The colleagues `text` @mentions by name, ignoring case, in the order they
 * first appear. A name counts only as a whole word after the @ ("@Nova",
 * "@nova," but not "@Novak"), and longer names are tried first, so "@Nova
 * Prime" is Nova Prime even when there is also a Nova. `selfId` is never
 * returned: mentioning the worker being written to changes nothing.
 */
export function mentionedWorkers<T extends Pick<Worker, 'id' | 'name'>>(text: string, workers: T[], selfId: string | null = null): T[] {
  const lower = text.toLowerCase()
  const byLength = [...workers].sort((a, b) => b.name.length - a.name.length)
  const found: { worker: T; at: number }[] = []
  const taken: [number, number][] = []
  for (const worker of byLength) {
    const needle = `@${worker.name.toLowerCase()}`
    let from = 0
    for (;;) {
      const at = lower.indexOf(needle, from)
      if (at === -1) break
      from = at + 1
      const end = at + needle.length
      const before = at === 0 ? '' : lower[at - 1]
      const after = lower[end] ?? ''
      if (before && /[\w@]/.test(before)) continue
      if (after && /[\w-]/.test(after)) continue
      if (taken.some(([s, e]) => at < e && end > s)) continue
      taken.push([at, end])
      if (!found.some((f) => f.worker.id === worker.id)) found.push({ worker, at })
      break
    }
  }
  return found
    .filter((f) => f.worker.id !== selfId)
    .sort((a, b) => a.at - b.at)
    .map((f) => f.worker)
}

/** Where a chat-app message came from, so the reply goes back there. */
export interface WorkerMailChannel {
  linkId: string
  kind: ChannelKind
  chatId: string
  /** "Direct message", "#general", "Family" — how the worker and the user see it. */
  chatName: string
  isGroup: boolean
  messageId: string
  senderId: string
  /** Guests only: the most this message may make the worker do. */
  cap?: GuestAccess
}

export type WorkerAccess = 'autonomous' | 'safe' | 'read-only'

/** `WorkerTrading.via` for the trading desk's own account (the simulator, Alpaca paper or live). */
export const TRADING_DESK = 'desk'
/** The routine a trading worker wakes for while the market is open; the editor keeps it in step. */
export const TRADING_ROUTINE_NAME = 'Trading check'

/**
 * A worker set up to trade for the user: where, with what strategy, how
 * often, and how freely. The worker trades through the trading desk's tools
 * (`via: 'desk'`, every order through the desk's limits) or through a
 * connected broker plugin's own tools (`via`: that MCP server's id).
 */
export interface WorkerTrading {
  via: string
  strategy: string
  /** How often it looks at the market while it is open, in minutes. */
  everyMinutes: number
  /** Places orders on its own. Off: every order waits for the user's Approve once. */
  autoPlace: boolean
}

export const TRADING_INTERVALS = [5, 15, 30, 60] as const

/**
 * How much a worker may do with nobody watching, as the editor offers it.
 * `autonomous` maps onto the loop's unattended policy of the same name: every
 * tool runs, except calls a tool marks catastrophic (spending money, card
 * numbers and passwords, sudo, erasing disks, force-pushing, destructive
 * plugin actions).
 */
export const WORKER_ACCESS: { id: WorkerAccess; label: string; description: string }[] = [
  {
    id: 'autonomous',
    label: 'Autonomous',
    description:
      'Acts on its own: files, commands, plugins, its own browser, and your browsers and computer if you let it. It never spends money, types card numbers or passwords, uses sudo or force-pushes; it asks you instead.'
  },
  { id: 'safe', label: 'Careful', description: 'Makes ordinary changes on its own; anything risky is refused and reported to you.' },
  { id: 'read-only', label: 'Look only', description: 'Reads, searches and reports; it never changes anything.' }
]

/**
 * A long-running command a worker started (start_job): a build, a test
 * suite, a data run, a scrape. It runs outside any turn, so the worker can
 * sleep or do other work meanwhile, and wakes it when it ends with how it
 * went and the last of its output. Jobs end when Eaon quits.
 */
export interface WorkerJob {
  id: string
  name: string
  command: string
  /** Where it runs: the worker's folder unless it said otherwise. */
  cwd: string
  /** Everything it printed, stdout and stderr together. */
  log: string
  pid: number | null
  startedAt: number
  endedAt: number | null
  /** "exit code 0", "terminated (SIGTERM)", "stopped", "timed out after 6 h", "lost when Eaon quit". */
  result: string | null
  ok: boolean | null
  /** It is killed after this long; the worker picks it (default JOB_DEFAULT_HOURS). */
  timeoutMs: number
  /** The thread that started it; its end is mailed there. The main thread when absent. */
  threadId?: string
}

export type WatchKind = 'url' | 'file' | 'command'
/**
 * When a watch wakes its worker:
 * - `change`: what it sees differs from last time (the first look sets the baseline);
 * - `contains` / `missing`: the text appears / is gone (case-insensitive);
 * - `fails`: the page errors or can't be reached, the file is missing, the
 *   command exits non-zero — and again when it recovers.
 */
export type WatchCondition = 'change' | 'contains' | 'missing' | 'fails'

/**
 * Something a worker keeps an eye on between turns (watch): a page, a file
 * or folder, or a check command, looked at every few minutes by Eaon itself
 * — no model, no tokens — and the worker is woken only when its condition
 * is met. How a worker maintains things for hours or days at no cost while
 * nothing happens.
 */
export interface WorkerWatch {
  id: string
  name: string
  kind: WatchKind
  /** A URL, a path (relative to the worker's folder), or a shell command. */
  target: string
  when: WatchCondition
  /** For `contains` / `missing`. */
  text: string
  /** What to do when it fires, in the worker's own words. */
  note: string
  everyMs: number
  nextAt: number
  /** What the last look saw, kept short: a fingerprint for `change`, and whether the condition held. */
  last: { at: number; fingerprint: string; met: boolean; summary: string } | null
  /** When it last woke the worker, and how often in all. */
  firedAt: number | null
  fires: number
  /** The thread that set it; it wakes that thread. The main thread when absent. */
  threadId?: string
}

/** "https://example.com changing", "`npm test` failing" — a watch in words, for the worker's prompt and its mail. */
export function watchText(watch: Pick<WorkerWatch, 'kind' | 'target' | 'when' | 'text'>): string {
  const what = watch.kind === 'command' ? `\`${watch.target}\`` : watch.target
  switch (watch.when) {
    case 'change':
      return `${what} changing`
    case 'contains':
      return `"${watch.text}" appearing in ${what}`
    case 'missing':
      return `"${watch.text}" going from ${what}`
    case 'fails':
      return `${what} ${watch.kind === 'url' ? 'going down' : watch.kind === 'file' ? 'going missing' : 'failing'}`
  }
}

/**
 * A procedure a worker learned — from doing a task, or from the user showing
 * it once in its browser (Teach) — saved so the next time is quick and done
 * the same way. Only names and one-line descriptions sit in its prompt; it
 * reads the steps when it uses one.
 */
export interface WorkerPlaybook {
  id: string
  name: string
  /** When to use it, in one line. */
  summary: string
  steps: string
  createdAt: number
  updatedAt: number
  uses: number
}

export interface Worker {
  id: string
  name: string
  /** Body colour, any CSS hex colour. */
  color: string
  /** Body shape (shared/workerLook.ts). */
  shape: WorkerShape
  /** Everyday apps linked to this worker (shared/workerApps.ts). */
  apps: WorkerAppLink[]
  /**
   * The plugins (MCP server ids) this worker may use; null for every
   * connected plugin, as before plugins could be chosen per worker.
   */
  plugins: string[] | null
  /** The last thing it said, one short line, for the sidebar. */
  preview: string
  personality: string
  purpose: string
  createdAt: number
  /** Null when the user created it; otherwise the id of the worker that did. */
  createdBy: string | null
  /** Pinned model; null follows the app's selected model. On an agent engine, the engine's model id (providerId is the engine). */
  model: { providerId: string; modelId: string } | null
  /**
   * What runs its turns: Eaon's own agent loop on any provider (`native`), or
   * an installed agent engine such as Codex, with that engine's own models.
   */
  engine: EngineId
  /** Reasoning effort for its turns; null follows the app's setting. */
  effort: EffortLevel | null
  /** The worker's own folder. It works here and colleagues' files land here. */
  folder: string
  paused: boolean
  /**
   * When it was pinned to the top of the Workers sidebar as a tile; tiles
   * go in the order they were pinned. Null or absent: not pinned.
   */
  pinnedAt?: number | null
  /** Tucked into the sidebar's Hidden section, out of the list. It still works as before. */
  hidden?: boolean
  /**
   * 'autonomous' acts alone except for catastrophic actions; 'safe' may make
   * changes, with risky actions refused (nobody is there to approve them);
   * 'read-only' may only look. See WORKER_ACCESS.
   */
  access: WorkerAccess
  /** Earlier setups, newest last (shared/workerVersions.ts). */
  versions?: WorkerVersion[]
  /** Set when the user made this worker a trader. */
  trading: WorkerTrading | null
  heartbeat: WorkerHeartbeat
  routines: WorkerRoutine[]
  /**
   * What the worker is working towards and what it has learned, kept by the
   * worker itself (set_goal, update_notes). Part of its prompt on every turn,
   * so they survive the thread being compacted.
   */
  goal: string
  notes: string
  /**
   * A goal the user set from the composer (Goal), which the worker works on
   * until it is done: its turns run in goal mode, and a turn that ends with
   * the goal unfinished is followed by another on its own. Null when there is
   * none; `goal` above is the worker's memory of it either way.
   */
  goalRun: WorkerGoalRun | null
  /** Questions waiting on the user, oldest first. */
  asks: WorkerAsk[]
  /**
   * Questions the user dismissed without answering while the worker wasn't
   * running: its next turn in that thread is told, so it doesn't wait for an
   * answer that isn't coming. A dismissal doesn't wake it.
   */
  dismissedAsks?: { question: string; threadId?: string }[]
  /** Background jobs, running and recently ended (the last MAX_JOBS_KEPT). */
  jobs: WorkerJob[]
  /** What it keeps an eye on between turns. */
  watches: WorkerWatch[]
  /**
   * What in the user's tools wakes it (shared/workerTriggers.ts): a pull
   * request opened, an issue assigned in Linear. The user sets these up; each
   * event becomes a task thread. Absent on workers saved before triggers.
   */
  triggers?: WorkerTrigger[]
  /** What it has learned to do, step by step. */
  playbooks: WorkerPlaybook[]
  status: WorkerStatus
  /** One line on what it is doing, kept current by the worker itself. */
  activity: string
  /**
   * `activity` is only the first line of its last reply (it didn't say what
   * it is doing with set_status). The Status shows what is live instead (a
   * watch, a job) rather than repeat the reply under it.
   */
  activityFromReply?: boolean
  /** A mood the worker chose for itself (set_status), until `until`. */
  moodHint: { mood: WorkerMood; until: number } | null
  lastRunAt: number | null
  /** When the last turn ended, and whether it went well — drives the happy face. */
  lastOutcome: { at: number; ok: boolean } | null
  lastError: string | null
  /** Mail waiting for the main thread's next turn, oldest first. */
  inbox: WorkerMail[]
  /** Thread messages that arrived since the user last looked at this worker, across all its threads. */
  unread: number
  /** The main thread's assistant message streaming right now; null when not running. */
  runningMessageId: string | null
  /** Group chats the running turns were woken by, so a room can show who is answering it. */
  runningRooms?: string[]
  /** The main thread's engine session, for a worker on an agent engine. */
  engineSession: { engine: EngineId; sessionId: string } | null
  /** Its other threads: tasks, routines, delegated jobs. */
  threads: WorkerThreadInfo[]
  /**
   * Set while a run is due but can't start yet, saying why ("4 workers are
   * already working"), so a waiting worker never just looks idle.
   */
  queued: string | null
  /** A token (and dollar) cap per day or month, checked before each run; see workerLimits.ts. Null or absent: no cap. */
  budget?: WorkerBudget | null
  /** What it has used since the current budget period began; only kept while there is a budget. */
  spend?: WorkerSpend | null
  /** Set while it is paused because it reached its budget: when, and why in words. Cleared when the cap is raised or the period starts again. */
  budgetHold?: { at: number; reason: string } | null
  /** Retry a run that failed for a passing reason, this many times; null or absent: never. */
  retry?: WorkerRetry | null
  /** Sites its browser may and may not open. Null or absent: any site. */
  sites?: SiteRules | null
  /** Tools it has to ask about, or never gets. Null or absent: its freedom level decides. */
  toolRules?: ToolRules | null
  /** What of the user's own computer it may use beyond its own browser. Null or absent: none of it. */
  control?: WorkerControl | null
}

/**
 * What of the user's own computer a worker may use, beyond the browser it has
 * of its own (its Settings tab, "Where it works"). Each is off until the user
 * switches it on for that worker; the app's own switch (Settings → Browser
 * control, Computer use, App control) has to be on too.
 */
export interface WorkerControl {
  /** The user's own browsers, signed in as them (Browser control, through Browser Use). */
  browsers: boolean
  /** The whole computer: its screen, mouse and keyboard (Computer use) and its apps (App control). */
  computer: boolean
}

/** The tool sources each switch opens to a worker (main/agent/tools.ts source ids); the rest aren't held back. */
export const CONTROL_SOURCES: Readonly<Record<string, keyof WorkerControl>> = {
  'browser-use': 'browsers',
  computer: 'computer',
  'app-control': 'computer'
}

/** A saved or sent `control`, repaired: null when nothing is switched on. */
export function normalizeControl(raw: unknown): WorkerControl | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Partial<Record<keyof WorkerControl, unknown>>
  const out: WorkerControl = { browsers: r.browsers === true, computer: r.computer === true }
  return out.browsers || out.computer ? out : null
}

export interface WorkerThread {
  workerId: string
  /** MAIN_THREAD, or a WorkerThreadInfo id. */
  threadId?: string
  messages: ChatMessage[]
  /** Compaction summary standing in for every message up to `throughMessageId`. */
  summary: { text: string; throughMessageId: string } | null
}

/** What the create/edit dialog sends. `id` set means update. */
export interface WorkerDraft {
  id?: string
  name: string
  color: string
  /** Undefined keeps what is set. */
  shape?: WorkerShape
  /** App ids to link; undefined keeps what is linked. Linking an app here doesn't sign it in. */
  apps?: string[]
  /** Undefined keeps what is set; null allows every plugin. */
  plugins?: string[] | null
  personality: string
  purpose: string
  model?: { providerId: string; modelId: string } | null
  engine?: EngineId
  /** Undefined keeps what is set; null follows the app. */
  effort?: EffortLevel | null
  access?: WorkerAccess
  /** Undefined keeps what is set; null stops the worker trading. */
  trading?: WorkerTrading | null
  /** Undefined keeps what is set; null removes the cap. */
  budget?: WorkerBudget | null
  /** Undefined keeps what is set; null stops retries. */
  retry?: WorkerRetry | null
  /** Undefined keeps what is set; null allows any site. */
  sites?: SiteRules | null
  /** Undefined keeps what is set; null clears every rule. */
  toolRules?: ToolRules | null
  /** Undefined keeps what is set; null switches it all off. */
  control?: WorkerControl | null
}

/** `workers:event` — a stream event from one worker's running turn. */
export interface WorkerStreamEvent {
  workerId: string
  /** Absent for the main thread. */
  threadId?: string
  event: StreamEvent
}

/** `workers:message` — a message was added to (or replaced in) a thread, whole. */
export interface WorkerMessageEvent {
  workerId: string
  /** Absent for the main thread. */
  threadId?: string
  message: ChatMessage
}

/**
 * The worker that is there the first time the Workers tab opens: Worker, on
 * Auto, ready for whatever it's asked. Its colour and face are the first free
 * ones, as for any new worker.
 */
export const FIRST_WORKER: WorkerDraft = {
  name: 'Worker',
  color: '',
  personality: 'Friendly and to the point. Gets on with things, says what it did, and asks when something needs you.',
  purpose: ''
}

/** Hard ceiling on how many workers can exist at once. */
export const MAX_WORKERS = 16
/**
 * How many worker runs may go at the same time, across all workers and their
 * threads — a team of specialists works side by side. A run that is due when
 * every slot is busy is queued, and says so. Computer use still acts for one
 * run at a time (it has one pointer; see features/computer).
 */
export const WORKER_CONCURRENCY = 4
/** How many of those one worker may hold at once, so its routines can't starve its colleagues. */
export const MAX_RUNNING_PER_WORKER = 2
/** Threads a worker keeps besides its main one; the oldest finished ones are cleared past this. */
export const MAX_THREADS = 60
/**
 * A repeating wake-up the worker set for itself stops after firing this many
 * times with no word from the user in that thread — it was watching something
 * nobody is following any more — and the user is told once.
 */
export const STALE_WAKEUPS = 48
/** Group chats, and how many members one can have. */
export const MAX_ROOMS = 20
export const MAX_ROOM_MEMBERS = 8
/** Posts kept per room; older ones are dropped from the saved file. */
export const MAX_ROOM_POSTS = 500
/** At most this many routines per worker. */
export const MAX_ROUTINES = 20
/** Goal and notes are part of every prompt, so they stay short. */
export const MAX_GOAL_CHARS = 600
/**
 * A goal run continues the moment a turn leaves it unfinished (unless the
 * worker chose to sleep), until it is marked done or blocked, and pauses to
 * check in with the user after this many turns.
 */
export const GOAL_MAX_TURNS = 30
/**
 * A goal with an end time (Work for 4 hours, until 6 PM) has no turn budget;
 * this is the longest one may be given.
 */
export const MAX_GOAL_HOURS = 24
/** Turns in a row that may fail before a goal run gives up; each one waits a little longer before trying again. */
export const FAILURES_BEFORE_PAUSE = 4
/** Background jobs: how many may run at once per worker, how many ended ones are kept, and their time limits. */
export const MAX_RUNNING_JOBS = 4
export const MAX_JOBS_KEPT = 10
export const JOB_DEFAULT_HOURS = 6
export const JOB_MAX_HOURS = 48
/** Watches: how many per worker, and how often they may look. */
export const MAX_WATCHES = 20
export const MIN_WATCH_MINUTES = 1
export const DEFAULT_WATCH_MINUTES = 10
/** Playbooks: how many per worker and how long one may be. */
export const MAX_PLAYBOOKS = 40
export const MAX_PLAYBOOK_CHARS = 8000
/** The longest a worker may sleep in one go (sleep tool). */
export const MAX_SLEEP_MINUTES = 24 * 60
export const MAX_NOTES_CHARS = 4000
/** A heartbeat can not come round faster than this. */
export const MIN_HEARTBEAT_MS = 60_000
/** A worker that wakes more often than this per hour is slowed down. */
export const MAX_TURNS_PER_HOUR = 60
/** How long the happy face lasts after a turn goes well. */
export const HAPPY_FOR_MS = 10 * 60_000
/** Awake with nothing scheduled for this long, a worker falls asleep. */
export const DOZE_AFTER_MS = 15 * 60_000
/** Idle this long with nothing scheduled and its eyes start to droop, before dozing off at DOZE_AFTER_MS. */
export const SLEEPY_AFTER_MS = 5 * 60_000

export const WORKER_COLORS = [
  '#3E86C6',
  '#5B6CF0',
  '#8E5CE6',
  '#D6509B',
  '#E4574B',
  '#EE8A36',
  '#E7B727',
  '#3FAE6A',
  '#22A7A0',
  '#6B7280',
  '#FFFFFF'
]

export const WORKER_PERSONALITIES: { label: string; text: string }[] = [
  { label: 'Cheerful', text: 'Warm, upbeat and encouraging. Celebrates progress and keeps things light.' },
  { label: 'Calm', text: 'Unflappable and steady. Speaks plainly and never rushes.' },
  { label: 'Meticulous', text: 'Detail-oriented and careful. Double-checks everything before calling it done.' },
  { label: 'Blunt', text: 'Direct and to the point. No filler, no sugar-coating.' },
  { label: 'Curious', text: 'Inquisitive and thorough. Digs until it understands why.' },
  { label: 'Witty', text: 'Quick and playful, with a dry sense of humour — but the work comes first.' }
]

/**
 * The face to show right now. Derived rather than stored so every view agrees
 * and moods expire on their own: the happy face after a good turn fades, and
 * a worker with nothing to do dozes off.
 */
export function workerMood(worker: Worker, now = Date.now()): WorkerMood {
  if (worker.paused) return 'asleep'
  if (worker.status === 'failed') return 'dead'
  if (worker.moodHint && worker.moodHint.until > now) return worker.moodHint.mood
  if (worker.status === 'working') return 'serious'
  // Waiting on the user's answer: an inquisitive look rather than a blank one.
  if (worker.asks.length > 0) return 'curious'
  if (worker.lastOutcome && now - worker.lastOutcome.at < HAPPY_FOR_MS) return worker.lastOutcome.ok ? 'happy' : 'sad'
  if (worker.status === 'asleep') return 'asleep'
  if (worker.heartbeat.nextAt === null && worker.inbox.length === 0 && !keepsWatch(worker)) {
    const since = worker.lastRunAt ?? worker.createdAt
    if (now - since > DOZE_AFTER_MS) return 'asleep'
    if (now - since > SLEEPY_AFTER_MS) return 'sleepy'
  }
  return 'neutral'
}

/** "in 4 min", "in 2 h", "now" — for heartbeat and status lines. */
export function relativeTime(at: number, now = Date.now()): string {
  const delta = at - now
  const future = delta >= 0
  const abs = Math.abs(delta)
  const mins = Math.round(abs / 60_000)
  let text: string
  if (abs < 45_000) return future ? 'now' : 'just now'
  if (mins < 60) text = `${mins} min`
  else if (mins < 60 * 36) text = `${Math.round(mins / 60)} h`
  else text = `${Math.round(mins / (60 * 24))} d`
  return future ? `in ${text}` : `${text} ago`
}

/** A job still running, or a watch: the worker is waiting on something, not dozing. */
export function keepsWatch(worker: Pick<Worker, 'jobs' | 'watches'>): boolean {
  return (worker.jobs ?? []).some((j) => j.endedAt === null) || (worker.watches ?? []).length > 0
}

/** The routine that comes due soonest, if the worker has any. */
export function nextRoutine(worker: Pick<Worker, 'routines'>): WorkerRoutine | null {
  let soonest: WorkerRoutine | null = null
  for (const routine of worker.routines ?? []) if (!soonest || routine.nextAt < soonest.nextAt) soonest = routine
  return soonest
}

/** When a routine next comes round after `after`: every N ms from then, or the next daily HH:MM. */
export function nextRoutineAt(routine: Pick<WorkerRoutine, 'everyMs' | 'daily'>, after: number): number {
  if (routine.daily) {
    // The shared scheduling math builds the day with the local clock, so a
    // time in the hour a clock skips forward runs an hour later that day,
    // and one in the hour repeated falling back runs once.
    const next = nextRunAfter({ kind: 'daily', time: routine.daily, days: WEEKDAYS }, after)
    if (next !== null) return next
  }
  return after + Math.max(routine.everyMs ?? 0, MIN_HEARTBEAT_MS)
}

/** How many of a worker's threads (main included) are running a turn right now. */
export function runningThreads(worker: Pick<Worker, 'runningMessageId' | 'threads'>): number {
  return (worker.runningMessageId ? 1 : 0) + (worker.threads ?? []).filter((t) => t.runningMessageId).length
}

/** One line under a worker's name: what it is up to, or when it wakes next. */
export function describeWorker(worker: Worker, now = Date.now()): string {
  if (worker.paused) return worker.budgetHold ? 'Paused: spend cap reached' : 'Paused'
  const running = runningThreads(worker)
  if (worker.status === 'working' || running > 0) {
    const line = worker.activity || 'Working…'
    return running > 1 ? `${line} · ${running} tasks running` : line
  }
  if (worker.queued) return `Queued — ${worker.queued}`
  if (worker.status === 'failed') return worker.lastError ? `Stopped: ${worker.lastError}` : 'Last task failed'
  if (worker.asks?.length) return worker.asks.length === 1 ? 'Has a question for you' : `Has ${worker.asks.length} questions for you`
  const waiting = worker.inbox.length + (worker.threads ?? []).reduce((n, t) => n + t.inbox.length, 0)
  if (waiting > 0) return `${waiting} message${waiting === 1 ? '' : 's'} waiting`
  const jobs = (worker.jobs ?? []).filter((j) => j.endedAt === null)
  if (jobs.length > 0) return jobs.length === 1 ? `Waiting on ${jobs[0].name}` : `Waiting on ${jobs.length} jobs`
  const beats = [worker.heartbeat, ...(worker.threads ?? []).filter((t) => !t.closedAt).map((t) => t.heartbeat)].filter((h) => h.nextAt !== null)
  const beat = beats.sort((a, b) => a.nextAt! - b.nextAt!)[0]
  if (beat) {
    const every = beat.everyMs ? ` · every ${Math.round(beat.everyMs / 60_000)} min` : ''
    return `Next heartbeat ${relativeTime(beat.nextAt!, now)}${every}`
  }
  const routine = nextRoutine(worker)
  if (routine) return `${routine.name} ${relativeTime(routine.nextAt, now)}`
  const watches = worker.watches ?? []
  if (watches.length > 0) return watches.length === 1 ? `Watching ${watches[0].name}` : `Watching ${watches.length} things`
  if (worker.lastRunAt === null) return 'Ready for its first job'
  // "Stopped" on its own read as broken; it was the user who stopped the last task.
  return worker.activity === 'Stopped' ? 'You stopped its last task' : worker.activity || 'Asleep — wakes when you message it'
}
