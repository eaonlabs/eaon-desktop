import { test } from 'node:test'
import assert from 'node:assert/strict'
import { answerOf, clipWords } from '@shared/workers'
import { answerLine } from '../src/main/features/workers/runner'

/**
 * The user answering a worker's question shows in the thread as an answer —
 * the question, then Approved/Declined or what they wrote — never as the
 * line the model reads ("[Answer to …] Approved: … You may now make exactly
 * that call once."), which used to fill the user's own bubble.
 */

test('a quoted question is cut at a word, never mid-word', () => {
  const question = 'The safety check stopped me typing the post body into Hugging Face. It looks like a false alarm: the text has no password or key.'
  const cut = clipWords(question, 120)
  assert.ok(cut.length <= 120)
  assert.match(cut, /…$/)
  assert.doesNotMatch(cut, /passwor…$/)
  assert.equal(clipWords('Short one?', 120), 'Short one?')
})

test('the model still reads the question with the answer, and approval once', () => {
  assert.equal(answerLine({ text: 'Porto', answer: { question: 'Which city?' } }), '[Answer to "Which city?"] Porto')
  assert.equal(answerLine({ text: '', answer: { question: 'Which city?' } }), '[Answer to "Which city?"] (no answer)')
  assert.equal(
    answerLine({ text: '', answer: { question: 'Can I post it?', approved: true, action: 'Type the request into the new discussion (public once published)' } }),
    '[Answer to "Can I post it?"] Approved: Type the request into the new discussion (public once published). You may now make exactly that call once.'
  )
  assert.equal(answerLine({ text: 'no way', answer: { question: 'Wipe it?', approved: false, action: 'Wipe x' } }), '[Answer to "Wipe it?"] Declined: Wipe x — no way.')
})

test('the thread reads new answers from their fields, and old ones back out of their text', () => {
  assert.deepEqual(answerOf({ text: 'Signed in, post it', answer: { question: 'Sign in first?' } }), { question: 'Sign in first?', said: 'Signed in, post it' })
  assert.equal(answerOf({ text: 'Just a message' }), null)
  // As Eaon wrote them before: the question cut at 120 characters, wherever that fell.
  const old = answerOf({
    text: '[Answer to "The safety check stopped me typing the post body into Hugging Face. It looks like a false alarm: the text has no passwor"] Approved: Type the Eaon Code request text into the new Hugging Face discussion (public once published) You may now make exactly that call once.'
  })
  assert.equal(old?.approved, true)
  assert.equal(old?.action, 'Type the Eaon Code request text into the new Hugging Face discussion (public once published)')
  assert.equal(old?.said, '')
  assert.match(old!.question, /no…$/)
  const declined = answerOf({ text: '[Answer to "Wipe it?"] Declined: Wipe x — no way' })
  assert.deepEqual(declined, { question: 'Wipe it?', approved: false, action: 'Wipe x', said: 'no way' })
  assert.deepEqual(answerOf({ text: '[Answer to "Which city?"] Porto' }), { question: 'Which city?', said: 'Porto' })
})
