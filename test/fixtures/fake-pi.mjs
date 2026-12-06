// A stand-in for pi (github.com/earendil-works/pi) in RPC mode, for test/piEngine.test.ts.
// It speaks pi's documented records (docs/rpc.md, docs/rpc-commands.md, docs/json.md)
// and logs every command with its argv to FAKE_PI_LOG.
//
// What the prompt says picks what happens:
//   "run"  → a bash call, put to the host for approval when Eaon's extension is loaded
//   "fail" → the reply ends in a provider error (429)
//   "hang" → nothing until abort
// FAKE_PI_NO_MODELS=1 lists no models (signed out).
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

const argv = process.argv.slice(2)
const log = (entry) => process.env.FAKE_PI_LOG && appendFileSync(process.env.FAKE_PI_LOG, `${JSON.stringify({ pid: process.pid, argv, ...entry })}\n`)

if (argv.includes('--version')) {
  process.stdout.write('pi 1.8.0\n')
  process.exit(0)
}
if (argv[argv.indexOf('--mode') + 1] !== 'rpc') {
  process.stderr.write('fake-pi only speaks RPC\n')
  process.exit(2)
}

const flag = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : null)
const approvals = argv.includes('-e') && process.env.EAON_PI_APPROVALS === '1'
const out = (record) => process.stdout.write(`${JSON.stringify(record)}\n`)

const MODELS = [
  { id: 'claude-sonnet-5', name: 'Claude Sonnet 5', provider: 'anthropic', reasoning: true, input: ['text', 'image'] },
  { id: 'gpt-mini', name: 'GPT Mini', provider: 'openai', reasoning: false, input: ['text'] }
]

let sessionFile = flag('--session')
if (!sessionFile && !argv.includes('--no-session')) {
  const dir = join(process.env.FAKE_PI_SESSIONS, `--${process.cwd().replace(/^[/\\]/, '').replace(/[/\\:]/g, '-')}--`)
  mkdirSync(dir, { recursive: true })
  sessionFile = join(dir, `2026-12-03T00-00-00-000Z_${randomUUID()}.jsonl`)
}
let model = flag('--model') ?? 'anthropic/claude-sonnet-5'
const uiWaiting = new Map()
let abortRun = null

const usage = { input: 10, output: 5, cacheRead: 2, cacheWrite: 0, totalTokens: 17, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }
const ask = (message) =>
  new Promise((resolve) => {
    const id = randomUUID()
    uiWaiting.set(id, resolve)
    out({ type: 'extension_ui_request', id, method: 'confirm', title: 'eaon:approve', message })
  })

async function run(text) {
  out({ type: 'agent_start' })
  out({ type: 'turn_start' })
  if (/hang/.test(text)) {
    await new Promise((resolve) => (abortRun = resolve))
    out({ type: 'message_end', message: { role: 'assistant', content: [], usage, stopReason: 'aborted' } })
    out({ type: 'agent_end', messages: [], willRetry: false })
    out({ type: 'agent_settled', aborted: true })
    return
  }
  out({ type: 'message_update', usage, assistantMessageEvent: { type: 'thinking_delta', contentIndex: 0, delta: 'Let me see.' } })
  out({ type: 'message_update', usage, assistantMessageEvent: { type: 'text_delta', contentIndex: 1, delta: 'Hello ' } })
  if (/run/.test(text)) {
    const args = { command: 'echo hi' }
    out({ type: 'tool_execution_start', toolCallId: 'call-1', toolName: 'bash', args })
    const allowed = approvals ? await ask(JSON.stringify({ toolCallId: 'call-1', toolName: 'bash', input: args })) : true
    out({ type: 'tool_execution_update', toolCallId: 'call-1', toolName: 'bash', args, partialResult: { content: [{ type: 'text', text: 'h' }] } })
    out({
      type: 'tool_execution_end',
      toolCallId: 'call-1',
      toolName: 'bash',
      result: { content: [{ type: 'text', text: allowed ? 'hi' : 'Not allowed in Eaon.' }], details: {} },
      isError: !allowed
    })
  }
  if (/fail/.test(text)) {
    out({ type: 'message_end', message: { role: 'assistant', content: [], usage, stopReason: 'error', errorMessage: '429 rate limit exceeded' } })
  } else {
    out({ type: 'message_update', usage, assistantMessageEvent: { type: 'text_delta', contentIndex: 1, delta: 'done.' } })
    out({ type: 'message_end', message: { role: 'assistant', content: [{ type: 'text', text: 'Hello done.' }], usage, stopReason: 'stop' } })
  }
  out({ type: 'agent_end', messages: [], willRetry: false })
  if (sessionFile && !existsSync(sessionFile)) writeFileSync(sessionFile, '{"type":"session"}\n')
  out({ type: 'agent_settled', aborted: false })
}

function handle(command) {
  log({ command })
  const reply = (data, extra = {}) => out({ id: command.id, type: 'response', command: command.type, success: true, ...(data === undefined ? {} : { data }), ...extra })
  switch (command.type) {
    case 'get_available_models':
      return reply({ models: process.env.FAKE_PI_NO_MODELS === '1' ? [] : MODELS })
    case 'get_state': {
      const [provider, id] = model.split('/')
      return reply({ model: { id, provider }, sessionFile, sessionId: sessionFile ? 'abc' : undefined, isStreaming: false })
    }
    case 'set_model':
      model = `${command.provider}/${command.modelId}`
      return reply({})
    case 'set_thinking_level':
    case 'steer':
    case 'clear_queue':
      return reply({})
    case 'abort':
      abortRun?.()
      return reply()
    case 'prompt':
      reply({ disposition: 'started' })
      void run(String(command.message ?? ''))
      return
    case 'extension_ui_response': {
      const waiting = uiWaiting.get(command.id)
      uiWaiting.delete(command.id)
      return waiting?.(command.confirmed === true)
    }
    default:
      return out({ id: command.id, type: 'response', command: command.type, success: false, error: `Unknown command: ${command.type}` })
  }
}

let buffer = ''
process.stdin.on('data', (chunk) => {
  buffer += chunk.toString('utf8')
  let at
  while ((at = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, at).replace(/\r$/, '')
    buffer = buffer.slice(at + 1)
    if (line.trim()) handle(JSON.parse(line))
  }
})
process.stdin.on('end', () => process.exit(0))
