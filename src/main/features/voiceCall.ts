import { randomUUID } from 'node:crypto'
import { app, type WebContents } from 'electron'
import WebSocket from 'ws'
import { secrets } from '../secrets'
import { store } from '../store'
import { providerAllowed } from '../enterprise/policy'
import { workersService } from './workers'
import { finalReply } from './workers/engine'
import { RealtimeCall, type OpenCallSocket } from './voiceCall/session'
import {
  builtInVoices,
  CALL_PROVIDERS,
  callInstructions,
  callLanguage,
  callProvider,
  callSettings,
  chatCallInstructions,
  CHAT_CALL_TOOLS,
  pickCallProvider,
  workerVoiceId,
  xaiVoice,
  type CallEvent,
  type CallProvider,
  type CallProviderId,
  type CallSettings,
  type CallStartResult,
  type CallStatus,
  type CallVoice,
  type ChatCallStart,
  type ChatCallState
} from '@shared/voiceCall'
import type { Feature, FeatureContext } from './types'

/**
 * Voice calls (shared/voiceCall.ts): opens the provider's realtime socket
 * with the key saved in Eaon, relays microphone audio in and the voice's
 * audio and transcript out, and connects the voice to whoever the call is
 * with. With a worker, tasks it takes on become the worker's mail and the
 * worker's reply comes back to the call. With a chat, the window sends them
 * into the chat and hands back its reply (call:chat-replied). One call at a
 * time. Channels are `call:*`.
 */

interface ActiveCall {
  call: RealtimeCall
  /** The worker on the call, or null on a call from a chat. */
  workerId: string | null
  /** On a call from a chat: which chat, and what it's doing as the window last said. */
  chat: { id: string; state: ChatCallState } | null
  stopObserving: () => void
  /** The window that started it; closing or reloading it hangs up. */
  sender: WebContents | null
  release: () => void
}

let active: ActiveCall | null = null

function keyFor(id: CallProviderId): string | undefined {
  if (!providerAllowed(id)) return undefined
  const key = secrets.get(id)?.trim()
  return key || undefined
}

function status(): CallStatus {
  const settings = callSettings(store.getSettings().voice?.call)
  const linked = CALL_PROVIDERS.map((p) => p.id).filter((id) => Boolean(keyFor(id)))
  return { providerId: pickCallProvider(settings, (id) => linked.includes(id)), linked }
}

/**
 * A local test server in a development build only (EAON_VOICE_REALTIME_URL),
 * so the whole call can be exercised without a provider. Never in a packaged
 * app, and never anywhere but this computer: the key goes where the socket does.
 */
function testServerUrl(): string | undefined {
  const url = process.env.EAON_VOICE_REALTIME_URL?.trim()
  if (!url || app.isPackaged) return undefined
  return /^ws:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(url) ? url : undefined
}

/** Why a socket closed, in the user's words. */
function socketError(provider: string, message: string): string {
  const status = /Unexpected server response: (\d{3})/.exec(message)?.[1]
  if (status === '401' || status === '403') return `${provider} didn't accept the API key saved in Eaon. Check it in Settings → Voice.`
  if (status === '404') return `${provider} doesn't offer that voice model. Check the model in Settings → Voice.`
  if (status === '429') return `${provider} is rate-limiting this key, or its credit is used up.`
  if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ETIMEDOUT|ENETUNREACH/.test(message)) return `Couldn't reach ${provider}. Check your connection.`
  return `The call to ${provider} dropped${message ? ` (${message})` : ''}.`
}

const openSocket =
  (provider: string): OpenCallSocket =>
  (url, headers, handlers) => {
    const socket = new WebSocket(url, { headers, handshakeTimeout: 15_000 })
    let failure: string | null = null
    socket.on('open', () => handlers.open())
    socket.on('message', (data, isBinary) => {
      if (!isBinary) handlers.message(data.toString())
    })
    socket.on('error', (error) => {
      failure = failure ?? socketError(provider, error.message)
    })
    socket.on('close', (code, reason) => {
      if (code === 1000 && !failure) return handlers.close(null)
      const why = reason.toString().trim()
      handlers.close(failure ?? (why ? `${provider} ended the call: ${why}` : socketError(provider, '')))
    })
    return {
      send: (data) => {
        if (socket.readyState === WebSocket.OPEN) socket.send(data)
      },
      close: () => {
        if (socket.readyState === WebSocket.CONNECTING) socket.terminate()
        else socket.close(1000)
      }
    }
  }

