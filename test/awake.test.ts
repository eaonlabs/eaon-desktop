import { test } from 'node:test'
import assert from 'node:assert/strict'
import { AwakeKeeper, type Battery } from '../src/main/features/awake/keeper'
import { afterExit, createLidKeeper, installScript, sudoersRule, type LidDeps, type LidKeeper, type RunResult } from '../src/main/features/awake/lid'

/* Keeping the computer awake while work runs (main/features/awake): through a locked screen, and with the lid closed when Settings say so. */

/** A lid keeper that only notes what it was asked. */
function fakeLid(ready = true): LidKeeper & { holds: boolean[]; released: number } {
  const lid = {
    platform: 'mac' as const,
    holds: [] as boolean[],
    released: 0,
    ready: async () => ready,
    setup: async () => ({ ok: true as const }),
    hold: async (on: boolean) => void lid.holds.push(on),
    releaseNow: () => void (lid.released += 1),
    recoverStale: async () => undefined
  }
  return lid
}

function keeperWith(opts: { enabled: boolean; battery?: Battery; ready?: boolean }) {
  const lid = fakeLid(opts.ready ?? true)
  let idleHeld = 0
  const state = { enabled: opts.enabled, battery: opts.battery ?? { onBattery: false, percent: null } }
  const keeper = new AwakeKeeper({
    lid,
    enabled: () => state.enabled,
    battery: async () => state.battery,
    blockIdle: () => {
      idleHeld += 1
      return () => (idleHeld -= 1)
    },
    batteryEveryMs: 1_000_000
  })
  return { keeper, lid, state, idle: () => idleHeld }
}

const settle = async (keeper: AwakeKeeper): Promise<void> => {
  // The battery is read on a promise of its own; give it a turn, then wait for the system calls.
  await new Promise((resolve) => setImmediate(resolve))
  await keeper.settled()
}

test('a terminal at work holds idle sleep off even with the lid setting off; the lid is left alone', async () => {
  const { keeper, lid, idle } = keeperWith({ enabled: false })
  await keeper.start()
  keeper.set('ade', true)
  await settle(keeper)
  assert.equal(idle(), 1)
  assert.deepEqual(lid.holds, [])
  keeper.set('ade', false)
  await settle(keeper)
  assert.equal(idle(), 0)
})

test('with the setting on: any work, or Eaon Remote linked, holds it awake with the lid closed; none lets it sleep', async () => {
  const { keeper, lid, idle } = keeperWith({ enabled: true })
  await keeper.start()
  keeper.set('remote', true)
  await settle(keeper)
  assert.deepEqual(lid.holds, [true])
  assert.equal(idle(), 1)
  assert.deepEqual(keeper.status().reasons, ['remote'])
  keeper.set('chat', true)
  keeper.set('remote', false)
  await settle(keeper)
  assert.deepEqual(lid.holds, [true], 'still holding for the chat, not asked again')
  keeper.set('chat', false)
  await settle(keeper)
  assert.deepEqual(lid.holds, [true, false])
  assert.equal(idle(), 0)
})

test('not set up (no password given yet): nothing is held with the lid closed', async () => {
  const { keeper, lid } = keeperWith({ enabled: true, ready: false })
  await keeper.start()
  keeper.set('workers', true)
  await settle(keeper)
  assert.deepEqual(lid.holds, [])
  assert.equal(keeper.status().ready, false)
})

test('on battery: lets it sleep at 20%, holds again once plugged in or back over 25%', async () => {
  const { keeper, lid, state } = keeperWith({ enabled: true, battery: { onBattery: true, percent: 19 } })
  await keeper.start()
  keeper.set('ade', true)
  await settle(keeper)
  assert.deepEqual(lid.holds, [], 'too low to hold to begin with')
  assert.equal(keeper.status().lowBattery, true)
  // 22%: still under the mark it comes back at.
  state.battery = { onBattery: true, percent: 22 }
  keeper.settingsChanged()
  keeper.set('ade', false)
  keeper.set('ade', true)
  await settle(keeper)
  assert.deepEqual(lid.holds, [])
  // Plugged in.
  state.battery = { onBattery: false, percent: 22 }
  keeper.set('ade', false)
  await settle(keeper)
  keeper.set('ade', true)
  await settle(keeper)
  assert.deepEqual(lid.holds, [true])
  assert.equal(keeper.status().lowBattery, false)
})

test('turning the setting off while held lets it sleep; quitting lets go of everything at once', async () => {
  const { keeper, lid, state, idle } = keeperWith({ enabled: true })
  await keeper.start()
  keeper.set('remote', true)
  await settle(keeper)
  state.enabled = false
  keeper.settingsChanged()
  await settle(keeper)
  assert.deepEqual(lid.holds, [true, false])
  keeper.set('ade', true)
  await settle(keeper)
  keeper.stop()
  assert.equal(lid.released, 1)
  assert.equal(idle(), 0)
})

/* The system side on a Mac (lid.ts): the commands it runs. */

