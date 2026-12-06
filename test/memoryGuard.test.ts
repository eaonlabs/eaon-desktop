import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { decide, parseMem, parsePs, parseTop, unitsOf, HARD_CAP, type ProcRow } from '../src/main/memoryGuard'

/** The memory guard: what counts as Eaon's, and when something is stopped. */

const GB = 1024 ** 2 // in kilobytes
const TOTAL = 24 * GB

const row = (pid: number, ppid: number, pgid: number, gbs: number, comm: string): ProcRow => ({ pid, ppid, pgid, kb: Math.round(gbs * GB), comm })

/**
 * 2026-12-02: the agent ran `nohup dev_build_run.sh &` in run_command (group
 * 500). The shell exited, the script was reparented to launchd, and the
 * Chromium build under it reached 27.7 GB on a 24 GB Mac.
 */
const incident = (): ProcRow[] => [
  row(100, 1, 100, 0.2, '/Applications/Eaon.app/Contents/MacOS/Eaon'),
  row(101, 100, 100, 0.1, 'Eaon Helper'),
  row(102, 100, 100, 0.3, 'Eaon Helper (Renderer)'),
  row(200, 100, 200, 0.002, '/bin/zsh'),
  row(201, 200, 201, 0.4, 'claude'),
  row(501, 1, 500, 0.003, '/bin/bash'),
  row(502, 501, 500, 0.05, 'caffeinate'),
  row(503, 502, 500, 0.6, 'siso'),
  ...Array.from({ length: 20 }, (_, i) => row(600 + i, 503, 600 + i, 1.3, 'clang++')),
  row(900, 1, 900, 3, 'Spotify')
]
const own = new Set([100, 101, 102])

test('a detached build is still counted as Eaon’s, through the process group the agent started', () => {
  const { familyKb, units } = unitsOf(incident(), 100, own, new Map([[500, 'nohup ~/aib-build/tmp/dev_build_run.sh &']]))
  assert.equal(units[0].label, 'nohup ~/aib-build/tmp/dev_build_run.sh &')
  assert.equal(units[0].pgid, 500)
  assert.equal(units[0].pids.length, 23, 'the script, caffeinate, siso and 20 compilers in their own groups')
  assert.ok(Math.abs(familyKb / GB - 27.65) < 0.1, `family ${familyKb / GB} GB`)
  assert.ok(!units.some((unit) => unit.pids.includes(900)), 'other apps are not Eaon’s')
  assert.ok(!units.some((unit) => unit.pids.some((pid) => own.has(pid))), 'Eaon’s own processes are never a unit')
})

test('without tracking the group, the same build is invisible: why tracking exists', () => {
  const { familyKb } = unitsOf(incident(), 100, own, new Map())
  assert.ok(familyKb < 2 * GB)
})

test('the incident is stopped: the build goes, the terminal session stays', () => {
  const { familyKb, units } = unitsOf(incident(), 100, own, new Map([[500, 'build']]))
  const decision = decide({ pressure: 4, totalKb: TOTAL, familyKb, units })
  assert.equal(decision.kill?.label, 'build')
  assert.ok(!decision.kill?.pids.includes(201) && !decision.kill?.pids.includes(200))
})

test('it acts long before the Mac runs out: at the hard cap, even with normal pressure', () => {
  const rows = [row(100, 1, 100, 0.2, 'Eaon'), row(501, 1, 500, 0.01, 'bash'), row(502, 501, 500, HARD_CAP * 24 + 0.1, 'ld64.lld')]
  const { familyKb, units } = unitsOf(rows, 100, new Set([100]), new Map([[500, 'link']]))
  assert.equal(decide({ pressure: 1, totalKb: TOTAL, familyKb, units }).kill?.label, 'link')
})

