import { test } from 'node:test'
import assert from 'node:assert/strict'
import { livePhrase, pluginLine, pluginSteps, renderPhrase } from '../src/renderer/src/components/chat/pluginSteps'
import { liveStep, stepSummary, type StepCall } from '../src/renderer/src/components/chat/workLog'

/** A plugin call's line says what it did in its app, not "Used 1 plugin tool". */

const said = (name: string, input: Record<string, unknown> = {}): string => {
  const steps = pluginSteps(name, input)
  assert.ok(steps, `${name} is a plugin call`)
  return steps.map((s) => renderPhrase(s.phrase, 1)).join(' + ')
}
const app = (name: string, input: Record<string, unknown> = {}): string | undefined => pluginSteps(name, input)?.[0]?.app?.name
const via = (tool: string, args: Record<string, unknown> = {}): Record<string, unknown> => ({ name: `Composio/${tool}`, arguments: args })

test('Composio-style Gmail and Calendar slugs read as short actions', () => {
  assert.equal(said('use_plugin_tool', via('GMAIL_FETCH_EMAILS', { query: 'from:pcbway' })), 'Searched Gmail')
  assert.equal(app('use_plugin_tool', via('GMAIL_FETCH_EMAILS')), 'Gmail')
  assert.equal(pluginSteps('use_plugin_tool', via('GMAIL_FETCH_EMAILS', { query: 'from:pcbway' }))![0].detail, 'from:pcbway')
  assert.equal(said('use_plugin_tool', via('GMAIL_SEND_EMAIL')), 'Sent an email')
  assert.equal(said('use_plugin_tool', via('GMAIL_CREATE_EMAIL_DRAFT')), 'Drafted an email')
  assert.equal(said('use_plugin_tool', via('GMAIL_REPLY_TO_THREAD')), 'Replied to an email')
  assert.equal(said('use_plugin_tool', via('GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID')), 'Read an email')
  assert.equal(said('use_plugin_tool', via('GMAIL_MOVE_TO_TRASH')), 'Trashed an email')
  assert.equal(said('use_plugin_tool', via('GMAIL_ADD_LABEL_TO_EMAIL')), 'Labeled an email')
  assert.equal(said('use_plugin_tool', via('GMAIL_LIST_LABELS')), 'Checked your labels')
  assert.equal(said('use_plugin_tool', via('GMAIL_GET_PROFILE')), 'Checked your account')
  assert.equal(said('use_plugin_tool', via('GOOGLECALENDAR_CREATE_EVENT')), 'Added an event')
  assert.equal(app('use_plugin_tool', via('GOOGLECALENDAR_CREATE_EVENT')), 'Google Calendar')
  assert.equal(said('use_plugin_tool', via('GOOGLECALENDAR_EVENTS_LIST')), 'Checked your calendar')
  assert.equal(said('use_plugin_tool', via('GOOGLECALENDAR_FIND_FREE_SLOTS')), 'Checked your availability')
  assert.equal(said('use_plugin_tool', via('GOOGLECALENDAR_QUICK_ADD')), 'Added an event')
  assert.equal(said('use_plugin_tool', via('GOOGLECALENDAR_DELETE_EVENT')), 'Deleted an event')
  // Arguments sent as a JSON string still give the detail.
  assert.equal(pluginSteps('use_plugin_tool', { name: 'GMAIL_FETCH_EMAILS', arguments: '{"query":"invoice"}' })![0].detail, 'invoice')
})

test('a lone app server names the app; its tools read in its words', () => {
  assert.equal(said('mcp__claude_ai_Gmail__search_threads'), 'Searched Gmail')
  assert.equal(said('mcp__claude_ai_Gmail__create_draft'), 'Drafted an email')
  assert.equal(said('mcp__claude_ai_Gmail__send_message'), 'Sent an email')
  assert.equal(said('mcp__claude_ai_Google_Calendar__create_event'), 'Added an event')
  assert.equal(said('slack__send_message'), 'Sent a message')
  assert.equal(said('slack__SLACK_SEND_MESSAGE_TO_CHANNEL'), 'Sent a message')
  assert.equal(said('github__create_issue'), 'Created an issue')
  assert.equal(said('github__list_repository_issues'), 'Checked your issues')
  assert.equal(said('notion__search'), 'Searched Notion')
  assert.equal(pluginSteps('notion__search', {})![0].app?.logo, 'notion.svg')
  assert.equal(said('use_plugin_tool', { name: 'Linear/create_comment' }), 'Added a comment')
  // A name that says too little still names the app.
  assert.equal(said('notion__frobnicate'), 'Used Notion')
})

