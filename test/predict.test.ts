import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  cleanPrediction,
  consumePrediction,
  currentSentence,
  fromHistory,
  historyOf,
  learnMessage,
  predictPrompt,
  shouldPredict,
  trimPrediction,
  PREDICT_HISTORY_MAX,
  PREDICT_MAX_WORDS
} from '../src/shared/predict'
import { fastModelOf, pickPredictModel, predictNext, requestOf, type PredictDeps } from '../src/main/features/predict'
import type { AskRequest } from '../src/main/agent/askModel'
import type { ModelInfo, Provider, Settings } from '../src/shared/types'

/**
 * Predictive text (shared/predict.ts, main/features/predict.ts): the next
 * few words of a message, from the messages sent before or a small model,
 * shown in grey and taken with Tab.
 */

test('it predicts only for a line of words with enough typed', () => {
  assert.equal(shouldPredict('hi'), false)
  assert.equal(shouldPredict('can you'), true)
  assert.equal(shouldPredict('/model son'), false, 'a command is picked from its menu')
  assert.equal(shouldPredict('look at @src'), false, 'nor is a mention')
  assert.equal(shouldPredict('open src/app'), false, 'nor a path')
  assert.equal(shouldPredict('first line\n'), false, 'a fresh line has nothing to go on')
})

test('typing what was predicted keeps the rest; anything else drops it', () => {
  assert.equal(consumePrediction(' the login bug', ' th'), 'e login bug')
  assert.equal(consumePrediction(' the login bug', ' the login bug'), null, 'all of it typed: nothing left')
  assert.equal(consumePrediction(' the login bug', ' a'), null)
  assert.equal(consumePrediction(' the login bug', ''), ' the login bug')
})

test('sent messages are kept newest first, once each, without commands or scraps', () => {
  let history: string[] = []
  history = learnMessage(history, 'fix the failing tests please')
  history = learnMessage(history, 'commit and push')
  history = learnMessage(history, 'fix the failing tests please')
  history = learnMessage(history, '/model')
  history = learnMessage(history, 'ok')
  assert.deepEqual(history, ['fix the failing tests please', 'commit and push'])
  const many = Array.from({ length: PREDICT_HISTORY_MAX + 20 }, (_, i) => `message number ${i}`)
  assert.equal(many.reduce(learnMessage, [] as string[]).length, PREDICT_HISTORY_MAX)
  assert.deepEqual(historyOf(['a message', 3, null, 'another one']), ['a message', 'another one'])
  assert.deepEqual(historyOf('nope'), [])
})

test('a message sent before finishes one that starts the same way', () => {
  const history = ['commit and push to a new branch', 'can you review the pull request', 'can you fix the login redirect']
  assert.equal(fromHistory(history, 'can you fix'), ' the login redirect')
  assert.equal(fromHistory(history, 'Commit and'), ' push to a new branch', 'whatever the case typed')
  assert.equal(fromHistory(history, 'deploy it'), null)
})

test('a half-typed word is finished from the words sent most often', () => {
  const history = ['refactor the store', 'please refactor that', 'reflow the text']
  assert.equal(fromHistory(history, 'can you refa'), 'ctor')
  assert.equal(fromHistory(['Refactor it', 'Refactor that'], 'please refa'), 'ctor', 'in the case it was written')
  assert.equal(fromHistory(['reflow once'], 'can you refl'), null, 'a word seen once is not enough')
})

test('a prediction is cut to a few whole words on one line', () => {
  assert.equal(trimPrediction(' one two\nthree'), ' one two')
  const long = ` ${Array.from({ length: 20 }, (_, i) => `w${i}`).join(' ')}`
  assert.equal(trimPrediction(long)?.trim().split(' ').length, PREDICT_MAX_WORDS)
  assert.equal(trimPrediction('   '), null)
})

