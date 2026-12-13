import { ipcRenderer } from 'electron'
import type { PredictRequest, Prediction } from '@shared/predict'

/** Renderer bridge for predictive text (shared/predict.ts). Exposed as `window.api.predict`. */
export const predictApi = {
  /** The next few words of what is typed; null when there's no good guess (or a newer request from the same box ended it). */
  next: (request: PredictRequest): Promise<Prediction | null> => ipcRenderer.invoke('predict:next', request),
  /** Ends the box's request in flight. */
  cancel: (key: string): Promise<void> => ipcRenderer.invoke('predict:cancel', key),
  /** A message was sent: one to predict from later. */
  learn: (text: string): Promise<void> => ipcRenderer.invoke('predict:learn', text),
  /** The model Automatic would ask now; null when none is signed in. */
  model: (): Promise<{ providerId: string; modelId: string } | null> => ipcRenderer.invoke('predict:model'),
  /** Forgets the messages kept to predict from. */
  forget: (): Promise<void> => ipcRenderer.invoke('predict:forget')
}
