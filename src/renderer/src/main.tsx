import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { CrashScreen, reportRendererErrors } from './components/CrashScreen'
import { Splash } from './components/Splash'
import { startMotionClock } from './lib/motionClock'
import './styles/tokens.css'
import './styles/app.css'
import './styles/chat.css'
import './styles/agent.css'
import './styles/conversation.css'
import './styles/codeTools.css'
import './styles/gitAssist.css'
import './styles/diffView.css'
import './styles/ide.css'
import './styles/dock.css'
import './styles/work.css'
import './styles/controls.css'
import './styles/pages.css'
import './styles/browser.css'
import './styles/settings.css'
import './styles/themes.css'
import './styles/code.css'
import './styles/threads.css'
import './styles/scheduler.css'
import './styles/extension.css'
import './styles/computer.css'
import './styles/appControl.css'
import './styles/models.css'
import './styles/workers.css'
import './styles/workerLimits.css'
// Geist (SIL OFL 1.1), the Workers tab's face; only that tab names it, so nothing else loads it.
import '@fontsource-variable/geist/wght.css'
import './styles/workersLook.css'
import '@xterm/xterm/css/xterm.css'
import './styles/terminal.css'
import './styles/adeSquared.css'
import './styles/discord.css'
import './styles/channels.css'
import './styles/trading.css'
import './styles/email.css'
import './styles/connectApps.css'
import './styles/usage.css'
import './styles/cliAccounts.css'
import './styles/workerHost.css'
import './styles/computers.css'
import './styles/splash.css'
import './styles/agentUi.css'
// Last: Windows' own shapes over the rest (body[data-platform='win32']).
import './styles/windows.css'

reportRendererErrors()

// Working indicators step on one slow clock instead of animating at the screen's rate (lib/motionClock.ts).
startMotionClock()

// The window itself never scrolls: every list scrolls in its own box. If
// anything does move the page (a focus or scrollIntoView reaching for
// something that hangs past the window's edge), it goes straight back, or the
// whole app sits shifted up under the window controls.
window.addEventListener(
  'scroll',
  () => {
    if (window.scrollX !== 0 || window.scrollY !== 0) window.scrollTo(0, 0)
  },
  { passive: true }
)

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <CrashScreen>
      <App />
    </CrashScreen>
    {/* Over the app while it starts, crash page included; gone within three seconds. */}
    <Splash />
  </StrictMode>
)
