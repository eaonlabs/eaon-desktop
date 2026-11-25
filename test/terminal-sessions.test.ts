import { after, before, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  AGENT_KINDS,
  agentOfArgs,
  claudeSlug,
  eaonSessionDir,
  programOf,
  setAgentHome,
  setExtraAgentBin
} from '../src/main/features/terminals/agentSessions'
import { PaneRecords, restoredScreen, SCROLLBACK_BYTES } from '../src/main/features/terminals/paneRecords'
import { agentUnder, byParent, foregroundUnder, programLine, SessionWatch, type Proc, type WatchDeps } from '../src/main/features/terminals/sessionWatch'
import { createTerminals } from '../src/main/features/terminals'
import { currentPane, knownAgent, TERMINAL_AGENT_IDS, type TerminalAgent, type TerminalAgentId, type TerminalSpawnResult } from '@shared/terminals'

/**
 * Bringing ADE panes back after a quit, and following which CLI runs in each:
 * how each agent's conversations are found and reopened (against files laid
 * out the way the real CLIs lay them out), the watch over a faked process
 * table, the records, and — last — the whole round trip with real shells: a
 * pane running an agent and a pane that had `cd`'d somewhere, quit, and
 * relaunched.
 */

const ID_A = '11111111-2222-4333-8444-555555555555'
const ID_B = '66666666-7777-4888-9999-aaaaaaaaaaaa'
const ID_C = 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff'

let home: string
let project: string

before(() => {
  // Real path: lsof reports /private/var/… for what tmpdir() calls /var/….
  home = realpathSync(mkdtempSync(join(tmpdir(), 'eaon-agents-')))
  project = join(home, 'work', 'My Project')
  mkdirSync(project, { recursive: true })
  setAgentHome(home, {})
})

after(() => {
  setAgentHome(null)
  rmSync(home, { recursive: true, force: true })
})

function write(file: string, text: string): string {
  mkdirSync(join(file, '..'), { recursive: true })
  writeFileSync(file, text)
  return file
}

/* ------------------------------------------------------------------ which agent */

test('agents are recognised by their own name, not by a word in a path', () => {
  assert.equal(agentOfArgs('claude --resume 1234'), 'claude')
  assert.equal(agentOfArgs('/Users/me/.local/bin/claude'), 'claude')
  assert.equal(agentOfArgs('eaon-code '), 'eaon-code')
  assert.equal(agentOfArgs('node /Users/me/.nvm/versions/node/v24/bin/opencode'), 'opencode')
  assert.equal(agentOfArgs('/usr/local/bin/node --max-old-space-size=8192 /opt/lib/codex/bin/codex'), 'codex')
  assert.equal(agentOfArgs('/Users/me/.local/bin/agy -c'), 'antigravity')
  assert.equal(agentOfArgs('gemini --resume latest'), 'gemini')
  assert.equal(agentOfArgs('node /x/@openai/codex/bin/codex.js resume'), 'codex')
  assert.equal(agentOfArgs('C:\\tools\\codex.exe'), 'codex')
  assert.equal(agentOfArgs('-zsh'), null)
  assert.equal(agentOfArgs('vim /notes/claude/todo.md'), null)
  assert.equal(agentOfArgs('node /x/claude-helper.js'), null)
  assert.equal(agentOfArgs('node'), null)
  // Eaon Code run from a binary pinned in Settings carries that binary's name.
  setExtraAgentBin('/opt/eaon/bin/eaon', 'eaon-code')
  assert.equal(agentOfArgs('/opt/eaon/bin/eaon --session x'), 'eaon-code')
  setExtraAgentBin(null, 'eaon-code')
  assert.equal(agentOfArgs('/opt/eaon/bin/eaon'), null)
})

