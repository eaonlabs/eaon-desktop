import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findCommand, imageRef, planCommand, promptOf, shellWords } from '../src/shared/transitCommand'
import { barFill, parseDuration, parseSize, plainLines, readProgress, screenLines } from '../src/shared/transitProgress'
import { formatBytes, formatDuration, formatLeft, observe, settle, startTransit, tick, transitShown, transitView, type Transit } from '../src/shared/runTransit'

/**
 * Run transit: the route a command line plans (transitCommand.ts), how far
 * along its output says it is (transitProgress.ts, against output copied
 * from the real tools), and the trip over time (runTransit.ts) on a fake clock.
 */

const MiB = 1024 * 1024
const near = (actual: number | null | undefined, expected: number, tolerance = 0.01): void => {
  assert.ok(actual !== null && actual !== undefined, `expected ~${expected}, got ${actual}`)
  assert.ok(Math.abs(actual - expected) <= tolerance, `expected ~${expected}, got ${actual}`)
}
const lines = (text: string): string[] => plainLines(text)
const read = (tool: string, text: string, push = false) => readProgress(lines(text), tool, { push })

/* ------------------------------------------------------------------ planning */

test('a command line is read as a shell reads it: quotes, operators and redirections', () => {
  assert.deepEqual(shellWords(`curl -L "https://x.dev/a b.zip" -o 'my file.zip' && echo ok`), ['curl', '-L', 'https://x.dev/a b.zip', '-o', 'my file.zip', '&&', 'echo', 'ok'])
  assert.deepEqual(shellWords('curl https://x.dev/f >f.bin 2>&1'), ['curl', 'https://x.dev/f', '>', 'f.bin', '>', '&1'])
})

test('package managers carry packages from their registry into node_modules', () => {
  const npm = planCommand('npm install', '/Users/me/code/shop')!
  assert.equal(npm.kind, 'install')
  assert.equal(npm.title, 'Installing packages')
  assert.deepEqual(npm.from, { name: 'registry.npmjs.org', detail: 'package.json' })
  assert.deepEqual(npm.to, { name: 'node_modules', detail: 'shop' })
  assert.equal(npm.output, 'node_modules')

  const add = planCommand('pnpm add -D react@18 zustand typescript', '/w/app')!
  assert.equal(add.title, 'Adding 3 packages')
  assert.equal(add.from.detail, 'react, zustand +1')
  assert.equal(planCommand('yarn', '/w/app')!.from.name, 'registry.yarnpkg.com')
  assert.equal(planCommand('bun add hono', '/w/app')!.title, 'Adding hono')
  assert.equal(planCommand('npm ci')!.title, 'Clean install')
  assert.deepEqual(planCommand('sudo -E npm i -g pnpm')!.to, { name: 'Global packages', detail: 'npm' })
  // A cd before it says which folder the packages land in.
  assert.equal(planCommand('cd web && npm ci', '/w/app')!.to.detail, 'web')
  // Running a script is no install.
  assert.equal(planCommand('npm test')?.generic, true)
  assert.equal(planCommand('npm')?.generic, true)
})

test('Python, Rust, Go and Homebrew', () => {
  const pip = planCommand('pip install -r requirements.txt', '/p/api')!
  assert.equal(pip.from.detail, 'requirements.txt')
  assert.equal(planCommand('python3 -m pip install "numpy>=2" ')!.title, 'Installing numpy')
  assert.deepEqual(planCommand('uv sync', '/p/api')!.to, { name: '.venv', detail: 'api' })
  const cargo = planCommand('cargo build --release', '/r/cli')!
  assert.deepEqual([cargo.kind, cargo.to.name, cargo.to.detail], ['build', 'target', 'release'])
  assert.equal(planCommand('cargo install ripgrep')!.title, 'Installing ripgrep')
  assert.equal(planCommand('go mod download')!.from.name, 'proxy.golang.org')
  const brew = planCommand('brew install wget')!
  assert.deepEqual([brew.title, brew.from.name, brew.to.name], ['Installing wget', 'Homebrew', 'wget'])
  assert.equal(planCommand('brew install --cask iterm2')!.from.detail, 'casks')
})

