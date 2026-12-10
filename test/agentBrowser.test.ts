import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ToolContext } from '../src/main/agent/tools'
import {
  botWallNote,
  BrowserFailures,
  browserTool,
  BrowserStepError,
  downloadNote,
  explainBrowserError,
  lostPage,
  httpStatusNote,
  isSecretPath,
  MAX_ELEMENT_FAILURES,
  netErrorAdvice,
  normalizeBrowserInput,
  parseRefs,
  stripAnsi,
  WorkerBrowsers
} from '../src/main/features/workers/browser'

/**
 * The agent browser's failures, as the model hears them. The browser itself
 * (Electron + BetterWright) is exercised by agentBrowser-live.test.ts against
 * a local site of difficult pages; these tests pin the rules and the copy
 * with a fake browser, so they run anywhere.
 */

const cwd = mkdtempSync(join(tmpdir(), 'eaon-browser-'))

function ctx(overrides: Partial<{ messageId: string; chatTitle: string; signal: AbortSignal }> = {}): ToolContext {
  return {
    request: { chatId: 'c1', messageId: overrides.messageId ?? 'm1', chatTitle: overrides.chatTitle ?? 'Chat', workerId: 'w1' },
    turn: { notes: [] },
    cwd,
    signal: overrides.signal ?? new AbortController().signal,
    emit: () => undefined,
    toolId: 't',
    depth: 0,
    readOnly: false,
    settings: {},
    progress: () => undefined,
    confirm: async () => true
  } as unknown as ToolContext
}

/** A stand-in for WorkerBrowsers that records calls and answers as a page would. */
function fakeBrowser(
  page: { url?: string; snapshot?: string; run?: (code: string) => string | Promise<string>; siteRefusal?: (url: string) => string | null } = {}
) {
  const calls: string[] = []
  const state = {
    url: page.url ?? 'https://shop.test/cart',
    refs: new Map([['e2', { role: 'button', name: 'Checkout' }], ['e5', { role: 'textbox', name: 'Email' }]]),
    probe: { found: true, tag: 'BUTTON', type: '', disabled: false, editable: false } as unknown,
    popup: null as string | null,
    download: null as null | { url: string; filename: string; mime: string; size: number },
    notes: [] as string[],
    openOutcome: 'arrived' as 'arrived' | 'timeout',
    openError: null as Error | null
  }
  const fake = {
    url: () => state.url,
    describe: (_id: string, ref: unknown) => (typeof ref === 'string' ? state.refs.get(ref) : undefined),
    siteRefusal: (_id: string, url: string) => page.siteRefusal?.(url) ?? null,
    refsOf: () => state.refs,
    controlled: () => false,
    beginStep: () => calls.push('beginStep'),
    takeNotes: () => state.notes.splice(0),
    probe: async () => state.probe,
    locator: (_id: string, ref: string) => `page.locator('aria-ref=${ref}')`,
    pointAt: async () => undefined,
    run: async (_id: string, code: string) => {
      calls.push(code)
      return page.run ? page.run(code) : 'changed'
    },
    snapshot: async () => page.snapshot ?? `page page-1 ${state.url}\n- button "Checkout" [ref=e2]`,
    landed: async () => undefined,
    open: async (_id: string, url: string) => {
      calls.push(`open ${url}`)
      if (state.openError) throw state.openError
      if (state.openOutcome === 'arrived') state.url = url
      return state.openOutcome
    },
    openTimeoutMs: () => 30_000,
    takePopup: () => {
      const url = state.popup
      state.popup = null
      return url
    },
    takeDownload: () => {
      const download = state.download
      state.download = null
      return download
    },
    takeLoadError: () => null,
    pendingChooser: () => false,
    pageNoteDeep: async () => null,
    claim: async () => ({ ok: true as const, note: null })
  }
  return { browsers: fake as unknown as WorkerBrowsers, calls, state }
}