test('the other coding CLIs are recognised the way they actually run', () => {
  const cursor = '/Users/me/.local/share/cursor-agent/versions/2026.10.16-e3cb207'
  // Cursor's launcher execs its own node under the name it was typed as, `cursor-agent` or `agent`.
  assert.equal(agentOfArgs(`/Users/me/.local/bin/cursor-agent --use-system-ca ${cursor}/index.js`), 'cursor')
  assert.equal(agentOfArgs(`/Users/me/.local/bin/agent --use-system-ca ${cursor}/index.js -p hi`), 'cursor')
  assert.equal(agentOfArgs(`${cursor}/node ${cursor}/index.js`), 'cursor')
  assert.equal(agentOfArgs('cursor-agent'), 'cursor')
  assert.equal(agentOfArgs('agent'), null, 'a bare `agent` could be anything')
  assert.equal(agentOfArgs('/usr/bin/ssh-agent -l'), null)
  assert.equal(agentOfArgs('node /opt/homebrew/bin/gemini'), 'gemini')
  assert.equal(agentOfArgs('/Users/me/.grok/bin/grok'), 'grok')
  assert.equal(agentOfArgs('node /Users/me/.npm-global/bin/qwen'), 'qwen')
  assert.equal(agentOfArgs('node /Users/me/.hermes/node/bin/copilot --resume'), 'copilot')
  assert.equal(agentOfArgs('/usr/local/lib/node_modules/@github/copilot-darwin-arm64/copilot'), 'copilot')
  assert.equal(agentOfArgs('copilot svc deploy --name api'), null, "AWS's copilot")
  assert.equal(agentOfArgs('node /Users/me/.amp/bin/amp'), 'amp')
  assert.equal(agentOfArgs('/Users/me/.local/bin/droid'), 'droid')
  assert.equal(agentOfArgs('/Users/me/.local/share/uv/tools/kimi-cli/bin/python3 /Users/me/.local/bin/kimi'), 'kimi')
  assert.equal(agentOfArgs('/opt/homebrew/Frameworks/Python.framework/Versions/3.13/Resources/Python.app/Contents/MacOS/Python /Users/me/.local/bin/kimi'), 'kimi')
  assert.equal(agentOfArgs('/Users/me/.local/share/uv/tools/aider-chat/bin/python3.12 /Users/me/.local/bin/aider --model x'), 'aider')
  assert.equal(agentOfArgs('node /usr/local/bin/cline'), 'cline')
  assert.equal(agentOfArgs('goose session'), 'goose')
  assert.equal(agentOfArgs('goose up'), null, 'pressly/goose, the migration tool')
  assert.equal(agentOfArgs('node /usr/local/bin/kilocode'), 'kilo')
  assert.equal(agentOfArgs('kilo main.c'), null, "antirez's editor")
  assert.equal(agentOfArgs('junie'), 'junie')
  assert.equal(agentOfArgs('/Users/me/.local/bin/kiro-cli'), 'kiro')
  assert.equal(agentOfArgs('/Users/me/.local/share/uv/tools/openhands/bin/python /Users/me/.local/bin/openhands'), 'openhands')
  assert.equal(agentOfArgs('/opt/homebrew/bin/crush'), 'crush')
  assert.equal(agentOfArgs('/Users/me/.local/bin/warp'), 'warp')
})

test('every agent a pane can show is one the watch can recognise', () => {
  for (const id of TERMINAL_AGENT_IDS) {
    if (id === 'shell') continue
    const kind = AGENT_KINDS[id]
    assert.equal(kind.id, id)
    assert.ok(kind.bins.length > 0, id)
    for (const bin of kind.bins) assert.equal(agentOfArgs(bin), id, `${bin} is ${id}`)
  }
})

test('any other program is named as you would call it', () => {
  assert.equal(programOf('vim notes.md'), 'vim')
  assert.equal(programOf('/opt/homebrew/bin/htop'), 'htop')
  assert.equal(programOf('ssh me@host'), 'ssh')
  assert.equal(programOf('npm run dev'), 'npm')
  assert.equal(programOf('npx cowsay hi'), 'cowsay')
  assert.equal(programOf('npm exec @acme/agent-cli@2.1.0 -- --fast'), 'agent-cli')
  assert.equal(programOf('pnpm dlx some-new-cli'), 'some-new-cli')
  assert.equal(programOf('uvx llm chat'), 'llm')
  assert.equal(programOf('node ./tools/sync.js'), 'sync')
  assert.equal(programOf('node /Users/me/.npm-global/lib/node_modules/brand-new-agent/dist/index.js'), 'brand-new-agent')
  assert.equal(programOf('/usr/bin/python3 -u manage.py runserver'), 'manage')
  assert.equal(programOf('bash ./deploy.sh prod'), 'deploy')
  assert.equal(programOf('node'), 'node')
  assert.equal(programOf('python3 -m http.server 8000'), 'http.server')
  assert.equal(programOf('/opt/homebrew/Cellar/python@3.14/3.14.7/Frameworks/Python.framework/Versions/3.14/Resources/Python.app/Contents/MacOS/Python -m http.server 8765'), 'http.server')
  assert.equal(programOf("node -e setTimeout(()=>{},1e5)"), 'node')
  assert.equal(programOf('-zsh'), null)
  assert.equal(programOf('/bin/zsh'), null)
  assert.equal(programOf('bash -c make'), null)
})

test('the program in a shell\'s foreground, through nested shells, not its background jobs', () => {
  const table: Proc[] = [
    { pid: 10, ppid: 1, args: '-zsh', fg: false },
    { pid: 11, ppid: 10, args: 'npm run watch', fg: false },
    { pid: 12, ppid: 10, args: '/Users/me/.local/bin/brand-new-cli --model x', fg: true }
  ]
  assert.equal(foregroundUnder(10, byParent(table)), 'brand-new-cli')
  assert.equal(foregroundUnder(10, byParent(table.slice(0, 2))), null, 'only a background job: the prompt is showing')
  const nested: Proc[] = [
    { pid: 20, ppid: 1, args: '-zsh' },
    { pid: 21, ppid: 20, args: 'bash' },
    { pid: 22, ppid: 21, args: 'cat log.txt' },
    { pid: 23, ppid: 21, args: 'less' }
  ]
  assert.equal(foregroundUnder(20, byParent(nested)), 'less')
  assert.equal(foregroundUnder(20, byParent(nested.slice(0, 2))), null)
})

