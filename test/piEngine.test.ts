import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { StreamEvent } from '@shared/types'
import { classifyMessage, modelsOf, PiEngine, splitModel } from '../src/main/engines/pi'
import { toolOf } from '../src/main/engines/pi/turn'
import type { EngineApprovalRequest, EngineTurnInput } from '../src/main/engines/types'
import { AGENT_KINDS, piSessionDir, setAgentHome } from '../src/main/features/terminals/agentSessions'

/**
 * pi as an engine, over its RPC mode, against a fake pi
 * (test/fixtures/fake-pi.mjs) that logs every command with its argv.
 */

const FIXTURE = join(process.cwd(), 'test/fixtures/fake-pi.mjs')

interface Harness {
  engine: PiEngine
  work: string
  sessions: string
  log: () => { pid: number; argv: string[]; command: { type: string; [key: string]: unknown } }[]
  done: () => Promise<void>
}

function harness(scenario: Record<string, string> = {}): Harness {
  const root = mkdtempSync(join(tmpdir(), 'eaon-pi-'))
  const bin = join(root, 'pi')
  const logFile = join(root, 'log.jsonl')
  const sessions = join(root, 'sessions')
  const vars = Object.entries({ ...scenario, FAKE_PI_LOG: logFile, FAKE_PI_SESSIONS: sessions })
    .map(([k, v]) => `${k}='${v}'`)
    .join(' ')
  writeFileSync(bin, `#!/bin/sh\n${vars} exec "${process.execPath}" "${FIXTURE}" "$@"\n`)
  chmodSync(bin, 0o755)
  const work = join(root, 'work')
  mkdirSync(work)
  const engine = new PiEngine({
    which: (name) => (name === 'pi' ? bin : null),
    env: () => process.env,
    dataDir: () => join(root, 'data'),
    openTerminal: async () => {}
  })
  return {
    engine,
    work,
    sessions,
    log: () => (existsSync(logFile) ? readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []),
    done: async () => {
      await engine.dispose()
      rmSync(root, { recursive: true, force: true })
    }
  }
}

function turn(h: Harness, text: string, over: Partial<EngineTurnInput> = {}, answer = true): { input: EngineTurnInput; events: StreamEvent[]; asked: EngineApprovalRequest[] } {
  const events: StreamEvent[] = []
  const asked: EngineApprovalRequest[] = []
  const input: EngineTurnInput = {
    sessionId: null,
    messageId: 'm1',
    cwd: h.work,
    model: null,
    effort: null,
    instructions: '',
    text,
    images: [],
    access: 'safe',
    signal: new AbortController().signal,
    emit: (event) => void events.push(event),
    approve: async (request) => {
      asked.push(request)
      return answer
    },
    ...over
  }
  return { input, events, asked }
}

test('pi is found, signed in when it lists models, and its models are offered by provider', async () => {
  const h = harness()
  try {
    const status = await h.engine.detect({ force: true })
    assert.equal(status.installed, true)
    assert.equal(status.version, '1.8.0')
    assert.equal(status.auth.state, 'signed-in')
    assert.equal(status.auth.method, 'anthropic and 1 more')
    const { models } = await h.engine.listModels({ force: true })
    assert.deepEqual(
      models.map((m) => [m.id, m.label, m.isDefault]),
      [
        ['', 'Default', true],
        ['anthropic/claude-sonnet-5', 'Claude Sonnet 5', true],
        ['openai/gpt-mini', 'GPT Mini', false]
      ]
    )
    assert.equal(models[1].vision, true)
    assert.ok(models[1].efforts.includes('ultra'), 'a reasoning model offers every thinking level')
    assert.deepEqual(models[2].efforts, [])
    // The checks keep nothing: no session of the user's is written.
    assert.ok(h.log().every((entry) => entry.argv.includes('--no-session')))
  } finally {
    await h.done()
  }
})

test('pi with no models is signed out; without pi it is not installed', async () => {
  const h = harness({ FAKE_PI_NO_MODELS: '1' })
  try {
    assert.equal((await h.engine.detect({ force: true })).auth.state, 'signed-out')
    const missing = new PiEngine({ which: () => null, env: () => process.env, dataDir: () => tmpdir(), openTerminal: async () => {} })
    const status = await missing.detect({ force: true })
    assert.equal(status.installed, false)
    assert.match(status.updateHint ?? '', /@earendil-works\/pi-coding-agent/)
    const result = await missing.runTurn(turn(h, 'hi').input)
    assert.equal(result.errorKind, 'not-installed')
  } finally {
    await h.done()
  }
})