test("an aggregator's own tools: lookups, sign-in checks, and one call that runs several", () => {
  const looked = pluginSteps('plugin_tools', { name: 'Composio/GMAIL_FETCH_EMAILS' })!
  assert.equal(renderPhrase(looked[0].phrase, 1), 'Looked up Gmail tools')
  assert.equal(looked[0].lookup, true)
  assert.equal(renderPhrase(pluginSteps('plugin_tools', {})![0].phrase, 1), 'Looked up your plugins')
  assert.equal(said('composio__COMPOSIO_GET_TOOL_SCHEMAS', { tool_slugs: ['GOOGLECALENDAR_CREATE_EVENT'] }), 'Looked up Calendar tools')
  assert.equal(said('composio__COMPOSIO_MANAGE_CONNECTIONS', { toolkits: ['gmail'] }), 'Checked Gmail access')
  const several = pluginSteps('composio__COMPOSIO_MULTI_EXECUTE_TOOL', {
    tools: [
      { tool_slug: 'GMAIL_FETCH_EMAILS', arguments: { query: 'pcbway' } },
      { tool_slug: 'GOOGLECALENDAR_CREATE_EVENT', arguments: { summary: 'Call PCBway' } }
    ]
  })!
  assert.deepEqual(several.map((s) => renderPhrase(s.phrase, 1)), ['Searched Gmail', 'Added an event'])
  assert.deepEqual(several.map((s) => s.app?.name), ['Gmail', 'Google Calendar'])
})

test('not a plugin call: built-in tools and Eaon’s own server under Claude', () => {
  assert.equal(pluginSteps('read_file', { path: 'a.ts' }), null)
  assert.equal(pluginSteps('mcp__eaon__read_file', { path: 'a.ts' }), null)
  assert.equal(pluginSteps('message_worker', {}), null)
})

test('a run of plugin calls is one short line, counted, with lookups left off', () => {
  const step = (name: string, input: Record<string, unknown>, status: StepCall['status'] = 'done'): StepCall => ({
    name,
    status,
    target: '',
    label: name,
    plugin: pluginSteps(name, input)
  })
  const lookup = step('plugin_tools', { name: 'Composio/GMAIL_FETCH_EMAILS' })
  const search = step('use_plugin_tool', via('GMAIL_FETCH_EMAILS'))
  const draft = step('use_plugin_tool', via('GMAIL_CREATE_EMAIL_DRAFT'))
  const event = step('use_plugin_tool', via('GOOGLECALENDAR_CREATE_EVENT'))
  assert.equal(stepSummary([lookup]).text, 'Looked up Gmail tools')
  assert.equal(stepSummary([lookup, search]).text, 'Searched Gmail')
  assert.equal(stepSummary([search, search]).text, 'Searched Gmail 2 times')
  assert.equal(stepSummary([search, draft]).text, 'Searched Gmail and drafted an email')
  assert.equal(stepSummary([event, event]).text, 'Added 2 events')
  assert.equal(stepSummary([search, draft, event]).text, 'Searched Gmail, drafted an email and 1 other step')
  assert.deepEqual(stepSummary([search, event]).apps.map((a) => a.name), ['Gmail', 'Google Calendar'])
  assert.deepEqual(stepSummary([search]).apps, [{ name: 'Gmail', logo: 'gmail.svg' }])
  // Mixed with a built-in call: the line still says both, and shows no app logo.
  const read: StepCall = { name: 'read_file', status: 'done', target: 'a.ts', label: 'Read' }
  assert.equal(stepSummary([read, search]).text, 'Read 1 file and searched Gmail')
  assert.deepEqual(stepSummary([read, search]).apps, [])
  // A refused send didn't happen.
  assert.equal(stepSummary([step('use_plugin_tool', via('GMAIL_SEND_EMAIL'), 'denied')]).text, 'Tried to use Gmail')
  // While it runs, the line says what it is doing.
  assert.equal(liveStep({ ...search, status: 'running' }), 'Searching Gmail')
  assert.equal(livePhrase(pluginSteps('use_plugin_tool', via('GMAIL_CREATE_EMAIL_DRAFT'))![0].phrase), 'Drafting an email')
  assert.equal(pluginLine([{ status: 'done', plugin: search.plugin! }]).text, 'Searched Gmail')
})
