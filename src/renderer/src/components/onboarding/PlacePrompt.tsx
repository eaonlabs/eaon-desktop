import { useEffect, type JSX } from 'react'
import { placePromptDue } from '@shared/tabs'
import { useApp } from '../../state/store'
import { Modal } from '../ui'
import { PlaceChoice } from './PlaceChoice'
import { useOnboarding } from './onboardingStore'

/**
 * "Where should your tabs go?", once, for an install updated from before the
 * tabs could sit in the sidebar. Its tabs stay in the top bar, where they
 * were (main/features/onboarding.ts), until it picks: the two small windows
 * show each place with its own tabs, and a pick applies at once, so the app
 * behind changes with it. Done and Escape keep what's picked; it isn't
 * asked again. It waits for the what's-new tour and "Pick your tabs".
 *
 * Whether it's up is kept apart from whether it's due, as TabsPrompt does:
 * a window that answered it closes it in the others.
 */
export function PlacePrompt(): JSX.Element | null {
  const due = useApp((s) => placePromptDue(s.settings))
  const asked = useApp((s) => s.settings?.onboarding.placeAsked === true)
  const patchSettings = useApp((s) => s.patchSettings)
  const open = useOnboarding((s) => s.placeOpen)
  const setPlaceOpen = useOnboarding((s) => s.setPlaceOpen)
  const touring = useOnboarding((s) => s.tourOpen)
  const tabsOpen = useOnboarding((s) => s.tabsOpen)

  useEffect(() => {
    if (due && !touring && !tabsOpen) setPlaceOpen(true)
  }, [due, touring, tabsOpen, setPlaceOpen])
  useEffect(() => {
    if (asked) setPlaceOpen(false)
  }, [asked, setPlaceOpen])

  const close = (): void => {
    setPlaceOpen(false)
    void patchSettings({ onboarding: { placeAsked: true } })
  }

  return (
    <Modal
      open={open && !touring && !tabsOpen}
      onClose={close}
      title="Where should your tabs go?"
      width={520}
      showClose={false}
      actions={
        <>
          <span className="modal__why">You can change this later in Settings → General.</span>
          <button type="button" className="btn btn--primary" autoFocus onClick={close}>
            Done
          </button>
        </>
      }
    >
      <p className="place-prompt__lead">Your tabs can now sit at the top of the sidebar: the one you’re on is a pill with its name, the others icons. They stay in the top bar until you pick.</p>
      <PlaceChoice />
    </Modal>
  )
}
