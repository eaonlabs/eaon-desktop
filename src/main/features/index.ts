import { browserUseFeature } from './browserUse'
import { inAppBrowserFeature } from './inAppBrowser'
import { computerUseFeature } from './computerUse'
import { simulatorPaneFeature } from './simulatorPane'
import { appControlFeature } from './appControl'
import { discordPresenceFeature } from './discordPresence'
import { eaonCodeFeature } from './eaonCode'
import { schedulerFeature } from './scheduler'
import { skillsFeature } from './skills'
import { modelLibraryFeature } from './modelLibrary'
import { libraryFeature } from './library'
import { workspaceFilesFeature } from './workspaceFiles'
import { chatCodeFeature } from './chatCode'
import { wallpaperFeature } from './wallpaper'
import { terminalsFeature } from './terminals'
import { adeFeature } from './ade'
import { adeToolsFeature } from './adeTools'
import { prReviewFeature } from './prReview'
import { linearFeature } from './linear'
import { trackersFeature } from './trackers'
import { workersFeature } from './workers'
import { workerHostFeature } from './workerHost'
import { vmsFeature } from './vms'
import { remoteFeature } from './remote'
import { rcFeature } from './rc'
import { awakeFeature } from './awake'
import { controlFeature } from './control'
import { starRepoFeature } from './starRepo'
import { githubAccountFeature } from './githubAccount'
import { toknCliFeature } from './toknCli'
import { freeCreditsFeature } from './freeCredits'
import { cliAccountsFeature } from './cliAccounts'
import { channelsFeature } from './channels'
import { agentBrowserFeature } from './agentBrowser'
import { emailFeature } from './email'
import { tradingFeature } from './trading'
import { pluginsFeature } from './plugins'
import { providerAuthFeature } from './providerAuth'
import { voiceFeature } from './voice'
import { voiceCallFeature } from './voiceCall'
import { providerUsageFeature } from './providerUsage'
import { agentProvidersFeature } from './agentProviders'
import { gatewayFeature } from './gateway'
import { connectAppsFeature } from './connectApps'
import { linkAccountsFeature } from './linkAccounts'
import { importAppsFeature } from './importApps'
import { agentAppsFeature } from './agentApps'
import { providerLogosFeature } from './providerLogos'
import { projectAvatarsFeature } from './projectAvatars'
import { usageFeature } from './usage'
import { paymentsFeature } from './payments'
import { enginesFeature } from './engines'
import { enterpriseFeature } from './enterprise'
import { gitAssistFeature } from './gitAssist'
import { searchReplaceFeature } from './searchReplace'
import { gitHistoryFeature } from './gitHistory'
import { personalizeFeature } from './personalize'
import { chatExportFeature } from './chatExport'
import { savedPromptsFeature } from './savedPrompts'
import { chatContextFeature } from './chatContext'
import { sideQuestionFeature } from './sideQuestion'
import { predictFeature } from './predict'
import { mcpToolsFeature } from './mcpTools'
import { environmentsFeature } from './environments'
import type { Feature } from './types'

/** Every feature module, registered in this order at startup. */
export const FEATURES: Feature[] = [
  // First, so the policy is read and logged before anything it governs starts.
  enterpriseFeature,
  // Early: chats, workers, terminals and Eaon Remote tell it when they have work going.
  awakeFeature,
  providerAuthFeature,
  // Agent engines (Codex…) before workers, which run turns on them.
  enginesFeature,
  pluginsFeature,
  // Custom instructions and memory for Chat; its `remember` tool is offered to the loop like the mods' tools.
  personalizeFeature,
  chatExportFeature,
  savedPromptsFeature,
  modelLibraryFeature,
  skillsFeature,
  computerUseFeature,
  simulatorPaneFeature,
  appControlFeature,
  browserUseFeature,
  inAppBrowserFeature,
  schedulerFeature,
  eaonCodeFeature,
  libraryFeature,
  workspaceFilesFeature,
  chatCodeFeature,
  wallpaperFeature,
  terminalsFeature,
  adeFeature,
  adeToolsFeature,
  // Cloud environments: sessions on exe.dev VMs and other machines, reached as the ADE's SSH hosts.
  environmentsFeature,
  // Make ADE sessions, so after it.
  prReviewFeature,
  linearFeature,
  trackersFeature,
  workersFeature,
  // Built on the workers engine, so after it; before the worker computer, which may move them with the workers.
  channelsFeature,
  // Decides where the workers run (here, or on a linked worker computer) before anything else uses them.
  workerHostFeature,
  // After the worker computer's link, which it reaches that computer's VMs through.
  vmsFeature,
  // Follows the workers engine, so right after it.
  remoteFeature,
  // After workers, terminals and the ADE, whose parts it serves.
  rcFeature,
  // Drives the app for Eaon CLI; needs the workers service, so after it.
  controlFeature,
  agentBrowserFeature,
  // Types card details into the agent's browser, so after it.
  paymentsFeature,
  emailFeature,
  tradingFeature,
  voiceFeature,
  // Voice chat with a worker; built on the workers engine.
  voiceCallFeature,
  providerUsageFeature,
  agentProvidersFeature,
  gatewayFeature,
  connectAppsFeature,
  linkAccountsFeature,
  importAppsFeature,
  // Brings other apps' sessions into the ADE's.
  agentAppsFeature,
  providerLogosFeature,
  projectAvatarsFeature,
  usageFeature,
  starRepoFeature,
  githubAccountFeature,
  toknCliFeature,
  freeCreditsFeature,
  cliAccountsFeature,
  discordPresenceFeature,
  // After the ADE, whose sessions' folders it may work in.
  gitAssistFeature,
  searchReplaceFeature,
  gitHistoryFeature,
  // What Chat's message box pulls in (git, terminals, rules files, prompt commands); reads the chat folders the dock may.
  chatContextFeature,
  sideQuestionFeature,
  // Predictive text in the message boxes and the ADE's agent prompts.
  predictFeature,
  mcpToolsFeature
]