test('a pane running Cursor through its `agent` launcher shows Cursor', () => {
  const cursor = '/Users/me/.local/share/cursor-agent/versions/2026.10.16-e3cb207'
  const table: Proc[] = [
    { pid: 10, ppid: 1, args: '-zsh' },
    { pid: 11, ppid: 10, args: `/Users/me/.local/bin/agent --use-system-ca ${cursor}/index.js` },
    { pid: 12, ppid: 11, args: '/bin/zsh -c git status' }
  ]
  assert.equal(agentUnder(10, byParent(table))?.agent, 'cursor')
})

test('the agent under a shell is the outermost one, wrappers included', () => {
  const table: Proc[] = [
    { pid: 10, ppid: 1, args: '-zsh' },
    { pid: 11, ppid: 10, args: 'node /usr/lib/node_modules/opencode-ai/bin/opencode' },
    { pid: 12, ppid: 11, args: '/usr/lib/node_modules/opencode-darwin-arm64/bin/opencode' },
    { pid: 20, ppid: 1, args: '-zsh' },
    { pid: 21, ppid: 20, args: 'bash -c make' },
    { pid: 22, ppid: 21, args: 'claude -p hi' },
    { pid: 23, ppid: 22, args: 'claude --nested' },
    { pid: 30, ppid: 1, args: '-zsh' },
    { pid: 31, ppid: 30, args: 'vim notes.md' }
  ]
  const kids = byParent(table)
  assert.deepEqual(agentUnder(10, kids), { proc: table[1], agent: 'opencode' })
  assert.equal(agentUnder(20, kids)?.proc.pid, 22)
  assert.equal(agentUnder(30, kids), null)
})

test('a program is started again with its file, even one with spaces in its name', () => {
  write(join(project, 'Read Me.md'), '#')
  assert.equal(programLine('vim Read Me.md', project), "vim 'Read Me.md'")
  assert.equal(programLine('/usr/bin/vim -O a.ts b.ts', project), 'vim -O a.ts b.ts')
  assert.equal(programLine('htop', project), 'htop')
  // Anything not known to be harmless is left for the user to start.
  assert.equal(programLine('npm run dev', project), null)
  assert.equal(programLine('rm -rf build', project), null)
})

/* ------------------------------------------------------------------ claude */

test('Claude Code: the process names its conversation, and only a spoken one is reopened', async () => {
  const kind = AGENT_KINDS.claude
  const projects = join(home, '.claude', 'projects', claudeSlug(project))
  write(join(projects, `${ID_A}.jsonl`), `{"type":"summary"}\n{"type":"user","message":{"content":"hi"}}\n`)
  write(join(projects, `${ID_B}.jsonl`), `{"type":"file-history-snapshot"}\n`)
  assert.equal(claudeSlug('/Users/me/My Project'), '-Users-me-My-Project')

  write(join(home, '.claude', 'sessions', '4242.json'), JSON.stringify({ pid: 4242, sessionId: ID_A, cwd: project }))
  assert.deepEqual(kind.own!(4242, project), { sessionId: ID_A, cwd: project })
  // A pid reused by a process somewhere else is not handed this conversation.
  assert.equal(kind.own!(4242, '/elsewhere'), null)
  assert.equal(kind.own!(4243, project), null)

  assert.equal(kind.named(`claude --resume ${ID_B} --model x`), ID_B)
  assert.equal(kind.named(`claude --session-id=${ID_C}`), ID_C)
  assert.equal(kind.named('claude --resume'), null)

  assert.deepEqual([...(await kind.conversations(project)).keys()].sort(), [ID_A, ID_B])
  assert.equal(await kind.resumable(project, ID_A), true)
  // Started and closed without a word: `claude --resume` would say "No conversation found".
  assert.equal(await kind.resumable(project, ID_B), false)
  assert.equal(await kind.resumable(project, ID_C), false)
  assert.equal(kind.resume('claude', ID_A), `claude --resume ${ID_A}`)
})

/* ------------------------------------------------------------------ codex */

