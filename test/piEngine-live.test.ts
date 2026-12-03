import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, type Server } from 'node:http'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { StreamEvent } from '@shared/types'
import { PiEngine } from '../src/main/engines/pi'
import type { EngineApprovalRequest, EngineTurnInput } from '../src/main/engines/types'

/**
 * The pi engine against the REAL pi, with a throwaway agent folder
 * (PI_CODING_AGENT_DIR) whose only provider is a fake OpenAI-compatible API
 * on loopback: no account, no real model, nothing of the user's touched.
 *
 *   EAON_PI_LIVE=1 EAON_PI_BIN=/path/to/pi node scripts/test-main.mjs piEngine-live
 */

const BIN = process.env.EAON_PI_BIN
const LIVE = process.env.EAON_PI_LIVE === '1' && BIN && existsSync(BIN)

const chunk = (delta: Record<string, unknown>, finish: string | null = null, usage?: Record<string, number>): string =>
  `data: ${JSON.stringify({ id: 'c1', object: 'chat.completion.chunk', model: 'fake-coder', choices: [{ index: 0, delta, finish_reason: finish }], ...(usage ? { usage } : {}) })}\n\n`
const usage = { prompt_tokens: 50, completion_tokens: 7, total_tokens: 57 }

/** A Chat Completions API that runs one bash command when asked to "run", and otherwise answers. */
async function fakeModel(): Promise<{ server: Server; url: string; requests: number }> {
  const state = { server: null as unknown as Server, url: '', requests: 0 }
  state.server = createServer(async (req, res) => {
    const chunks: Buffer[] = []
    for await (const c of req) chunks.push(c as Buffer)
    const body = JSON.parse(Buffer.concat(chunks).toString() || '{}') as { messages?: { role: string; content?: unknown }[] }
    state.requests++
    const messages = body.messages ?? []
    const last = messages[messages.length - 1]
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    if (last?.role === 'tool') {
      const said = JSON.stringify(last.content).includes('hello-from-pi') ? 'hello' : 'nothing'
      res.end(chunk({ role: 'assistant', content: `Command said: ${said}` }) + chunk({}, 'stop', usage) + 'data: [DONE]\n\n')
      return
    }
    const user = JSON.stringify([...messages].reverse().find((m) => m.role === 'user')?.content ?? '')
    if (user.includes('run')) {
      const call = { index: 0, id: 'call_1', type: 'function', function: { name: 'bash', arguments: JSON.stringify({ command: 'echo hello-from-pi' }) } }
      res.end(chunk({ role: 'assistant', tool_calls: [call] }) + chunk({}, 'tool_calls', usage) + 'data: [DONE]\n\n')
      return
    }
    res.end(chunk({ role: 'assistant', content: 'Hi from the fake model.' }) + chunk({}, 'stop', usage) + 'data: [DONE]\n\n')
  })
  await new Promise<void>((resolve) => state.server.listen(0, '127.0.0.1', resolve))
  const address = state.server.address()
  state.url = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}/v1`
  return state
}

test('the real pi runs a turn for Eaon: streams, asks Eaon before a command, and keeps its own session', { skip: !LIVE && 'EAON_PI_LIVE=1 EAON_PI_BIN=… to run' }, async () => {
  const model = await fakeModel()
  const root = mkdtempSync(join(tmpdir(), 'eaon-pi-live-'))
  const agentDir = join(root, 'agent')
  mkdirSync(agentDir, { recursive: true })
  writeFileSync(
    join(agentDir, 'models.json'),
    JSON.stringify({ providers: { fake: { baseUrl: model.url, api: 'openai-completions', apiKey: 'fake', models: [{ id: 'fake-coder', name: 'Fake Coder' }] } } })
  )
  writeFileSync(join(agentDir, 'settings.json'), JSON.stringify({ defaultProvider: 'fake', defaultModel: 'fake-coder' }))
  const work = join(root, 'work')
  mkdirSync(work)
  const env = { ...process.env, PI_CODING_AGENT_DIR: agentDir, PI_OFFLINE: '1' }
  const engine = new PiEngine({ which: () => BIN!, env: () => env, dataDir: () => join(root, 'eaon'), openTerminal: async () => {} })
  try {
    const status = await engine.detect({ force: true })
    assert.equal(status.auth.state, 'signed-in', JSON.stringify(status))
    assert.match(status.version ?? '', /^\d+\.\d+/)
    const listed = await engine.listModels({ force: true })
    assert.ok(listed.models.some((m) => m.id === 'fake/fake-coder'), JSON.stringify(listed.models.map((m) => m.id)))

    const events: StreamEvent[] = []
    const asked: EngineApprovalRequest[] = []
    const input: EngineTurnInput = {
      sessionId: null,
      messageId: 'm1',
      cwd: work,
      model: 'fake/fake-coder',
      effort: null,
      instructions: '',
      text: 'please run the command',
      images: [],
      access: 'safe',
      signal: new AbortController().signal,
      emit: (event) => void events.push(event),
      approve: async (request) => {
        asked.push(request)
        return true
      }
    }
    const result = await engine.runTurn(input)
    assert.equal(result.error, undefined, `${result.error} ${result.errorDetail ?? ''}`)
    assert.equal(result.text, 'Command said: hello')
    assert.deepEqual(asked.map((a) => [a.tool, a.input.command]), [['run_command', 'echo hello-from-pi']])
    const done = events.find((e) => e.type === 'tool-result') as { output: string; status: string } | undefined
    assert.equal(done?.status, 'done')
    assert.match(done?.output ?? '', /hello-from-pi/)
    assert.equal(result.sideEffects, true)
    assert.ok(result.sessionId?.startsWith(join(agentDir, 'sessions')), result.sessionId ?? '')

    // Refused: the command doesn't run, and pi carries on without it.
    const refused: StreamEvent[] = []
    const second = await engine.runTurn({ ...input, sessionId: result.sessionId, text: 'run it again', emit: (e) => void refused.push(e), approve: async () => false })
    assert.equal((refused.find((e) => e.type === 'tool-result') as { status: string } | undefined)?.status, 'denied')
    assert.equal(second.sideEffects, false)
    assert.equal(second.sessionId, result.sessionId)
  } finally {
    await engine.dispose()
    model.server.close()
    rmSync(root, { recursive: true, force: true })
  }
})
