import { create } from 'zustand'
import type { EaonCodeStatus } from '@shared/eaonCode'
import { useApp } from '../../state/store'
import { useAdeSessions } from './sessionsStore'

/**
 * The ADE's state: which folder its terminals run in (the open session's —
 * see sessionsStore), the project folders opened before, and Eaon Code's
 * install status (for its Settings page and the "Eaon Code" terminal agent).
 *
 * The ADE is terminals only. It used to also drive an Eaon Code agent over
 * RPC — opening a folder started that process — and none of that runs now:
 * each pane runs its own CLI agent (Eaon Code, Claude Code, Codex…) as itself.
 */

interface CodeState {
  initialised: boolean
  status: EaonCodeStatus | null
  checking: boolean
  cwd: string | null
  recents: string[]
  toast: string | null

  init: () => Promise<void>
  refreshStatus: (refresh?: boolean) => Promise<EaonCodeStatus>
  chooseFolder: () => Promise<void>
  openFolder: (cwd: string) => Promise<void>
  forgetFolder: (cwd: string) => Promise<void>
  dismissToast: () => void
}

const api = (): typeof window.api.eaonCode => window.api.eaonCode
/** The first load, once started: what a second `init` waits for. */
let initing: Promise<void> | null = null

/**
 * The folder reopened at launch, when it has gone since (moved, deleted, a
 * drive unplugged): the ADE says so and shows the folder picker, as clicking
 * that session in the sidebar does, rather than panes that each fail in it.
 * After the first paint, so a slow session list never holds up the ADE.
 */
async function leaveIfGone(cwd: string): Promise<void> {
  const sessions = useAdeSessions.getState()
  if (!sessions.loaded) await sessions.load()
  const session = useAdeSessions.getState().sessions.find((s) => s.cwd === cwd)
  if (!session?.missing || useCode.getState().cwd !== cwd) return
  useCode.setState({ cwd: null, toast: `${cwd} isn’t there any more, so the ADE didn’t open it. Bring the folder back, or remove its session from the sidebar.` })
}

export const useCode = create<CodeState>((set, get) => ({
  initialised: false,
  status: null,
  checking: false,
  cwd: null,
  recents: [],
  toast: null,

  init() {
    // Once; a second caller waits for the first (Code's mode switch opens a folder right after).
    initing ??= (async () => {
      set({ initialised: true })
      const recents = await api().recents()
      const cwd = useApp.getState().settings?.eaonCode.lastCwd ?? recents[0] ?? null
      set({ recents, cwd })
      void get().refreshStatus(false)
      if (cwd) void leaveIfGone(cwd)
    })()
    return initing
  },

  async refreshStatus(refresh = true) {
    set({ checking: true })
    try {
      const status = await api().status(refresh)
      set({ status })
      return status
    } finally {
      set({ checking: false })
    }
  },

  async chooseFolder() {
    const picked = await api().pickFolder()
    if (picked) await get().openFolder(picked)
  },

  // A folder opened is its own session in the ADE (made the first time).
  async openFolder(cwd) {
    try {
      await useAdeSessions.getState().openFolder(cwd)
    } catch (error) {
      set({ toast: (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') })
    }
  },

  async forgetFolder(cwd) {
    const recents = await api().forgetRecent(cwd)
    set({ recents })
    // Forgetting the open folder closes it: its terminals keep running, but
    // the ADE falls back to the next recent (or asks for one).
    if (get().cwd === cwd) {
      const next = recents[0] ?? null
      set({ cwd: next })
      if (next) void api().useFolder(next)
    }
  },

  dismissToast() {
    set({ toast: null })
  }
}))
