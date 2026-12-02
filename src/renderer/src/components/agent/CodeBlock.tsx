import { useMemo, useState, type JSX, type ReactNode } from 'react'
import { ChevronDown, Eye, WrapText } from 'lucide-react'
import { CLIPBOARD_FAILED, copyText } from '../../lib/clipboard'
import { notify } from '../Notice'
import { highlight, type Token } from './highlight'
import { HtmlPreview, isPreviewable } from './HtmlPreview'

/** Past this many lines, a finished block folds to its first ones. */
const FOLD_AT = 30
const FOLDED_LINES = 18

/** Commands and plain text read as lines to run or read, not a file: no numbers in front of them. */
const UNNUMBERED = new Set(['', 'text', 'txt', 'plaintext', 'plain', 'bash', 'sh', 'zsh', 'shell', 'console', 'terminal', 'powershell', 'ps1', 'ps', 'cmd', 'bat', 'fish'])

/** The language as people write it, for the header: "ts" reads "TypeScript". Anything unlisted shows as given. */
const LANGUAGE_NAMES: Record<string, string> = {
  ts: 'TypeScript',
  typescript: 'TypeScript',
  tsx: 'TSX',
  js: 'JavaScript',
  javascript: 'JavaScript',
  jsx: 'JSX',
  mjs: 'JavaScript',
  cjs: 'JavaScript',
  json: 'JSON',
  jsonc: 'JSON',
  bash: 'Bash',
  sh: 'Shell',
  zsh: 'Zsh',
  shell: 'Shell',
  console: 'Terminal',
  fish: 'Fish',
  powershell: 'PowerShell',
  ps1: 'PowerShell',
  py: 'Python',
  python: 'Python',
  rb: 'Ruby',
  ruby: 'Ruby',
  rs: 'Rust',
  rust: 'Rust',
  go: 'Go',
  java: 'Java',
  kt: 'Kotlin',
  kotlin: 'Kotlin',
  swift: 'Swift',
  c: 'C',
  h: 'C',
  cpp: 'C++',
  'c++': 'C++',
  cs: 'C#',
  csharp: 'C#',
  php: 'PHP',
  html: 'HTML',
  xml: 'XML',
  svg: 'SVG',
  css: 'CSS',
  scss: 'SCSS',
  sql: 'SQL',
  yaml: 'YAML',
  yml: 'YAML',
  toml: 'TOML',
  md: 'Markdown',
  markdown: 'Markdown',
  diff: 'Diff',
  dockerfile: 'Dockerfile',
  graphql: 'GraphQL',
  mermaid: 'Mermaid',
  text: 'Text',
  txt: 'Text',
  plaintext: 'Text'
}

export const languageLabel = (lang: string): string => LANGUAGE_NAMES[lang.toLowerCase()] ?? (lang || 'Text')

/** Tokens cut at each newline, so every line can carry its own number. */
function toLines(tokens: Token[]): Token[][] {
  const lines: Token[][] = [[]]
  for (const token of tokens) {
    const parts = token.text.split('\n')
    parts.forEach((part, index) => {
      if (index > 0) lines.push([])
      if (part) lines[lines.length - 1].push({ text: part, kind: token.kind })
    })
  }
  return lines
}

/**
 * A fenced code block, in the quiet style of affectUI's Code Block (clean):
 * a faint panel with a hairline, a header with the language and icon
 * buttons, and numbered lines whose numbers stay put while long lines scroll
 * sideways. Commands and plain text go unnumbered.
 *
 * Coloured once it is finished (highlight.ts). While it streams it stays
 * plain, so a half-written block isn't re-tokenised on every token. A long
 * block folds to its first lines with a Show all; wrapping is off unless
 * asked for, because a wrapped line can read as two.
 */
