import { execFile } from 'node:child_process'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { AgentTool, ToolContext } from '../../agent/tools'
import type { PrivacyPane } from '@shared/workerApps'
import { runJxa, type ScriptRunner } from './household'

/**
 * The apps on this Mac a worker can be connected to (shared/workerApps.ts,
 * the `mac-*` apps): Messages, Mail, Notes, Contacts and the Mac's location,
 * beside Calendar and Reminders (household.ts) and Shortcuts (shortcuts.ts).
 *
 * Each is worked through the Mac itself: the app's scripting interface
 * (JavaScript for Automation via `osascript`), Messages' own database for
 * reading texts (it has no scripting for that), and the window's location
 * for where the Mac is. macOS asks the user once for each; until they allow
 * it, every call fails with a message saying where to.
 *
 * Values from the model reach a script only as JSON literals and a query
 * only as a quoted SQL string, never as code. Sending a text waits for the
 * user's OK every time; Mail only drafts, and nothing here deletes.
 */

export type SqlRunner = (database: string, sql: string) => Promise<string>
export interface Position {
  latitude: number
  longitude: number
  /** Metres. */
  accuracy: number
}
export type Locator = () => Promise<Position>

const TIMEOUT_MS = 45_000
const MESSAGES_DB = (): string => join(homedir(), 'Library', 'Messages', 'chat.db')
/** System Settings panes for what macOS asks, so a refusal can say where to allow it. */
export const PRIVACY_PANES: Record<PrivacyPane, string> = {
  fullDisk: 'x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles',
  automation: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Automation',
  location: 'x-apple.systempreferences:com.apple.preference.security?Privacy_LocationServices',
  contacts: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Contacts'
}

export class NeedsPermission extends Error {
  constructor(
    message: string,
    readonly pane: PrivacyPane
  ) {
    super(message)
  }
}

export const runSqlite: SqlRunner = (database, sql) =>
  new Promise((resolve, reject) => {
    execFile('/usr/bin/sqlite3', ['-readonly', '-json', database, sql], { timeout: TIMEOUT_MS, maxBuffer: 8 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) {
        const text = `${stderr || error.message}`
        // Messages' folder is behind Full Disk Access: without it the file can't even be opened.
        if (/authorization denied|unable to open database|operation not permitted/i.test(text)) {
          reject(new NeedsPermission('macOS hasn’t let Eaon read your texts yet. Turn on Eaon in System Settings → Privacy & Security → Full Disk Access, then try again.', 'fullDisk'))
        } else reject(new Error(text.trim().split('\n')[0] || 'Couldn’t read Messages.'))
        return
      }
      resolve(stdout.trim())
    })
  })

