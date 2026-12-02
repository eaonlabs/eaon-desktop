import { afterEach, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Notification } from 'electron'
import '../src/main/agent/sources'
import { store } from '../src/main/store'
import { createWorkersService, type WorkersOverrides, type WorkersService } from '../src/main/features/workers/service'
import { htmlUrl, lookAtTrigger, triggerError, type TriggerLookDeps, type TriggerReading } from '../src/main/features/workers/triggers'
import type { RunAgent } from '../src/main/features/workers/runner'
import type { FeatureContext } from '../src/main/features/types'
import { githubRepo, hitMail, MAX_HITS_PER_LOOK, newHits, normalizeTriggers, triggerDraft, triggerText, TRIGGER_EVERY_MS, type TriggerHit, type WorkerTrigger } from '@shared/workerTriggers'
import type { WorkerDraft } from '@shared/workers'
import type { StreamRequest } from '@shared/types'

/**
 * Triggers: what in the user's tools wakes a worker. The parts that need no
 * network (reading what the user typed, telling new from seen) and the looks
 * themselves against stand-ins for `gh` and Linear, then the engine handing
 * each new event to a task thread of its own, once.
 */

const hit = (id: string, at: number, event: TriggerHit['event'] = 'pr_opened'): TriggerHit => ({ id, event, title: id, url: `https://github.com/acme/web/pull/${id}`, by: 'sam', body: '', at })

test('a repository is read from what people paste: owner/name, its address, a clone URL', () => {
  assert.equal(githubRepo('acme/web'), 'acme/web')
  assert.equal(githubRepo('https://github.com/acme/web'), 'acme/web')
  assert.equal(githubRepo('https://github.com/acme/web/pulls?q=is%3Aopen'), 'acme/web')
  assert.equal(githubRepo('git@github.com:acme/web.git'), 'acme/web')
  assert.equal(githubRepo('acme'), null)
  assert.equal(githubRepo('https://gitlab.com/acme/web'), null)
})

test('a trigger the user sets up is checked: a source, at least one event, a repo or team', () => {
  assert.deepEqual(triggerDraft({ source: 'github', target: 'acme/web', events: [] }, 1, 't'), { error: 'Pick at least one thing that should wake it.' })
  assert.match((triggerDraft({ source: 'github', target: 'nope', events: ['pr_opened'] }, 1, 't') as { error: string }).error, /owner\/name/)
  assert.match((triggerDraft({ source: 'linear', target: '', events: ['issue_created'] }, 1, 't') as { error: string }).error, /which team/)
  const made = triggerDraft({ source: 'github', target: 'https://github.com/acme/web', events: ['pr_opened', 'pr_opened', 'issue_assigned'], note: ' Review it. ' }, 50, 't1')
  assert.ok('trigger' in made)
  assert.deepEqual(made.trigger.events, ['pr_opened'], 'events from the other source are dropped, and doubles')
  assert.equal(made.trigger.target, 'acme/web')
  assert.equal(made.trigger.note, 'Review it.')
  assert.equal(made.trigger.since, 50)
  const linear = triggerDraft({ source: 'linear', target: 'eng', events: ['issue_assigned', 'issue_created'] }, 1, 't2')
  assert.ok('trigger' in linear && linear.trigger.target === 'ENG')
  assert.equal(triggerText((linear as { trigger: WorkerTrigger }).trigger), 'Linear: issues assigned to you, new issues in ENG')
  assert.deepEqual(normalizeTriggers([{ id: 'x', source: 'github', target: 'a/b', events: ['nope'] }, null, { id: 'y', source: 'jira' }]), [])
})