test('Codex: conversations are found by the folder in their first line', async () => {
  const kind = AGENT_KINDS.codex
  const d = new Date()
  const day = join(String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0'))
  const dir = join(home, '.codex', 'sessions', day)
  write(join(dir, `rollout-2026-09-30T10-00-00-${ID_A}.jsonl`), `${JSON.stringify({ type: 'session_meta', payload: { id: ID_A, cwd: project } })}\n`)
  write(join(dir, `rollout-2026-09-30T11-00-00-${ID_B}.jsonl`), `${JSON.stringify({ type: 'session_meta', payload: { id: ID_B, cwd: '/somewhere/else' } })}\n`)
  assert.deepEqual([...(await kind.conversations(project)).keys()], [ID_A])
  assert.equal(await kind.resumable(project, ID_A), true)
  assert.equal(await kind.resumable(project, ID_B), false)
  assert.equal(kind.named(`codex resume ${ID_C}`), ID_C)
  assert.equal(kind.resume('codex', ID_A), `codex resume ${ID_A}`)
  assert.equal(kind.continueLatest('codex'), 'codex resume --last')
})

/* ------------------------------------------------------------------ antigravity */

test("Antigravity: the folder's latest conversation comes from its cache and must still be on disk", async () => {
  const kind = AGENT_KINDS.antigravity
  const root = join(home, '.gemini', 'antigravity-cli')
  write(join(root, 'cache', 'last_conversations.json'), JSON.stringify({ [project]: ID_A, '/somewhere/else': ID_B }))
  write(join(root, 'brain', ID_A, '.system_generated', 'logs', 'transcript.jsonl'), '{}\n')

  assert.deepEqual([...(await kind.conversations(project)).keys()], [ID_A])
  assert.equal(await kind.resumable(project, ID_A), true)
  assert.equal(await kind.resumable(project, ID_B), false, "another folder's conversation")
  assert.equal(await kind.resumable('/somewhere/else', ID_B), false, 'named in the cache but gone from disk')
  assert.equal(kind.named(`agy --conversation ${ID_C}`), ID_C)
  assert.equal(kind.named(`agy --conversation=${ID_C}`), ID_C)
  assert.equal(kind.resume('agy', ID_A), `agy --conversation ${ID_A}`)
  assert.equal(kind.continueLatest('agy'), 'agy --continue')
  assert.equal(agentOfArgs(`/Users/me/.local/bin/agy --conversation ${ID_A}`), 'antigravity')

  // An object entry carrying the id counts too.
  write(join(root, 'cache', 'last_conversations.json'), JSON.stringify({ [project]: { conversationId: ID_A, updatedAt: 1 } }))
  assert.deepEqual([...(await kind.conversations(project)).keys()], [ID_A])
})

test('a pane saved with an agent this version does not run comes back as a shell, and its name says so', () => {
  assert.equal(knownAgent('gemini'), 'gemini', 'Gemini CLI is one of the recognised CLIs again')
  assert.equal(knownAgent('some-retired-cli'), 'shell')
  assert.equal(knownAgent('antigravity'), 'antigravity')
  assert.equal(knownAgent(undefined), 'shell')
  assert.deepEqual(currentPane({ id: 'p1', name: 'Old', agent: 'some-retired-cli' as never }), { id: 'p1', name: 'Shell (was some-retired-cli)', agent: 'shell' })
  const gemini = { id: 'p3', name: 'Gemini', agent: 'gemini' as const }
  assert.equal(currentPane(gemini), gemini)
  const kept = { id: 'p2', name: 'Codex', agent: 'codex' as const }
  assert.equal(currentPane(kept), kept)
})

/* ------------------------------------------------------------------ opencode */

test('OpenCode: sessions are read from its database, sub-agents and archived ones left out', { skip: !hasSqlite() }, async () => {
  const kind = AGENT_KINDS.opencode
  const db = join(home, '.local', 'share', 'opencode', 'opencode.db')
  mkdirSync(join(db, '..'), { recursive: true })
  const q = (s: string): string => `'${s.replace(/'/g, "''")}'`
  execFileSync('sqlite3', [
    db,
    'create table session (id text primary key, parent_id text, directory text not null, time_created integer not null, time_updated integer not null, time_archived integer);' +
      `insert into session values ('ses_main', null, ${q(project)}, 1000, 5000, null);` +
      `insert into session values ('ses_child', 'ses_main', ${q(project)}, 1100, 1200, null);` +
      `insert into session values ('ses_old', null, ${q(project)}, 10, 20, 30);` +
      "insert into session values ('ses_other', null, '/else', 1, 2, null);"
  ])
  const found = await kind.conversations(project)
  assert.deepEqual([...found.keys()], ['ses_main'])
  assert.deepEqual(found.get('ses_main'), { id: 'ses_main', born: 1000, touched: 5000 })
  assert.equal(await kind.resumable(project, 'ses_main'), true)
  assert.equal(await kind.resumable(project, 'ses_other'), false)
  assert.equal(kind.named('node /x/bin/opencode -s ses_abc123'), 'ses_abc123')
  assert.equal(kind.resume('opencode', 'ses_main'), 'opencode --session ses_main')
})

function hasSqlite(): boolean {
  try {
    execFileSync('sqlite3', ['-version'])
    return true
  } catch {
    return false
  }
}

/* ------------------------------------------------------------------ eaon code */

test('Eaon Code: sessions are filed under the folder, named by timestamp and id', async () => {
  const kind = AGENT_KINDS['eaon-code']
  const dir = eaonSessionDir(project)
  assert.equal(dir, join(home, '.eaon', 'agent', 'sessions', `--${project.slice(1).replace(/\//g, '-')}--`))
  write(join(dir, `2026-09-30T10-00-00-000Z_${ID_A}.jsonl`), `{"type":"session","id":"${ID_A}"}\n`)
  assert.deepEqual([...(await kind.conversations(project)).keys()], [ID_A])
  assert.equal(await kind.resumable(project, ID_A), true)
  assert.equal(kind.named(`eaon-code --session ${ID_B}`), ID_B)
  assert.equal(kind.resume("'/opt/eaon code/eaon'", ID_A), `'/opt/eaon code/eaon' --session ${ID_A}`)
})

/* ------------------------------------------------------------------ records */

test('pane records survive a reload, refresh quietly, and go with their pane', () => {
  const dir = mkdtempSync(join(tmpdir(), 'eaon-panes-'))
  const recs = new PaneRecords(dir)
  recs.set('pane-a', { agent: 'claude', sessionId: ID_A, cwd: project })
  recs.set('pane-b', { agent: 'shell', cwd: '/tmp' })
  recs.saveScrollback('pane-a', 'hello')
  recs.saveScrollback('pane-b', 'world')
  recs.flush()

  const again = new PaneRecords(dir)
  assert.equal(again.get('pane-a')?.sessionId, ID_A)
  assert.equal(again.get('pane-b')?.agent, 'shell')
  const shown = again.takeScrollback('pane-a')
  assert.equal(shown?.text, 'hello')
  // Once: a Restart later in the same run does not draw it again.
  assert.equal(again.takeScrollback('pane-a'), null)

  // A closed pane leaves nothing behind.
  again.prune(new Set(['pane-a']))
  assert.equal(again.get('pane-b'), null)
  assert.equal(existsSync(join(dir, 'scrollback', 'pane-b.log')), false)
  again.flush()
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(dir, 'panes.json'), 'utf8'))), ['pane-a'])
  rmSync(dir, { recursive: true, force: true })
})

