import { randomBytes } from 'node:crypto'
import { chmodSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server as HttpServer, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { delimiter, join } from 'node:path'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { sameToken, sentToken } from '../../gateway/models'
import { quoteArg, type ShellKind } from './shellQuote'
import type { AgentTool } from './agentTools'

/**
 * How the agents in the ADE's terminals reach agentTools.ts: a server on
 * this computer only (127.0.0.1, a port of its own each run), started the
 * first time a terminal needs it. Each terminal gets a key of its own in its
 * environment, which is how a call is known to come from that terminal; a
 * key opens these tools and nothing else of Eaon's.
 *
 *   POST /mcp                  MCP (streamable HTTP, stateless): the `eaon-terminals`
 *                              server Claude Code and Codex panes start with
 *   GET  /v1/tools             the tools, as plain JSON
 *   POST /v1/tools/<name>      run one (by tool or `eaon-term` command name)
 *
 * Every pane also has `eaon-term` on its PATH, for any other agent (or person).
 */

export const MCP_NAME = 'eaon-terminals'
export const TERM_CLI = 'eaon-term'

export interface AgentBridgeOptions {
  /** userData/ade: the launcher and the MCP config files go in here. */
  dir: string
  tools: () => AgentTool[]
  /** The node Eaon runs on (ELECTRON_RUN_AS_NODE), for the launcher. */
  execPath: string
  /** Whether Settings → ADE lets agents use the terminals now: turned off, terminals already open lose them too. */
  enabled?: () => boolean
  platform?: NodeJS.Platform
}

export class AgentBridge {
  private server: HttpServer | null = null
  private starting: Promise<number> | null = null
  private port = 0
  private keys = new Map<string, string>()
  private platform: NodeJS.Platform

  constructor(private readonly options: AgentBridgeOptions) {
    this.platform = options.platform ?? process.platform
  }

  private get binDir(): string {
    return join(this.options.dir, 'bin')
  }

  private get mcpDir(): string {
    return join(this.options.dir, 'mcp')
  }

  /** The port it listens on, starting it if it isn't yet. */
  async ensure(): Promise<number> {
    if (this.server && this.port) return this.port
    this.starting ??= new Promise<number>((resolve, reject) => {
      const server = createServer((req, res) => void this.handle(req, res).catch(() => fail(res, 500, 'Something went wrong in Eaon.')))
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => {
        this.server = server
        this.port = (server.address() as AddressInfo).port
        resolve(this.port)
      })
    }).finally(() => {
      this.starting = null
    })
    return this.starting
  }

  /** The key a pane's calls carry, made the first time it's asked for. */
  keyFor(paneId: string): string {
    let key = this.keys.get(paneId)
    if (!key) this.keys.set(paneId, (key = randomBytes(24).toString('base64url')))
    return key
  }

  /** A pane is gone: its key no longer opens anything, and its MCP file goes. */
  forget(paneId: string): void {
    this.keys.delete(paneId)
    rmSync(this.mcpFile(paneId), { force: true })
  }

  private caller(req: IncomingMessage): string | null {
    const sent = sentToken(req.headers)
    if (!sent) return null
    for (const [paneId, key] of this.keys) if (sameToken(sent, key)) return paneId
    return null
  }

  /**
   * What a pane's shell gets: where the tools are, its key, and `eaon-term`
   * on its PATH. Starts the server; null when it couldn't be.
   */
  async paneEnv(paneId: string, path = process.env.PATH ?? ''): Promise<Record<string, string> | null> {
    try {
      const port = await this.ensure()
      this.writeLauncher()
      return {
        EAON_TERM_URL: `http://127.0.0.1:${port}`,
        EAON_TERM_KEY: this.keyFor(paneId),
        PATH: [this.binDir, path].filter(Boolean).join(delimiter)
      }
    } catch {
      return null
    }
  }

  private mcpFile(paneId: string): string {
    return join(this.mcpDir, `${paneId.replace(/[^\w-]/g, '_')}.json`)
  }

  /**
   * A pane's command with the tools added to the agent it starts, where the
   * agent takes MCP servers on its command line: Claude Code from a file
   * (its key in it, so the line shows only a path), Codex with the key read
   * from the environment. Any other command comes back as it was.
   */
  withTools(command: string | null, paneId: string, kind: ShellKind): string | null {
    if (!command || !this.port) return command
    const first = /^\S+/.exec(command)?.[0] ?? ''
    const bin = first.replace(/^['"]|['"]$/g, '').split(/[\\/]/).pop()?.replace(/\.(exe|cmd)$/i, '')
    const rest = command.slice(first.length)
    const url = `http://127.0.0.1:${this.port}/mcp`
    if (bin === 'claude') {
      if (/\s--(?:strict-)?mcp-config(?:\s|=)/.test(command)) return command
      const file = this.mcpFile(paneId)
      mkdirSync(this.mcpDir, { recursive: true })
      writeFileSync(file, JSON.stringify({ mcpServers: { [MCP_NAME]: { type: 'http', url, headers: { Authorization: `Bearer ${this.keyFor(paneId)}` } } } }, null, 2), { mode: 0o600 })
      // With `=`: the option takes several files, and a task after it would be read as one.
      return `${first} --mcp-config=${quoteArg(file, kind)}${rest}`
    }
    if (bin === 'codex') {
      if (command.includes(`mcp_servers.${MCP_NAME}.`)) return command
      const flags = [`mcp_servers.${MCP_NAME}.url="${url}"`, `mcp_servers.${MCP_NAME}.bearer_token_env_var="EAON_TERM_KEY"`].map((value) => `-c ${quoteArg(value, kind)}`)
      return `${first} ${flags.join(' ')}${rest}`
    }
    return command
  }

  /** `eaon-term` on the panes' PATH: a launcher that runs the script below on Eaon's own Node. */
  private writeLauncher(): void {
    mkdirSync(this.binDir, { recursive: true })
    const script = join(this.binDir, `${TERM_CLI}.mjs`)
    writeFileSync(script, CLI_SCRIPT)
    if (this.platform === 'win32') {
      writeFileSync(join(this.binDir, `${TERM_CLI}.cmd`), `@echo off\r\nrem Installed by Eaon Desktop: the ADE's terminals, for the agents in them.\r\nset ELECTRON_RUN_AS_NODE=1\r\n"${this.options.execPath}" "${script}" %*\r\n`)
      return
    }
    const quote = (path: string): string => `'${path.replace(/'/g, `'\\''`)}'`
    const file = join(this.binDir, TERM_CLI)
    writeFileSync(file, `#!/bin/sh\n# Installed by Eaon Desktop: the ADE's terminals, for the agents in them.\nELECTRON_RUN_AS_NODE=1 exec ${quote(this.options.execPath)} ${quote(script)} "$@"\n`)
    chmodSync(file, 0o755)
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    // Loopback only, and never a web page: a page could reach 127.0.0.1, but
    // it sends an Origin, and a rebound name doesn't match the Host.
    const host = req.headers.host ?? ''
    if (req.headers.origin !== undefined || (host !== `127.0.0.1:${this.port}` && host !== `localhost:${this.port}`)) return fail(res, 403, 'Not from here.')
    if (this.options.enabled && !this.options.enabled()) return fail(res, 403, 'Agents’ use of the terminals is turned off in Eaon → Settings → Terminals → Agents.')
    const caller = this.caller(req)
    if (!caller) return fail(res, 401, 'This needs an ADE terminal’s key (EAON_TERM_KEY). Open a new terminal if this one is from before Eaon restarted.')
    const path = (req.url ?? '/').split('?')[0].replace(/\/+$/, '')
    const tools = this.options.tools()

    if (path === '/mcp') {
      if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST')
        return json(res, 405, { jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null })
      }
      let body: unknown
      try {
        body = await readJson(req)
      } catch {
        return json(res, 400, { jsonrpc: '2.0', error: { code: -32700, message: 'Parse error' }, id: null })
      }
      const server = mcpServer(tools, caller)
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
      res.on('close', () => {
        void transport.close()
        void server.close()
      })
      await server.connect(transport)
      await transport.handleRequest(req, res, body)
      return
    }
    if (path === '/v1/tools' && req.method === 'GET') {
      return json(res, 200, { tools: tools.map(({ name, command, description, input }) => ({ name, command, description, input })) })
    }
    const named = /^\/v1\/tools\/([a-z_]+)$/.exec(path)
    if (named && req.method === 'POST') {
      const tool = tools.find((t) => t.name === named[1] || t.command === named[1])
      if (!tool) return fail(res, 404, `No tool "${named[1]}".`)
      let args: unknown
      try {
        args = await readJson(req)
      } catch {
        return fail(res, 400, 'Invalid JSON body.')
      }
      try {
        return json(res, 200, { result: await tool.run(caller, asArgs(args)) })
      } catch (error) {
        return fail(res, 400, error instanceof Error ? error.message : String(error))
      }
    }
    return fail(res, 404, `No route for ${req.method} ${path}`)
  }

  async close(): Promise<void> {
    const server = this.server
    this.server = null
    this.port = 0
    this.keys.clear()
    rmSync(this.mcpDir, { recursive: true, force: true })
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()))
  }
}