test('git clones from its host to a folder, fetches into this repo, and pushes the other way', () => {
  const https = planCommand('git clone https://github.com/eaonlabs/eaon-desktop.git', '/Users/me/code')!
  assert.deepEqual(https.from, { name: 'github.com', detail: 'eaonlabs/eaon-desktop' })
  assert.deepEqual(https.to, { name: './eaon-desktop', detail: 'code' })
  assert.equal(https.output, 'eaon-desktop')
  const ssh = planCommand('git clone --depth 1 git@gitlab.com:group/sub/tool.git my-tool')!
  assert.deepEqual([ssh.from.name, ssh.from.detail, ssh.to.name], ['gitlab.com', 'group/sub/tool', './my-tool'])
  assert.equal(planCommand('gh repo clone cli/cli')!.from.detail, 'cli/cli')
  const pull = planCommand('git pull origin main', '/w/shop')!
  assert.deepEqual([pull.from.name, pull.from.detail, pull.to.name], ['origin', 'main', 'shop'])
  const push = planCommand('git push -u origin feature/run-transit', '/w/shop')!
  assert.deepEqual([push.kind, push.from.name, push.to.name, push.from.detail], ['upload', 'shop', 'origin', 'feature/run-transit'])
  assert.equal(planCommand('git -C ../other fetch --all')!.to.name, 'other')
  assert.equal(planCommand('git status'), null)
})

test('a download carries a file from the URL host to the file; to the screen there is no trip', () => {
  const curl = planCommand('curl -fL -O https://nodejs.org/dist/v22.12.0/node-v22.12.0.tar.gz', '/tmp/dl')!
  assert.deepEqual(curl.from, { name: 'nodejs.org', detail: '/dist/v22.12.0' })
  // Saved under another name, the line under the host says which file it was there.
  assert.equal(planCommand('curl -L -o node.tgz https://nodejs.org/dist/v22.12.0/node-v22.12.0.tar.gz')!.from.detail, 'node-v22.12.0.tar.gz')
  assert.deepEqual(curl.to, { name: 'node-v22.12.0.tar.gz', detail: 'dl' })
  assert.equal(curl.output, 'node-v22.12.0.tar.gz')
  assert.equal(planCommand('curl -sSLo out/model.bin https://cdn.x.dev/m.bin')!.to.detail, 'out')
  assert.equal(planCommand('curl https://example.com/data.json > data.json')!.to.name, 'data.json')
  assert.equal(planCommand('curl https://api.example.com/v1/status'), null)
  assert.equal(planCommand('curl -T build.zip https://up.example.com/')!.kind, 'upload')
  const wget = planCommand('wget https://example.com/files/big.iso', '/tmp')!
  assert.deepEqual([wget.from.name, wget.to.name], ['example.com', 'big.iso'])
  assert.equal(planCommand('wget -O - https://x.dev/install.sh'), null)
  assert.equal(planCommand('yt-dlp "https://www.youtube.com/watch?v=dQw4w9WgXcQ"')!.from.detail, 'dQw4w9WgXcQ')
})

test('images, models and copies', () => {
  assert.deepEqual(imageRef('node:22'), { registry: 'docker.io', repo: 'library/node:22' })
  assert.deepEqual(imageRef('ghcr.io/owner/app'), { registry: 'ghcr.io', repo: 'owner/app:latest' })
  assert.deepEqual(imageRef('localhost:5000/app:dev'), { registry: 'localhost:5000', repo: 'app:dev' })
  const pull = planCommand('docker pull node:22')!
  assert.deepEqual([pull.title, pull.from.name, pull.from.detail, pull.to.name, pull.to.detail], ['Pulling node:22', 'docker.io', 'library/node:22', 'Docker', 'local images'])
  const push = planCommand('docker push ghcr.io/me/api:1.2')!
  assert.deepEqual([push.from.name, push.to.name], ['Docker', 'ghcr.io'])
  const build = planCommand('docker build -t shop-api:dev .', '/w/shop')!
  assert.deepEqual([build.kind, build.from.name, build.from.detail, build.to.name], ['build', 'Dockerfile', 'shop', 'shop-api:dev'])
  const model = planCommand('ollama pull llama3.2')!
  assert.deepEqual([model.title, model.from.name, model.to.name], ['Pulling llama3.2', 'ollama.com', 'llama3.2'])
  const hf = planCommand('hf download Qwen/Qwen3-4B --local-dir models/qwen', '/w')!
  assert.deepEqual([hf.from.name, hf.from.detail, hf.to.name], ['huggingface.co', 'Qwen/Qwen3-4B', 'qwen'])
  const rsync = planCommand('rsync -avz --progress dist/ deploy@web1.example.com:/var/www/site', '/w/site')!
  assert.deepEqual([rsync.kind, rsync.from.name, rsync.to.name, rsync.to.detail], ['upload', 'dist', 'web1.example.com', '/var/www/site'])
  const s3 = planCommand('aws s3 cp backup.tar.gz s3://my-bucket/backups/')!
  assert.equal(s3.to.name, 's3://my-bucket')
})