test('only what is new counts: after the trigger was made, not seen before, oldest first, a few at a time', () => {
  const trigger = { since: 100, seen: ['pr:2'], events: ['pr_opened' as const] }
  const found = [hit('pr:1', 90), hit('pr:2', 120), hit('pr:4', 140), hit('pr:3', 130), hit('pr:3', 131), hit('issue:5', 150, 'issue_opened')]
  const { hits, seen } = newHits(trigger, found)
  assert.deepEqual(
    hits.map((h) => h.id),
    ['pr:3', 'pr:4'],
    'older than the trigger, seen already, another event, and a double are left out'
  )
  assert.deepEqual(seen, ['pr:2', 'pr:3', 'pr:4'])
  const many = Array.from({ length: 9 }, (_, i) => hit(`pr:${10 + i}`, 200 + i))
  assert.equal(newHits({ since: 0, seen: [], events: ['pr_opened'] }, many).hits.length, MAX_HITS_PER_LOOK)
  const mail = hitMail({ source: 'github', target: 'acme/web', note: 'Review it and comment.' }, { ...hit('pr:3', 130), title: 'Fix login', body: 'It broke.' })
  assert.equal(mail.title, 'A pull request was opened: Fix login')
  assert.match(mail.text, /A pull request was opened on acme\/web by sam: Fix login\nhttps:\/\/github\.com\/acme\/web\/pull\/pr:3\n\nIt broke\.\n\nWhat the user wants done with it: Review it and comment\./)
})

test('a look at GitHub asks only what its events need, through the user’s gh', async () => {
  const asked: string[] = []
  const deps: TriggerLookDeps = {
    gh: async (path) => {
      asked.push(path.split('?')[0])
      if (path.startsWith('repos/acme/web/pulls')) return [{ number: 7, title: 'Add dark mode', html_url: 'https://github.com/acme/web/pull/7', user: { login: 'ana' }, body: 'x'.repeat(2000), created_at: '2026-11-24T10:00:00Z' }]
      if (path.startsWith('repos/acme/web/issues'))
        return [
          { number: 8, title: 'Crash on save', html_url: 'https://github.com/acme/web/issues/8', user: { login: 'bo' }, body: 'Steps…', created_at: '2026-11-24T10:05:00Z' },
          { number: 7, title: 'Add dark mode', pull_request: {}, created_at: '2026-11-24T10:00:00Z' }
        ]
      if (path.startsWith('repos/acme/web/notifications'))
        return [
          { id: '1', reason: 'review_requested', updated_at: '2026-11-24T10:10:00Z', subject: { title: 'Add dark mode', url: 'https://api.github.com/repos/acme/web/pulls/7' } },
          { id: '2', reason: 'subscribed', updated_at: '2026-11-24T10:11:00Z', subject: { title: 'Other', url: 'https://api.github.com/repos/acme/web/issues/9' } }
        ]
      if (path.startsWith('repos/acme/web/actions/runs'))
        return { workflow_runs: [{ id: 99, name: 'CI', head_branch: 'main', display_title: 'Bump deps', html_url: 'https://github.com/acme/web/actions/runs/99', actor: { login: 'ci' }, updated_at: '2026-11-24T10:20:00Z' }] }
      throw new Error(`unexpected ${path}`)
    },
    linear: async () => {
      throw new Error('not asked')
    }
  }
  const trigger = (triggerDraft({ source: 'github', target: 'acme/web', events: ['pr_opened', 'issue_opened', 'review_requested', 'ci_failed'] }, 0, 't') as { trigger: WorkerTrigger }).trigger
  const reading = await lookAtTrigger(trigger, deps)
  assert.ok(reading.ok)
  assert.deepEqual(asked, ['repos/acme/web/pulls', 'repos/acme/web/issues', 'repos/acme/web/notifications', 'repos/acme/web/actions/runs'])
  const found = (reading as Extract<TriggerReading, { ok: true }>).found
  assert.deepEqual(
    found.map((f) => `${f.event} ${f.id}`),
    ['pr_opened pr:acme/web#7', 'issue_opened issue:acme/web#8', 'review_requested review:acme/web#7', 'ci_failed run:acme/web:99'],
    'a pull request in the issues list, and a notification of another kind, are left out'
  )
  assert.equal(found[0].body.length, 1501, 'a long body is cut')
  assert.equal(found[2].url, 'https://github.com/acme/web/pull/7')

  const onlyPrs = await lookAtTrigger({ ...trigger, events: ['pr_opened'] }, deps)
  assert.ok(onlyPrs.ok)
  assert.equal(asked.filter((p) => p.endsWith('/issues')).length, 1, 'an event not asked for is not looked at')
  assert.equal(htmlUrl('https://api.github.com/repos/a/b/issues/3'), 'https://github.com/a/b/issues/3')
  assert.equal(triggerError(new Error('spawn gh ENOENT'), 'github'), 'GitHub CLI (gh) isn’t installed on this computer.')
  assert.match(triggerError(new Error('gh: HTTP 404: Not Found'), 'github'), /can’t find that repository/)
  const failed = await lookAtTrigger(trigger, { ...deps, gh: async () => Promise.reject(new Error('To get started with GitHub CLI, please run:  gh auth login')) })
  assert.deepEqual(failed, { ok: false, summary: 'GitHub CLI isn’t signed in: run gh auth login in a terminal.' })
})

