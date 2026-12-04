import { useEffect, useState } from 'react'

/** The person's first name from their account, asked for once per window; null until it comes, or when there isn't one. */
let cached: string | null = null
let asked: Promise<string | null> | null = null

export function useFirstName(): string | null {
  const [name, setName] = useState(cached)
  useEffect(() => {
    if (cached !== null) return
    let live = true
    asked ??= window.api.app.firstName().catch(() => null)
    void asked.then((found) => {
      cached = found
      if (live) setName(found)
    })
    return () => {
      live = false
    }
  }, [])
  return name
}