test('a restored screen ends with every mode put back and a line saying so', () => {
  const screen = restoredScreen('\x1b[?1049h\x1b[?1000hvim screen', Date.UTC(2026, 8, 30, 18, 54))
  assert.ok(screen.startsWith('\x1b[?1049h'))
  const tail = screen.slice(screen.indexOf('vim screen'))
  for (const off of ['\x1b[?1049l', '\x1b[?1000l', '\x1b[?2004l', '\x1b[?25h', '\x1b[?2026l']) assert.ok(tail.includes(off), off)
  assert.match(tail, /restored · last session ended/)
  // A saved tail starts at its first whole line, never partway through a sequence.
  const cut = restoredScreen(`[31mpartial\nwhole line${'x'.repeat(SCROLLBACK_BYTES)}`, 0)
  assert.ok(cut.startsWith('whole line'))
})

test('a restored shell keeps every line it showed: nothing sent after it moves the cursor home', async () => {
  // The same parser the app draws with, headless: CommonJS, so its class is on the default export.
  const xterm = (await import('@xterm/headless')) as unknown as { default: typeof import('@xterm/headless') }
  const { Terminal } = xterm.default
  const shell = 'me@mac proj % cd sub && echo HELLO-$((6*7))\r\nHELLO-42\r\nme@mac sub % '
  const screen = restoredScreen(shell, 0)
  // Neither cursor-homing reset is sent for output that never asked for it.
  assert.ok(!screen.includes('\x1b[?1049l'))
  assert.ok(!screen.includes('\x1b[r'))
  // Left inside the alternate screen, or with a scroll region: undone, the cursor kept.
  assert.ok(restoredScreen('\x1b[?1049hvim', 0).includes('\x1b[?1049l'))
  assert.ok(restoredScreen('\x1b[?1049hvim\x1b[?1049l$ ', 0).indexOf('\x1b[?1049l', 20) === -1)
  assert.ok(restoredScreen('\x1b[2;20rless', 0).includes('\x1b7\x1b[r\x1b8'))
  const term = new Terminal({ cols: 60, rows: 10, allowProposedApi: true })
  await new Promise<void>((resolve) => term.write(screen + 'me@mac sub % ', resolve))
  const lines = Array.from({ length: 6 }, (_, i) => term.buffer.active.getLine(i)?.translateToString(true) ?? '')
  assert.equal(lines[0], 'me@mac proj % cd sub && echo HELLO-$((6*7))')
  assert.equal(lines[1], 'HELLO-42')
  assert.match(lines[3], /restored · last session ended/)
  assert.equal(lines[4], 'me@mac sub % ')
})

/* ------------------------------------------------------------------ the watch */

interface Fake {
  table: Proc[]
  cwds: Map<number, string>
  now: number
  settling: Set<string>
  events: [string, TerminalAgentId][]
  /** Every report, with the program a plain shell is running. */
  programs: [string, TerminalAgentId, string | undefined][]
  panes: Map<string, number>
}

function fakeWatch(recs: PaneRecords): { fake: Fake; watch: SessionWatch } {
  const fake: Fake = { table: [], cwds: new Map(), now: Date.now(), settling: new Set(), events: [], programs: [], panes: new Map() }
  const deps: WatchDeps = {
    table: async () => fake.table,
    cwdOf: async (pid) => fake.cwds.get(pid) ?? '',
    now: () => fake.now
  }
  const watch = new SessionWatch(
    () => fake.panes,
    (paneId) => fake.settling.has(paneId),
    recs,
    (paneId, agent, program) => {
      if (!program) fake.events.push([paneId, agent])
      fake.programs.push([paneId, agent, program])
    },
    deps
  )
  return { fake, watch }
}

let recsDir: string
beforeEach(() => {
  recsDir = mkdtempSync(join(tmpdir(), 'eaon-watch-'))
})