test('a look at Linear reads issues assigned to the user, in one team when it names one, and new issues in a team', async () => {
  const queries: { query: string; variables?: Record<string, unknown> }[] = []
  const issue = (identifier: string, team: string, at: string) => ({ id: identifier, identifier, title: `Issue ${identifier}`, description: 'Do it', url: `https://linear.app/x/issue/${identifier}`, createdAt: at, updatedAt: at, creator: { name: 'Kim' }, team: { key: team } })
  const deps: TriggerLookDeps = {
    gh: async () => [],
    linear: async <T,>(query: string, variables?: Record<string, unknown>) => {
      queries.push({ query, variables })
      if (query.includes('assignedIssues')) return { viewer: { assignedIssues: { nodes: [issue('ENG-1', 'ENG', '2026-11-24T10:00:00Z'), issue('OPS-2', 'OPS', '2026-11-24T10:00:00Z')] } } } as T
      return { issues: { nodes: [issue('ENG-3', 'ENG', '2026-11-24T11:00:00Z')] } } as T
    }
  }
  const trigger = (triggerDraft({ source: 'linear', target: 'ENG', events: ['issue_assigned', 'issue_created'] }, Date.parse('2026-11-24T09:00:00Z'), 't') as { trigger: WorkerTrigger }).trigger
  const reading = await lookAtTrigger(trigger, deps)
  assert.ok(reading.ok)
  assert.deepEqual(
    (reading as Extract<TriggerReading, { ok: true }>).found.map((f) => f.id),
    ['linear:issue_assigned:ENG-1', 'linear:issue_created:ENG-3']
  )
  assert.deepEqual(queries[1].variables, { key: 'ENG', since: '2026-11-24T09:00:00.000Z' })
})

/* ---------------------------------------------------------------- the engine */

let service: WorkersService | null = null

beforeEach(() => {
  store.setJson('workers.json', [])
  const settings = store.getSettings()
  store.patchSettings({ work: { ...settings.work, defaultFolder: mkdtempSync(join(tmpdir(), 'eaon-triggers-')) } })
  Notification.supported = false
})

afterEach(async () => {
  service?.stop()
  await service?.engine.whenIdle()
  service = null
  await store.flushWrites()
})

const context = (): FeatureContext =>
  ({
    ipcMain: { handle: () => {} },
    getWindow: () => null,
    send: () => {},
    emitStream: () => {}
  }) as unknown as FeatureContext

function start(overrides: WorkersOverrides) {
  const requests: StreamRequest[] = []
  const runAgent: RunAgent = async (request, emit) => {
    requests.push(structuredClone(request))
    emit({ type: 'delta', messageId: request.messageId, text: 'On it.' })
    return { text: 'On it.', usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 } }
  }
  service = createWorkersService(context(), { runAgent, startDelayMs: 60_000, ...overrides })
  service.start()
  service.engine.start()
  return { engine: service.engine, requests }
}

const draft = (name: string): WorkerDraft => ({ name, color: '#3E86C6', personality: 'Calm.', purpose: 'Reviews pull requests', model: { providerId: 'ollama', modelId: 'fake' } })