test('programs that are not a trip are never planned; others only as generic', () => {
  for (const line of ['ls -la', 'vim notes.md', 'cd src', 'htop', 'ssh box', 'claude', '', '   ']) assert.equal(planCommand(line), null, line)
  const generic = planCommand('./scripts/fetch-assets.sh --all', '/w/game')!
  assert.equal(generic.generic, true)
  assert.equal(generic.title, 'Running fetch-assets.sh')
  assert.equal(planCommand('npm run build')!.title, 'Running npm build')
})

test('the prompt is what comes before the command, even before the shell has echoed all of it', () => {
  assert.equal(promptOf('me@mac shop % npm install', 'npm install'), 'me@mac shop % ')
  // Enter before the echo: the line has the prompt and the start of the command, or nothing of it yet.
  assert.equal(promptOf('bash-3.2$ yes "$(pri', 'yes "$(printf x)" | head'), 'bash-3.2$ ')
  assert.equal(promptOf('bash-3.2$', 'curl -O https://x.dev/a'), 'bash-3.2$')
  // A line that is only the command has no prompt to look for.
  assert.equal(promptOf('npm install', 'npm install'), null)
})

test('a command is found on a line the prompt shares, for history and pastes', () => {
  const found = findCommand('me@mac shop % npm install')!
  assert.equal(found.plan.tool, 'npm')
  assert.equal('me@mac shop % npm install'.slice(0, found.at), 'me@mac shop % ')
  assert.equal(findCommand('❯ git clone https://github.com/a/b')!.plan.kind, 'clone')
  assert.equal(findCommand('~/w/app (main) $ FOO=1 docker pull redis')!.plan.tool, 'docker')
  assert.equal(findCommand('$ ls -la'), null)
  // Generic plans need a typed line: a prompt full of words is not a command.
  assert.equal(findCommand('% ./build.sh'), null)
})

/* ------------------------------------------------------------------ text and units */

test('carriage returns play out as a screen shows them, and escapes go', () => {
  assert.deepEqual(plainLines('  10%\r  45%\r  90%\n'), ['  90%'])
  assert.deepEqual(plainLines('abcdef\rXY'), ['XYcdef'])
  assert.deepEqual(plainLines('\x1b[32m✔\x1b[0m done\r\n\x1b]0;title\x07next\n\n'), ['✔ done', 'next'])
})

test('a real xterm screen: a bar redrawn in place is one line, and a wrapped command is skipped', async () => {
  const xterm = (await import('@xterm/headless')) as unknown as { default: typeof import('@xterm/headless') }
  const { Terminal } = xterm.default
  // curl draws its meter for 80 columns.
  const term = new Terminal({ cols: 80, rows: 8, allowProposedApi: true })
  const write = (text: string): Promise<void> => new Promise((resolve) => term.write(text, resolve))
  // The prompt and a command long enough to wrap onto a second row.
  await write('me@mac shop % curl -fL -O https://nodejs.org/dist/v22.12.0/node-v22.12.0-darwin-arm64.tar.gz\r\n')
  await write('  0     0    0     0    0     0      0      0 --:--:-- --:--:-- --:--:--     0')
  await write('\r 45  120M   45 54.3M    0     0  10.2M      0  0:00:11  0:00:05  0:00:06 11.1M')
  const buffer = term.buffer.active as unknown as Parameters<typeof screenLines>[0]
  const cursor = term.buffer.active.baseY + term.buffer.active.cursorY
  // From the row after the command's first: its wrapped rest is left out, the meter read as drawn.
  const lines = screenLines(buffer, 1, cursor)
  assert.equal(lines.length, 1)
  assert.match(lines[0], /^ 45 {2}120M {3}45 54\.3M/)
  term.dispose()
})

test('sizes, durations and drawn bars', () => {
  assert.equal(parseSize('12.5 MB'), 12_500_000)
  assert.equal(parseSize('2 MiB'), 2 * MiB)
  assert.equal(parseSize('120M'), 120 * MiB)
  assert.equal(parseSize('1,024 bytes'), 1024)
  assert.equal(parseDuration('0:00:11'), 11)
  assert.equal(parseDuration('01:30'), 90)
  assert.equal(parseDuration('1m30s'), 90)
  assert.equal(parseDuration('2h3m'), 7380)
  assert.equal(parseDuration('58s'), 58)
  assert.equal(parseDuration('--:--:--'), null)
  near(barFill('[=========>          ]'), 0.5, 0.01)
  near(barFill('[####------]'), 0.4)
  near(barFill('|████▌     |'), 0.45)
  near(barFill('▕████████        ▏'), 0.5)
  assert.equal(barFill('no bar [x] here'), null)
})

/* ------------------------------------------------------------------ real output */