test('the logo follows the CLI: shell, then Claude Code, then OpenCode, then the shell again', async () => {
  const recs = new PaneRecords(recsDir)
  const { fake, watch } = fakeWatch(recs)
  fake.panes.set('pane-a', 100)
  fake.table = [{ pid: 100, ppid: 1, args: '-zsh' }]
  await watch.tick()
  fake.table.push({ pid: 101, ppid: 100, args: 'claude' })
  fake.cwds.set(101, project)
  await watch.tick()
  await watch.tick()
  fake.table = [
    { pid: 100, ppid: 1, args: '-zsh' },
    { pid: 102, ppid: 100, args: 'node /x/bin/opencode' }
  ]
  await watch.tick()
  fake.table = [{ pid: 100, ppid: 1, args: '-zsh' }]
  await watch.tick()
  assert.deepEqual(fake.events, [
    ['pane-a', 'shell'],
    ['pane-a', 'claude'],
    ['pane-a', 'opencode'],
    ['pane-a', 'shell']
  ])
  // Quit on purpose, so it stays closed: the pane comes back as its shell.
  assert.equal(recs.get('pane-a')?.agent, 'shell')
  assert.equal(recs.get('pane-a')?.sessionId, undefined)
})

test('any CLI shows in its pane: one no agent list knows is named, then the prompt again', async () => {
  const recs = new PaneRecords(recsDir)
  const { fake, watch } = fakeWatch(recs)
  fake.panes.set('pane-a', 100)
  fake.table = [{ pid: 100, ppid: 1, args: '-zsh' }]
  await watch.tick()
  fake.table = [
    { pid: 100, ppid: 1, args: '-zsh' },
    { pid: 103, ppid: 100, args: 'node /usr/local/lib/node_modules/next-big-agent/dist/cli.js' }
  ]
  await watch.tick()
  await watch.tick()
  fake.table = [
    { pid: 100, ppid: 1, args: '-zsh' },
    { pid: 104, ppid: 100, args: 'grok' }
  ]
  await watch.tick()
  fake.table = [{ pid: 100, ppid: 1, args: '-zsh' }]
  await watch.tick()
  assert.deepEqual(fake.programs, [
    ['pane-a', 'shell', undefined],
    ['pane-a', 'shell', 'next-big-agent'],
    ['pane-a', 'grok', undefined],
    ['pane-a', 'shell', undefined]
  ])
})

test('a pane still starting its agent is not reported as a bare shell, nor forgotten', async () => {
  const recs = new PaneRecords(recsDir)
  recs.set('pane-a', { agent: 'claude', sessionId: ID_A, cwd: project })
  const { fake, watch } = fakeWatch(recs)
  fake.panes.set('pane-a', 100)
  fake.settling.add('pane-a')
  watch.expect('pane-a', 'claude')
  fake.table = [{ pid: 100, ppid: 1, args: '-zsh' }]
  await watch.tick()
  assert.deepEqual(fake.events, [])
  assert.equal(recs.get('pane-a')?.sessionId, ID_A)
})

test('Claude Code typed into a shell is followed into its conversation, and through a /resume', async () => {
  const recs = new PaneRecords(recsDir)
  const { fake, watch } = fakeWatch(recs)
  fake.panes.set('pane-a', 100)
  fake.table = [
    { pid: 100, ppid: 1, args: '-zsh' },
    { pid: 5150, ppid: 100, args: 'claude' }
  ]
  fake.cwds.set(5150, project)
  write(join(home, '.claude', 'sessions', '5150.json'), JSON.stringify({ pid: 5150, sessionId: ID_A, cwd: project }))
  await watch.tick()
  assert.deepEqual({ ...recs.get('pane-a'), at: 0 }, { agent: 'claude', sessionId: ID_A, cwd: project, at: 0 })
  write(join(home, '.claude', 'sessions', '5150.json'), JSON.stringify({ pid: 5150, sessionId: ID_C, cwd: project }))
  await watch.tick()
  assert.equal(recs.get('pane-a')?.sessionId, ID_C)
})

test('a new conversation goes to the pane whose agent started it', async () => {
  const recs = new PaneRecords(recsDir)
  const { fake, watch } = fakeWatch(recs)
  const other = join(home, 'work', 'other')
  mkdirSync(other, { recursive: true })
  fake.panes.set('pane-a', 100)
  fake.panes.set('pane-b', 200)
  fake.table = [
    { pid: 100, ppid: 1, args: '-zsh' },
    { pid: 101, ppid: 100, args: 'eaon-code ' },
    { pid: 200, ppid: 1, args: '-zsh' },
    { pid: 201, ppid: 200, args: 'eaon-code ' }
  ]
  fake.cwds.set(101, other)
  fake.cwds.set(201, project)
  await watch.tick()
  assert.equal(recs.get('pane-a')?.sessionId, undefined)
  write(join(eaonSessionDir(other), `2026-09-30T12-00-00-000Z_${ID_B}.jsonl`), '{}\n')
  write(join(eaonSessionDir(project), `2026-09-30T12-00-01-000Z_${ID_C}.jsonl`), '{}\n')
  await watch.tick()
  assert.equal(recs.get('pane-a')?.sessionId, ID_B)
  assert.equal(recs.get('pane-b')?.sessionId, ID_C)
  assert.equal(recs.get('pane-a')?.cwd, other)
})

