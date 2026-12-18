/**
 * Run transit, the route: what a command line is about to carry, from where,
 * to where. `npm install` carries packages from the npm registry into
 * node_modules; `git clone git@github.com:eaonlabs/eaon.git` carries a repo
 * from github.com to ./eaon; `docker pull node:22` an image from docker.io to
 * the local images. The card (components/ui/eaon/RunTransit.tsx) draws it as
 * a trip; the output the command prints says how far along it is
 * (transitProgress.ts).
 *
 * Read from the line alone, before anything has run: nothing here touches the
 * disk or the network. A line it can't place returns null, and the terminal
 * shows nothing. A command it doesn't know is planned only as `generic`: worth
 * a card only once it draws a progress bar of its own (see runTransit.ts).
 */

export type TransitKind = 'install' | 'download' | 'upload' | 'clone' | 'sync' | 'image' | 'build' | 'model'

/** One end of the trip: a big name and the line under it. */
export interface TransitPlace {
  name: string
  detail: string
}

export interface TransitPlan {
  /** The program doing the carrying, as typed: `npm`, `git`, `docker`. */
  tool: string
  kind: TransitKind
  /** What the card is headed with: "Installing packages", "Cloning eaon". */
  title: string
  from: TransitPlace
  to: TransitPlace
  /** The command as it was run (its first line). */
  command: string
  /** Where the result lands, relative to the folder the command ran in, for the card's Show. */
  output?: string
  /** No rule knows this program: shown only once it draws a progress bar (runTransit.ts). */
  generic?: boolean
}

/** Words that run another command after them, and how many words of their own (flags aside) they take first. */
const WRAPPERS: Record<string, number> = { sudo: 0, time: 0, command: 0, nohup: 0, noglob: 0, exec: 0, caffeinate: 0, nice: 0, env: 0 }

/**
 * Programs never planned, not even as generic: the shell's own words, pagers,
 * editors and full-screen programs, whose percentages are not a trip's.
 */
const NEVER = new Set([
  'cd', 'ls', 'll', 'la', 'pwd', 'echo', 'printf', 'cat', 'bat', 'less', 'more', 'head', 'tail', 'grep', 'rg', 'find', 'fd', 'man', 'vi', 'vim', 'nvim',
  'nano', 'emacs', 'code', 'open', 'clear', 'exit', 'history', 'top', 'htop', 'btop', 'watch', 'tmux', 'screen', 'ssh', 'mosh', 'export', 'source', 'alias',
  'which', 'type', 'df', 'du', 'ps', 'kill', 'killall', 'jobs', 'fg', 'bg', 'claude', 'codex', 'python', 'python3', 'node', 'bun', 'deno', 'irb', 'psql',
  'mysql', 'sqlite3', 'redis-cli', 'lazygit', 'tig', 'k9s', 'fzf', 'ranger', 'yazi', 'nnn', 'mc'
])

/** Programs with a rule whose other subcommands run a project's own scripts, which may draw bars (webpack's, a fetch script's). */
const SCRIPT_RUNNERS = new Set(['npm', 'pnpm', 'yarn', 'cargo', 'go', 'swift', 'make'])

/** Splits a command line into words the way a shell would, enough for reading one: quotes kept together, operators apart. */
export function shellWords(line: string): string[] {
  const words: string[] = []
  let word = ''
  let quote: '"' | "'" | null = null
  let started = false
  const push = (): void => {
    if (started) words.push(word)
    word = ''
    started = false
  }
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (quote) {
      if (c === quote) quote = null
      else if (c === '\\' && quote === '"' && i + 1 < line.length) word += line[++i]
      else word += c
      continue
    }
    if (c === '"' || c === "'") {
      quote = c
      started = true
      continue
    }
    if (c === '\\' && i + 1 < line.length) {
      word += line[++i]
      started = true
      continue
    }
    if (/\s/.test(c)) {
      push()
      continue
    }
    // Operators: && || ; | & and the redirections > >> 2> &> >&2.
    const two = line.slice(i, i + 2)
    if (two === '&>') {
      push()
      words.push('>')
      i++
      continue
    }
    if (two === '>&') {
      // `2>&1`: the target is a stream, kept as one word after the `>`.
      if (/^[12]$/.test(word) && started) {
        word = ''
        started = false
      } else push()
      words.push('>')
      word = '&'
      started = true
      i++
      continue
    }
    if (two === '&&' || two === '||' || two === '>>') {
      push()
      words.push(two)
      i++
      continue
    }
    if (c === ';' || c === '|' || c === '&' || c === '>' || c === '<') {
      // `2>` and `&>` are one redirection.
      if (c === '>' && /^[12&]$/.test(word) && started) {
        word = ''
        started = false
      } else push()
      words.push(c)
      continue
    }
    word += c
    started = true
  }
  push()
  return words
}

const OPERATORS = new Set(['&&', '||', ';', '|', '&'])

/** The words of each command in a line, with the file its output is sent to (`> file`). */
function segments(words: string[]): { args: string[]; redirect: string | null }[] {
  const out: { args: string[]; redirect: string | null }[] = []
  let args: string[] = []
  let redirect: string | null = null
  for (let i = 0; i < words.length; i++) {
    const w = words[i]
    if (OPERATORS.has(w)) {
      out.push({ args, redirect })
      args = []
      redirect = null
      continue
    }
    if (w === '>' || w === '>>') {
      if (words[i + 1] && !OPERATORS.has(words[i + 1])) redirect = words[++i]
      continue
    }
    if (w === '<') {
      i++
      continue
    }
    args.push(w)
  }
  out.push({ args, redirect })
  return out.filter((s) => s.args.length > 0)
}