test('npm: done, and the line that says why it failed', () => {
  const done = read('npm', 'npm warn deprecated inflight@1.0.6: This module is not supported\n\nadded 1234 packages, and audited 1235 packages in 12s\n\n189 packages are looking for funding\n  run `npm fund` for details\n\nfound 0 vulnerabilities\n')
  assert.equal(done.finished, true)
  assert.equal(done.error, null)
  const failed = read(
    'npm',
    `npm error code E404
npm error 404 Not Found - GET https://registry.npmjs.org/no-such-package-xyz - Not found
npm error 404
npm error 404  'no-such-package-xyz@*' is not in this registry.
npm error A complete log of this run can be found in: /Users/me/.npm/_logs/2026-12-13T10_00_00_000Z-debug-0.log`
  )
  assert.equal(failed.error, '404 Not Found - GET https://registry.npmjs.org/no-such-package-xyz - Not found')
  assert.equal(read('npm', '⠙ idealTree:shop: timing idealTree:#root Completed in 1123ms').step, 'Resolving packages')
})

test('pnpm and yarn count what is in place', () => {
  const pnpm = read('pnpm', 'Packages: +523\n++++++++++++++++++++\nProgress: resolved 523, reused 498, downloaded 12, added 410')
  assert.deepEqual(pnpm.items, { done: 410, total: 523, noun: 'packages' })
  near(pnpm.fraction, 410 / 523)
  assert.equal(pnpm.barred, true)
  assert.equal(read('pnpm', 'Progress: resolved 523, reused 498, downloaded 25, added 523, done\nDone in 4.2s').finished, true)
  const yarn = read('yarn', 'yarn install v1.22.22\n[1/4] Resolving packages...\n[2/4] Fetching packages...\n[####################--------------------] 412/824')
  near(yarn.fraction, 1.5 / 4)
  assert.equal(yarn.step, 'Fetching packages')
  assert.equal(read('yarn', '[4/4] Building fresh packages...\n✨  Done in 12.34s.').finished, true)
})

test('pip: its bar by sizes, the package it is on, and its errors', () => {
  const r = read(
    'pip',
    `Collecting torch
  Downloading torch-2.5.1-cp312-none-macosx_11_0_arm64.whl.metadata (28 kB)
Collecting numpy
  Downloading numpy-2.1.3-cp312-cp312-macosx_14_0_arm64.whl (5.1 MB)
     \x1b[38;5;197m━━━━━━━━━━━━━━━━━━━━━━━━━\x1b[0m\x1b[38;5;197m╸\x1b[0m\x1b[38;5;237m━━━━━━━━━━━━━━\x1b[0m \x1b[32m3.2/5.1 MB\x1b[0m \x1b[31m12.4 MB/s\x1b[0m eta \x1b[36m0:00:01\x1b[0m`
  )
  assert.deepEqual(r.bytes, { done: 3_200_000, total: 5_100_000 })
  near(r.fraction, 3.2 / 5.1)
  assert.equal(r.rate, 12_400_000)
  assert.equal(r.eta, 1)
  assert.equal(r.step, 'Downloading numpy')
  assert.equal(read('pip', 'Installing collected packages: numpy, torch\nSuccessfully installed numpy-2.1.3 torch-2.5.1').finished, true)
  const failed = read('pip', 'ERROR: Could not find a version that satisfies the requirement nopenope (from versions: none)\nERROR: No matching distribution found for nopenope')
  assert.equal(failed.error, 'No matching distribution found for nopenope')
  const uv = read('uv', 'Resolved 23 packages in 1.20s\nPreparing packages... (3/5)\ntorch      ------------------------------ 12.00 MiB/70.10 MiB')
  assert.equal(uv.step, 'Downloading torch')
  near(uv.fraction, 12 / 70.1)
  assert.equal(read('uv', 'Prepared 5 packages in 3.21s\nInstalled 23 packages in 50ms\n + numpy==2.1.3').finished, true)
})

test('git clone: phases weighted into one bar, objects counted, speed read', () => {
  const r = read(
    'git',
    `Cloning into 'eaon-desktop'...
remote: Enumerating objects: 48211, done.
remote: Counting objects: 100% (2311/2311), done.
remote: Compressing objects: 100% (1102/1102), done.
Receiving objects:  45% (21695/48211), 18.43 MiB | 6.12 MiB/s`
  )
  near(r.fraction, 0.08 + 0.8 * 0.45)
  assert.equal(r.step, 'Receiving objects')
  assert.deepEqual(r.items, { done: 21695, total: 48211, noun: 'objects' })
  near(r.bytes!.done, 18.43 * MiB, 1)
  near(r.rate, 6.12 * MiB, 1)
  // Resolving deltas comes after receiving: further along, never back.
  near(read('git', 'Receiving objects: 100% (48211/48211), 40.2 MiB | 8 MiB/s, done.\nResolving deltas:  50% (15000/30000)').fraction, 0.88 + 0.09 * 0.5)
  assert.equal(read('git', "Cloning into 'nope'...\nremote: Repository not found.\nfatal: repository 'https://github.com/nope/nope.git/' not found").error, "repository 'https://github.com/nope/nope.git/' not found")
  assert.equal(read('git', "Cloning into 'x'...").step, 'Connecting')
})