/** One MCP server per request: stateless, so a restart of Eaon loses nothing. */
function mcpServer(tools: AgentTool[], caller: string): Server {
  const server = new Server(
    { name: MCP_NAME, version: '1.0.0' },
    {
      capabilities: { tools: {} },
      instructions:
        "The other terminals of the Eaon ADE this agent runs in. Open terminals running other coding agents (Claude Code, Codex, …) or shells, give them work, wait for them, read their screens and answer them. Each tool names terminals by id or name; list_terminals shows them."
    }
  )
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      inputSchema: tool.input as { type: 'object' },
      annotations: { readOnlyHint: tool.name === 'list_terminals' || tool.name === 'read_terminal', destructiveHint: tool.name === 'close_terminal', openWorldHint: false }
    }))
  }))
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const tool = tools.find((t) => t.name === request.params.name)
    if (!tool) return { isError: true, content: [{ type: 'text' as const, text: `No tool "${request.params.name}".` }] }
    try {
      const result = await tool.run(caller, asArgs(request.params.arguments))
      return { content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }] }
    } catch (error) {
      return { isError: true, content: [{ type: 'text' as const, text: error instanceof Error ? error.message : String(error) }] }
    }
  })
  return server
}

const asArgs = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {})

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify(body))
}

function fail(res: ServerResponse, status: number, message: string): void {
  if (res.headersSent) return void res.end()
  json(res, status, { error: { message } })
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += (chunk as Buffer).length
    if (size > 1_000_000) throw new Error('Request too large')
    chunks.push(chunk as Buffer)
  }
  const raw = Buffer.concat(chunks).toString('utf8')
  return raw ? JSON.parse(raw) : undefined
}