/** A program's name from how it was called: `/usr/local/bin/npm` is npm. */
const base = (word: string): string => word.split(/[\\/]/).pop() ?? word

/** `FOO=1 sudo -E time npm i` is `npm i`. */
function unwrap(args: string[]): string[] {
  let i = 0
  while (i < args.length) {
    const w = args[i]
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(w)) {
      i++
      continue
    }
    const name = base(w)
    if (name in WRAPPERS) {
      i++
      // Their own flags (`sudo -E`, `caffeinate -i`, `nice -n 10`).
      while (i < args.length && args[i].startsWith('-')) i += args[i] === '-n' || args[i] === '-u' ? 2 : 1
      continue
    }
    break
  }
  return args.slice(i)
}

/** The last part of a path or folder, for the line under a place. */
export function folderLabel(cwd: string | null | undefined): string {
  if (!cwd) return 'this folder'
  const parts = cwd.split(/[\\/]/).filter(Boolean)
  return parts.at(-1) ?? cwd
}

/** "react, zustand" or "react, zustand +3". */
function listOf(names: string[]): string {
  if (names.length <= 2) return names.join(', ')
  return `${names.slice(0, 2).join(', ')} +${names.length - 2}`
}

/** The words after a subcommand that aren't flags; `withValue` flags take the next word with them. */
function operands(args: string[], withValue: Set<string> = new Set()): string[] {
  const out: string[] = []
  for (let i = 0; i < args.length; i++) {
    const w = args[i]
    if (w === '--') {
      out.push(...args.slice(i + 1))
      break
    }
    if (w.startsWith('-')) {
      if (withValue.has(w)) i++
      continue
    }
    out.push(w)
  }
  return out
}

/** The value of a flag, from `-o file`, `--output file` or `--output=file`. */
function flagValue(args: string[], ...names: string[]): string | null {
  for (let i = 0; i < args.length; i++) {
    const w = args[i]
    for (const name of names) {
      if (w === name && i + 1 < args.length) return args[i + 1]
      if (name.startsWith('--') && w.startsWith(`${name}=`)) return w.slice(name.length + 1)
      // `-ofile`: a short flag with its value attached.
      if (!name.startsWith('--') && name.length === 2 && w.startsWith(name) && w.length > 2 && !w.startsWith('--')) return w.slice(2)
    }
  }
  return null
}

const has = (args: string[], ...flags: string[]): boolean => args.some((a) => flags.includes(a) || flags.some((f) => f.startsWith('--') && a.startsWith(`${f}=`)))