test('a turn streams pi’s reply, puts a command to Eaon’s approval, and keeps pi’s own session', async () => {
  const h = harness()
  try {
    const { input, events, asked } = turn(h, 'please run it', { model: 'openai/gpt-mini', effort: 'extra-high', instructions: 'You review code.' })
    const result = await h.engine.runTurn(input)
    assert.equal(result.error, undefined)
    assert.equal(result.text, 'Hello done.')
    assert.equal(result.sideEffects, true)
    assert.deepEqual([result.usage.input, result.usage.output, result.usage.cacheRead, result.usage.context], [10, 5, 2, 17])
    // The conversation is pi's session file, where pi files it for this folder.
    assert.ok(result.sessionId && result.sessionId.startsWith(h.sessions), result.sessionId ?? '')
    assert.ok(existsSync(result.sessionId!))

    assert.deepEqual(asked, [{ tool: 'run_command', input: { command: 'echo hi' }, summary: 'echo hi', mutating: true }])
    const kinds = events.map((e) => e.type)
    assert.deepEqual(kinds, ['reasoning', 'delta', 'tool-call', 'tool-progress', 'tool-result', 'delta'])
    assert.deepEqual(events.find((e) => e.type === 'tool-result'), { type: 'tool-result', messageId: 'm1', toolId: 'call-1', output: 'hi', status: 'done' })

    const started = h.log().find((e) => e.command.type === 'prompt')!
    assert.ok(started.argv.includes('-e'), 'Eaon’s approval extension is loaded')
    assert.ok(existsSync(started.argv[started.argv.indexOf('-e') + 1]))
    assert.equal(started.argv[started.argv.indexOf('--model') + 1], 'openai/gpt-mini')
    assert.equal(started.argv[started.argv.indexOf('--thinking') + 1], 'xhigh')
    // The worker's role leads the first message of a conversation: the user's words, not a system prompt.
    assert.match(String(started.command.message), /^You review code\.\n\n---\n\nplease run it$/)

    // The next turn goes on in the same process and session, and its role isn't repeated.
    const next = turn(h, 'and again', { sessionId: result.sessionId })
    const second = await h.engine.runTurn(next.input)
    assert.equal(second.sessionId, result.sessionId)
    const prompts = h.log().filter((e) => e.command.type === 'prompt')
    assert.equal(prompts[1].pid, prompts[0].pid)
    assert.equal(prompts[1].command.message, 'and again')
  } finally {
    await h.done()
  }
})

test('a refused call is denied and changes nothing; a conversation comes back after pi has gone', async () => {
  const h = harness()
  try {
    const first = turn(h, 'run', {}, false)
    const result = await h.engine.runTurn(first.input)
    assert.equal(result.sideEffects, false)
    assert.equal(first.events.find((e) => e.type === 'tool-result')?.type === 'tool-result' && (first.events.find((e) => e.type === 'tool-result') as { status: string }).status, 'denied')

    await h.engine.dispose()
    const again = await h.engine.runTurn(turn(h, 'hello', { sessionId: result.sessionId }).input)
    assert.equal(again.sessionId, result.sessionId)
    assert.equal(again.sessionReplaced, undefined)
    const last = h.log().filter((e) => e.command.type === 'prompt').pop()!
    assert.equal(last.argv[last.argv.indexOf('--session') + 1], result.sessionId)

    const gone = await h.engine.runTurn(turn(h, 'hello', { sessionId: join(h.sessions, 'deleted.jsonl') }).input)
    assert.equal(gone.sessionReplaced, true)
    assert.match(gone.notice ?? '', /started a new one/)
  } finally {
    await h.done()
  }
})

test('read-only access starts pi with its read-only tools; a provider error says what kind it is; stopping cancels', async () => {
  const h = harness()
  try {
    await h.engine.runTurn(turn(h, 'look', { access: 'read-only' }).input)
    const started = h.log().find((e) => e.command.type === 'prompt')!
    assert.equal(started.argv[started.argv.indexOf('--tools') + 1], 'read,grep,find,ls')

    const failed = await h.engine.runTurn(turn(h, 'fail').input)
    assert.equal(failed.errorKind, 'rate-limited')
    assert.match(failed.error ?? '', /429/)

    const stop = new AbortController()
    const pending = h.engine.runTurn(turn(h, 'hang', { signal: stop.signal }).input)
    setTimeout(() => stop.abort(), 300)
    const stopped = await pending
    assert.equal(stopped.cancelled, true)
    assert.ok(h.log().some((e) => e.command.type === 'abort'))
  } finally {
    await h.done()
  }
})

test('pi’s tools read as Eaon’s, and its words sort into the right failure', () => {
  assert.deepEqual(toolOf('edit', { path: 'a.ts', edits: [{ oldText: 'x', newText: 'y' }, { oldText: 'p', newText: 'q' }] }), {
    name: 'edit_file',
    input: { path: 'a.ts', old_text: 'x', new_text: 'y', edits: 2 },
    summary: 'a.ts',
    mutating: true
  })
  assert.equal(toolOf('read', { path: 'a.ts' }).mutating, false)
  assert.equal(toolOf('ls', {}).name, 'list_dir')
  assert.equal(toolOf('my_mcp_tool', { q: 1 }).mutating, true, 'a tool Eaon doesn’t know is asked about')
  assert.deepEqual(splitModel('openrouter/anthropic/claude'), { provider: 'openrouter', modelId: 'anthropic/claude' })
  assert.equal(splitModel('bare'), null)
  assert.equal(classifyMessage('No API key found for anthropic'), 'signed-out')
  assert.equal(classifyMessage('fetch failed'), 'network')
  assert.equal(classifyMessage('something odd'), 'other')
  assert.equal(modelsOf([], null, 1).length, 1, 'pi’s own choice is always there to pick')
})

test('the ADE finds pi’s conversations for a folder and reopens one with --session', async () => {
  const home = mkdtempSync(join(tmpdir(), 'eaon-pi-home-'))
  setAgentHome(home, {})
  try {
    const cwd = '/Users/me/project'
    const dir = piSessionDir(cwd)
    assert.equal(dir, join(home, '.pi', 'agent', 'sessions', '--Users-me-project--'))
    const id = '01a1fef3-e87b-7116-abdf-7b813b485756'
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, `2026-12-03T00-00-00-000Z_${id}.jsonl`), '{}\n')
    const found = await AGENT_KINDS.pi.conversations(cwd)
    assert.deepEqual([...found.keys()], [id])
    assert.equal(await AGENT_KINDS.pi.resumable(cwd, id), true)
    assert.equal(AGENT_KINDS.pi.resume('pi', id), `pi --session ${id}`)
    assert.equal(AGENT_KINDS.pi.named(`--session ${id}`), id)
    assert.equal(dirname(dir), join(home, '.pi', 'agent', 'sessions'))
  } finally {
    setAgentHome(null)
    rmSync(home, { recursive: true, force: true })
  }
})
