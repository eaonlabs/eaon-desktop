import type { Terminal as HeadlessTerminal } from '@xterm/headless'
// The CommonJS build: the package's `module` entry names a file it doesn't ship.
import headless from '@xterm/headless/lib-headless/xterm-headless.js'

const { Terminal } = headless as { Terminal: typeof HeadlessTerminal }

/**
 * What a pane shows, as plain text: its output played into a terminal of its
 * size that nobody sees, then read off line by line. An agent's screen is
 * redrawn in place (spinners, boxes, a cursor moved about), so the raw bytes
 * would be a jumble; this is what a person looking at the pane would read.
 * Made fresh each time it is asked for, so no pane carries a second terminal.
 */
export function screenText(data: string, cols: number, rows: number, lines: number): Promise<string> {
  const term = new Terminal({ cols: Math.max(20, cols), rows: Math.max(5, rows), scrollback: 5000, allowProposedApi: true })
  return new Promise<string>((resolve) => {
    term.write(data, () => {
      const buffer = term.buffer.active
      const out: string[] = []
      for (let y = 0; y < buffer.length; y++) {
        const line = buffer.getLine(y)
        if (!line) continue
        // A line wrapped onto the next is one line of output.
        const text = line.translateToString(true)
        if (line.isWrapped && out.length > 0) out[out.length - 1] += text
        else out.push(text)
      }
      term.dispose()
      // A space a program printed at a line's end (a prompt's) is nothing to read.
      const trimmed = out.map((line) => line.trimEnd())
      while (trimmed.length > 0 && !trimmed[trimmed.length - 1]) trimmed.pop()
      resolve(trimmed.slice(-lines).join('\n'))
    })
  })
}