/** What the worker is doing, for the voice's check_work. */
function workStatus(workerId: string): string {
  const engine = workersService()?.engine
  const worker = engine?.get(workerId)
  if (!engine || !worker) return 'Unknown.'
  const parts = [
    worker.status === 'working' ? `Working now${worker.activity ? `: ${worker.activity}` : ''}.` : `Not working right now (${worker.status}).`,
    worker.inbox.length > 0 ? `${worker.inbox.length} message${worker.inbox.length === 1 ? '' : 's'} waiting for the next turn.` : '',
    worker.asks.length > 0 ? `Waiting on the user for: ${worker.asks.map((a) => a.question).join('; ')}.` : ''
  ]
  const last = [...engine.getThread(workerId).messages].reverse().find((m) => m.role === 'assistant' && m.parts.length > 0)
  const said = last ? finalReply(last) : ''
  if (said) parts.push(`Last thing it said: ${said.length > 600 ? `${said.slice(0, 599)}…` : said}`)
  return parts.filter(Boolean).join(' ')
}

function endActive(): string | null {
  const current = active
  if (!current) return null
  active = null
  current.stopObserving()
  current.release()
  return current.call.end()
}

/** The provider a call uses now and its key, or why there is none. */
function pickProvider(): { ok: true; settings: CallSettings; provider: CallProvider; key: string } | Extract<CallStartResult, { ok: false }> {
  const settings = callSettings(store.getSettings().voice?.call)
  const providerId = pickCallProvider(settings, (id) => Boolean(keyFor(id)))
  const provider = callProvider(providerId)
  const key = providerId ? keyFor(providerId) : undefined
  if (provider && key) return { ok: true, settings, provider, key }
  return {
    ok: false,
    reason: 'no-key',
    error: settings.providerId
      ? `Voice chat is set to ${callProvider(settings.providerId)?.company}, and no key for it is linked. Link one in Settings → Voice.`
      : 'Voice chat needs an xAI or OpenAI API key. Link one in Settings → Voice.'
  }
}

/** Hangs up when the window that holds the microphone goes away or reloads; returns what undoes that. */
function hangUpWithWindow(sender: WebContents | null, call: RealtimeCall): () => void {
  const hangUp = (): void => {
    if (active?.call === call) endActive()
  }
  const onNavigate = (details: { isMainFrame?: boolean; isSameDocument?: boolean }): void => {
    if (details?.isMainFrame !== false && !details?.isSameDocument) hangUp()
  }
  sender?.once('destroyed', hangUp)
  sender?.on('did-start-navigation', onNavigate as never)
  return () => {
    if (!sender || sender.isDestroyed()) return
    sender.removeListener('destroyed', hangUp)
    sender.removeListener('did-start-navigation', onNavigate as never)
  }
}

/** A string from the window, clipped: it goes into the voice's instructions. */
function clipped(value: unknown, max: number): string {
  if (typeof value !== 'string') return ''
  const text = value.trim()
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text
}

/** A call's start from a chat, as the window sent it, checked; null when it names no chat. */
function chatStart(raw: unknown): ChatCallStart | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (typeof r.chatId !== 'string' || !r.chatId) return null
  return {
    chatId: r.chatId,
    title: clipped(r.title, 200) || 'New chat',
    project: clipped(r.project, 200) || null,
    recent: clipped(r.recent, 6000)
  }
}

/** What the chat is doing, for the voice's check_work. */
function chatStatus(state: ChatCallState): string {
  const last = state.last.trim()
  return [state.working ? 'Working on a reply right now.' : 'Not working right now.', last ? `Last thing it said: ${last}` : ''].filter(Boolean).join(' ')
}

/**
 * A call from a chat (Chat's conversations, project chats too): the voice
 * hands what the user wants to the window, which sends it into the chat as a
 * message and hands back the agent's reply once it's written
 * (call:chat-replied). The window also keeps main told what the chat is
 * doing (call:chat-state), for check_work. Nothing is kept from the call:
 * the messages and the replies are in the chat.
 */
