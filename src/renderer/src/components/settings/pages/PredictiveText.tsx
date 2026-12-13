import { useEffect, useState, type JSX } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useApp } from '../../../state/store'
import { Card, Row, Section, Switch } from '../../ui'
import { ModelSelect } from '../../composer/ModelSelect'
import { notify } from '../../Notice'

/**
 * Settings → General → Predictive text (shared/predict.ts): the grey words
 * after the caret in Chat, Workers and the ADE's agent prompts; whether a
 * model finishes sentences, and which; and forgetting the messages it
 * learned from.
 */
export function PredictiveText(): JSX.Element | null {
  const { settings, patchSettings, providers } = useApp(useShallow((s) => ({ settings: s.settings, patchSettings: s.patchSettings, providers: s.providers })))
  const predict = settings?.predict
  // What Automatic asks now, named under the picker.
  const [auto, setAuto] = useState<{ providerId: string; modelId: string } | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    void window.api.predict
      .model()
      .then((model) => live && setAuto(model))
      .catch(() => live && setAuto(null))
    return () => {
      live = false
    }
  }, [predict?.useModel, predict?.providerId, predict?.modelId, providers])
  if (!predict) return null

  const autoName = auto ? (providers.find((p) => p.id === auto.providerId)?.models.find((m) => m.id === auto.modelId)?.label ?? auto.modelId) : null
  const picked = predict.providerId && predict.modelId ? { providerId: predict.providerId, modelId: predict.modelId } : null

  return (
    <Section label="Predictive text">
      <Card>
        <Row
          title="Predict what you’ll write"
          description="As you type to a chat, a worker or a coding agent in the ADE, the next few words show in grey. Tab writes them in, → takes one word, Esc hides them."
        >
          <Switch label="Predictive text" checked={predict.enabled} onChange={(on) => void patchSettings({ predict: { enabled: on } })} />
        </Row>
        {predict.enabled && (
          <>
            <Row
              title="Finish sentences with a model"
              description="When you pause, sends what you’ve typed and the last few lines of the conversation (or the terminal) to the model below"
              more="Off, guesses come only from messages you sent before, kept on this computer, and nothing is sent anywhere."
            >
              <Switch label="Finish sentences with a model" checked={predict.useModel} onChange={(on) => void patchSettings({ predict: { useModel: on } })} />
            </Row>
            {predict.useModel && (
              <Row title="Model" description="Asked each time you pause, so a small, fast one keeps up best. Automatic picks one from a provider you’re signed in to.">
                <ModelSelect
                  width={220}
                  label="Predictive text model"
                  value={picked}
                  defaultLabel="Automatic"
                  defaultNote={autoName ?? (auto === null ? 'none signed in: your messages only' : undefined)}
                  onChange={(ref) => void patchSettings({ predict: { providerId: ref?.providerId ?? null, modelId: ref?.providerId ? ref.modelId : null } })}
                />
              </Row>
            )}
            <Row title="Messages it learned from" description="Your recent sent messages, kept on this computer to predict from">
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={() => void window.api.predict.forget().then(() => notify('Predictive text forgot the messages it learned from.'))}
              >
                Forget
              </button>
            </Row>
          </>
        )}
      </Card>
    </Section>
  )
}