const textOf = (result: unknown): string => (typeof result === 'string' ? result : (result as { text: string }).text)
const isError = (result: unknown): boolean => typeof result === 'object' && result !== null && (result as { isError?: boolean }).isError === true

test('a page that failed to load says why and what to do, not a bare Chromium code', () => {
  assert.match(netErrorAdvice('ERR_SOCKS_CONNECTION_FAILED', 'https://nope.invalid/', false), /no site at nope\.invalid .*typos/)
  assert.match(netErrorAdvice('ERR_SOCKS_CONNECTION_FAILED', 'http://127.0.0.1:5/', true), /refused the connection or couldn't be reached/)
  assert.match(netErrorAdvice('ERR_INTERNET_DISCONNECTED', 'https://a.test/'), /offline/)
  assert.match(netErrorAdvice('ERR_EMPTY_RESPONSE', 'https://a.test/'), /dropped the connection/)
  assert.match(netErrorAdvice('ERR_CERT_DATE_INVALID', 'https://a.test/'), /certificate.*Don't look for a way around/)
  assert.match(netErrorAdvice('ERR_TOO_MANY_REDIRECTS', 'https://a.test/'), /redirecting in a loop/)
  assert.match(netErrorAdvice('ERR_SOMETHING_NEW', 'https://a.test/'), /ERR_SOMETHING_NEW.*Check the address/)
})

test('an HTTP error page is named, with the next step for each kind', () => {
  assert.equal(httpStatusNote(200), null)
  assert.match(httpStatusNote(401, 'Unauthorized')!, /^HTTP 401 Unauthorized: .*take control/)
  assert.match(httpStatusNote(404, 'Not Found')!, /no page at this address/)
  assert.match(httpStatusNote(429)!, /rate-limiting/)
  assert.match(httpStatusNote(503)!, /the site itself has a problem/)
})

test('anti-bot walls are recognised by title or text, and the agent is told to hand over rather than retry', () => {
  assert.match(botWallNote({ title: 'Just a moment...', status: 403 })!, /anti-bot check \("Just a moment\.\.\.", HTTP 403\).*Don't retry/)
  assert.ok(botWallNote({ title: 'Example', text: 'Our systems have detected unusual traffic from your computer network' }))
  assert.ok(botWallNote({ title: 'Access Denied' }))
  assert.equal(botWallNote({ title: 'Checkout — Shop', text: 'Your cart has 2 items' }), null)
})

test('Playwright failures become what failed, why and what next — no ANSI escapes or call logs', () => {
  const covered = explainBrowserError(
    new Error(
      "locator.click: Timeout 10000ms exceeded.\nCall log:\n\u001b[2m  - waiting for locator('aria-ref=e2')\u001b[22m\n\u001b[2m    - locator resolved to <button>Checkout</button>\u001b[22m\n\u001b[2m      - <div class=\"consent\">…</div> intercepts pointer events\u001b[22m"
    ),
    'click button "Checkout"',
    new Map([['e9', { role: 'button', name: 'Accept all' }]])
  )
  assert.match(covered.message, /something is covering it \(<div class="consent">…<\/div>\).*button "Accept all" \[ref=e9\]/)
  assert.doesNotMatch(covered.message, /\u001b|Call log/)

  const stale = explainBrowserError(new Error("locator.click: Timeout 10000ms exceeded.\nCall log:\n  - waiting for locator('aria-ref=e3')"), 'click button "Alpha"')
  assert.match(stale.message, /no longer on the page/)
  assert.equal(stale.snapshot, true)

  assert.match(explainBrowserError(new Error('locator.ariaSnapshot: Target crashed'), 'snapshot').message, /crashed.*reopened on the same address/)
  assert.match(explainBrowserError(new Error('Execution context was destroyed, most likely because of a navigation'), 'click link "Next"').message, /moved to another address/)
  assert.match(explainBrowserError(new Error('    - element is not enabled\nTimeout 10000ms exceeded'), 'click button "Pay"').message, /it is disabled/)
  const unknown = explainBrowserError(new Error('Error: something odd\nmore'), 'press Enter')
  assert.match(unknown.message, /^Could not press Enter: something odd\. Take a snapshot/)
  assert.equal(stripAnsi('\u001b[2mhi\u001b[22m'), 'hi')
})

test('refs are read from diff snapshots too, with removed lines naming the element, not "-"', () => {
  const refs = parseRefs('diff vs previous snapshot (+1 -2)\n- - generic [active] [ref=e1]:\n-   - button "Alpha" [ref=e3]\n+ - button "Gamma" [ref=e6]')
  assert.deepEqual(refs.get('e3'), { role: 'button', name: 'Alpha' })
  assert.deepEqual(refs.get('e6'), { role: 'button', name: 'Gamma' })
  assert.deepEqual(refs.get('e1'), { role: 'generic', name: '' })
})

test('upload and download calls are understood under the names models guess', () => {
  assert.deepEqual(normalizeBrowserInput({ action: 'attach_file', ref: 'e3', file_path: 'cv.pdf' }).paths, ['cv.pdf'])
  assert.deepEqual(normalizeBrowserInput({ action: 'set_input_files', ref: 'e3', files: ['a.png', 'b.png'] }).paths, ['a.png', 'b.png'])
  assert.equal(normalizeBrowserInput({ action: 'download_file', url: 'https://a.test/f.pdf', save_as: 'docs/f.pdf' }).save_to, 'docs/f.pdf')
})

test('a file the page tried to download is described with how to save it', () => {
  const note = downloadNote({ url: 'https://a.test/report.pdf', filename: 'report.pdf', mime: 'application/pdf', size: 2_400_000 })
  assert.match(note, /file download \(report\.pdf, application\/pdf, 2\.3 MB\).*download \{url: "https:\/\/a\.test\/report\.pdf"\}/)
})

test('keys and credentials are never uploaded without the user; ordinary files are only risky', () => {
  for (const path of ['/Users/a/.ssh/id_ed25519', '/Users/a/.aws/credentials', '/w/.env', '/w/.env.local', '/Users/a/Library/Keychains/login.keychain-db', '/Users/a/.netrc']) {
    assert.equal(isSecretPath(path), true, path)
  }
  assert.equal(isSecretPath('/Users/a/Eaon/resume.pdf'), false)
  const { browsers } = fakeBrowser()
  const tool = browserTool(browsers, { idOf: () => 'w1', signInHint: '' })
  assert.equal(tool.catastrophic?.({ action: 'upload', ref: 'e3', path: '~/.ssh/id_rsa' }, ctx()), true)
  assert.equal(tool.catastrophic?.({ action: 'upload', ref: 'e3', path: 'resume.pdf' }, ctx()), false)
  assert.equal(tool.risky?.({ action: 'upload', ref: 'e3', path: 'resume.pdf' }, ctx()), true)
  assert.equal(typeof tool.mutating === 'function' && tool.mutating({ action: 'find', text: 'x' }, ctx()), false)
  assert.equal(typeof tool.mutating === 'function' && tool.mutating({ action: 'download', url: 'https://a.test/x' }, ctx()), true)
})

test('typing into a ref from an older snapshot asks the page what the field is, rather than refusing it as unknown', async () => {
  const { browsers, state } = fakeBrowser()
  const tool = browserTool(browsers, { idOf: () => 'w1', signInHint: '' })
  const typing = { action: 'type', ref: 'e282', text: 'Hi Joel and team, would you consider Eaon Code for the board?' }
  // The post's body box, still on the page: an ordinary field.
  state.probe = { found: true, tag: 'TEXTAREA', type: '', label: 'Description', disabled: false, editable: true }
  assert.equal(await tool.catastrophic?.(typing, ctx()), false)
  // A password box, or one labelled for a card, still waits for the user.
  state.probe = { found: true, tag: 'INPUT', type: 'password', label: 'pw', disabled: false, editable: true }
  assert.equal(await tool.catastrophic?.(typing, ctx()), true)
  state.probe = { found: true, tag: 'INPUT', type: 'text', label: 'Card number', disabled: false, editable: true }
  assert.equal(await tool.catastrophic?.(typing, ctx()), true)
  // Gone from the page: the step fails before typing anything.
  state.probe = { found: false }
  assert.equal(await tool.catastrophic?.(typing, ctx()), false)
  // The page couldn't be asked: it may be anything.
  state.probe = null
  assert.equal(await tool.catastrophic?.(typing, ctx()), true)
  // A field the latest snapshot names is judged by that name, as before.
  assert.equal(await tool.catastrophic?.({ action: 'type', ref: 'e5', text: 'a@b.test' }, ctx()), false)
})

test('a site the owner blocked is refused in words before the page is opened', async () => {
  const { browsers, calls } = fakeBrowser({ siteRefusal: (url) => (url.includes('blocked.test') ? 'blocked.test is blocked for this worker.' : null) })
  const tool = browserTool(browsers, { idOf: () => 'w1', signInHint: '' })
  const refused = await tool.run({ action: 'open', url: 'blocked.test/page' }, ctx())
  assert.equal(isError(refused), true)
  assert.match(textOf(refused), /blocked\.test is blocked/)
  assert.equal(calls.includes('beginStep'), false)
  assert.equal(isError(await tool.run({ action: 'open', url: 'https://shop.test/cart' }, ctx())), false)
})

test('the same element failing on the same page is stopped after three tries, even with the page reopened in between', async () => {
  // The loop's own guard resets on every successful open, so open → click
  // (fails) → open → click (fails) used to go on for ever.
  const { browsers, calls } = fakeBrowser({
    run: (code) => {
      if (code.includes('.click(')) throw new Error("locator.click: Timeout 10000ms exceeded.\n  - <div id=\"modal\"></div> intercepts pointer events")
      return 'ok'
    }
  })
  const tool = browserTool(browsers, { idOf: () => 'w1', signInHint: '' })
  for (let i = 0; i < MAX_ELEMENT_FAILURES; i++) {
    assert.equal(isError(await tool.run({ action: 'open', url: 'https://shop.test/cart' }, ctx())), false)
    const failed = await tool.run({ action: 'click', ref: 'e2' }, ctx())
    assert.equal(isError(failed), true)
    assert.match(textOf(failed), /something is covering it/)
  }
  await tool.run({ action: 'open', url: 'https://shop.test/cart' }, ctx())
  const clicksBefore = calls.filter((c) => c.includes('.click(')).length
  const refused = await tool.run({ action: 'click', ref: 'e2' }, ctx())
  assert.equal(isError(refused), true)
  assert.match(textOf(refused), /has failed 3 times.*Repeating it won't help/)
  assert.equal(calls.filter((c) => c.includes('.click(')).length, clicksBefore, 'the refused click never ran')
  // Another element is still allowed.
  assert.doesNotMatch(textOf(await tool.run({ action: 'click', ref: 'e5' }, ctx())), /has failed 3 times/)
})

test('typing into a form lets a button that failed be tried again', () => {
  const failures = new BrowserFailures()
  const key = failures.key('w1', 'https://a.test/form#x', 'click', 'button "Send"')
  for (let i = 0; i < 3; i++) failures.failed(key, 'disabled')
  assert.ok(failures.refuse(key, 'click button "Send"'))
  failures.pageChanged('w1', 'https://a.test/form')
  assert.equal(failures.refuse(key, 'click button "Send"'), null)
})

test('old failures are forgotten after ten minutes', () => {
  let now = 0
  const failures = new BrowserFailures(() => now)
  const key = failures.key('w1', 'https://a.test/', 'click', 'x')
  for (let i = 0; i < 3; i++) failures.failed(key, 'e')
  assert.ok(failures.refuse(key, 'click x'))
  now = 11 * 60_000
  assert.equal(failures.refuse(key, 'click x'), null)
})

test('a stale ref fails at once with the page as it is now, instead of waiting out the click', async () => {
  const { browsers, calls, state } = fakeBrowser({ snapshot: 'page page-1 https://shop.test/cart\n- button "Gamma" [ref=e6]' })
  state.probe = { found: false }
  const tool = browserTool(browsers, { idOf: () => 'w1', signInHint: '' })
  const result = await tool.run({ action: 'click', ref: 'e2' }, ctx())
  assert.equal(isError(result), true)
  assert.match(textOf(result), /button "Checkout" \(e2\) is no longer on the page.*\n\npage page-1.*Gamma/s)
  assert.equal(calls.some((c) => c.includes('.click(')), false)
  state.probe = { found: true, tag: 'BUTTON', type: '', disabled: true, editable: false }
  assert.match(textOf(await tool.run({ action: 'click', ref: 'e2' }, ctx())), /is disabled/)
  state.probe = { found: true, tag: 'DIV', type: '', disabled: false, editable: false }
  assert.match(textOf(await tool.run({ action: 'type', ref: 'e5', text: 'x' }, ctx())), /is a div, not a field that takes text/)
})

test('a link that opens a new tab is opened in place, and the agent is told', async () => {
  const { browsers, state, calls } = fakeBrowser({
    run: (code) => {
      if (code.includes('.click(')) state.popup = 'https://shop.test/terms'
      return 'changed'
    }
  })
  const tool = browserTool(browsers, { idOf: () => 'w1', signInHint: '' })
  const result = await tool.run({ action: 'click', ref: 'e2' }, ctx())
  assert.match(textOf(result), /^That opens https:\/\/shop\.test\/terms in a new tab\. There are no tabs here, so it opened in this one; use back to return\./)
  assert.ok(calls.includes('open https://shop.test/terms'))
})

test('a click that changed nothing says so; one that changed the page does not', async () => {
  let outcome = 'same'
  const { browsers } = fakeBrowser({ run: () => outcome })
  const tool = browserTool(browsers, { idOf: () => 'w1', signInHint: '' })
  assert.match(textOf(await tool.run({ action: 'click', ref: 'e2' }, ctx())), /^Nothing on the page changed after this click/)
  outcome = 'changed'
  assert.doesNotMatch(textOf(await tool.run({ action: 'click', ref: 'e2' }, ctx())), /Nothing on the page changed/)
})

test('opening a file link reports the download instead of the old page as if it were the new one', async () => {
  const { browsers, state } = fakeBrowser()
  // A file link: the load is given up for a download and the page stays where it was.
  ;(browsers as unknown as { open: (id: string, url: string) => Promise<'arrived'> }).open = async (_id, url) => {
    state.download = { url, filename: 'report.pdf', mime: 'application/pdf', size: 0 }
    return 'arrived'
  }
  const result = await tool(browsers).run({ action: 'open', url: 'https://shop.test/report.pdf' }, ctx())
  assert.match(textOf(result), /^That is a file download \(report\.pdf, application\/pdf\), not a page/)
  assert.equal(isError(result), true, 'the page did not change')
})

function tool(browsers: WorkerBrowsers) {
  return browserTool(browsers, { idOf: () => 'w1', signInHint: '' })
}

test('a page that never answers is stopped with where the browser still is', async () => {
  const { browsers, state } = fakeBrowser()
  state.openOutcome = 'timeout'
  const result = await tool(browsers).run({ action: 'open', url: 'https://slow.test/' }, ctx())
  assert.equal(isError(result), true)
  assert.match(textOf(result), /didn't start loading within 30 s.*still on https:\/\/shop\.test\/cart/)
})

test('a failed open hands back the advice as the result, not a thrown "Error:"', async () => {
  const { browsers, state } = fakeBrowser()
  state.openError = new BrowserStepError(netErrorAdvice('ERR_CONNECTION_REFUSED', 'https://down.test/'))
  const result = await tool(browsers).run({ action: 'open', url: 'https://down.test/' }, ctx())
  assert.equal(isError(result), true)
  assert.match(textOf(result), /^Could not open https:\/\/down\.test\/: down\.test refused the connection/)
})

test('what happened to the browser between steps (a crash and reopen) comes first in the next result', async () => {
  const { browsers, state } = fakeBrowser()
  state.notes.push("Your browser's page crashed (killed) and was reopened on https://shop.test/cart.")
  const result = await tool(browsers).run({ action: 'snapshot' }, ctx())
  assert.match(textOf(result), /^Your browser's page crashed \(killed\) and was reopened.*\n\npage page-1/s)
  assert.doesNotMatch(textOf(await tool(browsers).run({ action: 'snapshot' }, ctx())), /crashed/, 'told once')
})

test('a missing upload file is named, with where relative paths are looked for', async () => {
  const { browsers } = fakeBrowser()
  const result = await tool(browsers).run({ action: 'upload', ref: 'e2', path: 'nope.pdf' }, ctx())
  assert.equal(isError(result), true)
  assert.match(textOf(result), /there is no such file.*relative paths are in the work folder/)
  writeFileSync(join(cwd, 'cv.pdf'), 'x')
  let uploaded: string[] = []
  ;(browsers as unknown as { upload: (id: string, ref: string, files: string[]) => Promise<void> }).upload = async (_id, _ref, files) => {
    uploaded = files
  }
  const ok = await tool(browsers).run({ action: 'upload', ref: 'e2', path: 'cv.pdf' }, ctx())
  assert.equal(isError(ok), false)
  assert.deepEqual(uploaded, [join(cwd, 'cv.pdf')])
  assert.match(textOf(ok), /^Chose cv\.pdf in button "Checkout"/)
})

test('a browser shared by several chats is used by one run at a time, and the next is told the page may have moved', async () => {
  const { WorkerBrowsers } = await import('../src/main/features/workers/browser')
  const browsers = new WorkerBrowsers()
  const live = new Set(['run-A'])
  const signal = new AbortController().signal
  assert.deepEqual(await browsers.claim('agent', { id: 'run-A', label: 'Trip' }, (id) => live.has(id), signal, 100), { ok: true, note: null })
  const busy = await browsers.claim('agent', { id: 'run-B', label: 'Groceries' }, (id) => live.has(id), signal, 300)
  assert.equal(busy.ok, false)
  assert.match((busy as { text: string }).text, /busy: another conversation \("Trip"\) is using it/)
  setTimeout(() => live.delete('run-A'), 200)
  const after = await browsers.claim('agent', { id: 'run-B', label: 'Groceries' }, (id) => live.has(id), signal, 2000)
  assert.equal(after.ok, true)
  assert.match((after as { note: string }).note, /last used by another conversation \("Trip"\)/)
  // The same run again needs no wait and gets no note.
  assert.deepEqual(await browsers.claim('agent', { id: 'run-B', label: 'Groceries' }, (id) => live.has(id), signal, 0), { ok: true, note: null })
})

test('a worker’s next turn in the same thread isn’t told “another conversation” named after itself used its browser', async () => {
  const { WorkerBrowsers } = await import('../src/main/features/workers/browser')
  const browsers = new WorkerBrowsers()
  const live = new Set<string>()
  const signal = new AbortController().signal
  const turn = (id: string, conversation: string) => browsers.claim('w1', { id, label: 'Amex', conversation }, (r) => live.has(r), signal, 0)
  await turn('turn-1', 'worker:w1')
  assert.deepEqual(await turn('turn-2', 'worker:w1'), { ok: true, note: null })
  // Another of its threads (a routine) did move the page.
  const other = await turn('turn-3', 'worker:w1:routine')
  assert.match((other as { note: string }).note, /last used by another of your threads/)
})

test('a conversation that has left the shared browser alone lets another have it, though its reply is still going', async (t) => {
  const { WorkerBrowsers, HOLD_IDLE_MS } = await import('../src/main/features/workers/browser')
  const browsers = new WorkerBrowsers()
  const live = new Set(['run-A', 'run-B'])
  const signal = new AbortController().signal
  let now = 1_000_000
  t.mock.method(Date, 'now', () => now)
  assert.equal((await browsers.claim('agent', { id: 'run-A', label: 'Data center' }, (id) => live.has(id), signal, 0)).ok, true)
  now += HOLD_IDLE_MS - 1_000
  assert.equal((await browsers.claim('agent', { id: 'run-B', label: 'Game' }, (id) => live.has(id), signal, 0)).ok, false, 'used a moment ago: still its')
  now += 2_000
  const taken = await browsers.claim('agent', { id: 'run-B', label: 'Game' }, (id) => live.has(id), signal, 0)
  assert.equal(taken.ok, true)
  // When the first comes back, it hears the page may have moved.
  const back = await browsers.claim('agent', { id: 'run-A', label: 'Data center' }, (id) => live.has(id), signal, 0)
  assert.equal(back.ok, false, 'the second just used it')
  now += HOLD_IDLE_MS + 1_000
  const again = await browsers.claim('agent', { id: 'run-A', label: 'Data center' }, (id) => live.has(id), signal, 0)
  assert.match((again as { note: string }).note, /last used by another conversation \("Game"\)/)
})

test('a page on this computer or the local network is asked about; a public one is not', async () => {
  const { opensPrivateNetwork } = await import('../src/main/features/browser/privateTarget')
  for (const url of ['http://localhost:3000/admin', 'http://127.0.0.1:8080', 'http://192.168.1.1/', 'http://10.0.0.5', 'http://172.20.1.1', 'http://169.254.169.254/latest/meta-data', 'http://[::1]:9000/', 'http://printer.local/', 'http://nas/', 'http://router.lan', 'localhost:5173', '192.168.0.1/admin']) {
    assert.equal(opensPrivateNetwork(url), true, url)
  }
  for (const url of ['https://example.com', 'https://172.32.0.1/', 'https://8.8.8.8', 'https://sub.shop.test/cart', 'not a url at all', '']) {
    assert.equal(opensPrivateNetwork(url), false, url)
  }
  const { browsers, state } = fakeBrowser()
  const web = browserTool(browsers, { idOf: () => 'w1', signInHint: '' })
  assert.equal(web.risky?.({ action: 'open', url: 'http://localhost:3000/admin' }, ctx()), true)
  assert.equal(web.risky?.({ action: 'navigate', url: 'http://192.168.1.1' }, ctx()), true, 'under a guessed name too')
  assert.equal(web.risky?.({ action: 'capture_site', url: 'http://router.lan' }, ctx()), true)
  assert.equal(web.risky?.({ action: 'open', url: 'https://example.com' }, ctx()), false)
  state.url = 'http://localhost:8080/'
  assert.equal(web.risky?.({ action: 'reload' }, ctx()), true)
  state.url = 'https://shop.test/cart'
  assert.equal(web.risky?.({ action: 'reload' }, ctx()), false)
  // The user's own browser (Browser Use), with their logins, the same.
  const { browserUseAgentTools } = await import('../src/main/features/browserUse/tools')
  const navigate = browserUseAgentTools({} as never, [{ name: 'browser_navigate', description: '', inputSchema: {} }])[0]
  assert.equal(navigate.risky?.({ url: 'http://localhost:3000' }, ctx()), true)
  assert.equal(navigate.risky?.({ url: 'http://10.1.1.1', new_tab: true }, ctx()), true)
  assert.equal(navigate.risky?.({ url: 'https://example.com' }, ctx()), false)
})

test('the page text the agent reads, and the text fallback of an unsnapshottable page, never carry the card number', async () => {
  const { setPaymentAccess } = await import('../src/main/features/payments/access')
  setPaymentAccess({ covers: () => false, secret: () => ({ number: '4242424242424242', cvc: '737' }) })
  try {
    const page = 'Payment\nhttps://shop.test/pay\n\nCard number 4242 4242 4242 4242\nCVC 737'
    const { browsers } = fakeBrowser({ run: () => page })
    const read = textOf(await browserTool(browsers, { idOf: () => 'w1', signInHint: '' }).run({ action: 'read' }, ctx()))
    // (The card number only: the CVC is blanked in snapshot field lines, where a bare "737" can be told from a price.)
    assert.doesNotMatch(read, /4242 4242 4242 4242/)
    assert.match(read, /•••• 4242/)
    // The real browser's own fallback, for pages that can't be snapshotted.
    const { WorkerBrowsers } = await import('../src/main/features/workers/browser')
    const real = new WorkerBrowsers()
    ;(real as unknown as { run: (id: string, code: string) => Promise<string> }).run = async (_id, code) => {
      if (code.includes('ariaSnapshot') || code.includes('snapshot(')) throw new Error('locator.ariaSnapshot: does not match any element')
      return page
    }
    ;(real as unknown as { reattach: () => Promise<void> }).reattach = async () => undefined
    ;(real as unknown as { sessions: Map<string, unknown> }).sessions.set('w1', { window: { isDestroyed: () => false }, refs: new Map() })
    const fallback = await real.snapshot('w1')
    assert.doesNotMatch(fallback, /4242 4242 4242 4242/)
    assert.match(fallback, /can't be snapshotted/)
  } finally {
    setPaymentAccess(null)
  }
})

test('waiting while the user has the browser keeps saying so, so the run isn’t stopped as stalled', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const browsers = new WorkerBrowsers()
  let handBack!: () => void
  const done = new Promise<void>((resolve) => (handBack = resolve))
  // The user in control, as takeControl leaves it (a session's `control`).
  ;(browsers as unknown as { sessions: Map<string, unknown> }).sessions.set('w', { control: { done } })
  let pulses = 0
  const waiting = browsers.waitForUser('w', undefined, () => pulses++)
  t.mock.timers.tick(3 * 60_000)
  assert.equal(pulses, 3)
  handBack()
  assert.equal(await waiting, true)
  t.mock.timers.tick(5 * 60_000)
  assert.equal(pulses, 3, 'quiet once it is handed back')
})

test('a button first seen on a screenshot is known by name when clicked, not judged as nameless', async () => {
  // A cart drawer opened after the last snapshot; the model clicked its Remove from the annotated screenshot.
  const browsers = new WorkerBrowsers()
  const shot = join(cwd, 'shot.jpg')
  writeFileSync(shot, 'jpeg')
  ;(browsers as unknown as { sessions: Map<string, { refs: Map<string, unknown> }> }).sessions.set('w1', { refs: new Map() })
  browsers.run = async (_id: string, code: string) =>
    code.includes('screenshot(') ? JSON.stringify(shot) : 'page page-1 https://maticrobots.com/cart "Cart"\n- button "Remove HEPA Bag Bundle from cart" [ref=e409]\n- button "CHECKOUT | $30" [ref=e423]'
  await browsers.screenshot('w1')
  assert.deepEqual(browsers.describe('w1', 'e409'), { role: 'button', name: 'Remove HEPA Bag Bundle from cart' })
})

test('a connection that lost its page is told apart, so the browser attaches afresh instead of failing every step', () => {
  // Seen in a real IDE session: BetterWright's page went away, and its attempt to open another was refused.
  const refused = new Error('browserContext.newPage: Protocol error (Target.createTarget): Browser command unavailable for this target lease.')
  assert.equal(lostPage(refused), true)
  assert.equal(lostPage(new Error('Browser target lease ended.')), true)
  assert.equal(lostPage(new Error('locator.click: Timeout 10000ms exceeded.')), false)
  assert.match(explainBrowserError(refused, 'open the page').message, /lost its connection to the page/)
})
