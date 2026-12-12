import WebSocket from 'ws'
import type { RcConnection } from '@shared/rc'

/**
 * The one connection a linked computer keeps to the Eaon Remote relay
 * (cloud/rc, `/relay/device`): outgoing, so nothing on this computer listens
 * for the internet. It reconnects with backoff when the network drops, keeps
 * itself alive through proxies with a ping, and stops for good when the relay
 * says the computer was unlinked.
 *
 * A computer that slept (its lid closed) comes back with a connection that
 * looks open but leads nowhere, and the website shows it offline until that
 * one is given up: the relay answers every ping, so two unanswered in a row
 * end it and a new one is made, and waking or unlocking (`reconnectNow`)
 * makes a new one at once.
 */

export interface RelayClientOptions {
  /** `https://rc.eaon.dev` (the WebSocket URL is derived). */
  server: string
  token: string
  /** This computer's name, refreshed on the website at each connect. */
  name: string
  onMessage: (message: Record<string, unknown>) => void
  onStatus: (status: RcConnection, problem: string | null) => void
  /** The relay says this computer isn't linked any more (unlinked on the website, or a revoked token). */
  onUnlinked: () => void
  /** How often it pings (default 25s); a test makes it short. */
  pingMs?: number
}

const PING_MS = 25_000
const MAX_BACKOFF_MS = 60_000

export class RelayClient {
  private ws: WebSocket | null = null
  private stopped = false
  private backoff = 1000
  private retry: NodeJS.Timeout | null = null
  private ping: NodeJS.Timeout | null = null
  /** When the relay was last heard from (a message, or the answer to a ping). */
  private heardAt = 0

  constructor(private readonly opts: RelayClientOptions) {}

  start(): void {
    this.stopped = false
    this.open()
  }

  stop(): void {
    this.stopped = true
    if (this.retry) clearTimeout(this.retry)
    if (this.ping) clearInterval(this.ping)
    this.retry = this.ping = null
    const ws = this.ws
    this.ws = null
    try {
      ws?.close(1000, 'off')
    } catch {
      /* already closed */
    }
    this.opts.onStatus('off', null)
  }

  /**
   * Gives up the connection there is, whatever state it seems to be in, and
   * makes a new one now: after the computer wakes, or its screen is unlocked.
   */
  reconnectNow(): void {
    if (this.stopped) return
    if (this.retry) clearTimeout(this.retry)
    this.retry = null
    this.backoff = 1000
    const ws = this.ws
    if (ws) {
      // Its 'close' makes the new one.
      ws.terminate()
      return
    }
    this.open()
  }

  /**
   * Asks the relay at once whether the connection still leads anywhere (the
   * screen was unlocked), and makes a new one if no answer comes in a few
   * seconds. A connection that is fine stays as it is.
   */
  probe(withinMs = 5000): void {
    const ws = this.ws
    if (this.stopped || !ws || ws.readyState !== WebSocket.OPEN) return this.reconnectNow()
    const askedAt = Date.now()
    ws.send('ping')
    setTimeout(() => {
      if (this.ws === ws && this.heardAt < askedAt) ws.terminate()
    }, withinMs).unref?.()
  }

  send(message: unknown): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(message))
  }

  private open(): void {
    if (this.stopped) return
    this.opts.onStatus('connecting', null)
    const url = `${this.opts.server.replace(/^http/, 'ws').replace(/\/$/, '')}/relay/device`
    const ws = new WebSocket(url, {
      headers: { Authorization: `Bearer ${this.opts.token}`, 'X-RC-Name': encodeURIComponent(this.opts.name).slice(0, 200) },
      handshakeTimeout: 15_000,
      maxPayload: 2 * 1024 * 1024
    })
    this.ws = ws

    ws.on('open', () => {
      this.backoff = 1000
      this.heardAt = Date.now()
      this.opts.onStatus('connected', null)
      const every = this.opts.pingMs ?? PING_MS
      this.ping = setInterval(() => {
        if (ws.readyState !== WebSocket.OPEN) return
        // Two pings gone unanswered: the connection leads nowhere (the computer slept, the network changed).
        if (Date.now() - this.heardAt > every * 2 + every / 2) {
          ws.terminate()
          return
        }
        ws.send('ping')
      }, every)
    })
    ws.on('message', (raw) => {
      this.heardAt = Date.now()
      const text = raw.toString()
      if (text === 'pong') return
      try {
        this.opts.onMessage(JSON.parse(text) as Record<string, unknown>)
      } catch {
        /* not ours */
      }
    })
    ws.on('unexpected-response', (_req, res) => {
      // 401: the token doesn't name a device on the account any more.
      if (res.statusCode === 401) {
        this.stopped = true
        this.opts.onUnlinked()
      }
      ws.terminate()
    })
    ws.on('close', (code) => {
      if (this.ping) clearInterval(this.ping)
      this.ping = null
      if (this.ws === ws) this.ws = null
      if (code === 4001) {
        this.stopped = true
        this.opts.onUnlinked()
        return
      }
      if (this.stopped) return
      this.opts.onStatus('offline', 'Can’t reach Eaon Remote. Trying again…')
      if (this.retry) clearTimeout(this.retry)
      this.retry = setTimeout(() => this.open(), this.backoff)
      this.backoff = Math.min(this.backoff * 2, MAX_BACKOFF_MS)
    })
    ws.on('error', () => {
      /* 'close' follows and retries */
    })
  }
}