test('git push is weighted to writing objects', () => {
  const r = read('git', 'Enumerating objects: 12, done.\nCounting objects: 100% (12/12), done.\nDelta compression using up to 10 threads\nCompressing objects: 100% (7/7), done.\nWriting objects:  58% (4/7), 1.20 MiB | 2.40 MiB/s', true)
  near(r.fraction, 0.15 + 0.85 * 0.58)
  assert.equal(read('git', ' ! [rejected]        main -> main (fetch first)\nerror: failed to push some refs to github.com:me/shop.git', true).error, 'failed to push some refs to github.com:me/shop.git')
})

test('curl: the meter row, an unknown length, the # bar, and its error codes', () => {
  const meter = `  % Total    % Received % Xferd  Average Speed   Time    Time     Time  Current
                                 Dload  Upload   Total   Spent    Left  Speed
\r  0     0    0     0    0     0      0      0 --:--:-- --:--:-- --:--:--     0\r 45  120M   45 54.3M    0     0  10.2M      0  0:00:11  0:00:05  0:00:06 11.1M`
  const r = read('curl', meter)
  near(r.fraction, 0.45)
  near(r.bytes!.done, 54.3 * MiB, 1)
  assert.equal(r.bytes!.total, 120 * MiB)
  near(r.rate, 11.1 * MiB, 1)
  assert.equal(r.eta, 6)
  const unknown = read('curl', '100  1234k    0  1234k    0     0   500k      0 --:--:--  0:00:02 --:--:--  510k'.replace(/^100  1234k {4}0/, '  0     0    0'))
  assert.equal(unknown.fraction, null)
  assert.equal(unknown.bytes!.done, 1234 * 1024)
  // A shorter row over a longer one leaves the old row's end on screen.
  near(read('curl', ' 62  120M   62 74.4M    0     0  10.2M      0  0:00:11  0:00:07  0:00:04 11.1M   0').fraction, 0.62)
  near(read('curl', '######################                                                     30.6%').fraction, 0.306, 0.001)
  assert.equal(read('curl', 'curl: (6) Could not resolve host: nope.invalid').error, 'Could not resolve host: nope.invalid')
})

test('wget: its bar with an ETA, the dotted log, saved, and a 404', () => {
  const r = read(
    'wget',
    `--2026-12-13 10:00:00--  https://nodejs.org/dist/v22.12.0/node-v22.12.0.tar.gz
Resolving nodejs.org (nodejs.org)... 104.20.22.46
Connecting to nodejs.org (nodejs.org)|104.20.22.46|:443... connected.
HTTP request sent, awaiting response... 200 OK
Length: 47182344 (45M) [application/gzip]
Saving to: ‘node-v22.12.0.tar.gz’

node-v22.12.0.tar.gz  45%[========>            ]  20.12M  5.01MB/s    eta 5s`
  )
  near(r.fraction, 0.45)
  assert.equal(r.bytes!.total, 47182344)
  near(r.bytes!.done, 20.12 * MiB, 1)
  assert.equal(r.eta, 5)
  near(r.rate, 5_010_000, 1)
  const dots = read('wget', 'Length: 47182344 (45M) [application/gzip]\n  2048K .......... .......... .......... .......... ..........  4% 1.23M 33s')
  near(dots.fraction, 0.04)
  assert.equal(dots.eta, 33)
  const saved = read('wget', "node-v22.12.0.tar.gz 100%[===================>]  45.00M  10.2MB/s    in 4.4s\n\n2026-12-13 10:00:09 (10.2 MB/s) - ‘node-v22.12.0.tar.gz’ saved [47182344/47182344]")
  assert.equal(saved.finished, true)
  assert.equal(read('wget', 'HTTP request sent, awaiting response... 404 Not Found\n2026-12-13 10:00:00 ERROR 404: Not Found.').error, '404 Not Found')
})