function startChatCall(ctx: FeatureContext, start: ChatCallStart, sender: WebContents | null): CallStartResult {
  const picked = pickProvider()
  if (!picked.ok) return picked
  const { settings, provider, key } = picked
  endActive()

  const callId = randomUUID()
  // One voice for chats, steady from call to call, until one is picked in Settings → Voice.
  const voice = workerVoiceId(settings, provider.id, 'agent:chat')
  const emit = (event: CallEvent): void => ctx.send('call:event', event)
  const chat: NonNullable<ActiveCall['chat']> = { id: start.chatId, state: { working: false, last: '' } }
  const call = new RealtimeCall({
    id: callId,
    provider,
    model: settings.models[provider.id]?.trim() || provider.model,
    key,
    url: testServerUrl(),
    voice,
    speed: Math.min(provider.speed.max, Math.max(provider.speed.min, settings.speed)),
    language: settings.language,
    open: openSocket(provider.company),
    tools: CHAT_CALL_TOOLS,
    host: {
      instructions: (earlier) =>
        chatCallInstructions({
          title: start.title,
          project: start.project,
          recent: start.recent,
          now: Date.now(),
          language: callLanguage(callSettings(store.getSettings().voice?.call).language),
          earlier
        }),
      startTask: (task) => {
        const taskId = randomUUID()
        emit({ callId, kind: 'chat-send', taskId, text: task })
        return taskId
      },
      checkWork: () => chatStatus(chat.state),
      remember: () => 'Nothing is kept from this call; what was said to the agent is in the chat.',
      tool: (name) => {
        if (name !== 'stop_reply') return null
        if (!chat.state.working) return JSON.stringify({ ok: true, note: "It isn't replying to anything." })
        emit({ callId, kind: 'chat-stop' })
        return JSON.stringify({ ok: true, note: 'Stopped.' })
      },
      taskNote: (task, ok, result) =>
        ok
          ? `(Not from the user — the agent replied to "${clipped(task, 200)}". Its reply: ${result}) Tell the user in a sentence or two what it did or found. If it asks something or offers a choice, say it in plain words and ask what to do.`
          : `(Not from the user — "${clipped(task, 200)}" didn't get a full reply: ${result}) Tell the user in a sentence what happened.`,
      record: () => null,
      emit,
      now: () => Date.now()
    }
  })

  // The window that holds the microphone going away is a hang-up.
  const release = hangUpWithWindow(sender, call)
  active = { call, workerId: null, chat, stopObserving: () => undefined, sender, release }
  call.start()
  return { ok: true, callId, providerId: provider.id, voice, startedAt: Date.now() }
}

function startCall(ctx: FeatureContext, workerId: string, sender: WebContents | null): CallStartResult {
  const service = workersService()
  // Workers moved to a worker computer run there; this engine is idle and its tasks would never run.
  if (service?.suspended) {
    return { ok: false, reason: 'failed', error: 'Voice chat works with workers that run on this computer. Your workers are on your worker computer right now.' }
  }
  const engine = service?.engine
  const worker = engine?.get(workerId)
  if (!engine || !worker) return { ok: false, reason: 'failed', error: 'That worker no longer exists.' }
  const picked = pickProvider()
  if (!picked.ok) return picked
  const { settings, provider, key } = picked
  endActive()

  const callId = randomUUID()
  const voice = workerVoiceId(settings, provider.id, workerId)
  const emit = (event: CallEvent): void => ctx.send('call:event', event)
  const call = new RealtimeCall({
    id: callId,
    provider,
    model: settings.models[provider.id]?.trim() || provider.model,
    key,
    url: testServerUrl(),
    voice,
    speed: Math.min(provider.speed.max, Math.max(provider.speed.min, settings.speed)),
    language: settings.language,
    open: openSocket(provider.company),
    host: {
      instructions: (earlier) => {
        const live = engine.get(workerId) ?? worker
        const latest = callSettings(store.getSettings().voice?.call)
        return callInstructions({
          worker: live,
          now: Date.now(),
          recent: engine.threadExcerpt(workerId, 14, 5000).replace(/^Incoming: /gm, 'User: '),
          language: callLanguage(latest.language),
          earlier
        })
      },
      startTask: (task, context) => engine.callTask(workerId, { callId, task, context }),
      checkWork: () => workStatus(workerId),
      remember: (note) => engine.setMemory(workerId, { appendNote: note }),
      record: (record) => (engine.has(workerId) ? engine.recordCall(workerId, record).id : null),
      emit,
      now: () => Date.now()
    }
  })

  const stopObserving = engine.observe({
    turnEnded: (ended, turn) => {
      if (ended.id !== workerId) return
      for (const mail of turn.mail) {
        if (mail.call?.id !== callId) continue
        const text = finalReply(turn.reply) || turn.error || ''
        call.taskFinished(mail.id, { ok: !turn.error && !turn.cancelled, text })
      }
    }
  })

  // The window that holds the microphone going away is a hang-up.
  const release = hangUpWithWindow(sender, call)

  active = { call, workerId, chat: null, stopObserving, sender, release }
  call.start()
  return { ok: true, callId, providerId: provider.id, voice, startedAt: Date.now() }
}

