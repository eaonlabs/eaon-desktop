import type { Feature } from './types'
import type { AskModel } from '../agent/askModel'
import type { Provider, Settings } from '@shared/types'
import {
  PREDICT_MAX_TEXT,
  cleanPrediction,
  fromHistory,
  historyOf,
  learnMessage,
  predictPrompt,
  shouldPredict,
  type PredictRequest,
  type PredictSurface,
  type Prediction
} from '@shared/predict'

/**
 * Predictive text (shared/predict.ts): the next few words of a message,
 * from the messages sent before when what is typed starts one of them, else
 * from a small, fast model, asked once typing pauses. A newer request from
 * the same box ends the one before it, so a fast typist pays for the
 * predictions they see and few others.
 *
 * Sent messages are kept, newest first, in the store's
 * `predict-history.json`, on this computer only.
 */

const HISTORY_FILE = 'predict-history.json'
/** A prediction that takes longer than this is no use: the person has typed on. */
const TIMEOUT_MS = 6000
/** Enough for a sentence of a few dozen words, which the answer repeats before finishing it. */
const OUTPUT_CAP = 160

const SURFACES = new Set<PredictSurface>(['chat', 'worker', 'ade'])

/** A model that answers quickly enough to keep up with typing: the small tier of a provider's family. */
const FAST = /(?:^|[-_/.:\s])(?:haiku|flash|mini|nano|lite|small|instant|fast|turbo)(?:$|[-_/.:\s\d])/i
/** Models that aren't for writing text, however small. */
const NOT_TEXT = /image|tts|audio|speech|embed|realtime|transcri|search|guard|moderation|whisper|dall|codex|vision-preview|computer/i

export interface PredictModel {
  providerId: string
  modelId: string
}

/** A provider the app can ask without the person doing anything more: on, signed in or keyed, and quick to answer. */
function ready(provider: Provider): boolean {
  if (!provider.enabled || provider.local) return false
  // Claude Agent starts Claude Code for each one-off request: seconds, not a keystroke's pause.
  if (provider.kind === 'claude-agent') return false
  // Eaon's own gateway spends Eaon credits; it is there to pick, not to be picked for you.
  if (provider.category === 'eaon') return false
  return provider.hasKey || provider.signedIn === true
}

/** A provider's fastest text model, by name: one without reasoning first. */
export function fastModelOf(provider: Pick<Provider, 'models'>): string | null {
  const fast = provider.models.filter((m) => FAST.test(m.id) && !NOT_TEXT.test(m.id) && m.stage !== 'deprecated')
  const plain = fast.find((m) => !m.reasoning)
  return (plain ?? fast[0])?.id ?? null
}

/**
 * The model to ask: the one picked in Settings, or else a fast one from the
 * provider Chat runs on, or from any other that is signed in. Null when none
 * will do; predictions then come from the history alone.
 */
export function pickPredictModel(providers: Provider[], settings: Pick<Settings, 'predict' | 'selectedProviderId'>): PredictModel | null {
  const { predict } = settings
  if (!predict.useModel) return null
  if (predict.providerId && predict.modelId) {
    const provider = providers.find((p) => p.id === predict.providerId)
    return provider?.enabled ? { providerId: provider.id, modelId: predict.modelId } : null
  }
  const ordered = [...providers].sort((a, b) => Number(b.id === settings.selectedProviderId) - Number(a.id === settings.selectedProviderId))
  for (const provider of ordered) {
    if (!ready(provider)) continue
    const modelId = fastModelOf(provider)
    if (modelId) return { providerId: provider.id, modelId }
  }
  return null
}

