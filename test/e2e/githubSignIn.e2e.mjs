/**
 * Eaon Lite's models that ask who someone is on GitHub, for a person without
 * the GitHub CLI: the refusal offers "Sign in with GitHub", the code to type
 * shows under it, and once GitHub says yes the reply is asked for again and
 * goes through. Settings → Model providers → Eaon Lite shows the account, and
 * signing out there forgets it.
 *
 * The gateway is the fake model server standing in for it (with its GitHub
 * sign-in), and GitHub is a stand-in here; nothing reaches either real one.
 * "Copy code and open GitHub" is recorded by the harness, never opened.
 */
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { openSettings, scenario, sendMessage, waitForReply } from './fixtures.mjs'
import { reply as answer } from './fakeProvider.mjs'

const TOKEN = 'gho_e2e_standin_token_000000000000'
const PASS = 'eaon_gh_e2e.pass'
const CODE = 'E2EC-0DE1'

/** A stand-in github.com and api.github.com: a device code, then a token once `approve()` is called. */
async function standInGithub() {
  let approved = false
  const polls = []
  const server = createServer((req, res) => {
    const parts = []
    req.on('data', (part) => parts.push(part))
    req.on('end', () => {
      const json = (status, body) => {
        res.writeHead(status, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify(body))
      }
      const body = new URLSearchParams(Buffer.concat(parts).toString())
      if (req.url === '/login/device/code') return json(200, { device_code: 'dc-e2e', user_code: CODE, verification_uri: `${url}/login/device`, interval: 1, expires_in: 900 })
      if (req.url === '/login/oauth/access_token') {
        polls.push(body.get('client_id'))
        return json(200, approved ? { access_token: TOKEN, token_type: 'bearer', scope: '' } : { error: 'authorization_pending' })
      }
      if (req.url === '/api/user') return json(req.headers.authorization === `Bearer ${TOKEN}` ? 200 : 401, { login: 'octo-e2e', id: 1 })
      json(404, { message: 'Not Found' })
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)))
  const url = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}`
  return { url, polls, approve: () => (approved = true), close: () => server.close() }
}

scenario('Eaon Lite: a model that asks for GitHub, without the GitHub CLI, signs in with GitHub in Eaon and goes through', { timeout: 150_000 }, async (s) => {
  const github = await standInGithub()
  const fake = await s.fake()
  fake.setModels([{ id: 'starred-only', name: 'Starred Only' }])
  fake.acceptGithub(TOKEN, { login: 'octo-e2e', pass: PASS })
  fake.route((request) =>
    request.githubPass === PASS
      ? answer.text('through with github')
      : answer.status(403, 'Starred Only needs a GitHub account. Sign in to GitHub in Eaon, then try again.', {}, 'github_required')
  )
  const app = await s.launch({
    env: {
      EAON_FREE_GATEWAY_URL: fake.url,
      EAON_GITHUB_CLIENT_ID: 'Ov23-e2e-client',
      EAON_GITHUB_WEB_URL: github.url,
      EAON_GITHUB_API_URL: `${github.url}/api`,
      // No GitHub CLI, and no GitHub token from this shell.
      EAON_GH_BIN: join(s.homeDir, 'no-gh'),
      GH_TOKEN: '',
      GITHUB_TOKEN: ''
    },
    seed: {
      // Eaon Lite as someone who has used it has it: the gateway's last list kept. (A first launch
      // has only the shipped models until the gateway is first asked, 20 s in: freshness.ts.)
      'providers.json': {
        'eaon-gateway': { enabled: true, listed: [{ id: 'starred-only', label: 'Starred Only', providerId: 'eaon-gateway' }], listedAt: Date.now() }
      },
      'settings.json': { selectedProviderId: 'eaon-gateway', selectedModelId: 'starred-only' }
    }
  })
  const page = app.page
  try {
    await page.waitFor(() => document.querySelector('.chip__model')?.textContent === 'Starred Only', { message: 'the composer on the gateway model' })
    await sendMessage(page, 'Hello')
    // The gateway's own words, with the way to do it under them (not "Fix key": the code beside its words is read).
    const refused = await waitForReply(page, { error: true, streaming: false, timeout: 30_000 })
    assert.match(refused.error, /Starred Only needs a GitHub account\./)
    assert.doesNotMatch(refused.error, /Fix key|isn’t allowed/)
    assert.deepEqual(fake.githubLinks, [], 'nothing sent to the gateway’s sign-in without a token')

    // The sign-in, right under the refusal: the code to type, and a button that copies it and opens GitHub.
    await page.click('.msg__error-actions button', { text: /^Sign in with GitHub$/ })
    await page.find('.github-signin__code-value', { text: CODE, timeout: 15_000 })
    await page.click('.github-signin button', { text: /Copy code and open GitHub/ })
    await page.find('.github-signin__waiting', { text: /Code copied/ })
    assert.deepEqual(await app.openedUrls(), [`${github.url}/login/device`])
    await s.shot(page, 'github-code')

    // GitHub says yes once Eaon has asked and heard "not yet": the reply is asked for again, with the gateway's pass this time.
    for (const end = Date.now() + 15_000; github.polls.length === 0 && Date.now() < end; ) await new Promise((r) => setTimeout(r, 100))
    assert.ok(github.polls.length > 0, 'Eaon asks GitHub whether the code was entered')
    github.approve()
    const reply = await waitForReply(page, { text: /through with github/, streaming: false, timeout: 60_000 })
    assert.equal(reply.error, '')
    assert.deepEqual(fake.githubLinks, [TOKEN], 'Eaon’s token went to the gateway’s sign-in, once')
    assert.ok(fake.chats.every((chat) => !JSON.stringify(chat.body).includes(TOKEN)), 'and never with a chat')
    assert.ok(github.polls.length >= 2 && github.polls.every((id) => id === 'Ov23-e2e-client'))

    // Settings shows who is signed in, and signing out forgets them.
    await openSettings(page)
    await page.click('.settings__nav .nav-item', { text: /^Model providers$/ })
    await page.click('.provider-row', { text: /^Eaon Lite/ })
    await page.find('.provider-account__label', { text: /^Signed in to GitHub$/ })
    await page.find('.provider-account__sub', { text: /^@octo-e2e$/ })
    await s.shot(page, 'github-settings')
    await page.click('.provider-account button', { text: /^Sign out$/ })
    await page.find('.provider-detail__section button', { text: /^Sign in with GitHub$/ })
    assert.equal((await page.eval(() => window.api.githubAccount.status())).signedIn, false)
  } finally {
    github.close()
  }
})
