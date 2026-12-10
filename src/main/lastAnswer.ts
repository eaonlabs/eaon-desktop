/**
 * An ask of the OS that can fail for reasons that say nothing about the
 * answer: a process that runs out of time on a machine short of memory or
 * busy with a build. Wrapped here, a failed ask is answered with the last
 * answer given for the same key, and callers asking for the same key at once
 * share one ask rather than each starting a process of its own. One that has
 * never answered still fails, for the caller to decide what stands in.
 */
export function lastAnswer<A, T>(ask: (arg: A) => Promise<T>, keyOf: (arg: A) => string): (arg: A) => Promise<T> {
  const known = new Map<string, T>()
  const asking = new Map<string, Promise<T>>()
  return (arg) => {
    const key = keyOf(arg)
    const pending = asking.get(key)
    if (pending) return pending
    const next = ask(arg)
      .then(
        (answer) => {
          known.set(key, answer)
          return answer
        },
        (error: unknown) => {
          if (known.has(key)) return known.get(key) as T
          throw error
        }
      )
      .finally(() => asking.delete(key))
    asking.set(key, next)
    return next
  }
}