test('a reopened agent keeps its conversation until another one is written to', async () => {
  const recs = new PaneRecords(recsDir)
  // Eaon Code rewrites its process title, so `--session <id>` is not visible to ps.
  recs.set('pane-a', { agent: 'eaon-code', sessionId: ID_A, cwd: project })
  const { fake, watch } = fakeWatch(recs)
  fake.panes.set('pane-a', 100)
  fake.table = [
    { pid: 100, ppid: 1, args: '-zsh' },
    { pid: 101, ppid: 100, args: 'eaon-code ' }
  ]
  fake.cwds.set(101, project)
  const file = join(eaonSessionDir(project), `2026-09-30T10-00-00-000Z_${ID_A}.jsonl`)
  utimesSync(file, new Date(fake.now - 60_000), new Date(fake.now - 60_000))
  await watch.tick()
  assert.equal(recs.get('pane-a')?.sessionId, ID_A, 'carried while nothing says otherwise')
  // The user switched conversations inside the agent: the one written to is its own now.
  fake.now += 10_000
  const switched = join(eaonSessionDir(project), `2026-09-30T12-00-01-000Z_${ID_C}.jsonl`)
  utimesSync(switched, new Date(fake.now), new Date(fake.now))
  await watch.tick()
  assert.equal(recs.get('pane-a')?.sessionId, ID_C)
})

test('a terminal program open in a shell is noted to be started again', async () => {
  const recs = new PaneRecords(recsDir)
  const { fake, watch } = fakeWatch(recs)
  fake.panes.set('pane-a', 100)
  fake.table = [
    { pid: 100, ppid: 1, args: '-zsh' },
    { pid: 101, ppid: 100, args: 'vim Read Me.md' }
  ]
  fake.cwds.set(101, project)
  await watch.tick()
  assert.equal(recs.get('pane-a')?.program, "vim 'Read Me.md'")
  fake.table = [{ pid: 100, ppid: 1, args: '-zsh' }]
  await watch.tick()
  assert.equal(recs.get('pane-a')?.program, undefined)
})

/* ------------------------------------------------------------------ round trip */

/**
 * The real thing, with real shells: a pane running an agent (a stand-in
 * Claude Code that files its conversation exactly where the real one does)
 * and a pane that had moved to a subfolder and printed something. Quit, then
 * launch again: the agent is resumed into its conversation, and the shell is
 * back in its subfolder under what it showed.
 */
