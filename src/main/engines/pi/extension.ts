import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Eaon's approval gate for pi, as a pi extension.
 *
 * pi runs its tools without asking (docs/security.md); the way its maker
 * documents for a host to decide is an extension's `tool_call` handler, which
 * can block a call, asking through `ctx.ui.confirm`. In RPC mode that question
 * reaches Eaon as an `extension_ui_request` (docs/rpc-extension-ui.md), and
 * Eaon's approval policy answers it, as it does for every other engine.
 *
 * Only calls that can change something are asked about: pi's read-only tools
 * (read, grep, find, ls) go ahead. The question carries the call itself, as
 * JSON, under a title no other extension uses.
 */

export const APPROVAL_TITLE = 'eaon:approve'

/** pi's built-in tools that only read. */
export const PI_READ_ONLY_TOOLS = ['read', 'grep', 'find', 'ls'] as const

const SOURCE = `// Written by Eaon (engines/pi/extension.ts): Eaon's approval policy decides each call that can change something.
const READ_ONLY = new Set(${JSON.stringify(PI_READ_ONLY_TOOLS)})

export default function eaonApprovals(pi) {
  pi.on('tool_call', async (event, ctx) => {
    if (READ_ONLY.has(event.toolName)) return
    // Only when Eaon is the one listening: the same file loaded in pi's own terminal does nothing.
    if (ctx.mode !== 'rpc' || !process.env.EAON_PI_APPROVALS) return
    const call = JSON.stringify({ toolCallId: event.toolCallId, toolName: event.toolName, input: event.input })
    const allowed = await ctx.ui.confirm(${JSON.stringify(APPROVAL_TITLE)}, call)
    if (!allowed) return { block: true, reason: 'Not allowed in Eaon.' }
  })
}
`

/** Writes the extension into `dir` (kept up to date) and returns its path. */
export function approvalExtension(dir: string): string {
  const file = join(dir, 'eaon-approvals.mjs')
  let current = ''
  try {
    current = readFileSync(file, 'utf8')
  } catch {
    /* not written yet */
  }
  if (current !== SOURCE) {
    mkdirSync(dir, { recursive: true })
    writeFileSync(file, SOURCE)
  }
  return file
}