test('docker pull: a part for each layer, downloading most of it', () => {
  const r = read(
    'docker',
    `22: Pulling from library/node
a1b2c3d4e5f6: Already exists
b2c3d4e5f6a7: Pull complete
c3d4e5f6a7b8: Downloading [=========>                                         ]  12.34MB/64.39MB
d4e5f6a7b8c9: Download complete
e5f6a7b8c9d0: Waiting`
  )
  near(r.fraction, (1 + 1 + 0.8 * (12.34 / 64.39) + 0.8 + 0) / 5)
  assert.deepEqual(r.items, { done: 2, total: 5, noun: 'layers' })
  assert.equal(r.step, 'Downloading layers')
  const done = read('docker', 'e5f6a7b8c9d0: Pull complete\nDigest: sha256:0123abcd\nStatus: Downloaded newer image for node:22\ndocker.io/library/node:22')
  assert.equal(done.finished, true)
  assert.equal(read('docker', 'Error response from daemon: manifest for node:nope not found: manifest unknown: manifest unknown').error, 'manifest for node:nope not found: manifest unknown: manifest unknown')
})

test('docker build: BuildKit counts its steps; the classic builder numbers them', () => {
  const kit = read(
    'docker',
    `[+] Building 12.3s (7/12)
 => [internal] load build definition from Dockerfile                    0.0s
 => [2/6] WORKDIR /app                                                  0.1s
 => [3/6] COPY package*.json ./                                         0.1s
 => [4/6] RUN npm ci                                                    8.2s`
  )
  assert.deepEqual(kit.items, { done: 7, total: 12, noun: 'steps' })
  assert.equal(kit.step, 'RUN npm ci')
  assert.equal(read('docker', '[+] Building 23.4s (12/12) FINISHED').finished, true)
  const classic = read('docker', 'Step 3/9 : RUN npm ci')
  near(classic.fraction, 2 / 9)
  assert.equal(read('docker', 'ERROR: failed to solve: process "/bin/sh -c npm ci" did not complete successfully: exit code: 1').error, 'failed to solve: process "/bin/sh -c npm ci" did not complete successfully: exit code: 1')
})

test('ollama: blobs summed by size, the phase after, and success', () => {
  const r = read('ollama', 'pulling manifest\npulling dde5aa3fc5ff:  45% ▕███████         ▏ 912 MB/2.0 GB   42 MB/s     25s')
  near(r.fraction, 0.456, 0.001)
  assert.deepEqual(r.bytes, { done: 912_000_000, total: 2_000_000_000 })
  assert.equal(r.rate, 42_000_000)
  assert.equal(r.eta, 25)
  const done = read('ollama', 'pulling dde5aa3fc5ff: 100% ▕████████████████▏ 2.0 GB\npulling 966de95ca8a6: 100% ▕████████████████▏ 1.4 KB\nverifying sha256 digest\nwriting manifest\nsuccess')
  assert.equal(done.finished, true)
  assert.equal(done.step, 'Done')
  assert.equal(read('ollama', 'pulling manifest\nError: pull model manifest: file does not exist').error, 'pull model manifest: file does not exist')
})

test('cargo: crates built of the total, the crate it is on, and the first error', () => {
  const r = read('cargo', '    Updating crates.io index\n  Downloaded serde v1.0.215\n   Compiling proc-macro2 v1.0.92\n    Building [=======>                  ] 45/120: serde, tokio, syn')
  assert.deepEqual(r.items, { done: 45, total: 120, noun: 'crates' })
  assert.equal(r.step, 'Compiling serde')
  assert.equal(read('cargo', '    Finished `release` profile [optimized] target(s) in 41.20s').finished, true)
  const failed = read('cargo', 'error[E0425]: cannot find value `x` in this scope\n --> src/main.rs:2:5\n\nerror: could not compile `demo` (bin "demo") due to 1 previous error')
  assert.equal(failed.error, 'cannot find value `x` in this scope')
})

test('brew: the # bar, its steps by name, and the beer when it lands', () => {
  const r = read('brew', '==> Fetching wget\n==> Downloading https://ghcr.io/v2/homebrew/core/wget/blobs/sha256:4f7c1e\n###########################                                                 37.5%')
  near(r.fraction, 0.375, 0.001)
  assert.equal(r.step, 'Downloading wget')
  assert.equal(read('brew', '==> Pouring wget--1.25.0.arm64_sequoia.bottle.tar.gz\n🍺  /opt/homebrew/Cellar/wget/1.25.0: 92 files, 4.5MB').finished, true)
  assert.equal(read('brew', '==> Pouring wget--1.25.0.arm64_sequoia.bottle.tar.gz').step, 'Pouring wget')
  assert.equal(read('brew', 'Error: No available formula with the name "nope".').error, 'No available formula with the name "nope".')
})