/** A URL's host and the last part of its path; null when the word isn't one. */
export function urlParts(word: string): { host: string; path: string; file: string } | null {
  const m = /^(?:[a-z][a-z0-9+.-]*:\/\/)(?:[^@/]+@)?([^/:?#]+)(?::\d+)?([^?#]*)/i.exec(word)
  if (!m) return null
  const path = m[2] || '/'
  const file = decodeSafe(path.split('/').filter(Boolean).at(-1) ?? '')
  return { host: m[1].toLowerCase(), path, file }
}

function decodeSafe(text: string): string {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

/** `git@github.com:owner/repo.git`, `https://github.com/owner/repo`, `owner/repo` (gh). */
function gitRemote(word: string): { host: string; repo: string; name: string } | null {
  const scp = /^(?:[\w.-]+@)?([\w.-]+\.[a-z]{2,}):([^\s]+?)(?:\.git)?\/?$/i.exec(word)
  const url = scp ? null : urlParts(word)
  const host = scp ? scp[1].toLowerCase() : url?.host
  const path = scp ? scp[2] : url?.path.replace(/^\/+/, '').replace(/\.git\/?$/, '').replace(/\/+$/, '')
  if (!host || !path) return null
  const name = path.split('/').filter(Boolean).at(-1)
  return name ? { host, repo: path, name } : null
}

/** An image reference as Docker reads it: `node:22` is docker.io/library/node:22. */
export function imageRef(ref: string): { registry: string; repo: string } {
  const parts = ref.split('/')
  const first = parts[0]
  const hosted = parts.length > 1 && (first.includes('.') || first.includes(':') || first === 'localhost')
  const registry = hosted ? first : 'docker.io'
  let path = (hosted ? parts.slice(1) : parts).join('/')
  if (!hosted && !path.includes('/')) path = `library/${path}`
  // Tagged or pinned by digest, or `latest` when it's neither.
  const tagged = /:[\w][\w.-]*$/.test(path.split('/').at(-1) ?? '') || path.includes('@')
  return { registry, repo: tagged ? path : `${path}:latest` }
}

/** "host:path" (rsync, scp, rclone remotes) or a local path, as a place. */
function remotePlace(spec: string, cwd: string | null | undefined): TransitPlace {
  const s3 = /^(s3|gs|r2|az):\/\/([^/]+)\/?(.*)$/.exec(spec)
  if (s3) return { name: `${s3[1]}://${s3[2]}`, detail: s3[3] || 'bucket' }
  const remote = /^(?:([\w.-]+)@)?([\w.-]+):(.*)$/.exec(spec)
  if (remote && !/^[A-Za-z]$/.test(remote[2])) return { name: remote[2], detail: remote[3] || '~' }
  const trimmed = spec.replace(/\/+$/, '')
  const name = base(trimmed) || trimmed || '.'
  return { name: name === '.' ? folderLabel(cwd) : name, detail: trimmed.includes('/') ? trimmed.slice(0, trimmed.length - name.length).replace(/\/$/, '') || '/' : folderLabel(cwd) }
}

const NPM_INSTALL = new Set(['install', 'i', 'in', 'ins', 'inst', 'insta', 'instal', 'isnt', 'isntall', 'add', 'ci', 'clean-install', 'update', 'up', 'upgrade', 'udpate'])

type Rule = (args: string[], ctx: { cwd: string | null | undefined; folder: string; redirect: string | null; command: string }) => Omit<TransitPlan, 'command'> | null

/** One rule per program, by the name it is called with. */
const RULES: Record<string, Rule> = {
  npm: (args, ctx) => packageManager('npm', args, ctx.folder),
  pnpm: (args, ctx) => packageManager('pnpm', args, ctx.folder),
  yarn: (args, ctx) => packageManager('yarn', args, ctx.folder),
  bun: (args, ctx) => packageManager('bun', args, ctx.folder),
  cnpm: (args, ctx) => packageManager('cnpm', args, ctx.folder),

  pip: (args, ctx) => pip('pip', args, ctx.folder),
  pip3: (args, ctx) => pip('pip3', args, ctx.folder),
  python: (args, ctx) => (args[0] === '-m' && /^pip3?$/.test(args[1] ?? '') ? pip(args[1], args.slice(2), ctx.folder) : null),
  python3: (args, ctx) => (args[0] === '-m' && /^pip3?$/.test(args[1] ?? '') ? pip(args[1], args.slice(2), ctx.folder) : null),
  uv: (args, ctx) => {
    if (args[0] === 'pip') return pip('uv', args.slice(1), ctx.folder)
    if (args[0] === 'sync') return { tool: 'uv', kind: 'install', title: 'Syncing packages', from: { name: 'pypi.org', detail: 'uv.lock' }, to: { name: '.venv', detail: ctx.folder } }
    if (args[0] === 'add') {
      const names = operands(args.slice(1))
      return { tool: 'uv', kind: 'install', title: names.length === 1 ? `Adding ${names[0]}` : 'Adding packages', from: { name: 'pypi.org', detail: listOf(names) || 'Python packages' }, to: { name: '.venv', detail: ctx.folder } }
    }
    if (args[0] === 'tool' && args[1] === 'install') {
      const name = operands(args.slice(2))[0] ?? 'a tool'
      return { tool: 'uv', kind: 'install', title: `Installing ${name}`, from: { name: 'pypi.org', detail: name }, to: { name: 'uv tools', detail: '~/.local/bin' } }
    }
    return null
  },
  poetry: (args, ctx) =>
    args[0] === 'install' || args[0] === 'add' || args[0] === 'update'
      ? { tool: 'poetry', kind: 'install', title: args[0] === 'add' ? 'Adding packages' : 'Installing packages', from: { name: 'pypi.org', detail: args[0] === 'add' ? listOf(operands(args.slice(1))) : 'poetry.lock' }, to: { name: '.venv', detail: ctx.folder } }
      : null,
  pipx: (args) => {
    if (args[0] !== 'install') return null
    const name = operands(args.slice(1))[0] ?? 'a tool'
    return { tool: 'pipx', kind: 'install', title: `Installing ${name}`, from: { name: 'pypi.org', detail: name }, to: { name: 'pipx', detail: '~/.local/bin' } }
  },
  conda: (args) => conda('conda', args),
  mamba: (args) => conda('mamba', args),

  cargo: (args, ctx) => {
    const sub = args[0]
    if (sub === 'build' || sub === 'b') {
      const release = has(args, '--release', '-r')
      return { tool: 'cargo', kind: 'build', title: release ? 'Building for release' : 'Building', from: { name: 'crates.io', detail: 'Cargo.toml' }, to: { name: 'target', detail: release ? 'release' : 'debug' }, output: `target/${release ? 'release' : 'debug'}` }
    }
    if (sub === 'install') {
      const name = operands(args.slice(1), new Set(['--version', '--git', '--path', '--root', '--branch', '--tag', '--rev'])).at(0) ?? (flagValue(args, '--git') ? 'from git' : 'a crate')
      return { tool: 'cargo', kind: 'install', title: `Installing ${name}`, from: { name: 'crates.io', detail: name }, to: { name: '~/.cargo/bin', detail: 'cargo' } }
    }
    if (sub === 'fetch' || sub === 'update') return { tool: 'cargo', kind: 'download', title: sub === 'update' ? 'Updating crates' : 'Fetching crates', from: { name: 'crates.io', detail: 'Cargo.lock' }, to: { name: 'Cargo cache', detail: ctx.folder } }
    return null
  },
  go: (args, ctx) => {
    if (args[0] === 'mod' && (args[1] === 'download' || args[1] === 'tidy'))
      return { tool: 'go', kind: 'download', title: args[1] === 'tidy' ? 'Tidying modules' : 'Downloading modules', from: { name: 'proxy.golang.org', detail: 'go.mod' }, to: { name: 'Module cache', detail: ctx.folder } }
    if (args[0] === 'get' || args[0] === 'install') {
      const names = operands(args.slice(1)).map((n) => n.replace(/@.*$/, '').split('/').slice(-2).join('/'))
      return { tool: 'go', kind: 'install', title: args[0] === 'get' ? 'Getting modules' : `Installing ${names[0]?.split('/').pop() ?? 'a module'}`, from: { name: 'proxy.golang.org', detail: listOf(names) || 'go.mod' }, to: { name: args[0] === 'install' ? '~/go/bin' : 'Module cache', detail: ctx.folder } }
    }
    return null
  },
  brew: (args) => {
    const sub = args[0]
    if (!['install', 'reinstall', 'upgrade', 'fetch', 'bundle'].includes(sub ?? '')) return null
    if (sub === 'bundle') return { tool: 'brew', kind: 'install', title: 'Installing from Brewfile', from: { name: 'Homebrew', detail: 'Brewfile' }, to: { name: 'Homebrew', detail: 'Cellar' } }
    const cask = has(args, '--cask')
    const names = operands(args.slice(1))
    const verb = sub === 'upgrade' ? 'Upgrading' : sub === 'fetch' ? 'Fetching' : 'Installing'
    return {
      tool: 'brew',
      kind: 'install',
      title: names.length === 1 ? `${verb} ${names[0]}` : names.length === 0 ? `${verb} everything` : `${verb} ${names.length} formulae`,
      from: { name: 'Homebrew', detail: cask ? 'casks' : 'bottles' },
      to: { name: names.length === 1 ? names[0] : cask ? 'Applications' : 'Cellar', detail: cask ? 'Applications' : 'Homebrew' }
    }
  },
  apt: (args) => apt('apt', args),
  'apt-get': (args) => apt('apt-get', args),
  gem: (args) => {
    if (args[0] !== 'install') return null
    const names = operands(args.slice(1))
    return { tool: 'gem', kind: 'install', title: names.length === 1 ? `Installing ${names[0]}` : 'Installing gems', from: { name: 'rubygems.org', detail: listOf(names) || 'gems' }, to: { name: 'Gems', detail: 'Ruby' } }
  },
  bundle: (args, ctx) => (args.length === 0 || args[0] === 'install' || args[0] === 'update' ? { tool: 'bundle', kind: 'install', title: 'Installing gems', from: { name: 'rubygems.org', detail: 'Gemfile' }, to: { name: 'Gems', detail: ctx.folder } } : null),
  pod: (args, ctx) => (args[0] === 'install' || args[0] === 'update' ? { tool: 'pod', kind: 'install', title: 'Installing pods', from: { name: 'CocoaPods', detail: 'Podfile' }, to: { name: 'Pods', detail: ctx.folder }, output: 'Pods' } : null),
  composer: (args, ctx) =>
    args[0] === 'install' || args[0] === 'require' || args[0] === 'update'
      ? { tool: 'composer', kind: 'install', title: args[0] === 'require' ? 'Adding packages' : 'Installing packages', from: { name: 'packagist.org', detail: listOf(operands(args.slice(1))) || 'composer.json' }, to: { name: 'vendor', detail: ctx.folder }, output: 'vendor' }
      : null,
  flutter: (args, ctx) => (args[0] === 'pub' && args[1] === 'get' ? { tool: 'flutter', kind: 'install', title: 'Getting packages', from: { name: 'pub.dev', detail: 'pubspec.yaml' }, to: { name: '.dart_tool', detail: ctx.folder } } : null),
  dart: (args, ctx) => (args[0] === 'pub' && args[1] === 'get' ? { tool: 'dart', kind: 'install', title: 'Getting packages', from: { name: 'pub.dev', detail: 'pubspec.yaml' }, to: { name: '.dart_tool', detail: ctx.folder } } : null),

  git: (args, ctx) => git(args, ctx.folder),
  gh: (args, ctx) => {
    if (args[0] !== 'repo' || args[1] !== 'clone' || !args[2]) return null
    const remote = gitRemote(args[2]) ?? (/^[\w.-]+\/[\w.-]+$/.test(args[2]) ? { host: 'github.com', repo: args[2], name: args[2].split('/')[1] } : null)
    if (!remote) return null
    const dir = args[3] && !args[3].startsWith('-') ? args[3] : remote.name
    return { tool: 'gh', kind: 'clone', title: `Cloning ${remote.name}`, from: { name: remote.host, detail: remote.repo }, to: { name: `./${dir}`, detail: ctx.folder }, output: dir }
  },

  curl: (args, ctx) => {
    const withValue = new Set(['-o', '--output', '-H', '--header', '-d', '--data', '--data-raw', '--data-binary', '--data-urlencode', '-X', '--request', '-u', '--user', '-A', '--user-agent', '-e', '--referer', '-b', '--cookie', '-c', '--cookie-jar', '-F', '--form', '-T', '--upload-file', '-w', '--write-out', '-m', '--max-time', '--connect-timeout', '-x', '--proxy', '-r', '--range', '-C', '--continue-at', '-K', '--config', '-E', '--cert', '--cacert', '--retry', '--limit-rate', '-Y', '-y', '-z', '--output-dir', '--resolve'])
    // `-sSLo file`: short flags run together, the last taking the file.
    const bundled = args.findIndex((a) => /^-[a-zA-Z]+o$/.test(a))
    const bundledFile = bundled >= 0 ? (args[bundled + 1] ?? null) : null
    const words = operands(args.filter((_, i) => i !== bundled + 1 || bundled < 0), withValue)
    const target = flagValue(args, '--url') ?? words.find((w) => /:\/\//.test(w)) ?? words.find((w) => /^[\w-]+(\.[\w-]+)+(\/|$)/.test(w))
    const url = target ? urlParts(/:\/\//.test(target) ? target : `https://${target}`) : null
    if (!url) return null
    const upload = flagValue(args, '-T', '--upload-file')
    if (upload) return { tool: 'curl', kind: 'upload', title: `Uploading ${base(upload)}`, from: { name: base(upload), detail: ctx.folder }, to: { name: url.host, detail: url.path } }
    // To the screen, curl draws no meter and the body is the output: no trip to show.
    const named = has(args, '-O', '--remote-name', '-J', '--remote-header-name') || args.some((a) => /^-[a-zA-Z]*O[a-zA-Z]*$/.test(a) && !a.startsWith('--'))
    const output = flagValue(args, '-o', '--output') ?? bundledFile ?? (named ? url.file || 'index.html' : null) ?? ctx.redirect
    if (!output || output === '-' || output === '/dev/null') return null
    const dir = flagValue(args, '--output-dir')
    return download('curl', url, dir ? `${dir.replace(/\/$/, '')}/${output}` : output, ctx.folder)
  },
  wget: (args, ctx) => {
    const target = operands(args, new Set(['-O', '--output-document', '-P', '--directory-prefix', '-o', '--output-file', '-a', '-t', '--tries', '-T', '--timeout', '-U', '--user-agent', '--header', '-e']))[0]
    const url = target ? urlParts(/:\/\//.test(target) ? target : `https://${target}`) : null
    if (!url) return null
    const named = flagValue(args, '-O', '--output-document')
    if (named === '-') return null
    const dir = flagValue(args, '-P', '--directory-prefix')
    const file = named ?? (url.file || 'index.html')
    return download('wget', url, dir && !named ? `${dir.replace(/\/$/, '')}/${file}` : file, ctx.folder)
  },
  'yt-dlp': (args, ctx) => video('yt-dlp', args, ctx.folder),
  'youtube-dl': (args, ctx) => video('youtube-dl', args, ctx.folder),
  aria2c: (args, ctx) => {
    const target = operands(args, new Set(['-o', '--out', '-d', '--dir', '-x', '-s', '-j']))[0]
    const url = target ? urlParts(target) : null
    if (!url) return null
    return download('aria2c', url, flagValue(args, '-o', '--out') ?? (url.file || 'index.html'), ctx.folder)
  },

  docker: (args, ctx) => container('docker', args, ctx.folder),
  podman: (args, ctx) => container('podman', args, ctx.folder),
  ollama: (args) => {
    if (args[0] !== 'pull' && args[0] !== 'push') return null
    const model = operands(args.slice(1))[0]
    if (!model) return null
    const short = model.replace(/:latest$/, '')
    return args[0] === 'pull'
      ? { tool: 'ollama', kind: 'model', title: `Pulling ${short}`, from: { name: 'ollama.com', detail: model.includes('/') ? model : `library/${model}` }, to: { name: short, detail: 'Ollama models' } }
      : { tool: 'ollama', kind: 'model', title: `Pushing ${short}`, from: { name: short, detail: 'Ollama models' }, to: { name: 'ollama.com', detail: model } }
  },
  'huggingface-cli': (args, ctx) => (args[0] === 'download' ? huggingFace('huggingface-cli', args.slice(1), ctx.folder) : null),
  hf: (args, ctx) => (args[0] === 'download' ? huggingFace('hf', args.slice(1), ctx.folder) : null),

  rsync: (args, ctx) => copy('rsync', operands(args, new Set(['-e', '--rsh', '--exclude', '--include', '--filter', '-f', '--partial-dir', '--log-file', '--chmod', '--bwlimit'])), ctx.cwd),
  scp: (args, ctx) => copy('scp', operands(args, new Set(['-P', '-i', '-o', '-F', '-l', '-c', '-J'])), ctx.cwd),
  rclone: (args, ctx) => (['copy', 'sync', 'move', 'copyto', 'moveto'].includes(args[0] ?? '') ? copy('rclone', operands(args.slice(1), new Set(['--transfers', '--checkers', '--bwlimit', '--exclude', '--include', '--config'])), ctx.cwd) : null),
  aws: (args, ctx) => (args[0] === 's3' && ['cp', 'sync', 'mv'].includes(args[1] ?? '') ? copy('aws', operands(args.slice(2), new Set(['--exclude', '--include', '--profile', '--region', '--storage-class', '--acl'])), ctx.cwd) : null),
  gsutil: (args, ctx) => (['cp', 'rsync', 'mv'].includes(args.find((a) => !a.startsWith('-')) ?? '') ? copy('gsutil', operands(args.slice(args.findIndex((a) => !a.startsWith('-')) + 1)), ctx.cwd) : null),

  xcodebuild: (args, ctx) => {
    if (has(args, '-resolvePackageDependencies'))
      return { tool: 'xcodebuild', kind: 'download', title: 'Resolving packages', from: { name: 'Swift packages', detail: 'Package.resolved' }, to: { name: 'SourcePackages', detail: ctx.folder } }
    const scheme = flagValue(args, '-scheme') ?? flagValue(args, '-target') ?? base(flagValue(args, '-project') ?? flagValue(args, '-workspace') ?? '').replace(/\.(xcodeproj|xcworkspace)$/, '')
    const archive = args.includes('archive')
    return { tool: 'xcodebuild', kind: 'build', title: archive ? `Archiving ${scheme || ctx.folder}` : `Building ${scheme || ctx.folder}`, from: { name: scheme || ctx.folder, detail: 'Xcode project' }, to: { name: archive ? 'Archive' : 'DerivedData', detail: flagValue(args, '-configuration') ?? 'Debug' } }
  },
  swift: (args, ctx) => {
    if (args[0] === 'package' && (args[1] === 'resolve' || args[1] === 'update'))
      return { tool: 'swift', kind: 'download', title: args[1] === 'update' ? 'Updating packages' : 'Resolving packages', from: { name: 'Swift packages', detail: 'Package.swift' }, to: { name: '.build', detail: ctx.folder } }
    if (args[0] === 'build') {
      const release = flagValue(args, '-c', '--configuration') === 'release'
      return { tool: 'swift', kind: 'build', title: release ? 'Building for release' : 'Building', from: { name: 'Package.swift', detail: ctx.folder }, to: { name: '.build', detail: release ? 'release' : 'debug' } }
    }
    return null
  }
}

function packageManager(tool: string, args: string[], folder: string): Omit<TransitPlan, 'command'> | null {
  const sub = args[0]
  // Bare `yarn` installs; bare `npm`, `pnpm` and `bun` print their help.
  const install = sub === undefined ? tool === 'yarn' : NPM_INSTALL.has(sub) || (tool === 'yarn' && sub === 'install')
  if (!install) return null
  const rest = args.slice(1)
  const names = operands(rest, new Set(['--registry', '--prefix', '--cache', '-w', '--workspace', '--filter', '-F', '--cwd'])).map((n) => n.replace(/(.)@[^/]*$/, '$1'))
  const global = has(rest, '-g', '--global', '--location=global') || (tool === 'yarn' && args[0] === 'global')
  const registry = tool === 'yarn' ? 'registry.yarnpkg.com' : 'registry.npmjs.org'
  const adding = names.length > 0
  const ci = sub === 'ci' || sub === 'clean-install'
  const updating = sub === 'update' || sub === 'up' || sub === 'upgrade' || sub === 'udpate'
  const title = updating ? (adding && names.length === 1 ? `Updating ${names[0]}` : 'Updating packages') : adding ? (names.length === 1 ? `Adding ${names[0]}` : `Adding ${names.length} packages`) : ci ? 'Clean install' : 'Installing packages'
  return {
    tool,
    kind: 'install',
    title,
    from: { name: registry, detail: adding ? listOf(names) : ci ? 'package-lock.json' : 'package.json' },
    to: global ? { name: 'Global packages', detail: tool } : { name: 'node_modules', detail: folder },
    ...(global ? {} : { output: 'node_modules' })
  }
}

function pip(tool: string, args: string[], folder: string): Omit<TransitPlan, 'command'> | null {
  const sub = args[0]
  if (sub !== 'install' && sub !== 'download' && sub !== 'sync') return null
  const rest = args.slice(1)
  const requirements = flagValue(rest, '-r', '--requirement')
  const names = operands(rest, new Set(['-r', '--requirement', '-c', '--constraint', '-t', '--target', '-d', '--dest', '-i', '--index-url', '--extra-index-url', '-f', '--find-links', '--python', '-p'])).map((n) => n.replace(/[<>=!~\[].*$/, ''))
  const target = flagValue(rest, '-t', '--target') ?? (sub === 'download' ? (flagValue(rest, '-d', '--dest') ?? '.') : null)
  const editable = has(rest, '-e', '--editable')
  return {
    tool,
    kind: sub === 'download' ? 'download' : 'install',
    title: names.length === 1 && !editable ? `${sub === 'download' ? 'Downloading' : 'Installing'} ${names[0]}` : sub === 'download' ? 'Downloading packages' : 'Installing packages',
    from: { name: 'pypi.org', detail: requirements ? base(requirements) : editable ? 'this project' : listOf(names) || 'Python packages' },
    to: target ? { name: target === '.' ? folder : base(target), detail: target === '.' ? 'this folder' : folder } : { name: 'site-packages', detail: tool === 'uv' ? '.venv' : 'Python' }
  }
}

function conda(tool: string, args: string[]): Omit<TransitPlan, 'command'> | null {
  if (args[0] !== 'install' && args[0] !== 'update' && args[0] !== 'create') return null
  const env = flagValue(args, '-n', '--name')
  const names = operands(args.slice(1), new Set(['-n', '--name', '-c', '--channel', '-p', '--prefix']))
  return { tool, kind: 'install', title: names.length === 1 ? `Installing ${names[0]}` : 'Installing packages', from: { name: flagValue(args, '-c', '--channel') ?? 'anaconda.org', detail: listOf(names) || 'conda packages' }, to: { name: env ?? 'conda env', detail: tool } }
}

function apt(tool: string, args: string[]): Omit<TransitPlan, 'command'> | null {
  if (!['install', 'upgrade', 'full-upgrade', 'dist-upgrade'].includes(args[0] ?? '')) return null
  const names = operands(args.slice(1))
  return { tool, kind: 'install', title: names.length === 1 ? `Installing ${names[0]}` : args[0] === 'install' ? 'Installing packages' : 'Upgrading packages', from: { name: 'apt mirrors', detail: listOf(names) || 'packages' }, to: { name: 'System', detail: tool } }
}

function git(args: string[], folder: string): Omit<TransitPlan, 'command'> | null {
  // `git -C dir pull`: the folder it works in.
  let i = 0
  let dir = folder
  while (i < args.length && args[i].startsWith('-')) {
    if (args[i] === '-C' && args[i + 1]) dir = base(args[++i].replace(/\/$/, '')) || dir
    else if (args[i] === '-c') i++
    i++
  }
  const sub = args[i]
  const rest = args.slice(i + 1)
  const withValue = new Set(['-b', '--branch', '--depth', '-o', '--origin', '--reference', '-j', '--jobs', '--filter', '-c', '--config', '--shallow-since', '--recurse-submodules'])
  if (sub === 'clone') {
    const [source, target] = operands(rest, withValue)
    const remote = source ? gitRemote(source) : null
    if (!remote) return null
    const into = target ?? remote.name
    return { tool: 'git', kind: 'clone', title: `Cloning ${remote.name}`, from: { name: remote.host, detail: remote.repo }, to: { name: `./${into}`, detail: dir }, output: into }
  }
  if (sub === 'fetch' || sub === 'pull') {
    const [remote, branch] = operands(rest, withValue)
    const all = has(rest, '--all')
    return { tool: 'git', kind: 'download', title: sub === 'pull' ? 'Pulling' : 'Fetching', from: { name: all ? 'All remotes' : (remote ?? 'origin'), detail: branch ?? (sub === 'pull' ? 'current branch' : 'all branches') }, to: { name: dir, detail: 'this repo' } }
  }
  if (sub === 'push') {
    const [remote, branch] = operands(rest, new Set(['-o', '--push-option', '--repo']))
    return { tool: 'git', kind: 'upload', title: 'Pushing', from: { name: dir, detail: branch ?? 'current branch' }, to: { name: remote ?? 'origin', detail: 'remote' } }
  }
  if (sub === 'lfs' && (rest[0] === 'pull' || rest[0] === 'fetch')) return { tool: 'git', kind: 'download', title: 'Pulling large files', from: { name: 'Git LFS', detail: 'origin' }, to: { name: dir, detail: 'this repo' } }
  if (sub === 'submodule' && rest[0] === 'update') return { tool: 'git', kind: 'download', title: 'Updating submodules', from: { name: 'Submodules', detail: '.gitmodules' }, to: { name: dir, detail: 'this repo' } }
  return null
}

function download(tool: string, url: { host: string; path: string; file: string }, output: string, folder: string): Omit<TransitPlan, 'command'> {
  const file = base(output) || output
  const dir = output.includes('/') ? output.slice(0, output.length - file.length).replace(/\/$/, '') || '/' : folder
  // Under the host, where on it: the remote file's name when it is saved as another, else its folder there.
  const remoteDir = url.path.slice(0, url.path.length - encodeURI(url.file).length).replace(/\/$/, '') || '/'
  const where = url.path === '/' ? 'website' : url.file && url.file !== file ? url.file : remoteDir
  return { tool, kind: 'download', title: `Downloading ${file}`, from: { name: url.host, detail: where }, to: { name: file, detail: dir }, output }
}

function video(tool: string, args: string[], folder: string): Omit<TransitPlan, 'command'> | null {
  const target = operands(args, new Set(['-o', '--output', '-f', '--format', '-P', '--paths', '--cookies', '--cookies-from-browser']))[0]
  const url = target ? urlParts(target) : null
  if (!url) return null
  const id = /[?&]v=([\w-]+)/.exec(target)?.[1] ?? url.file ?? url.path
  return { tool, kind: 'download', title: 'Downloading video', from: { name: url.host.replace(/^www\./, ''), detail: id }, to: { name: flagValue(args, '-P', '--paths') ?? folder, detail: 'this folder' } }
}

function container(tool: string, args: string[], folder: string): Omit<TransitPlan, 'command'> | null {
  const sub = args[0]
  if (sub === 'pull' || sub === 'push') {
    const ref = operands(args.slice(1), new Set(['--platform']))[0]
    if (!ref) return null
    const { registry, repo } = imageRef(ref)
    const shown = repo.replace(/^library\//, '')
    const local = { name: tool === 'podman' ? 'Podman' : 'Docker', detail: 'local images' }
    return sub === 'pull'
      ? { tool, kind: 'image', title: `Pulling ${shown}`, from: { name: registry, detail: repo }, to: local }
      : { tool, kind: 'image', title: `Pushing ${shown}`, from: local, to: { name: registry, detail: repo } }
  }
  const build = sub === 'build' ? args.slice(1) : sub === 'buildx' && args[1] === 'build' ? args.slice(2) : null
  if (build) {
    const tag = flagValue(build, '-t', '--tag')
    const context = operands(build, new Set(['-t', '--tag', '-f', '--file', '--build-arg', '--target', '--platform', '--progress', '--label', '--secret', '--ssh', '--cache-from', '--cache-to', '-o', '--output']))[0] ?? '.'
    return {
      tool,
      kind: 'build',
      title: tag ? `Building ${tag}` : 'Building an image',
      from: { name: base(flagValue(build, '-f', '--file') ?? 'Dockerfile'), detail: context === '.' ? folder : context },
      to: { name: tag ?? (tool === 'podman' ? 'Podman' : 'Docker'), detail: tag ? 'image' : 'local images' }
    }
  }
  if (sub === 'compose' || sub === 'compose-v2') {
    const verb = args.slice(1).find((a) => !a.startsWith('-'))
    if (verb === 'pull' || verb === 'build' || (verb === 'up' && has(args, '--build', '--pull')))
      return { tool, kind: verb === 'build' ? 'build' : 'image', title: verb === 'pull' ? 'Pulling images' : 'Building services', from: { name: 'Compose', detail: 'compose.yaml' }, to: { name: tool === 'podman' ? 'Podman' : 'Docker', detail: 'local images' } }
  }
  return null
}

function huggingFace(tool: string, args: string[], folder: string): Omit<TransitPlan, 'command'> | null {
  const [repo] = operands(args, new Set(['--local-dir', '--cache-dir', '--revision', '--repo-type', '--include', '--exclude', '--token']))
  if (!repo) return null
  const dir = flagValue(args, '--local-dir')
  return { tool, kind: 'model', title: `Downloading ${repo.split('/').pop()}`, from: { name: 'huggingface.co', detail: repo }, to: dir ? { name: base(dir.replace(/\/$/, '')) || dir, detail: folder } : { name: 'Hugging Face cache', detail: '~/.cache/huggingface' }, ...(dir ? { output: dir } : {}) }
}

function copy(tool: string, paths: string[], cwd: string | null | undefined): Omit<TransitPlan, 'command'> | null {
  if (paths.length < 2) return null
  const dest = paths.at(-1)!
  const sources = paths.slice(0, -1)
  const from = remotePlace(sources[0], cwd)
  const to = remotePlace(dest, cwd)
  const remote = /^(?:[\w.-]+@)?[\w.-]{2,}:|^(s3|gs|r2|az):\/\//.test(dest)
  return {
    tool,
    kind: remote ? 'upload' : 'sync',
    title: tool === 'rsync' || tool === 'rclone' ? 'Syncing' : 'Copying',
    from: sources.length > 1 ? { name: `${sources.length} items`, detail: from.detail } : from,
    to
  }
}

/**
 * The trip a command line is starting, or null when it is not one. `cwd` is
 * the folder it runs in, for the line under a local end. A line of several
 * commands (`cd web && npm ci`) is planned by the first that carries
 * something, with a `cd` before it taken into account.
 */
export function planCommand(line: string, cwd?: string | null): TransitPlan | null {
  const command = line.split('\n')[0].trim()
  if (!command || command.length > 2000) return null
  let folder = folderLabel(cwd)
  let generic: Omit<TransitPlan, 'command'> | null = null
  for (const { args: raw, redirect } of segments(shellWords(command))) {
    const args = unwrap(raw)
    if (args.length === 0) continue
    const name = base(args[0])
    if (name === 'cd' && args[1]) {
      folder = base(args[1].replace(/\/+$/, '')) || folder
      continue
    }
    const rule = RULES[name]
    const plan = rule?.(args.slice(1), { cwd, folder, redirect, command })
    if (plan) return { ...plan, command }
    // A program no rule knows (`./fetch-assets.sh`), or a package manager's script (`npm run build`),
    // may still draw a bar of its own. Other known programs doing something else (`git status`) don't.
    if (!generic && (!rule || SCRIPT_RUNNERS.has(name)) && !NEVER.has(name) && /^[\w.+-]+$/.test(name)) {
      const rest = args.slice(1).join(' ')
      const head = name === 'npm' || name === 'pnpm' || name === 'yarn' ? [name, args[1] === 'run' ? args[2] : args[1]].filter(Boolean).join(' ') : name
      generic = { tool: name, kind: 'build', title: `Running ${head}`, from: { name: head, detail: rest.length > 32 ? `${rest.slice(0, 31)}…` : rest || 'command' }, to: { name: folder, detail: 'this folder' }, generic: true }
    }
  }
  return generic ? { ...generic, command } : null
}

/**
 * The shell's prompt on the line a command was typed on: what comes before
 * the command. Enter can come before the shell has echoed everything typed
 * (a fast paste, a busy machine), so a line that ends with only the start of
 * the command, or none of it yet, still gives its prompt. Null when there is
 * nothing before the command.
 */
export function promptOf(line: string, typed: string): string | null {
  const text = typed.trim()
  const at = text ? line.lastIndexOf(text) : -1
  if (at >= 0) return line.slice(0, at).trim() ? line.slice(0, at) : null
  for (let k = Math.min(text.length, line.length); k >= 0; k--) {
    if (!line.endsWith(text.slice(0, k))) continue
    const prompt = line.slice(0, line.length - k)
    return prompt.trim() ? prompt : null
  }
  return null
}

/** Every program a rule knows, for finding a command on a line the prompt shares (terminal/transits.ts). */
export const KNOWN_TOOLS: readonly string[] = Object.keys(RULES)

/**
 * The command on a terminal line that also holds the shell's prompt: from the
 * first word that is a program a rule knows. Returns where it starts too, so
 * what comes before it is taken as the prompt. Null when no known program is
 * on the line.
 */
export function findCommand(screenLine: string, cwd?: string | null): { plan: TransitPlan; at: number } | null {
  const pattern = /(?:^|[\s$#%>❯➜»λ:)\]])((?:[A-Za-z_][A-Za-z0-9_]*=\S+\s+)*(?:sudo\s+(?:-\S+\s+)*)?(?:\S*\/)?([\w.+-]+))(?=\s|$)/g
  for (let m = pattern.exec(screenLine); m; m = pattern.exec(screenLine)) {
    if (!(m[2] in RULES)) continue
    const at = m.index + m[0].length - m[1].length
    const plan = planCommand(screenLine.slice(at), cwd)
    if (plan && !plan.generic) return { plan, at }
  }
  return null
}