const lit = (value: unknown): string => JSON.stringify(value)
/** A SQL string literal: quotes doubled, so a value can never end it. */
const sqlText = (value: string): string => `'${value.replace(/\0/g, '').replace(/'/g, "''")}'`
const clip = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text)
const str = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')
const count = (value: unknown, fallback: number, max: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.max(1, Math.min(max, Math.round(value))) : fallback

/** Messages keeps time as nanoseconds (seconds, before High Sierra) since 2001. */
export function messagesTime(raw: number): number {
  const APPLE_EPOCH = 978_307_200_000
  return raw > 1e12 ? Math.round(raw / 1e6) + APPLE_EPOCH : Math.round(raw * 1000) + APPLE_EPOCH
}

/**
 * A text's words when Messages kept them only in `attributedBody` (most texts
 * since Ventura): an archived NSAttributedString whose string follows the
 * class name, after five bytes of header, with its length in front.
 */
export function attributedText(hex: string | null | undefined): string {
  if (!hex) return ''
  const bytes = Buffer.from(hex, 'hex')
  const at = bytes.indexOf('NSString')
  if (at < 0) return ''
  let p = at + 'NSString'.length + 5
  if (p >= bytes.length) return ''
  let length = bytes[p]
  p += 1
  if (length === 0x81) {
    if (p + 2 > bytes.length) return ''
    length = bytes.readUInt16LE(p)
    p += 2
  } else if (length === 0x82) {
    if (p + 4 > bytes.length) return ''
    length = bytes.readUInt32LE(p)
    p += 4
  }
  if (p + length > bytes.length) return ''
  return bytes.subarray(p, p + length).toString('utf8')
}

export interface Text {
  at: number
  fromMe: boolean
  /** The other person's phone number or email; empty for a text the user sent to a group. */
  handle: string
  text: string
  /** The conversation's id, which `send` takes for a group. */
  chat: string
  /** A group's name, when it has one. */
  chatName: string
}

export interface Mail {
  id: number
  subject: string
  from: string
  at: string
  read: boolean
}

export interface Note {
  id: string
  name: string
  modified: string
}

export interface Person {
  name: string
  organization: string
  phones: string[]
  emails: string[]
  addresses: string[]
  birthday: string | null
}

const PEOPLE_LIMIT = 10
const digits = (text: string): string => text.replace(/\D/g, '')

/** "Ana <ana@x.com>" → "ana@x.com". */
export function addressOf(sender: string): string {
  return /<([^>]+)>/.exec(sender)?.[1]?.trim() ?? sender.trim()
}

/** Plain text as a note's HTML body: the title as its heading, then a line per line. */
export function noteHtml(title: string, body: string): string {
  const esc = (t: string): string => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const lines = body.split('\n').map((line) => `<div>${line.trim() ? esc(line) : '<br>'}</div>`)
  return `<div><h1>${esc(title)}</h1></div>${lines.join('')}`
}

export function createMacApps(deps: { run?: ScriptRunner; sql?: SqlRunner; locate?: Locator } = {}) {
  const run = deps.run ?? runJxa
  const sql = deps.sql ?? runSqlite
  const json = async <T>(script: string): Promise<T> => {
    const out = await run(script)
    try {
      return JSON.parse(out || 'null') as T
    } catch {
      throw new Error(`Unexpected answer from the app: ${out.slice(0, 200)}`)
    }
  }

  return {
    /** Recent texts, newest first; only one person's or conversation's with `withWho`. */
    async texts(withWho = '', limit = 20): Promise<Text[]> {
      const who = withWho.trim()
      const match = who
        ? `AND (h.id LIKE ${sqlText(`%${who}%`)} OR c.chat_identifier LIKE ${sqlText(`%${who}%`)} OR c.display_name LIKE ${sqlText(`%${who}%`)}${
            digits(who).length >= 7 ? ` OR replace(replace(replace(replace(h.id,'+',''),'-',''),' ',''),'(','') LIKE ${sqlText(`%${digits(who).slice(-10)}%`)}` : ''
          })`
        : ''
      const out = await sql(
        MESSAGES_DB(),
        `SELECT m.date AS date, m.is_from_me AS me, m.text AS text, hex(m.attributedBody) AS body, h.id AS handle, c.guid AS chat, c.display_name AS chatName
         FROM message m
         LEFT JOIN handle h ON h.ROWID = m.handle_id
         LEFT JOIN chat_message_join cmj ON cmj.message_id = m.ROWID
         LEFT JOIN chat c ON c.ROWID = cmj.chat_id
         WHERE (m.text IS NOT NULL OR m.attributedBody IS NOT NULL) AND m.associated_message_type = 0 ${match}
         ORDER BY m.date DESC LIMIT ${Math.max(1, Math.min(200, Math.round(limit)))}`
      )
      const rows = (out ? JSON.parse(out) : []) as { date: number; me: number; text: string | null; body: string | null; handle: string | null; chat: string | null; chatName: string | null }[]
      return rows
        .map((r) => ({
          at: messagesTime(Number(r.date) || 0),
          fromMe: r.me === 1,
          handle: r.handle ?? '',
          text: (r.text ?? attributedText(r.body)).replace(/￼/g, '[attachment]').trim(),
          chat: r.chat ?? '',
          chatName: r.chatName ?? ''
        }))
        .filter((t) => t.text)
    },

    /** Sends `text` to a phone number or email, or to a conversation by its id (a group's). */
    async sendText(to: string, text: string): Promise<string> {
      if (!to.trim()) throw new Error('Say who to text: a phone number, an email, or a conversation’s id.')
      if (!text.trim()) throw new Error('There is nothing to send.')
      return run(`
        const M = Application('Messages');
        const to = ${lit(to.trim())}, text = ${lit(text)};
        let target;
        if (to.includes(';')) target = M.chats.byId(to);
        else {
          const accounts = M.accounts();
          const account = accounts.find((a) => { try { return a.serviceType() === 'iMessage' && a.enabled() } catch (e) { return false } }) || accounts[0];
          if (!account) throw new Error('Messages has no account signed in.');
          target = account.participants.byName(to);
        }
        M.send(text, { to: target });
        'Sent'`)
    },

    /** Inbox mail from the last `days` days, newest first; only what matches `query` in its subject or sender when given. */
    async searchMail(query = '', days = 14, limit = 20, unreadOnly = false): Promise<Mail[]> {
      const since = new Date(Date.now() - Math.max(1, Math.min(365, Math.round(days))) * 86_400_000)
      const list = await json<Mail[]>(`
        const Mail = Application('Mail');
        const q = ${lit(query.trim())};
        const since = new Date(${lit(since.toISOString())});
        const when = { dateReceived: { _greaterThan: since } };
        const test = q ? { _and: [when, { _or: [{ subject: { _contains: q } }, { sender: { _contains: q } }] }] } : when;
        const ref = Mail.inbox.messages.whose(${unreadOnly ? "{ _and: [test, { readStatus: false }] }" : 'test'});
        const ids = ref.id(), subjects = ref.subject(), senders = ref.sender(), dates = ref.dateReceived(), read = ref.readStatus();
        JSON.stringify(ids.map((id, i) => ({ id, subject: subjects[i] || '', from: senders[i] || '', at: dates[i] ? dates[i].toISOString() : '', read: Boolean(read[i]) })))`)
      return (list ?? []).sort((a, b) => b.at.localeCompare(a.at)).slice(0, Math.max(1, Math.min(50, Math.round(limit))))
    },

    /** One message in the inbox, by the id `searchMail` gave. */
    async readMail(id: number): Promise<{ subject: string; from: string; to: string[]; at: string; body: string }> {
      const found = await json<{ subject: string; from: string; to: string[]; at: string; body: string } | null>(`
        const Mail = Application('Mail');
        const m = Mail.inbox.messages.whose({ id: ${lit(id)} })()[0];
        if (!m) JSON.stringify(null);
        else JSON.stringify({ subject: m.subject() || '', from: m.sender() || '', to: m.toRecipients.address(), at: m.dateReceived().toISOString(), body: (m.content() || '').slice(0, 12000) })`)
      if (!found) throw new Error('That message isn’t in the inbox any more. Search again for its id.')
      return found
    },

    /** Opens a new message in Mail, written and addressed, for the user to read and send. Never sends. */
    async draftMail(draft: { to: string[]; cc?: string[]; subject: string; body: string }): Promise<string> {
      if (draft.to.length === 0) throw new Error('Say who the mail is to.')
      return run(`
        const Mail = Application('Mail');
        const msg = Mail.OutgoingMessage({ subject: ${lit(draft.subject)}, content: ${lit(draft.body)}, visible: true });
        Mail.outgoingMessages.push(msg);
        for (const address of ${lit(draft.to)}) msg.toRecipients.push(Mail.Recipient({ address }));
        for (const address of ${lit(draft.cc ?? [])}) msg.ccRecipients.push(Mail.CcRecipient({ address }));
        'Draft open in Mail'`)
    },

    /** Notes whose title or text has `query`, or the most recently changed ones without it. */
    async searchNotes(query = '', limit = 15): Promise<Note[]> {
      const list = await json<Note[]>(`
        const N = Application('Notes');
        const q = ${lit(query.trim())};
        let ref = N.notes;
        if (q) {
          ref = N.notes.whose({ _or: [{ name: { _contains: q } }, { plaintext: { _contains: q } }] });
          try { ref.id() } catch (e) { ref = N.notes.whose({ name: { _contains: q } }) }
        }
        const ids = ref.id(), names = ref.name(), modified = ref.modificationDate();
        JSON.stringify(ids.map((id, i) => ({ id, name: names[i] || '', modified: modified[i] ? modified[i].toISOString() : '' })))`)
      return (list ?? []).sort((a, b) => b.modified.localeCompare(a.modified)).slice(0, Math.max(1, Math.min(50, Math.round(limit))))
    },

    async readNote(id: string): Promise<{ name: string; text: string; modified: string }> {
      const found = await json<{ name: string; text: string; modified: string } | null>(`
        const N = Application('Notes');
        const n = N.notes.whose({ id: ${lit(id)} })()[0];
        if (!n) JSON.stringify(null);
        else JSON.stringify({ name: n.name() || '', text: (n.plaintext() || '').slice(0, 12000), modified: n.modificationDate().toISOString() })`)
      if (!found) throw new Error('There is no note with that id. Search again for it.')
      return found
    },

    /** A new note in `folder` (by name) or the default folder. */
    async createNote(note: { title: string; body: string; folder?: string }): Promise<string> {
      if (!note.title.trim()) throw new Error('Give the note a title.')
      return run(`
        const N = Application('Notes');
        const account = N.defaultAccount();
        const wanted = ${lit(note.folder ?? '')};
        const folder = (wanted && account.folders().find((f) => f.name().toLowerCase() === wanted.toLowerCase())) || account.defaultFolder();
        folder.notes.push(N.Note({ body: ${lit(noteHtml(note.title.trim(), note.body))} }));
        'Saved in ' + folder.name()`)
    },

    /** People by name, company or nickname; by phone number or email when that's what `query` is. */
    async people(query: string): Promise<Person[]> {
      const q = query.trim()
      if (!q) throw new Error('Say who to look up.')
      const byHandle = q.includes('@') || digits(q).length >= 7
      const list = await json<Person[]>(`
        const C = Application('Contacts');
        const q = ${lit(q)};
        const fmt = (p) => {
          let birthday = null;
          try { const b = p.birthDate(); birthday = b ? b.toISOString().slice(0, 10) : null } catch (e) {}
          return { name: p.name() || '', organization: p.organization() || '', phones: p.phones.value(), emails: p.emails.value(), addresses: p.addresses().map((a) => (a.formattedAddress() || '').replace(/\\n/g, ', ')), birthday };
        };
        let found = [];
        if (${byHandle}) {
          const want = q.includes('@') ? q.toLowerCase() : q.replace(/\\D/g, '').slice(-10);
          const phones = C.people.phones.value(), emails = C.people.emails.value();
          const all = C.people();
          for (let i = 0; i < all.length && found.length < ${PEOPLE_LIMIT}; i++) {
            const hit = q.includes('@') ? (emails[i] || []).some((e) => (e || '').toLowerCase() === want) : (phones[i] || []).some((p) => (p || '').replace(/\\D/g, '').endsWith(want));
            if (hit) found.push(all[i]);
          }
        } else {
          found = C.people.whose({ _or: [{ name: { _contains: q } }, { organization: { _contains: q } }, { nickname: { _contains: q } }] })().slice(0, ${PEOPLE_LIMIT});
        }
        JSON.stringify(found.map(fmt))`)
      return list ?? []
    },

    /** Where this Mac is. */
    async position(): Promise<Position> {
      if (!deps.locate) throw new Error('Location isn’t available here.')
      return deps.locate()
    },

    /**
     * Asks macOS for the app once, while the user is looking (from Connect),
     * so its "Eaon wants to…" prompt comes up then rather than mid-task.
     */
    async check(appId: string): Promise<void> {
      switch (appId) {
        case 'messages':
          await sql(MESSAGES_DB(), 'SELECT count(*) AS n FROM chat')
          await run(`Application('Messages').accounts.length`)
          return
        case 'mail':
          await run(`Application('Mail').accounts.length`)
          return
        case 'notes':
          await run(`Application('Notes').accounts.length`)
          return
        case 'contacts':
          await run(`Application('Contacts').people.length`)
          return
        case 'calendar':
          await run(`Application('Calendar').calendars.length`)
          return
        case 'reminders':
          await run(`Application('Reminders').lists.length`)
          return
        case 'location':
          if (!deps.locate) throw new Error('Location isn’t available here.')
          await deps.locate()
          return
        default:
          return
      }
    }
  }
}

export type MacApps = ReturnType<typeof createMacApps>

/* ------------------------------------------------------------------ tools */

const when = (at: number | string): string =>
  new Date(at).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

const failed = (error: unknown): { text: string; isError: true } => ({ text: error instanceof Error ? error.message : String(error), isError: true })

/** The Mac apps' tools; `has` says whether a worker has the app with that id connected. */
export function macAppTools(mac: MacApps, has: (ctx: ToolContext, appId: string) => boolean): Record<'messages' | 'mail' | 'notes' | 'contacts' | 'location', AgentTool> {
  const notLinked = (name: string): { text: string; isError: true } => ({ text: `${name} isn’t connected to you. The user can connect it in your Connect sheet, under This Mac.`, isError: true })

  const messages: AgentTool = {
    name: 'messages',
    description:
      'The user’s texts in Messages on this Mac. recent {with?: a name, number, email or group name; limit?: 1-100} lists texts newest first, with each conversation’s id. send {to: a phone number, email, or a conversation id for a group; text} sends one: the user approves every text first. Look a name up with the contacts tool to get their number.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['recent', 'send'] },
        with: { type: 'string' },
        limit: { type: 'number' },
        to: { type: 'string' },
        text: { type: 'string' }
      },
      required: ['action']
    },
    mutating: (input) => input.action === 'send',
    // A text goes to a real person and can't be taken back: the user OKs each one, even for a worker trusted to act alone.
    catastrophic: (input) => input.action === 'send',
    describe: (input) => (input.action === 'send' ? `Text ${str(input.to)}: “${clip(str(input.text), 80)}”` : `Read texts${str(input.with) ? ` with ${str(input.with)}` : ''}`),
    run: async (input, ctx) => {
      if (!has(ctx, 'messages')) return notLinked('Messages')
      try {
        if (input.action === 'send') return await mac.sendText(str(input.to), typeof input.text === 'string' ? input.text : '')
        if (input.action !== 'recent') return { text: `Unknown action "${String(input.action)}".`, isError: true }
        const texts = await mac.texts(str(input.with), count(input.limit, 20, 100))
        if (texts.length === 0) return str(input.with) ? `No texts with “${str(input.with)}”.` : 'No texts.'
        return texts
          .map((t) => `- [${when(t.at)}] ${t.fromMe ? `You → ${t.chatName || t.handle || 'them'}` : t.chatName ? `${t.handle} in ${t.chatName}` : t.handle}: ${clip(t.text, 400)}${t.chat ? ` (conversation ${t.chat})` : ''}`)
          .join('\n')
      } catch (error) {
        return failed(error)
      }
    }
  }

  const mail: AgentTool = {
    name: 'mail',
    description:
      'Mail on this Mac (the inbox of every account in it). search {query?: words in the subject or sender; days?: 1-365, default 14; unread?: true; limit?} lists messages with their ids. read {id} reads one. draft {to: [addresses], cc?, subject, body} or draft {reply_to: id, body} opens a written message in Mail for the user to check and send: you never send mail yourself.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['search', 'read', 'draft'] },
        query: { type: 'string' },
        days: { type: 'number' },
        unread: { type: 'boolean' },
        limit: { type: 'number' },
        id: { type: 'number' },
        reply_to: { type: 'number' },
        to: { type: 'array', items: { type: 'string' } },
        cc: { type: 'array', items: { type: 'string' } },
        subject: { type: 'string' },
        body: { type: 'string' }
      },
      required: ['action']
    },
    mutating: (input) => input.action === 'draft',
    describe: (input) =>
      input.action === 'draft' ? `Draft a mail${str(input.subject) ? `: ${clip(str(input.subject), 60)}` : ''}` : input.action === 'read' ? 'Read a mail' : `Search mail${str(input.query) ? ` for “${str(input.query)}”` : ''}`,
    run: async (input, ctx) => {
      if (!has(ctx, 'mail')) return notLinked('Mail')
      const list = (value: unknown): string[] => (Array.isArray(value) ? value.map((v) => str(v)).filter(Boolean) : str(value) ? str(value).split(/[,;]\s*/) : [])
      try {
        switch (input.action) {
          case 'search': {
            const found = await mac.searchMail(str(input.query), count(input.days, str(input.query) ? 90 : 14, 365), count(input.limit, 20, 50), input.unread === true)
            if (found.length === 0) return 'Nothing in the inbox matches.'
            return found.map((m) => `- #${m.id} ${m.read ? '' : '(unread) '}[${when(m.at)}] ${m.from}: ${clip(m.subject, 160)}`).join('\n')
          }
          case 'read': {
            const id = Number(input.id)
            if (!Number.isFinite(id)) return { text: 'Give the message’s id from search.', isError: true }
            const m = await mac.readMail(id)
            return `From: ${m.from}\nTo: ${m.to.join(', ')}\nDate: ${when(m.at)}\nSubject: ${m.subject}\n\n${m.body}`
          }
          case 'draft': {
            const body = typeof input.body === 'string' ? input.body : ''
            if (input.reply_to !== undefined) {
              const original = await mac.readMail(Number(input.reply_to))
              const subject = /^re:/i.test(original.subject) ? original.subject : `Re: ${original.subject}`
              return await mac.draftMail({ to: [addressOf(original.from)], subject, body })
            }
            return await mac.draftMail({ to: list(input.to), cc: list(input.cc), subject: str(input.subject), body })
          }
          default:
            return { text: `Unknown action "${String(input.action)}".`, isError: true }
        }
      } catch (error) {
        return failed(error)
      }
    }
  }

  const notes: AgentTool = {
    name: 'notes',
    description:
      'Notes on this Mac. search {query?, limit?} finds notes by title or text (the latest ones without a query), with their ids. read {id} reads one. save {title, body, folder?} saves a new note.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['search', 'read', 'save'] },
        query: { type: 'string' },
        limit: { type: 'number' },
        id: { type: 'string' },
        title: { type: 'string' },
        body: { type: 'string' },
        folder: { type: 'string' }
      },
      required: ['action']
    },
    mutating: (input) => input.action === 'save',
    describe: (input) => (input.action === 'save' ? `Save a note: ${clip(str(input.title), 60)}` : input.action === 'read' ? 'Read a note' : `Find notes${str(input.query) ? ` about “${str(input.query)}”` : ''}`),
    run: async (input, ctx) => {
      if (!has(ctx, 'notes')) return notLinked('Notes')
      try {
        switch (input.action) {
          case 'search': {
            const found = await mac.searchNotes(str(input.query), count(input.limit, 15, 50))
            if (found.length === 0) return str(input.query) ? `No notes with “${str(input.query)}”.` : 'No notes.'
            return found.map((n) => `- ${n.name} (changed ${when(n.modified)}; id ${n.id})`).join('\n')
          }
          case 'read': {
            const n = await mac.readNote(str(input.id))
            return `${n.name} (changed ${when(n.modified)})\n\n${n.text}`
          }
          case 'save':
            return await mac.createNote({ title: str(input.title), body: typeof input.body === 'string' ? input.body : '', folder: str(input.folder) || undefined })
          default:
            return { text: `Unknown action "${String(input.action)}".`, isError: true }
        }
      } catch (error) {
        return failed(error)
      }
    }
  }

  const contacts: AgentTool = {
    name: 'contacts',
    description: 'Contacts on this Mac, read only. lookup {query}: a name, company or nickname, or a phone number or email (to find who a text or mail is from).',
    inputSchema: { type: 'object', properties: { action: { type: 'string', enum: ['lookup'] }, query: { type: 'string' } }, required: ['query'] },
    mutating: false,
    describe: (input) => `Look up ${str(input.query)}`,
    run: async (input, ctx) => {
      if (!has(ctx, 'contacts')) return notLinked('Contacts')
      try {
        const people = await mac.people(str(input.query))
        if (people.length === 0) return `No one in Contacts matches “${str(input.query)}”.`
        return people
          .map((p) =>
            [
              `- ${p.name || '(no name)'}${p.organization ? `, ${p.organization}` : ''}`,
              p.phones.length ? `  phone: ${p.phones.join(', ')}` : '',
              p.emails.length ? `  email: ${p.emails.join(', ')}` : '',
              p.addresses.length ? `  address: ${p.addresses.join(' | ')}` : '',
              p.birthday ? `  birthday: ${p.birthday}` : ''
            ]
              .filter(Boolean)
              .join('\n')
          )
          .join('\n')
      } catch (error) {
        return failed(error)
      }
    }
  }

  const location: AgentTool = {
    name: 'location',
    description:
      'Where this Mac is now. where {} gives its coordinates. nearby {query: "coffee", "pharmacy open now"…} gives map searches around it: open one with your browser to read the places, or use them to search the web.',
    inputSchema: { type: 'object', properties: { action: { type: 'string', enum: ['where', 'nearby'] }, query: { type: 'string' } }, required: ['action'] },
    mutating: false,
    describe: (input) => (input.action === 'nearby' ? `Find ${str(input.query) || 'places'} nearby` : 'Check where this Mac is'),
    run: async (input, ctx) => {
      if (!has(ctx, 'location')) return notLinked('Location')
      try {
        const p = await mac.position()
        const at = `${p.latitude.toFixed(5)},${p.longitude.toFixed(5)}`
        const where = `This Mac is at ${at} (to within about ${Math.max(1, Math.round(p.accuracy))} m).`
        if (input.action !== 'nearby') return where
        const q = encodeURIComponent(str(input.query) || 'places')
        return `${where}\nApple Maps: https://maps.apple.com/?q=${q}&sll=${at}&z=15\nGoogle Maps: https://www.google.com/maps/search/${q}/@${at},15z`
      } catch (error) {
        return failed(error)
      }
    }
  }

  return { messages, mail, notes, contacts, location }
}