test('rsync, scp, Hugging Face, yt-dlp and aws', () => {
  near(read('rsync', '    123,456,789  45%   12.34MB/s    0:00:12 (xfr#5, to-chk=10/100)').fraction, 0.45)
  const files = read('rsync', 'a.bin\n      1,048,576 100%   10.00MB/s    0:00:00 (xfr#1, to-chk=3/4)\nb.bin\n        524,288  50%   10.00MB/s    0:00:00')
  assert.deepEqual(files.items, { done: 1, total: 4, noun: 'files' })
  near(files.fraction, 1.5 / 4)
  assert.equal(read('rsync', 'rsync: [sender] link_stat "/nope" failed: No such file or directory (2)').error, '[sender] link_stat "/nope" failed: No such file or directory (2)')
  const scp = read('scp', 'big.iso                                        45%  456MB  12.3MB/s   00:46 ETA')
  near(scp.fraction, 0.45)
  assert.equal(scp.eta, 46)
  const hf = read('hf', 'Fetching 12 files:  58%|█████▊    | 7/12 [00:10<00:07,  1.43s/it]\nmodel-00001-of-00002.safetensors:  45%|████▌     | 2.21G/4.92G [00:30<00:37, 72.1MB/s]')
  assert.deepEqual(hf.items, { done: 7, total: 12, noun: 'files' })
  near(hf.fraction, 7.45 / 12)
  assert.equal(hf.step, 'Downloading model-00001-of-00002.safetensors')
  const yt = read('yt-dlp', '[download]  45.3% of  123.45MiB at    5.67MiB/s ETA 00:12')
  near(yt.fraction, 0.453, 0.001)
  assert.equal(yt.eta, 12)
  const aws = read('aws', 'Completed 12.5 MiB/45.0 MiB (5.2 MiB/s) with 1 file(s) remaining')
  near(aws.fraction, 12.5 / 45)
})

test('a tool with no reader still shows its bar, and only a drawn bar counts as one', () => {
  const bar = read('fetch-assets.sh', 'Downloading textures [=========>          ] 45% 12/40 files')
  near(bar.fraction, 0.45)
  assert.equal(bar.barred, true)
  const coverage = read('jest', 'All files      |   85.2 |    71.4 |   90.1 |   85.6 |\nTests: 12 passed, 12 total\nCoverage 85%')
  assert.equal(coverage.barred, false)
  assert.equal(read('make', 'make: *** [all] Error 2\nerror: build failed').error, 'build failed')
  assert.equal(read('zsh', 'zsh: command not found: npmm').error, 'npmm: command not found')
})

test('a last line asking for something typed is noticed', () => {
  assert.equal(read('git', "Cloning into 'x'...\nUsername for 'https://github.com': ").asking, 'Waiting for a username')
  assert.equal(read('brew', '==> Installing\n[sudo] password for me:').asking, 'Waiting for a password')
  assert.equal(read('ssh', 'Are you sure you want to continue connecting (yes/no/[fingerprint])?').asking, 'Waiting for a yes or no')
  assert.equal(read('conda', 'Proceed ([y]/n)?').asking, 'Waiting for a yes or no')
  assert.equal(read('npm', 'added 1 package in 1s').asking, null)
})

/* ------------------------------------------------------------------ over time */

const plan = planCommand('git clone https://github.com/eaonlabs/eaon-desktop', '/w')!
const receiving = (pct: number): string[] => [`Receiving objects:  ${pct}% (${pct * 10}/1000), ${pct / 10} MiB | 1.00 MiB/s`]
/** A transit fed `steps` of [ms since start, output lines]. */
function run(steps: [number, string[]][], from: Transit = startTransit(plan, 0)): Transit {
  return steps.reduce((t, [at, out]) => observe(t, out, at), from)
}

test('a quick command never shows; one at it for a while does', () => {
  const quick = settle(run([[300, receiving(40)]]), 900, 'exited', 0)
  assert.equal(quick.shown, false)
  assert.equal(transitShown(quick, 950), false)
  const slow = run([[300, receiving(10)]])
  assert.equal(tick(slow, 1000).shown, false)
  assert.equal(tick(slow, 1600).shown, true)
})

test('time left comes from the measured speed, eased, counting down between readings', () => {
  // 10% a second from 1s on.
  const steps: [number, string[]][] = []
  for (let s = 1; s <= 6; s++) steps.push([s * 1000, receiving(s * 10)])
  const t = run(steps)
  const fraction = 0.08 + 0.8 * 0.6
  near(t.fraction, fraction)
  // (1 - 0.56) / (0.08 a second) is 5.5s; the estimate sits near it.
  const view = transitView(t, 6000)
  assert.match(view.time, /^\d+s left$/)
  near(t.eta, (1 - fraction) / 0.08, 2.5)
  // Seconds later without output, the pill has counted down.
  const secondsIn = (text: string): number => Number(/^(\d+)s left$/.exec(text)?.[1] ?? 0)
  assert.ok(secondsIn(transitView(t, 9000).time) < secondsIn(view.time), `${transitView(t, 9000).time} after ${view.time}`)
})

