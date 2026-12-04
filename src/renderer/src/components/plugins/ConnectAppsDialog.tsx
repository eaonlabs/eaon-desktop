import { create } from 'zustand'
import { Modal } from '../ui'
import { PluginCatalog } from './PluginCatalog'

/**
 * Connect apps, as a dialog over whatever is open: the plugin catalog
 * (PluginCatalog) with its search, kinds of app, and Connect on every item.
 * Mounted once in App; anything opens it with openConnectApps(), and anything
 * that leaves for a page from inside it (Custom server) closes it first.
 */

export const useConnectApps = create<{ open: boolean; setOpen: (open: boolean) => void }>((set) => ({
  open: false,
  setOpen: (open) => set({ open })
}))

export const openConnectApps = (): void => useConnectApps.getState().setOpen(true)

export function ConnectAppsDialog(): JSX.Element | null {
  const open = useConnectApps((s) => s.open)
  const setOpen = useConnectApps((s) => s.setOpen)
  const close = (): void => setOpen(false)
  return (
    <Modal open={open} onClose={close} title="Connect apps" hideTitle className="modal--apps">
      <PluginCatalog variant="dialog" onLeave={close} />
    </Modal>
  )
}