/**
 * `eaon-term`, as written next to its launcher. Arguments become the tool's:
 * `eaon-term open codex --name reviewer --task "review the diff"`,
 * `eaon-term send reviewer "looks good, merge it"`, `eaon-term read reviewer`.
 */
const CLI_SCRIPT = `// eaon-term: the Eaon ADE's terminals, from inside one. Written by Eaon Desktop.
const HELP = \`eaon-term: open, drive and read the other terminals of the Eaon ADE.

  eaon-term list [--all]                       the terminals here (yours is marked "you")
  eaon-term open <agent> [--name N] [--task T] [--tab new|NAME] [--project PATH]
                                               a new terminal running claude, codex, … or shell
  eaon-term send <terminal> [text] [--no-enter] [--keys enter,escape,…]
                                               type into it (Enter after the text)
  eaon-term read <terminal> [--lines N]        what it shows, as text
  eaon-term wait <terminal> [--text T] [--timeout S]
                                               until it's idle, exits or shows T
  eaon-term close <terminal>                   close one an agent opened

<terminal> is an id or a name. Answers are JSON.\`

const argv = process.argv.slice(2)
const command = argv[0]
if (!command || command === 'help' || command === '--help' || command === '-h') {
  process.stdout.write(HELP + '\\n')
  process.exit(0)
}
const url = process.env.EAON_TERM_URL
const key = process.env.EAON_TERM_KEY
if (!url || !key) {
  process.stderr.write('eaon-term works in the terminals of Eaon’s Code → Terminals, while Settings → Terminals lets agents use them.\\n')
  process.exit(1)
}
const args = {}
const words = []
for (let i = 1; i < argv.length; i++) {
  const a = argv[i]
  if (a === '--all') args.all = true
  else if (a === '--no-enter') args.enter = false
  else if (a.startsWith('--')) {
    const name = a.slice(2)
    const value = argv[++i] ?? ''
    if (name === 'keys') args.keys = value.split(',').map((k) => k.trim()).filter(Boolean)
    else if (name === 'lines' || name === 'timeout') args[name] = Number(value)
    else args[name] = value
  } else words.push(a)
}
if (command === 'open') {
  if (words[0]) args.agent = words[0]
} else if (command !== 'list') {
  if (words[0]) args.terminal = words[0]
  if (command === 'send' && words.length > 1) args.text = words.slice(1).join(' ')
}
let response
try {
  response = await fetch(url + '/v1/tools/' + encodeURIComponent(command), {
    method: 'POST',
    headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
    body: JSON.stringify(args)
  })
} catch {
  process.stderr.write('Couldn’t reach Eaon. Is it still open?\\n')
  process.exit(1)
}
const body = await response.json().catch(() => null)
if (!response.ok || !body || !('result' in body)) {
  process.stderr.write((body && body.error && body.error.message ? body.error.message : 'Eaon answered with HTTP ' + response.status) + '\\n')
  process.exit(1)
}
const result = body.result
if (result && typeof result.screen === 'string' && process.stdout.isTTY) {
  const { screen, ...rest } = result
  process.stdout.write(JSON.stringify(rest) + '\\n' + screen + '\\n')
} else process.stdout.write(JSON.stringify(result, null, 2) + '\\n')
`
