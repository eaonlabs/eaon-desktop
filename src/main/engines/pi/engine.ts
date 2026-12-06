import { join } from 'node:path'
import { app } from 'electron'
import { openTerminal, writeLaunchScript } from '../../features/connectApps/launch'
import { onPath } from '../../shellEnv'
import { PiEngine } from './index'

/** pi as an engine, with Electron's side of what it needs. */
export function piEngine(): PiEngine {
  return new PiEngine({
    which: onPath,
    env: () => process.env,
    dataDir: () => join(app.getPath('userData'), 'pi'),
    openTerminal: async (command, title) => {
      const script = writeLaunchScript(join(app.getPath('userData'), 'pi', 'login'), 'pi', { env: {}, command }, process.platform)
      const opened = await openTerminal(script, title)
      if (!opened.ok) throw new Error(`The terminal didn’t open: ${opened.error}. Run ${command} yourself, then type /login.`)
    }
  })
}