/* -------------------------------------------------------------- voices */

const voiceCache = new Map<CallProviderId, { at: number; voices: CallVoice[] }>()

/** A provider's voices: xAI's live list when a key is linked (it grows), else the built-in one. */
async function listVoices(providerId: CallProviderId): Promise<CallVoice[]> {
  if (providerId !== 'xai') return builtInVoices(providerId)
  const key = keyFor('xai')
  if (!key) return builtInVoices('xai')
  const cached = voiceCache.get('xai')
  if (cached && Date.now() - cached.at < 30 * 60_000) return cached.voices
  try {
    const response = await fetch('https://api.x.ai/v1/tts/voices', { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(10_000) })
    if (!response.ok) return builtInVoices('xai')
    const body = (await response.json()) as { voices?: { voice_id?: string; name?: string }[] }
    const voices = (body.voices ?? [])
      .filter((v): v is { voice_id: string; name?: string } => typeof v?.voice_id === 'string' && v.voice_id.trim().length > 0)
      .map((v) => xaiVoice(v.voice_id, v.name))
      .sort((a, b) => a.name.localeCompare(b.name))
    if (voices.length === 0) return builtInVoices('xai')
    voiceCache.set('xai', { at: Date.now(), voices })
    return voices
  } catch {
    return builtInVoices('xai')
  }
}

const previews = new Map<string, { audio: Uint8Array; mimeType: string }>()

/** A few words in a voice, for the picker's play button. */
async function previewVoice(
  providerId: CallProviderId,
  voiceId: string,
  name: string,
  speed: number
): Promise<{ ok: true; audio: Uint8Array; mimeType: string } | { ok: false; error: string }> {
  const provider = callProvider(providerId)
  const key = keyFor(providerId)
  if (!provider || !key) return { ok: false, error: `Link ${provider ? `an ${provider.company}` : 'a'} key in Settings → Voice to hear voices.` }
  const rate = Math.min(provider.speed.max, Math.max(provider.speed.min, speed))
  const cacheKey = `${providerId}:${voiceId}:${rate}`
  const cached = previews.get(cacheKey)
  if (cached) return { ok: true, ...cached }
  const text = `Hey, it's ${name}. This is how I'd sound when we talk.`
  try {
    const response =
      providerId === 'xai'
        ? await fetch('https://api.x.ai/v1/tts', {
            method: 'POST',
            headers: { Authorization: `Bearer ${key}`, 'content-type': 'application/json' },
            body: JSON.stringify({ text, voice_id: voiceId, language: 'en', speed: rate, output_format: { codec: 'mp3' } }),
            signal: AbortSignal.timeout(20_000)
          })
        : await fetch('https://api.openai.com/v1/audio/speech', {
            method: 'POST',
            headers: { Authorization: `Bearer ${key}`, 'content-type': 'application/json' },
            body: JSON.stringify({ model: 'gpt-4o-mini-tts', voice: voiceId, input: text, speed: rate, response_format: 'mp3' }),
            signal: AbortSignal.timeout(20_000)
          })
    if (!response.ok) {
      return {
        ok: false,
        error: response.status === 401 ? `${provider.company} didn't accept the saved key.` : `${provider.company} couldn't play ${name} (${response.status}).`
      }
    }
    const audio = new Uint8Array(await response.arrayBuffer())
    const mimeType = response.headers.get('content-type')?.split(';')[0]?.trim() || 'audio/mpeg'
    if (previews.size > 60) previews.delete(previews.keys().next().value!)
    previews.set(cacheKey, { audio, mimeType })
    return { ok: true, audio, mimeType }
  } catch (error) {
    return { ok: false, error: `Couldn't reach ${provider.company} (${(error as Error).message}).` }
  }
}

const isProvider = (id: unknown): id is CallProviderId => id === 'xai' || id === 'openai'

