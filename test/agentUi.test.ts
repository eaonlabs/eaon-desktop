import { test } from 'node:test'
import assert from 'node:assert/strict'

/**
 * The agent UI's logic that isn't drawing: notices stacking rather than
 * replacing each other, and which chats are waiting on the user (the Running
 * pill and the away card both read it).
 */

const g = globalThis as unknown as Record<string, unknown>
g.window = {
  api: {},
  addEventListener: () => {},
  matchMedia: () => ({ matches: false, addEventListener: () => {} })
}
g.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} }

test('notices stack, newest in front; dismissing the front one brings the next forward', async () => {
  const { notify, useNotice } = await import('../src/renderer/src/components/Notice')
  useNotice.setState({ notices: [], notice: null })
  notify('Copied the link')
  notify('Couldn’t open the folder', 'error')
  notify('Saved')
  assert.deepEqual(
    useNotice.getState().notices.map((n) => n.text),
    ['Saved', 'Couldn’t open the folder', 'Copied the link']
  )
  assert.equal(useNotice.getState().notice?.text, 'Saved', 'the front one is the newest')

  useNotice.getState().dismiss()
  assert.equal(useNotice.getState().notice?.text, 'Couldn’t open the folder', 'the one behind comes forward')
  assert.equal(useNotice.getState().notice?.tone, 'error')

  // A specific one can go from anywhere in the stack.
  const copied = useNotice.getState().notices.find((n) => n.text === 'Copied the link')!
  useNotice.getState().dismiss(copied.id)
  assert.deepEqual(useNotice.getState().notices.map((n) => n.text), ['Couldn’t open the folder'])
})

test('the same notice again comes forward instead of stacking, and only four are kept', async () => {
  const { notify, useNotice } = await import('../src/renderer/src/components/Notice')
  useNotice.setState({ notices: [], notice: null })
  notify('Copied')
  notify('Saved')
  notify('Copied')
  assert.deepEqual(useNotice.getState().notices.map((n) => n.text), ['Copied', 'Saved'])
  for (const text of ['a', 'b', 'c', 'd', 'e']) notify(text)
  assert.deepEqual(useNotice.getState().notices.map((n) => n.text), ['e', 'd', 'c', 'b'])
  useNotice.getState().dismiss()
  useNotice.getState().dismiss()
  useNotice.getState().dismiss()
  useNotice.getState().dismiss()
  assert.equal(useNotice.getState().notice, null, 'none left')
})

test('a chat waits on the user for an approval or a question, found by the message it holds up', async () => {
  const { chatsNeedingYou } = await import('../src/renderer/src/components/agentUi/agentRuns')
  const chats = [
    { id: 'c1', messages: [{ id: 'm1' }] },
    { id: 'c2', messages: [{ id: 'm2' }] },
    { id: 'c3', messages: [{ id: 'm3' }] }
  ] as never
  const approval = (messageId: string, summary?: string) => ({ requestId: `r-${messageId}`, messageId, tool: 'run_command', input: {}, summary })
  const needs = chatsNeedingYou({
    chats,
    // c3's reply is running under a message id not yet in its transcript.
    runs: { c3: 'm3-live' },
    pendingApproval: approval('m1', 'npm install'),
    approvalQueue: [approval('m1', 'second ask, same chat')],
    pendingQuestions: [
      { requestId: 'q', messageId: 'm3-live', questions: [{ header: 'Stack', question: 'Kafka or SQS?', options: [] }] }
    ]
  } as never)
  assert.deepEqual([...needs.entries()], [
    ['c1', 'Approve: npm install'],
    ['c3', 'Asks: Kafka or SQS?']
  ])
  assert.equal(needs.has('c2'), false, 'a chat asking nothing isn’t listed')
})