test('the bar never steps back, but a new file starts a new leg', () => {
  const back = run([[100, receiving(50)], [200, receiving(48)]])
  near(back.fraction, 0.08 + 0.8 * 0.5)
  const brew = planCommand('brew install ffmpeg')!
  const legs = run([[100, ['###################################################################### 95.0%']], [200, ['==> Downloading next', '##### 8.0%']]], startTransit(brew, 0))
  assert.equal(legs.legs, 2)
  near(legs.fraction, 0.08)
})

test('progress that stops moving stalls; a prompt asking for something pauses it at once', () => {
  const moving = run([[1000, receiving(10)], [2000, receiving(20)]])
  assert.equal(tick(moving, 10_000).state, 'running')
  const stalled = tick(moving, 2000 + 12_500)
  assert.equal(stalled.state, 'paused')
  assert.equal(stalled.pause, 'stalled')
  assert.equal(transitView(stalled, 14_600).time, 'Stalled')
  // Moving again: running.
  assert.equal(observe(stalled, receiving(30), 15_000).state, 'running')
  const asking = run([[1000, ["Cloning into 'x'...", "Password for 'https://me@github.com': "]]])
  assert.equal(asking.state, 'paused')
  assert.equal(transitView(asking, 1100).time, 'Needs you')
})

test('how it ends: done, failed by exit code or by what it printed, stopped, suspended', () => {
  const running = tick(run([[1000, receiving(50)]]), 2000)
  const done = settle(running, 4200, 'exited', 0)
  assert.equal(done.state, 'done')
  assert.equal(done.fraction, 1)
  const doneView = transitView(done, 4300)
  assert.equal(doneView.time, 'Took 4s')
  assert.equal(doneView.percent, '100%')
  assert.match(doneView.announce, /Cloning eaon-desktop done, took 4 seconds/)
  assert.equal(transitShown(done, 4200 + 3900), true)
  assert.equal(transitShown(done, 4200 + 4100), false)

  const exitCode = settle(running, 3000, 'exited', 128)
  assert.equal(exitCode.state, 'failed')
  assert.equal(exitCode.error, 'Exited with code 128')
  assert.equal(transitShown(exitCode, 3000 + 11_000), true)
  assert.equal(transitShown(exitCode, 3000 + 12_500), false)

  const printed = settle(observe(running, ['fatal: early EOF'], 2500), 3000, 'exited')
  assert.equal(printed.state, 'failed')
  assert.equal(transitView(printed, 3100).status, 'early EOF')

  const stopped = settle(running, 2500, 'stopped')
  assert.equal(stopped.state, 'stopped')
  assert.equal(transitView(stopped, 2600).time, 'Stopped')
  const suspended = settle(running, 2500, 'suspended')
  assert.equal(suspended.state, 'paused')
  assert.equal(transitShown(suspended, 60_000), true)
})

test('a generic command shows only once it draws a bar', () => {
  const generic = planCommand('./fetch-assets.sh')!
  const plain = tick(run([[500, ['Fetching assets', '12 of 40 done']]], startTransit(generic, 0)), 5000)
  assert.equal(plain.shown, false)
  const barred = tick(run([[500, ['Fetching assets [=====>              ] 30%']]], startTransit(generic, 0)), 2000)
  assert.equal(barred.shown, true)
})

test('what the card says: the bar’s label names who carries what, where, and how long is left', () => {
  const t = tick(run([[1000, receiving(10)], [3000, receiving(30)]]), 3100)
  const view = transitView(t, 3100)
  assert.match(view.label, /^git: cloning eaon-desktop, from github\.com to \.\/eaon-desktop, 32%, /)
  assert.match(view.label, /left|running for/)
  assert.equal(view.percent, '32%')
  // Objects counted, then the speed the tool reports.
  assert.equal(view.status, 'Receiving objects · 3.1 MB · 1 MB/s')
  assert.equal(view.announce, 'Cloning eaon-desktop started')
})

test('numbers read calmly', () => {
  assert.equal(formatBytes(950), '950 B')
  assert.equal(formatBytes(54_300_000), '54.3 MB')
  assert.equal(formatBytes(120_000_000), '120 MB')
  assert.equal(formatBytes(2_000_000_000), '2 GB')
  assert.equal(formatDuration(8), '8s')
  assert.equal(formatDuration(65), '1m 05s')
  assert.equal(formatDuration(3720), '1h 02m')
  assert.equal(formatLeft(0.5), 'Almost done')
  assert.equal(formatLeft(7.2), '8s left')
  assert.equal(formatLeft(33), '35s left')
  assert.equal(formatLeft(150), '3 min left')
  assert.equal(formatLeft(4000), '1h 7m left')
})