export const voiceCallFeature: Feature = {
  id: 'voice-call',
  register: (ctx) => {
    const { ipcMain } = ctx
    ipcMain.handle('call:status', () => status())
    ipcMain.handle('call:start', (event, workerId: unknown) => {
      if (typeof workerId !== 'string') return { ok: false, reason: 'failed', error: 'No worker to call.' } satisfies CallStartResult
      try {
        return startCall(ctx, workerId, event.sender)
      } catch (error) {
        return { ok: false, reason: 'failed', error: (error as Error).message } satisfies CallStartResult
      }
    })
    // From a chat: a call with the chat's agent, through messages in the chat.
    ipcMain.handle('call:start-chat', (event, raw: unknown): CallStartResult => {
      const start = chatStart(raw)
      if (!start) return { ok: false, reason: 'failed', error: 'No chat to call from.' }
      try {
        return startChatCall(ctx, start, event.sender)
      } catch (error) {
        return { ok: false, reason: 'failed', error: (error as Error).message }
      }
    })
    // Microphone audio, many times a second: a one-way message, not a request.
    ipcMain.on('call:audio', (_e, callId: unknown, pcm: unknown) => {
      if (!active || active.call.id !== callId) return
      if (pcm instanceof Uint8Array) active.call.appendAudio(pcm)
      else if (pcm instanceof ArrayBuffer) active.call.appendAudio(new Uint8Array(pcm))
    })
    const current = (callId: unknown): RealtimeCall | null => (active && active.call.id === callId ? active.call : null)
    // On a call from a chat: what the chat is doing, whenever that changes (fire and forget).
    ipcMain.on('call:chat-state', (_e, callId: unknown, state: unknown) => {
      if (!active?.chat || active.call.id !== callId || !state || typeof state !== 'object') return
      const s = state as { working?: unknown; last?: unknown }
      active.chat.state = { working: s.working === true, last: clipped(s.last, 1500) }
    })
    // On a call from a chat: the agent's reply to what the voice sent, or why there is none.
    ipcMain.handle('call:chat-replied', (_e, callId: unknown, taskId: unknown, outcome: unknown) => {
      const call = current(callId)
      if (!call || !active?.chat || typeof taskId !== 'string' || !outcome || typeof outcome !== 'object') return
      const o = outcome as { ok?: unknown; text?: unknown }
      call.taskFinished(taskId, { ok: o.ok === true, text: clipped(o.text, 4000) })
    })
    ipcMain.handle('call:mute', (_e, callId: unknown, muted: unknown) => {
      current(callId)?.setMuted(muted === true)
    })
    ipcMain.handle('call:update', (_e, callId: unknown, patch: unknown) => {
      const call = current(callId)
      if (!call || !patch || typeof patch !== 'object') return
      const p = patch as { speed?: unknown; language?: unknown; voice?: unknown }
      call.update({
        ...(typeof p.speed === 'number' ? { speed: p.speed } : {}),
        ...(typeof p.language === 'string' ? { language: p.language } : {}),
        ...(typeof p.voice === 'string' && p.voice.trim() ? { voice: p.voice.trim() } : {})
      })
    })
    ipcMain.handle('call:truncate', (_e, callId: unknown, itemId: unknown, playedMs: unknown) => {
      if (typeof itemId === 'string' && typeof playedMs === 'number') current(callId)?.truncate(itemId, playedMs)
    })
    ipcMain.handle('call:end', (_e, callId: unknown) => (current(callId) ? endActive() : null))
    ipcMain.handle('call:voices', (_e, providerId: unknown) => (isProvider(providerId) ? listVoices(providerId) : []))
    ipcMain.handle('call:preview', (_e, providerId: unknown, voiceId: unknown, name: unknown, speed: unknown) => {
      if (!isProvider(providerId) || typeof voiceId !== 'string') return { ok: false, error: 'No such voice.' }
      return previewVoice(providerId, voiceId, typeof name === 'string' ? name : voiceId, typeof speed === 'number' ? speed : 1)
    })
    ipcMain.handle('call:rate', (_e, workerId: unknown, messageId: unknown, rating: unknown) => {
      const engine = workersService()?.engine
      if (!engine || typeof workerId !== 'string' || typeof messageId !== 'string') return
      engine.rateCall(workerId, messageId, rating === 'up' || rating === 'down' ? rating : null)
    })
  },
  dispose: () => {
    endActive()
  }
}