function macDeps(overrides: Partial<LidDeps> = {}): LidDeps & { calls: string[]; spawned: string[]; markers: string[] } {
  const calls: string[] = []
  const spawned: string[] = []
  const markers: string[] = []
  const deps = {
    platform: 'darwin' as NodeJS.Platform,
    pid: 4242,
    markerFile: '/data/lid-awake-held',
    calls,
    spawned,
    markers,
    run: async (cmd: string, args: string[]): Promise<RunResult> => {
      calls.push([cmd, ...args].join(' '))
      return { code: 0, stdout: cmd.endsWith('pmset') ? ' SleepDisabled\t\t0\n' : '', stderr: '' }
    },
    runSync: (cmd: string, args: string[]) => void calls.push(`sync ${[cmd, ...args].join(' ')}`),
    spawnDetached: (cmd: string, args: string[]) => {
      spawned.push([cmd, ...args].join(' '))
      return { kill: () => void spawned.push('killed'), once: () => undefined } as never
    },
    onPath: async () => null,
    username: () => 'sans',
    stageRule: () => ({ file: '/tmp/eaon-lid-x/rule', remove: () => void calls.push('removed staged rule') }),
    exists: (file: string) => markers.includes(file),
    writeMarker: (file: string) => void markers.push(file),
    removeMarker: (file: string) => void markers.splice(markers.indexOf(file), 1),
    ...overrides
  }
  return deps
}

test('mac: holding sets sleep off through the allowed rule and leaves a watcher that clears it if Eaon ends', async () => {
  const deps = macDeps()
  const lid = createLidKeeper(deps)
  await lid.hold(true)
  assert.ok(deps.calls.includes('/usr/bin/sudo -n /usr/bin/pmset -a disablesleep 1'))
  assert.deepEqual(deps.markers, ['/data/lid-awake-held'])
  assert.equal(deps.spawned.length, 1)
  assert.match(deps.spawned[0], /^\/bin\/sh -c while kill -0 4242 .*\/usr\/bin\/sudo -n \/usr\/bin\/pmset -a disablesleep 0$/)
  await lid.hold(false)
  assert.ok(deps.calls.includes('/usr/bin/sudo -n /usr/bin/pmset -a disablesleep 0'))
  assert.deepEqual(deps.markers, [])
  assert.equal(deps.spawned.at(-1), 'killed')
})

test('mac: sleep already turned off by something else is left alone, held and let go', async () => {
  const deps = macDeps({
    run: async (cmd, args) => {
      deps.calls.push([cmd, ...args].join(' '))
      return { code: 0, stdout: cmd.endsWith('pmset') ? ' SleepDisabled\t\t1\n' : '', stderr: '' }
    }
  })
  const lid = createLidKeeper(deps)
  await lid.hold(true)
  await lid.hold(false)
  assert.ok(!deps.calls.some((c) => c.includes('disablesleep')), 'never set or cleared it')
})

test('mac: setup checks and installs exactly the one rule, and a cancel says why', async () => {
  const deps = macDeps({
    run: async (cmd, args) => {
      deps.calls.push([cmd, ...args].join(' '))
      if (cmd === '/usr/bin/osascript') return { code: 1, stdout: '', stderr: 'execution error: User canceled. (-128)' }
      return { code: 0, stdout: '', stderr: '' }
    }
  })
  const lid = createLidKeeper(deps)
  const result = await lid.setup()
  assert.deepEqual(result.ok, false)
  assert.match(!result.ok ? result.error : '', /Cancelled/)
  assert.ok(deps.calls.includes('removed staged rule'), 'the staged copy is removed either way')
  assert.equal(sudoersRule('sans').split('\n').filter((l) => l && !l.startsWith('#')).join(''), 'sans ALL=(root) NOPASSWD: /usr/bin/pmset -a disablesleep 1, /usr/bin/pmset -a disablesleep 0')
  assert.match(installScript('/tmp/eaon-lid-x/rule'), /visudo -cf '\/tmp\/eaon-lid-x\/rule' && \/usr\/bin\/install -m 0440 -o root -g wheel '\/tmp\/eaon-lid-x\/rule' \/etc\/sudoers\.d\/eaon-lid-awake/)
  assert.throws(() => installScript("/tmp/x'; rm -rf /"), /unexpected/)
})

test('mac: a user name that could widen the rule is refused before anything is asked', async () => {
  const deps = macDeps({ username: () => 'sans ALL=(ALL) ALL' })
  const result = await createLidKeeper(deps).setup()
  assert.equal(result.ok, false)
  assert.ok(!deps.calls.some((c) => c.includes('osascript')))
})

test('mac: set up means allowed without a password, not on a password typed a few minutes ago', async () => {
  const deps = macDeps()
  await createLidKeeper(deps).ready()
  assert.deepEqual(deps.calls, ['/usr/bin/sudo -k -n -l /usr/bin/pmset -a disablesleep 1'])
})

test('mac: a hold a crashed run left behind is cleared at the next launch', async () => {
  const deps = macDeps()
  deps.markers.push('/data/lid-awake-held')
  await createLidKeeper(deps).recoverStale()
  assert.ok(deps.calls.includes('/usr/bin/sudo -n /usr/bin/pmset -a disablesleep 0'))
  assert.deepEqual(deps.markers, [])
})

test('linux: an inhibitor held by a child that ends with Eaon; windows: not offered', async () => {
  const deps = macDeps({ platform: 'linux', onPath: async () => '/usr/bin/systemd-inhibit' })
  const lid = createLidKeeper(deps)
  assert.equal(lid.platform, 'linux')
  assert.equal(await lid.ready(), true)
  await lid.hold(true)
  assert.match(deps.spawned[0], /^systemd-inhibit --what=handle-lid-switch:sleep:idle .* \/bin\/sh -c while kill -0 4242 /)
  await lid.hold(false)
  assert.equal(deps.spawned.at(-1), 'killed')
  assert.equal(createLidKeeper(macDeps({ platform: 'win32' })).platform, null)
  assert.deepEqual(afterExit(1, ''), ['-c', 'while kill -0 1 2>/dev/null; do sleep 5; done'])
})