test('the sentence the caret is in', () => {
  assert.equal(currentSentence('Looks good. Can you fix th'), 'Can you fix th')
  assert.equal(currentSentence('Thanks! '), '')
  assert.equal(currentSentence('one\ntwo three'), 'two three')
  assert.equal(currentSentence('no stop here'), 'no stop here')
})

test('the model’s sentence, minus what is typed, is what shows', () => {
  const ask = (text: string, raw: string): string | null => cleanPrediction(raw, text, currentSentence(text))
  assert.equal(ask('Can you fix the lo', 'Can you fix the login redirect'), 'gin redirect')
  assert.equal(ask('Can you fix the', 'Can you fix the login redirect'), ' login redirect')
  assert.equal(ask('Can you fix the ', 'Can you fix the login redirect'), 'login redirect', 'the space is already typed')
  assert.equal(ask('can you  fix the', '"Can you fix the tests"'), ' tests', 'spacing and quotes aside')
  assert.equal(ask('Can you fix the lo', 'Sure, I can fix that.'), null, 'an answer to the message is not a prediction')
  assert.equal(ask('Can you fix the', 'Can you fix the'), null, 'nothing added')
  assert.equal(ask('Looks good. ', 'Now run the tests'), 'Now run the tests', 'a new sentence')
  assert.equal(ask('Looks good.', 'Now run the tests'), ' Now run the tests')
  assert.equal(ask('Can you fix the', '<think>hmm</think>\nCan you fix the build'), ' build')
})

test('the request names where the message goes and carries the conversation', () => {
  const { system, prompt, sentence } = predictPrompt({ surface: 'ade', text: 'Done. Now add te', context: ['assistant: I fixed the parser'], to: 'claude' })
  assert.equal(sentence, 'Now add te')
  assert.match(system, /predictive text/)
  assert.match(prompt, /coding agent/)
  assert.match(prompt, /I fixed the parser/)
  assert.match(prompt, /Now add te/)
})

const model = (id: string, extra: Partial<ModelInfo> = {}): ModelInfo => ({ id, label: id, providerId: 'p', ...extra })
const provider = (id: string, extra: Partial<Provider>): Provider => ({
  id,
  name: id,
  kind: 'openai',
  baseUrl: '',
  hasKey: true,
  enabled: true,
  models: [],
  builtIn: true,
  local: false,
  fallbackCount: 0,
  ...extra
})
const settingsWith = (predict: Partial<Settings['predict']> = {}, selectedProviderId: string | null = null): Settings =>
  ({ predict: { enabled: true, useModel: true, providerId: null, modelId: null, ...predict }, selectedProviderId }) as Settings

test('Automatic picks a small, fast text model from a signed-in provider, Chat’s own first', () => {
  assert.equal(fastModelOf({ models: [model('gpt-5'), model('gpt-5-mini', { reasoning: true }), model('gpt-4.1-mini'), model('gpt-4o-mini-tts')] }), 'gpt-4.1-mini')
  assert.equal(fastModelOf({ models: [model('claude-opus-5-5'), model('claude-haiku-5-5')] }), 'claude-haiku-5-5')
  assert.equal(fastModelOf({ models: [model('gpt-5')] }), null)

  const anthropic = provider('anthropic', { kind: 'anthropic', models: [model('claude-haiku-5-5')] })
  const openai = provider('openai', { models: [model('gpt-5-mini')] })
  const unsigned = provider('groq', { hasKey: false, models: [model('llama-3.1-8b-instant')] })
  const agent = provider('claude-agent', { kind: 'claude-agent', models: [model('haiku')] })
  const local = provider('ollama', { kind: 'ollama', local: true, hasKey: false, models: [model('qwen-mini')] })
  const eaon = provider('eaon-gateway', { category: 'eaon', models: [model('flash')] })

  assert.deepEqual(pickPredictModel([anthropic, openai], settingsWith({}, 'openai')), { providerId: 'openai', modelId: 'gpt-5-mini' })
  assert.deepEqual(pickPredictModel([anthropic, openai], settingsWith()), { providerId: 'anthropic', modelId: 'claude-haiku-5-5' })
  assert.equal(pickPredictModel([unsigned, agent, local, eaon], settingsWith({}, 'claude-agent')), null, 'none it may pick for you')
  assert.deepEqual(pickPredictModel([agent], settingsWith({ providerId: 'claude-agent', modelId: 'haiku' })), { providerId: 'claude-agent', modelId: 'haiku' }, 'but any can be picked by hand')
  assert.equal(pickPredictModel([anthropic], settingsWith({ useModel: false })), null)
})