async function until(check: () => boolean, timeout = 8000): Promise<void> {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeout) throw new Error('timed out waiting')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

test('each new event wakes the worker in a task thread of its own, once; a failed look says why', async () => {
  let clock = Date.parse('2026-11-24T10:00:00Z')
  let found: TriggerHit[] = []
  let ok = true
  const looks: string[] = []
  const { engine, requests } = start({
    now: () => clock,
    pollTrigger: async (_worker, trigger) => {
      looks.push(trigger.target)
      return ok ? { ok: true, found, summary: 'Nothing yet' } : { ok: false, summary: 'GitHub CLI isn’t signed in: run gh auth login in a terminal.' }
    }
  })
  const reviewer = engine.save(draft('Rex'))
  const trigger = engine.addTrigger(reviewer.id, { source: 'github', target: 'acme/web', events: ['pr_opened'], note: 'Review it and leave comments.' })
  await until(() => looks.length === 1)
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(requests.length, 0, 'nothing there yet')

  found = [hit('pr:acme/web#7', clock + 1000), hit('pr:acme/web#6', clock - 1000)]
  clock += TRIGGER_EVERY_MS
  engine.tick()
  await until(() => requests.length === 1)
  await engine.whenIdle()
  const worker = engine.list()[0]
  const task = worker.threads.find((t) => t.kind === 'task')
  assert.ok(task, 'the pull request got a thread of its own')
  assert.equal(task.title, 'A pull request was opened: pr:acme/web#7')
  assert.equal(requests[0].workerThreadId, task.id)
  const woke = requests[0].history.at(-1)!.parts.map((p) => ('text' in p ? p.text : '')).join('')
  assert.match(woke, /What the user wants done with it: Review it and leave comments\./)
  assert.equal(worker.triggers?.[0].fires, 1, 'the older pull request, from before the trigger, is not handed over')

  // The same pull request at the next look: not again.
  clock += TRIGGER_EVERY_MS
  engine.tick()
  await until(() => looks.length === 3)
  await engine.whenIdle()
  assert.equal(requests.length, 1)

  // A failed look is kept on the trigger, for its row to show.
  ok = false
  clock += TRIGGER_EVERY_MS
  engine.tick()
  await until(() => looks.length === 4)
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.deepEqual(engine.list()[0].triggers?.[0].last, { at: clock, ok: false, summary: 'GitHub CLI isn’t signed in: run gh auth login in a terminal.' })

  // Off, it isn't looked at; back on, only what happens from then counts.
  engine.updateTrigger(reviewer.id, trigger.id, { enabled: false })
  clock += TRIGGER_EVERY_MS
  engine.tick()
  await new Promise((resolve) => setTimeout(resolve, 30))
  assert.equal(looks.length, 4)
  const back = engine.updateTrigger(reviewer.id, trigger.id, { enabled: true })
  assert.equal(back.since, clock)
  engine.removeTrigger(reviewer.id, trigger.id)
  assert.deepEqual(engine.list()[0].triggers, [])
})

test('what is assigned in Linear at the first look was there already; only a later assignment wakes the worker', async () => {
  let clock = Date.parse('2026-11-24T10:00:00Z')
  let found: TriggerHit[] = [hit('linear:issue_assigned:ENG-1', clock + 5, 'issue_assigned')]
  const { engine, requests } = start({ now: () => clock, pollTrigger: async () => ({ ok: true, found, summary: '' }) })
  const worker = engine.save(draft('Lin'))
  engine.addTrigger(worker.id, { source: 'linear', target: '', events: ['issue_assigned'] })
  await until(() => engine.list()[0].triggers?.[0].last !== null)
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(requests.length, 0)
  found = [...found, hit('linear:issue_assigned:ENG-2', clock + TRIGGER_EVERY_MS, 'issue_assigned')]
  clock += TRIGGER_EVERY_MS
  engine.tick()
  await until(() => requests.length === 1)
  await engine.whenIdle()
  assert.equal(engine.list()[0].threads.filter((t) => t.kind === 'task').length, 1)
})
