import { useEffect, useMemo, useSyncExternalStore } from 'react'
import type { ChatToolPart } from '@shared/types'
import { planCommand, type TransitPlan } from '@shared/transitCommand'
import { plainLines } from '@shared/transitProgress'
import { observe, settle, startTransit, tick, transitShown, transitView, type Transit, type TransitView } from '@shared/runTransit'
import { splitCommandOutput } from './commandText'

/**
 * Run transit for a command Eaon's own agent runs (`run_command`): its trip
 * from the live output the call streams while it runs (`part.progress`, the
 * last few thousand characters, four times a second), settled by the exit
 * code it ends with. A chat's command has no terminal, so a tool that draws
 * its bar only for one (git, npm) prints less here than in the ADE; what it
 * does print, curl's meter, wget's dots, docker's layers, pip's and cargo's
 * lines, is read the same way.
 *
 * One trip per call, kept here by the call's id: the folded line of a run of
 * calls (chat/WorkRows.tsx) and the call's own card (StepCards.tsx) show the
 * same one, so opening the run doesn't start its clock again. Only a call
 * seen running gets one: a chat opened later shows its commands as they
 * ended, without a card that was never live.
 */

const trips = new Map<string, { plan: TransitPlan; transit: Transit }>()
const listeners = new Set<() => void>()
let version = 0
let timer: number | null = null

function changed(): void {
  version++
  for (const listener of listeners) listener()
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
const getVersion = (): number => version

/** One clock for every trip in a transcript: cards appear, the pill counts down, stalls show, landed ones go. */
function ensureClock(): void {
  if (timer !== null) return
  timer = window.setInterval(() => {
    const now = Date.now()
    for (const [id, trip] of trips) {
      if (trip.transit.endedAt === null) trip.transit = tick(trip.transit, now)
      else if (!transitShown(trip.transit, now)) trips.delete(id)
    }
    changed()
    if (trips.size === 0 && timer !== null) {
      window.clearInterval(timer)
      timer = null
    }
  }, 1000)
}

/** The call's output so far, read into its trip. */
function follow(part: ChatToolPart, plan: TransitPlan): void {
  const now = Date.now()
  const trip = trips.get(part.id)
  const transit = observe(trip?.transit ?? startTransit(plan, now), plainLines(part.progress ?? ''), now)
  if (trip && transit === trip.transit) return
  trips.set(part.id, { plan, transit })
  ensureClock()
  changed()
}

/** The call ended: done or failed by its exit code; refused or killed, stopped. */
function land(part: ChatToolPart): void {
  const trip = trips.get(part.id)
  if (!trip || trip.transit.endedAt !== null) return
  const now = Date.now()
  const { exit, signal, text } = splitCommandOutput(part.output)
  const last = part.status === 'denied' ? trip.transit : observe(trip.transit, plainLines(text), now)
  trip.transit =
    part.status === 'denied' || signal ? settle(last, now, 'stopped') : settle(last, now, 'exited', part.status === 'error' && exit === null ? 1 : exit)
  changed()
}

/** The trip a `run_command` call is on, while it is worth showing; null otherwise. */
export function useCommandTransit(part: ChatToolPart | null): { plan: TransitPlan; view: TransitView } | null {
  useSyncExternalStore(subscribe, getVersion)
  const command = part && typeof part.input.command === 'string' ? part.input.command : ''
  // A background command (a dev server) returns at once: no trip to follow.
  const background = part?.input.background === true
  const cwd = part && typeof part.input.cwd === 'string' ? part.input.cwd : null
  const plan = useMemo(() => (part?.name === 'run_command' && command && !background ? planCommand(command, cwd) : null), [part?.name, command, background, cwd])
  const running = part?.status === 'running'

  useEffect(() => {
    if (part && plan && running) follow(part, plan)
    // The output, the status and the plan say when to read again; the part object changes with each.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, running, part?.progress])

  useEffect(() => {
    if (part && !running) land(part)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, part?.status, part?.output])

  const trip = part ? trips.get(part.id) : undefined
  if (!trip) return null
  const now = Math.max(Date.now(), trip.transit.endedAt ?? 0)
  return transitShown(trip.transit, now) ? { plan: trip.plan, view: transitView(trip.transit, now) } : null
}
