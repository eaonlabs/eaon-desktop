/**
 * Why a step was held back, in a few words for its row, from the reason the
 * permission policy gave the model (main/agent/policy.ts). A step that only
 * said "Skipped" left the user guessing whether it failed, was refused, or
 * is waiting on them.
 */
const REASONS: [RegExp, string][] = [
  [/^This action could do lasting damage/, 'Needs your OK'],
  [/^This action needs the user's approval/, 'Needs your OK'],
  [/^The user denied this action/, 'You said no'],
  [/^This run is read-only/, 'Read-only run'],
  [/^This tool is disabled because the chat is read-only/, 'Read-only mode'],
  [/^The user blocked this tool/, 'Blocked in settings'],
  [/^Spending money is only ever/, 'No spending for others'],
  [/holds credentials/, 'Private files']
]

export function refusalLabel(output: string | null | undefined): string {
  const text = (output ?? '').trim()
  return REASONS.find(([pattern]) => pattern.test(text))?.[1] ?? 'Not run'
}

/** The reason as the user reads it: the policy's words are written to the model ("Do not work around it…"), so only the first sentence. */
export function refusalDetail(output: string | null | undefined): string {
  const text = (output ?? '').trim()
  if (!text) return 'Eaon held this step back.'
  const first = /^[^.]*\([^)]*\)[^.]*\.|^[^.]*\./.exec(text)?.[0] ?? text
  return first.replace(/\bthe user's\b/g, 'your').replace(/\bthe user\b/g, 'you')
}