test('quitting and relaunching brings every pane back: the agent resumed, the shell where it was', { skip: process.platform === 'win32', timeout: 60_000 }, async () => {
  const bin = join(home, 'bin')
  const fakeClaude = write(
    join(bin, 'claude'),
    `#!/usr/bin/env node
const fs = require('fs'), path = require('path')
const home = ${JSON.stringify(home)}
const args = process.argv.slice(2)
const i = args.indexOf('--resume')
const id = i >= 0 ? args[i + 1] : ${JSON.stringify(ID_B)}
const cwd = process.cwd()
const projects = path.join(home, '.claude', 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'))
fs.mkdirSync(projects, { recursive: true })
fs.appendFileSync(path.join(projects, id + '.jsonl'), JSON.stringify({ type: 'user', message: 'hi' }) + '\\n')
fs.mkdirSync(path.join(home, '.claude', 'sessions'), { recursive: true })
fs.writeFileSync(path.join(home, '.claude', 'sessions', process.pid + '.json'), JSON.stringify({ pid: process.pid, sessionId: id, cwd }))
process.stdout.write('FAKE CLAUDE ' + args.join(' ') + '\\n')
setInterval(() => {}, 1000)
`
  )
  chmodSync(fakeClaude, 0o755)
  const agents = (): TerminalAgent[] => [
    { id: 'claude', label: 'Claude Code', command: fakeClaude, installed: true },
    { id: 'shell', label: 'Shell', command: null, installed: true }
  ]
  const dir = join(home, 'ade-terminals')
  const sub = join(project, 'sub dir')
  mkdirSync(sub, { recursive: true })

  const run = (): {
    feature: ReturnType<typeof createTerminals>
    spawn: (paneId: string, command: string | null, agent: TerminalAgentId) => Promise<TerminalSpawnResult>
    type: (paneId: string, text: string) => void
    saveLayout: () => Promise<unknown>
    output: Map<string, string>
    events: unknown[]
  } => {
    const feature = createTerminals({ dir, agents, settleMs: 1500 })
    const handlers = new Map<string, (...args: unknown[]) => unknown>()
    const listeners = new Map<string, (...args: unknown[]) => void>()
    const output = new Map<string, string>()
    const events: unknown[] = []
    const ipcMain = {
      handle: (channel: string, fn: (...args: unknown[]) => unknown) => handlers.set(channel, fn),
      on: (channel: string, fn: (...args: unknown[]) => void) => listeners.set(channel, fn)
    }
    const send = (channel: string, payload: unknown): void => {
      if (channel === 'terminal:data') {
        const { paneId, data } = payload as { paneId: string; data: string }
        output.set(paneId, (output.get(paneId) ?? '') + data)
      } else if (channel === 'terminal:agent') events.push(payload)
    }
    void feature.register({ ipcMain, send, getWindow: () => null, emitStream: () => {} } as never)
    return {
      feature,
      output,
      events,
      spawn: (paneId, command, agent) =>
        handlers.get('terminal:spawn')!({}, { paneId, cwd: project, cols: 100, rows: 30, command, agent }) as Promise<TerminalSpawnResult>,
      type: (paneId, text) => listeners.get('terminal:write')!({}, paneId, text),
      saveLayout: async () =>
        handlers.get('terminal:save-layout')!({}, {
          [project]: [
            { id: 'pane-a', name: 'Cynthia', agent: 'shell' },
            { id: 'pane-b', name: 'Andy', agent: 'shell' }
          ],
          // A pane closed since: what it left is cleared away.
          [sub]: []
        })
    }
  }
  const until = async (what: string, check: () => boolean, ms = 20_000): Promise<void> => {
    const end = Date.now() + ms
    while (!check()) {
      if (Date.now() > end) throw new Error(`timed out waiting for ${what}`)
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
  }

  // First run: pane A opens as a shell and the user types the agent's name;
  // pane B moves to a subfolder and prints something.
  const first = run()
  try {
    assert.equal((await first.spawn('pane-a', null, 'shell')).ok, true)
    assert.equal((await first.spawn('pane-b', null, 'shell')).ok, true)
    await first.saveLayout()
    await new Promise((resolve) => setTimeout(resolve, 1500))
    first.type('pane-a', `${fakeClaude}\r`)
    first.type('pane-b', `cd '${sub}' && echo MARKER-$((40+2))\r`)
    await until('the agent to start', () => (first.output.get('pane-a') ?? '').includes('FAKE CLAUDE'))
    await until('the marker', () => (first.output.get('pane-b') ?? '').includes('MARKER-42'))
    await until('the logo to switch to Claude Code', () => {
      void first.feature.tick()
      return first.events.some((e) => JSON.stringify(e) === JSON.stringify({ paneId: 'pane-a', agent: 'claude' }))
    })
  } finally {
    await first.feature.shutdown!()
  }
  const saved = JSON.parse(readFileSync(join(dir, 'panes.json'), 'utf8'))
  assert.equal(saved['pane-a'].agent, 'claude')
  assert.equal(saved['pane-a'].sessionId, ID_B)
  assert.equal(saved['pane-b'].agent, 'shell')
  assert.equal(saved['pane-b'].cwd, sub)

  // Second run: both panes ask to start as the shells they were opened as.
  const second = run()
  try {
    const a = await second.spawn('pane-a', null, 'shell')
    const b = await second.spawn('pane-b', null, 'shell')
    assert.equal(a.ok && b.ok, true)
    assert.equal(a.restored, undefined, 'a resumed agent redraws its own conversation')
    assert.ok(b.restored?.includes('MARKER-42'), 'the shell shows what it showed')
    assert.ok(second.events.some((e) => JSON.stringify(e) === JSON.stringify({ paneId: 'pane-a', agent: 'claude' })))
    // Resumed with the status line that reports its plan's limits (cliAccounts/usageReport.ts),
    // and the ADE's other terminals as tools (terminals/agentBridge.ts).
    await until('the agent to be resumed', () => /FAKE CLAUDE --mcp-config=\S*ade\/mcp\/pane-a\.json --settings \S*claude-usage\/settings\.json --resume /.test(second.output.get('pane-a') ?? '') && (second.output.get('pane-a') ?? '').includes(`--resume ${ID_B}`))
    second.type('pane-b', 'pwd\r')
    await until('the shell to report its folder', () => (second.output.get('pane-b') ?? '').includes(sub))
  } finally {
    await second.feature.shutdown!()
  }
  // Quit again: the screen it came back with is kept along with what it printed since.
  const kept = readFileSync(join(dir, 'scrollback', 'pane-b.log'), 'utf8')
  assert.ok(kept.includes('MARKER-42') && kept.includes(sub))
})

test('away from Eaon the process table is read every 25 s rather than every 4; back at it, every beat', async () => {
  const recs = new PaneRecords(recsDir)
  let reads = 0
  let attended = false
  let now = 1_000_000
  const watch = new SessionWatch(
    () => new Map([['pane-a', 100]]),
    () => false,
    recs,
    () => {},
    {
      table: async () => {
        reads++
        return [{ pid: 100, ppid: 1, args: '-zsh' }]
      },
      cwdOf: async () => '',
      now: () => now,
      attended: () => attended
    }
  )
  await watch.poll()
  assert.equal(reads, 1, 'the first beat looks')
  // Six beats, 4 s apart, with no window in front: nothing for 24 s.
  for (let i = 0; i < 6; i++) {
    now += 4000
    await watch.poll()
  }
  assert.equal(reads, 1)
  now += 4000
  await watch.poll()
  assert.equal(reads, 2, '28 s on, it looks again')
  attended = true
  now += 4000
  await watch.poll()
  now += 4000
  await watch.poll()
  assert.equal(reads, 4, 'with a window in front, every beat looks')
})
