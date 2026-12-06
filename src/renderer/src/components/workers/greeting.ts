import type { WorkerAccess } from '@shared/workers'

/**
 * A new worker's first words, the way a new colleague would say them: hello
 * by name, at the time of day it was made; who it is and what it can already
 * use; then what it can do from right here on this computer, as far as its
 * freedom goes. Pure, so it reads the same every time the conversation opens.
 */
export interface GreetingInput {
  name: string
  purpose: string
  access: WorkerAccess
  /** The person's first name, when the account has one. */
  user: string | null
  /** When the worker was made: the hello is for that moment. */
  at: number
  /** The apps it can use now, by name. */
  apps: string[]
  platform: string
}

export function greeting({ name, purpose, access, user, at, apps, platform }: GreetingInput): { hello: string; offer: string } {
  const hour = new Date(at).getHours()
  const to = user ? ` ${user}` : ''
  const opener =
    hour >= 5 && hour < 12
      ? `Morning${user ? `, ${user}` : ''}.`
      : hour >= 12 && hour < 17
        ? `Hey${to}.`
        : hour >= 17 && hour < 22
          ? `Evening${user ? `, ${user}` : ''}.`
          : `Hey${to}, working late?`
  const using =
    apps.length === 0
      ? 'so for now it’s just me: no apps connected yet.'
      : `and I can already use ${list(apps)}.`
  const hello = `${opener} I’m ${name}, brand new, ${using}`

  const device = platform === 'darwin' ? 'Mac' : platform === 'win32' ? 'PC' : 'computer'
  if (purpose.trim()) {
    return { hello, offer: `You set me up for this: “${purpose.trim()}” Pick a way to start below, or just tell me what you need.` }
  }
  const offer =
    access === 'read-only'
      ? `I work right here on your ${device}, so I can look through your files, keep an eye on something for you, or answer something you’re stuck on. I won’t change anything.`
      : `I work right here on your ${device}, so I can go through your files and tidy them up, keep an eye on something for you, set up a reminder or a routine, or just answer something you’re stuck on.`
  return { hello, offer }
}

/** "Gmail", "Gmail and Slack", "Gmail, Slack and 3 more". */
function list(names: string[]): string {
  if (names.length === 1) return names[0]
  if (names.length === 2) return `${names[0]} and ${names[1]}`
  return names.length === 3 ? `${names[0]}, ${names[1]} and ${names[2]}` : `${names[0]}, ${names[1]} and ${names.length - 2} more`
}
