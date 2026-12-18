import type { JSX } from 'react'
import { Settings2 } from '../../icons'
import { useShallow } from 'zustand/react/shallow'
import { useApp } from '../../../state/store'
import { Segmented, Switch } from '../../ui'

/**
 * The top of Settings → Usage: its two views, Token usage (this page) and
 * Machine resources (System Monitor's page), as tabs, and the switch for
 * the plan rings in the sidebar, with a way to their options (Usage &
 * limits).
 */

const TABS: { value: 'usage' | 'system'; label: string }[] = [
  { value: 'usage', label: 'Token usage' },
  { value: 'system', label: 'Machine resources' }
]
const RINGS = ['codex', 'claude']

export function UsageTabs({ current }: { current: 'usage' | 'system' }): JSX.Element {
  const { limits, patchSettings, setSettingsPage } = useApp(
    useShallow((s) => ({ limits: s.settings?.usageLimits, patchSettings: s.patchSettings, setSettingsPage: s.setSettingsPage }))
  )
  const rings = limits?.sidebar ?? RINGS
  return (
    <div className="usage-tabs">
      <h1 className="settings__h1 usage-tabs__title">{current === 'usage' ? 'Usage' : 'Machine resources'}</h1>
      <Segmented className="usage-tabs__list" label="Usage" value={current} options={TABS} onChange={setSettingsPage} />
      <label className="usage-tabs__rings">
        <span>Show plan rings in the sidebar</span>
        <Switch
          label="Show plan rings in the sidebar"
          checked={rings.length > 0}
          onChange={(on) =>
            void patchSettings({ usageLimits: { ring: 'both', details: false, banked: true, tokens: true, ...limits, sidebar: on ? RINGS : [] } })
          }
        />
      </label>
      <button type="button" className="btn btn--ghost btn--sm" title="Which plans and accounts the rings show" onClick={() => setSettingsPage('usage-limits')}>
        <Settings2 size={14} strokeWidth={1.9} />
        Choose rings
      </button>
    </div>
  )
}
