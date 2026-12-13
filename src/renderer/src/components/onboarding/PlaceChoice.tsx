import { type CSSProperties, type JSX } from 'react'
import { Check } from '../icons'
import { useShallow } from 'zustand/react/shallow'
import { shownTabs, TAB_LABEL, type AppTab } from '@shared/tabs'
import { useApp } from '../../state/store'
import { moveTabsTo, TAB_ICON } from '../ModeSwitch'
import '../../styles/tabsPlace.css'

export type TabsPlace = 'sidebar' | 'top'

const OPTIONS: { value: TabsPlace; label: string; hint: string }[] = [
  { value: 'sidebar', label: 'In the sidebar', hint: 'A pill, top of the sidebar' },
  { value: 'top', label: 'In the top bar', hint: 'Named, in the middle' }
]

/**
 * Where the tabs go, shown rather than described: two small windows with the
 * tabs as they are now, as the sidebar's track under the window controls
 * (the tab in front a raised pill with its name, the others icons) or as the
 * named switch in the middle of the top bar. A choice applies at once,
 * so the real app behind changes with it. The setup's step and the popup
 * after updating both use it; Settings → General → Tabs has the same setting.
 */
export function PlaceChoice({ style }: { style?: CSSProperties }): JSX.Element {
  const place = useApp((s) => s.settings?.general.tabsPlace ?? 'sidebar')
  const tabs = useApp(useShallow((s) => shownTabs(s.settings?.general.tabs)))
  return (
    <div className="tabs-place__cards" role="radiogroup" aria-label="Where the tabs go" style={style}>
      {OPTIONS.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={place === option.value}
          className="onboarding__place"
          data-on={place === option.value || undefined}
          onClick={() => moveTabsTo(option.value)}
        >
          <PlacePreview place={option.value} tabs={tabs} />
          <span className="onboarding__place-text">
            <span className="onboarding__place-label">
              <span className="onboarding__place-check" aria-hidden>
                <Check size={10} strokeWidth={3} />
              </span>
              {option.label}
            </span>
            <span className="onboarding__place-hint">{option.hint}</span>
          </span>
        </button>
      ))}
    </div>
  )
}

/** A small window with the tabs where they would go: the sidebar's track along its top, or the named switch in the top bar. */
function PlacePreview({ place, tabs }: { place: TabsPlace; tabs: AppTab[] }): JSX.Element {
  return (
    <span className="onboarding__window" data-place={place} aria-hidden style={{ '--n': tabs.length } as CSSProperties}>
      <span className="onboarding__window-side">
        <span className="onboarding__window-lights">
          <i />
          <i />
          <i />
        </span>
        {place === 'sidebar' && (
          <span className="onboarding__window-icons">
            {tabs.map((tab, i) => (
              <span key={tab} className="onboarding__window-icon" data-on={i === 0 || undefined}>
                {TAB_ICON[tab](9)}
                {i === 0 && <span className="onboarding__window-tab">{TAB_LABEL[tab]}</span>}
              </span>
            ))}
          </span>
        )}
        <span className="onboarding__window-rows">
          <i />
          <i />
          <i />
          <i />
        </span>
      </span>
      <span className="onboarding__window-main">
        <span className="onboarding__window-top">
          {place === 'top' && (
            <span className="onboarding__window-switch">
              <span className="onboarding__window-thumb" />
              {tabs.map((tab) => (
                <span key={tab} className="onboarding__window-name">
                  {TAB_LABEL[tab]}
                </span>
              ))}
            </span>
          )}
        </span>
        <span className="onboarding__window-body">
          <i />
          <i />
          <i />
        </span>
        <span className="onboarding__window-box" />
      </span>
    </span>
  )
}