/** A request from a renderer, as far as it is one. */
export function requestOf(value: unknown): PredictRequest | null {
  const v = value as Partial<Record<keyof PredictRequest, unknown>> | null
  if (!v || typeof v !== 'object') return null
  if (typeof v.surface !== 'string' || !SURFACES.has(v.surface as PredictSurface)) return null
  if (typeof v.key !== 'string' || !v.key || v.key.length > 200) return null
  if (typeof v.text !== 'string' || v.text.length > PREDICT_MAX_TEXT) return null
  const context = Array.isArray(v.context) ? v.context.filter((c): c is string => typeof c === 'string').slice(-12).map((c) => c.slice(0, 2000)) : []
  const to = typeof v.to === 'string' && v.to.trim() ? v.to.slice(0, 200) : undefined
  return { surface: v.surface as PredictSurface, key: v.key, text: v.text, context, ...(to ? { to } : {}) }
}

export interface PredictDeps {
  ask: AskModel
  settings: () => Settings
  providers: () => Provider[]
  history: () => string[]
}

/** The requests in flight, by box: a newer one ends the one before. */
const inFlight = new Map<string, AbortController>()

/** The next few words of `request.text`, or null when there's no good guess. */
export async function predictNext(request: PredictRequest, deps: PredictDeps): Promise<Prediction | null> {
  inFlight.get(request.key)?.abort()
  inFlight.delete(request.key)
  const settings = deps.settings()
  if (!settings.predict.enabled || !shouldPredict(request.text)) return null

  const remembered = fromHistory(deps.history(), request.text)
  // A whole message sent before is a better guess than any model's.
  if (remembered && (remembered.startsWith(' ') || remembered.length > 12)) return { text: remembered, source: 'history' }

  const model = pickPredictModel(deps.providers(), settings)
  if (!model) return remembered ? { text: remembered, source: 'history' } : null

  const controller = new AbortController()
  inFlight.set(request.key, controller)
  try {
    const { system, prompt, sentence } = predictPrompt(request)
    const raw = await deps.ask({
      ...model,
      system,
      prompt,
      outputCap: OUTPUT_CAP,
      cacheKey: 'eaon-predict',
      effort: 'none',
      timeoutMs: TIMEOUT_MS,
      signal: controller.signal
    })
    if (controller.signal.aborted || raw === null) return remembered ? { text: remembered, source: 'history' } : null
    const text = cleanPrediction(raw, request.text, sentence)
    if (text) return { text, source: 'model' }
    return remembered ? { text: remembered, source: 'history' } : null
  } finally {
    if (inFlight.get(request.key) === controller) inFlight.delete(request.key)
  }
}

export const predictFeature: Feature = {
  id: 'predict',
  register: async ({ ipcMain }) => {
    const [{ store }, { listProviders }, { askModel }] = await Promise.all([import('../store'), import('../providers'), import('../agent/askModel')])
    let history: string[] | null = null
    const loaded = (): string[] => (history ??= historyOf(store.getJson<unknown>(HISTORY_FILE, [])))
    const deps: PredictDeps = { ask: askModel, settings: () => store.getSettings(), providers: listProviders, history: loaded }

    ipcMain.handle('predict:next', async (_e, value: unknown) => {
      const request = requestOf(value)
      return request ? predictNext(request, deps).catch(() => null) : null
    })
    /** Ends a box's request in flight: its text changed in a way no prediction survives. */
    ipcMain.handle('predict:cancel', (_e, key: unknown) => {
      if (typeof key !== 'string') return
      inFlight.get(key)?.abort()
      inFlight.delete(key)
    })
    /** A message was sent: it is one to predict from. */
    ipcMain.handle('predict:learn', (_e, text: unknown) => {
      if (typeof text !== 'string' || !text.trim() || text.length > 20_000) return
      const next = learnMessage(loaded(), text)
      history = next
      store.setJsonAsync(HISTORY_FILE, next)
    })
    /** What Settings shows for Automatic: the model it would ask now. */
    ipcMain.handle('predict:model', () => pickPredictModel(listProviders(), store.getSettings()))
    /** Settings → Predictive text → Forget: the messages kept to predict from. */
    ipcMain.handle('predict:forget', () => {
      history = []
      store.setJsonAsync(HISTORY_FILE, [])
    })
  },
  dispose: () => {
    for (const controller of inFlight.values()) controller.abort()
    inFlight.clear()
  }
}