test('under critical pressure it acts once Eaon holds a large share', () => {
  const rows = [row(100, 1, 100, 0.2, 'Eaon'), row(501, 1, 500, 10, 'cc1plus')]
  const { familyKb, units } = unitsOf(rows, 100, new Set([100]), new Map([[500, 'make -j']]))
  assert.equal(decide({ pressure: 4, totalKb: TOTAL, familyKb, units }).kill?.label, 'make -j')
  assert.equal(decide({ pressure: 2, totalKb: TOTAL, familyKb, units }).kill, null, 'a warning is not enough')
})

test('normal use is left alone', () => {
  const { familyKb, units } = unitsOf(incident().slice(0, 5), 100, own, new Map())
  const decision = decide({ pressure: 4, totalKb: TOTAL, familyKb, units })
  assert.equal(decision.kill, null)
  assert.equal(decision.reason, null, 'another app’s pressure is not Eaon’s to fix')
})

test('a job in a terminal is a unit; the shell itself is kept', () => {
  const rows = [row(100, 1, 100, 0.2, 'Eaon'), row(200, 100, 200, 0.01, '/bin/zsh'), row(201, 200, 201, 0.4, 'claude'), row(202, 201, 202, 19, 'node')]
  const { units } = unitsOf(rows, 100, new Set([100]), new Map())
  assert.equal(units.length, 1)
  assert.equal(units[0].label, 'claude (in a terminal)')
  assert.deepEqual(units[0].pids.sort(), [201, 202])
})

test('when the memory is in no killable unit, it only logs', () => {
  const rows = [row(100, 1, 100, 19, 'Eaon'), row(102, 100, 100, 1, 'Eaon Helper (Renderer)')]
  const { familyKb, units } = unitsOf(rows, 100, new Set([100, 102]), new Map())
  const decision = decide({ pressure: 4, totalKb: TOTAL, familyKb, units })
  assert.equal(decision.kill, null)
  assert.match(decision.reason ?? '', /no single process/)
})

test('parses ps and top as macOS prints them', () => {
  assert.deepEqual(parsePs('  3024     1  3024 173424 /Applications/Eaon.app/Contents/MacOS/Eaon\n 4388  3024  4388   2048 /bin/zsh\n'), [
    { pid: 3024, ppid: 1, pgid: 3024, kb: 173424, comm: '/Applications/Eaon.app/Contents/MacOS/Eaon' },
    { pid: 4388, ppid: 3024, pgid: 4388, kb: 2048, comm: '/bin/zsh' }
  ])
  assert.equal(parseMem('1200K'), 1200)
  assert.equal(parseMem('43M+'), 43 * 1024)
  assert.equal(parseMem('27G'), 27 * GB)
  assert.equal(parseMem('MEM'), null)
  const top = parseTop('Processes: 600 total\nPID   MEM\n9496  1200K\n3024  27G-\n')
  assert.equal(top.get(3024), 27 * GB)
  assert.equal(top.size, 2)
})

test('live: a `nohup … &` outlives its shell in the shell’s process group', { skip: process.platform === 'win32' }, async () => {
  const shell = spawn('nohup sleep 30 >/dev/null 2>&1 &', { shell: '/bin/bash', detached: true, stdio: 'ignore' })
  const pgid = shell.pid!
  await new Promise((resolve) => shell.on('exit', resolve))
  try {
    const rows = parsePs(execFileSync('/bin/ps', ['-axo', 'pid=,ppid=,pgid=,rss=,comm='], { encoding: 'utf8' }))
    const { units } = unitsOf(rows, process.pid, new Set([process.pid]), new Map([[pgid, 'nohup sleep']]))
    const unit = units.find((u) => u.pgid === pgid)
    assert.ok(unit, 'the detached sleep is found after its shell exited')
    assert.ok(unit.pids.some((pid) => rows.find((r) => r.pid === pid)?.comm.endsWith('sleep')))
  } finally {
    try {
      process.kill(-pgid, 'SIGKILL')
    } catch {
      /* gone */
    }
  }
})
