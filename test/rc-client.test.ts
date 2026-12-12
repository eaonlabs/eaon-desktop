import { test } from 'node:test'
import assert from 'node:assert/strict'
import { WebSocketServer } from 'ws'
import type { AddressInfo } from 'node:net'
import { RelayClient } from '../src/main/features/rc/client'

/*
 * Eaon Remote's connection (main/features/rc/client.ts) after the computer
 * slept: one that looks open but leads nowhere is given up, and waking makes
 * a new one at once, so the website sees the computer again.
 */

/** A relay on loopback: answers pings unless told to go quiet (a connection that leads nowhere). */
async function relay(): Promise<{ url: string; connections: () => number; quiet: (on: boolean) => void; close: () => Promise<void> }> {
  const server = new WebSocketServer({ port: 0, host: '127.0.0.1' })
  await new Promise((resolve) => server.once('listening', resolve))
  let count = 0
  let silent = false
  server.on('connection', (ws) => {
    count += 1
    ws.on('message', (raw) => {
      if (raw.toString() === 'ping' && !silent) ws.send('pong')
    })
  })
  const { port } = server.address() as AddressInfo
  return {
    url: `http://127.0.0.1:${port}`,
    connections: () => count,
    quiet: (on) => (silent = on),
    close: () => new Promise((resolve) => {
      for (const ws of server.clients) ws.terminate()
      server.close(() => resolve())
    })
  }
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

async function until(check: () => boolean, ms = 3000): Promise<void> {
  const end = Date.now() + ms
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out')
    await wait(10)
  }
}

function client(url: string, pingMs: number): { relay: RelayClient; statuses: string[] } {
  const statuses: string[] = []
  const relay = new RelayClient({ server: url, token: 't', name: 'test', pingMs, onMessage: () => undefined, onStatus: (s) => void statuses.push(s), onUnlinked: () => undefined })
  return { relay, statuses }
}

test('a connection whose pings go unanswered is given up and a new one made', async () => {
  const server = await relay()
  const { relay: c, statuses } = client(server.url, 40)
  try {
    c.start()
    await until(() => statuses.includes('connected'))
    // Answered: it stays the one connection.
    await wait(200)
    assert.equal(server.connections(), 1)
    // Gone quiet (the computer slept): given up after two pings, then made again.
    server.quiet(true)
    await until(() => server.connections() >= 2, 3000)
    assert.ok(statuses.includes('offline'), 'shown offline while it reconnects')
  } finally {
    c.stop()
    await server.close()
  }
})

test('waking makes a new connection at once; an unlock only replaces one that no longer answers', async () => {
  const server = await relay()
  const { relay: c, statuses } = client(server.url, 60_000)
  try {
    c.start()
    await until(() => statuses.includes('connected'))
    // Unlocked, connection fine: it stays.
    c.probe(150)
    await wait(300)
    assert.equal(server.connections(), 1)
    // Woken: a new one, without waiting for a ping to go unanswered.
    c.reconnectNow()
    await until(() => server.connections() === 2, 3000)
    await until(() => statuses.at(-1) === 'connected')
    // Unlocked after the relay went quiet: replaced within the probe's wait.
    server.quiet(true)
    c.probe(150)
    await until(() => server.connections() === 3, 3000)
  } finally {
    c.stop()
    await server.close()
  }
})