export function CodeBlock({
  lang,
  code,
  streaming,
  tools
}: {
  lang: string
  code: string
  streaming?: boolean
  /** Extra controls (a diagram's Show diagram) ahead of the block's own. */
  tools?: ReactNode
}): JSX.Element {
  const [copied, setCopied] = useState(false)
  const [wrapped, setWrapped] = useState(false)
  const [open, setOpen] = useState(false)
  const [previewing, setPreviewing] = useState(false)
  // One trailing newline is how files end: it shouldn't show as an empty last line.
  const shown = useMemo(() => code.replace(/\r\n?/g, '\n').replace(/\n$/, ''), [code])
  const lines = useMemo(() => toLines(streaming ? [{ text: shown, kind: null }] : highlight(shown, lang)), [shown, lang, streaming])
  const foldable = !streaming && lines.length > FOLD_AT
  const folded = foldable && !open
  const numbered = lines.length > 1 && !UNNUMBERED.has(lang.toLowerCase())
  const digits = String(lines.length).length

  return (
    <div className="code-block" data-streaming={streaming || undefined} data-folded={folded || undefined} data-numbers={numbered || undefined}>
      <div className="code-block__head" data-find-skip>
        <span className="code-block__lang" title={lang || undefined}>
          {languageLabel(lang)}
        </span>
        <span className="code-block__tools">
          {tools}
          {!streaming && isPreviewable(lang) && (
            <button className="code-block__tool code-block__tool--label" aria-label="Preview" title="See it as a page" onClick={() => setPreviewing(true)}>
              <Eye size={13} strokeWidth={1.9} />
              Preview
            </button>
          )}
          <button
            className="code-block__tool"
            aria-label={wrapped ? 'Don’t wrap lines' : 'Wrap lines'}
            aria-pressed={wrapped}
            title={wrapped ? 'Don’t wrap lines' : 'Wrap lines'}
            data-on={wrapped || undefined}
            onClick={() => setWrapped(!wrapped)}
          >
            <WrapText size={14} strokeWidth={1.7} />
          </button>
          <button
            className="code-block__tool code-block__copy"
            aria-label={copied ? 'Copied' : 'Copy code'}
            title={copied ? 'Copied' : 'Copy'}
            data-copied={copied || undefined}
            onClick={() =>
              void copyText(code).then((ok) => {
                if (!ok) return notify(CLIPBOARD_FAILED, 'error')
                setCopied(true)
                setTimeout(() => setCopied(false), 1400)
              })
            }
          >
            {/* The copy glyph blurs into a check. */}
            <svg className="code-block__copy-icon" viewBox="0 0 16 16" aria-hidden>
              <rect x="5.5" y="5.5" width="8" height="8" rx="2" />
              <path d="M10.5 3.5v-.25A1.75 1.75 0 0 0 8.75 1.5h-5.5A1.75 1.75 0 0 0 1.5 3.25v5.5c0 .97.78 1.75 1.75 1.75h.25" />
            </svg>
            <svg className="code-block__copy-done" viewBox="0 0 16 16" aria-hidden>
              <path d="M3.5 8.5l3 3 6-7" />
            </svg>
          </button>
        </span>
      </div>
      <pre
        className="code-block__body"
        data-wrapped={wrapped || undefined}
        style={{ ['--code-digits' as string]: digits, ...(folded ? { maxHeight: `calc(${FOLDED_LINES} * 20px + 20px)` } : {}) }}
      >
        <code>
          {lines.map((line, number) => (
            <span key={number} className="code-line">
              {numbered && (
                <span className="code-line__n" aria-hidden>
                  {number + 1}
                </span>
              )}
              <span className="code-line__text">
                {line.map((token, index) =>
                  token.kind ? (
                    <span key={index} className={`tok-${token.kind}`}>
                      {token.text}
                    </span>
                  ) : (
                    token.text
                  )
                )}
                {'\n'}
              </span>
            </span>
          ))}
        </code>
      </pre>
      {previewing && <HtmlPreview html={code} onClose={() => setPreviewing(false)} />}
      {foldable && (
        <button className="code-block__fold" onClick={() => setOpen(!open)} aria-expanded={open} data-find-skip>
          <ChevronDown size={13} strokeWidth={2} data-up={open || undefined} />
          {open ? 'Show less' : `Show all ${lines.length} lines`}
        </button>
      )}
    </div>
  )
}