test('a request from a renderer is checked', () => {
  assert.equal(requestOf(null), null)
  assert.equal(requestOf({ surface: 'mail', key: 'k', text: 'hello there' }), null)
  assert.equal(requestOf({ surface: 'chat', key: '', text: 'hello there' }), null)
  assert.deepEqual(requestOf({ surface: 'chat', key: 'k', text: 'hello there', context: ['user: hi', 4], to: ' ' }), { surface: 'chat', key: 'k', text: 'hello there', context: ['user: hi'] })
})

function depsWith(answer: (request: AskRequest) => Promise<string | null>, history: string[] = [], predict: Partial<Settings['predict']> = {}): PredictDeps & { asked: AskRequest[] } {
  const asked: AskRequest[] = []
  return {
    asked,
    ask: (request) => {
      asked.push(request)
      return answer(request)
    },
    settings: () => settingsWith(predict),
    providers: () => [provider('openai', { models: [model('gpt-5-mini')] })],
    history: () => history
  }
}

test('a message sent before wins without asking the model', async () => {
  const deps = depsWith(async () => 'never', ['can you fix the login redirect'])
  assert.deepEqual(await predictNext({ surface: 'chat', key: 'a', text: 'can you fix', context: [] }, deps), { text: ' the login redirect', source: 'history' })
  assert.equal(deps.asked.length, 0)
})

test('otherwise the model finishes the sentence, quickly and without thinking', async () => {
  const deps = depsWith(async () => 'Please run the tests again')
  assert.deepEqual(await predictNext({ surface: 'worker', key: 'b', text: 'Please run the', context: [], to: 'Ada' }, deps), { text: ' tests again', source: 'model' })
  const [request] = deps.asked
  assert.equal(request.modelId, 'gpt-5-mini')
  assert.equal(request.effort, 'none')
  assert.ok((request.timeoutMs ?? Infinity) <= 10_000)
  assert.ok(request.signal, 'it can be ended early')
})

test('a newer request from the same box ends the one before it', async () => {
  let release: (value: string | null) => void = () => {}
  const deps = depsWith((request) => new Promise((resolve) => {
    release = resolve
    request.signal?.addEventListener('abort', () => resolve(null))
  }))
  const first = predictNext({ surface: 'chat', key: 'c', text: 'Please run the', context: [] }, deps)
  await new Promise((r) => setImmediate(r))
  const second = predictNext({ surface: 'chat', key: 'c', text: 'Please run the te', context: [] }, deps)
  await new Promise((r) => setImmediate(r))
  assert.equal(deps.asked[0].signal?.aborted, true)
  release('Please run the tests')
  assert.equal(await first, null)
  assert.deepEqual(await second, { text: 'sts', source: 'model' })
})

test('off, or with the model off and nothing remembered, there is no prediction', async () => {
  assert.equal(await predictNext({ surface: 'chat', key: 'd', text: 'Please run the', context: [] }, depsWith(async () => 'Please run the tests', [], { enabled: false })), null)
  const noModel = depsWith(async () => 'Please run the tests', [], { useModel: false })
  assert.equal(await predictNext({ surface: 'chat', key: 'd', text: 'Please run the', context: [] }, noModel), null)
  assert.equal(noModel.asked.length, 0, 'nothing is sent anywhere')
})
