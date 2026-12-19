import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { PostReviewResult, PrReview, ReviewState, StartReviewResult } from '@shared/prReview'
import type { LinearIssuesResult, LinearStatus, StartIssueResult } from '@shared/linear'
import type { TrackerId, TrackerIssuesResult, TrackerStartResult, TrackerStatus } from '@shared/trackers'
import type {
  Chat,
  DownloadedModel,
  LocalServerStatus,
  McpServer,
  McpServerStatus,
  IndexStatus,
  McpTool,
  ModelDetail,
  ModelDownloadProgress,
  ModelSearchResult,
  PullRequestAction,
  PullRequestDetail,
  PullRequestsResult,
  SystemInfo,
  Project,
  Provider,
  Settings,
  StreamEvent,
  StreamRequest,
  UpdateStatus,
  Workspace
} from '@shared/types'
import type { ModelEdit, ModelsRefresh } from '@shared/providers'
import { providerAuthApi } from './features/providerAuth'
import { pluginsApi } from './features/plugins'
import { schedulerApi } from './features/scheduler'
import { computerUseApi } from './features/computerUse'
import { simulatorApi } from './features/simulator'
import { appControlApi } from './features/appControl'
import { browserControlApi } from './features/browserControl'
import { inAppBrowserApi } from './features/inAppBrowser'
import { eaonCodeApi } from './features/eaonCode'
import { discordApi } from './features/discordPresence'
import { modelLibraryApi } from './features/modelLibrary'
import { libraryApi } from './features/library'
import { workspaceFilesApi } from './features/workspaceFiles'
import { chatCodeApi } from './features/chatCode'
import { gitAssistApi } from './features/gitAssist'
import { searchReplaceApi } from './features/searchReplace'
import { gitHistoryApi } from './features/gitHistory'
import { chatContextApi } from './features/chatContext'
import { sideQuestionApi } from './features/sideQuestion'
import { predictApi } from './features/predict'
import { wallpaperApi } from './features/wallpaper'
import { terminalsApi } from './features/terminals'
import { adeApi } from './features/ade'
import { environmentsApi } from './features/environments'
import { adeToolsApi } from './features/adeTools'
import { workersApi } from './features/workers'
import { channelsApi } from './features/channels'
import { agentBrowserApi } from './features/agentBrowser'
import { emailApi } from './features/email'
import { tradingApi } from './features/trading'
import { voiceApi } from './features/voice'
import { voiceCallApi } from './features/voiceCall'
import { providerUsageApi } from './features/providerUsage'
import { agentProvidersApi } from './features/agentProviders'
import { gatewayApi } from './features/gateway'
import { connectAppsApi } from './features/connectApps'
import { linkAccountsApi } from './features/linkAccounts'
import { importAppsApi } from './features/importApps'
import { agentAppsApi } from './features/agentApps'
import { providerLogosApi } from './features/providerLogos'
import { projectAvatarsApi } from './features/projectAvatars'
import { usageApi } from './features/usage'
import { personalizeApi } from './features/personalize'
import { chatExportApi } from './features/chatExport'
import { savedPromptsApi } from './features/savedPrompts'
import { toknCliApi } from './features/toknCli'
import { paymentsApi } from './features/payments'
import { enginesApi } from './features/engines'
import { storageApi } from './features/storage'
import { remoteApi } from './features/remote'
import { workerHostApi } from './features/workerHost'
import { vmsApi } from './features/vms'
import { rcApi } from './features/rc'
import { awakeApi } from './features/awake'
import { controlApi } from './features/control'
import { starApi } from './features/star'
import { githubAccountApi } from './features/githubAccount'
import { freeCreditsApi } from './features/freeCredits'
import { cliAccountsApi } from './features/cliAccounts'
import { enterpriseApi } from './features/enterprise'
import { mcpToolsApi } from './features/mcpTools'

/** Subscribes to a main-process event; returns the unsubscribe. */
function on<T>(channel: string, handler: (payload: T) => void): () => void {
  const listener = (_e: unknown, payload: T): void => handler(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const MENU_CHANNELS = ['menu:settings', 'menu:new-chat', 'menu:archive-chat', 'menu:toggle-sidebar', 'menu:toggle-panel', 'menu:whats-new', 'menu:tour', 'menu:release-notes']
let menuHandler: ((command: string) => void) | null = null
const menuQueue: string[] = []
for (const channel of MENU_CHANNELS) {
  ipcRenderer.on(channel, () => {
    const command = channel.replace('menu:', '')
    if (menuHandler) menuHandler(command)
    else menuQueue.push(command)
  })
}

const api = {
  /**
   * Exposed as a value rather than an IPC call because the renderer needs it
   * before first paint: the header layout reserves space on the left for macOS
   * traffic lights and on the right for the Windows caption buttons, and a
   * round-trip would mean a visible reflow.
   */
  platform: process.platform as 'darwin' | 'win32' | 'linux',
  settings: {
    get: (): Promise<Settings> => ipcRenderer.invoke('settings:get'),
    patch: (patch: Partial<Settings>): Promise<Settings> => ipcRenderer.invoke('settings:patch', patch),
    /** Another window changed the settings; carries the whole new object. */
    onChanged: (handler: (settings: Settings) => void): (() => void) => on('settings:changed', handler)
  },
  workspaces: {
    get: (): Promise<Workspace[]> => ipcRenderer.invoke('workspaces:get'),
    save: (value: Workspace[]): Promise<Workspace[]> => ipcRenderer.invoke('workspaces:save', value),
    onChanged: (handler: (workspaces: Workspace[]) => void): (() => void) => on('workspaces:changed', handler)
  },
  projects: {
    get: (): Promise<Project[]> => ipcRenderer.invoke('projects:get'),
    save: (value: Project[]): Promise<Project[]> => ipcRenderer.invoke('projects:save', value),
    onChanged: (handler: (projects: Project[]) => void): (() => void) => on('projects:changed', handler)
  },
  chats: {
    get: (): Promise<Chat[]> => ipcRenderer.invoke('chats:get'),
    /**
     * Saves the chats this window changed and the ones it deleted; main merges
     * them into the one list every window shares and tells the other windows.
     */
    /** `checkpoint`: a save made while a reply is still streaming; main writes it but doesn't send it to the other windows. */
    apply: (upserts: Chat[], removed: string[], checkpoint = false): Promise<void> => ipcRenderer.invoke('chats:apply', upserts, removed, checkpoint),
    /** Another window (or a scheduled run) changed these chats. */
    onChanged: (handler: (change: { upserts: Chat[]; removed: string[] }) => void): (() => void) => on('chats:changed', handler),
    /** Replies being written right now, in any window: not to be marked interrupted on load. */
    activeRuns: (): Promise<string[]> => ipcRenderer.invoke('chat:active-runs'),
    /** The chats the last quit or a crash cut off mid-reply, for this window to carry on: each goes to one window (shared/carryOn.ts). */
    claimCarryOn: (): Promise<string[]> => ipcRenderer.invoke('chats:claim-carry-on')
  },
  window: {
    /** Opens another Eaon window. */
    open: (): Promise<void> => ipcRenderer.invoke('window:new')
  },
  mcp: {
    get: (): Promise<McpServer[]> => ipcRenderer.invoke('mcp:get'),
    save: (value: McpServer[]): Promise<McpServer[]> => ipcRenderer.invoke('mcp:save', value),
    statuses: (): Promise<McpServerStatus[]> => ipcRenderer.invoke('mcp:statuses'),
    tools: (): Promise<McpTool[]> => ipcRenderer.invoke('mcp:tools'),
    /** Every connected tool, including those turned off in Settings. */
    allTools: (): Promise<McpTool[]> => ipcRenderer.invoke('mcp:all-tools'),
    sync: (): Promise<void> => ipcRenderer.invoke('mcp:sync'),
    onStatus: (handler: (statuses: McpServerStatus[]) => void): (() => void) => {
      const listener = (_e: unknown, payload: McpServerStatus[]): void => handler(payload)
      ipcRenderer.on('mcp:status', listener)
      return () => ipcRenderer.removeListener('mcp:status', listener)
    }
  },
  localServer: {
    status: (): Promise<LocalServerStatus> => ipcRenderer.invoke('local-server:status'),
    start: (): Promise<LocalServerStatus> => ipcRenderer.invoke('local-server:start'),
    stop: (): Promise<LocalServerStatus> => ipcRenderer.invoke('local-server:stop'),
    onStatus: (handler: (status: LocalServerStatus) => void): (() => void) => {
      const listener = (_e: unknown, payload: LocalServerStatus): void => handler(payload)
      ipcRenderer.on('local-server:status', listener)
      return () => ipcRenderer.removeListener('local-server:status', listener)
    }
  },
  system: {
    info: (): Promise<SystemInfo> => ipcRenderer.invoke('system:info')
  },
  github: {
    pullRequests: (): Promise<PullRequestsResult> => ipcRenderer.invoke('github:pull-requests'),
    /** One pull request in full: description, reviews, checks, mergeability, what the repo allows. */
    detail: (url: string): Promise<PullRequestDetail> => ipcRenderer.invoke('github:pr-detail', url),
    /** Its changes as a unified diff. */
    diff: (url: string): Promise<string> => ipcRenderer.invoke('github:pr-diff', url),
    merge: (url: string, options: { method: 'squash' | 'merge' | 'rebase'; deleteBranch: boolean; auto: boolean; subject?: string; body?: string }): Promise<PullRequestAction> =>
      ipcRenderer.invoke('github:pr-merge', url, options),
    act: (url: string, action: 'approve' | 'ready' | 'draft' | 'close' | 'reopen' | 'update-branch' | 'disable-auto'): Promise<PullRequestAction> =>
      ipcRenderer.invoke('github:pr-action', url, action),
    /** A comment on its conversation, as the signed-in GitHub user. */
    comment: (url: string, body: string): Promise<PullRequestAction> => ipcRenderer.invoke('github:pr-comment', url, body)
  },
  /** A pull request reviewed by an agent in the ADE, posted by the person (shared/prReview.ts). */
  prReview: {
    start: (url: string): Promise<StartReviewResult> => ipcRenderer.invoke('pr-review:start', url),
    list: (): Promise<ReviewState[]> => ipcRenderer.invoke('pr-review:list'),
    post: (url: string, review: PrReview): Promise<PostReviewResult> => ipcRenderer.invoke('pr-review:post', url, review)
  },
  /** Linear issues as ADE sessions (shared/linear.ts). */
  linear: {
    status: (): Promise<LinearStatus> => ipcRenderer.invoke('linear:status'),
    connect: (key: string): Promise<LinearStatus> => ipcRenderer.invoke('linear:connect', key),
    disconnect: (): Promise<LinearStatus> => ipcRenderer.invoke('linear:disconnect'),
    issues: (): Promise<LinearIssuesResult> => ipcRenderer.invoke('linear:issues'),
    start: (issueId: string, project: string): Promise<StartIssueResult> => ipcRenderer.invoke('linear:start', issueId, project),
    sync: (): Promise<void> => ipcRenderer.invoke('linear:sync')
  },
  /** Jira and GitHub issues as ADE sessions (shared/trackers.ts). */
  trackers: {
    status: (tracker: TrackerId): Promise<TrackerStatus> => ipcRenderer.invoke('trackers:status', tracker),
    connect: (tracker: TrackerId, input?: { site: string; email: string; token: string }): Promise<TrackerStatus> => ipcRenderer.invoke('trackers:connect', tracker, input),
    disconnect: (tracker: TrackerId): Promise<TrackerStatus> => ipcRenderer.invoke('trackers:disconnect', tracker),
    issues: (tracker: TrackerId): Promise<TrackerIssuesResult> => ipcRenderer.invoke('trackers:issues', tracker),
    start: (tracker: TrackerId, id: string, project: string): Promise<TrackerStartResult> => ipcRenderer.invoke('trackers:start', tracker, id, project),
    sync: (): Promise<void> => ipcRenderer.invoke('trackers:sync')
  },
  codeIndex: {
    status: (cwd: string | null): Promise<IndexStatus> => ipcRenderer.invoke('index:status', cwd),
    build: (cwd: string, force = false): Promise<IndexStatus> => ipcRenderer.invoke('index:build', cwd, force),
    cancel: (): Promise<void> => ipcRenderer.invoke('index:cancel'),
    clear: (cwd: string): Promise<void> => ipcRenderer.invoke('index:clear', cwd),
    embeddingModels: (): Promise<{
      models: { providerId: string; modelId: string; label: string; dimensions: number }[]
      state: string
    }> => ipcRenderer.invoke('index:embedding-models'),
    onStatus: (handler: (status: IndexStatus) => void): (() => void) => {
      const listener = (_e: unknown, payload: IndexStatus): void => handler(payload)
      ipcRenderer.on('index:status', listener)
      return () => ipcRenderer.removeListener('index:status', listener)
    }
  },
  providers: {
    list: (): Promise<Provider[]> => ipcRenderer.invoke('providers:list'),
    update: (id: string, patch: Partial<Pick<Provider, 'baseUrl' | 'enabled' | 'name' | 'kind'>>): Promise<Provider[]> =>
      ipcRenderer.invoke('providers:update', id, patch),
    remove: (id: string): Promise<Provider[]> => ipcRenderer.invoke('providers:remove', id),
    refreshModels: (id: string) => ipcRenderer.invoke('providers:refresh-models', id),
    refreshLocal: (): Promise<boolean> => ipcRenderer.invoke('providers:refresh-local'),
    /** Re-reads models.dev and, when usable, the provider's own listing; says what changed. */
    refresh: (id: string): Promise<ModelsRefresh> => ipcRenderer.invoke('providers:refresh', id),
    /** Remove, restore, add or rename a model; returns the updated providers. */
    editModels: (id: string, edit: ModelEdit): Promise<Provider[]> => ipcRenderer.invoke('providers:edit-models', id, edit),
    test: (id: string): Promise<{ ok: boolean; message: string }> => ipcRenderer.invoke('providers:test', id),
    /** Fired when a background refresh (local runtimes) changed some provider's model list. */
    onChanged: (handler: () => void): (() => void) => {
      const listener = (): void => handler()
      ipcRenderer.on('providers:changed', listener)
      return () => ipcRenderer.removeListener('providers:changed', listener)
    }
  },
  keys: {
    set: (id: string, key: string): Promise<Provider[]> => ipcRenderer.invoke('keys:set', id, key),
    clear: (id: string): Promise<Provider[]> => ipcRenderer.invoke('keys:clear', id),
    hint: (id: string): Promise<string | null> => ipcRenderer.invoke('keys:hint', id),
    reveal: (id: string): Promise<string | null> => ipcRenderer.invoke('keys:reveal', id),
    /** A masked hint per fallback key ("sk-p…a1b2"); the keys themselves stay in main. */
    getFallbacks: (id: string): Promise<string[]> => ipcRenderer.invoke('keys:get-fallbacks', id),
    addFallback: (id: string, key: string): Promise<Provider[]> => ipcRenderer.invoke('keys:add-fallback', id, key),
    removeFallback: (id: string, index: number): Promise<Provider[]> => ipcRenderer.invoke('keys:remove-fallback', id, index),
    setFallbacks: (id: string, keys: string[]): Promise<Provider[]> =>
      ipcRenderer.invoke('keys:set-fallbacks', id, keys)
  },
  chat: {
    stream: (request: StreamRequest): Promise<void> => ipcRenderer.invoke('chat:stream', request),
    cancel: (messageId: string): Promise<void> => ipcRenderer.invoke('chat:cancel', messageId),
    pauseGoal: (messageId: string): Promise<void> => ipcRenderer.invoke('chat:pause-goal', messageId),
    approve: (requestId: string, approved: boolean): Promise<void> =>
      ipcRenderer.invoke('chat:approve', requestId, approved),
    /** Answers to an `ask_user_question` pop-up, one list a question; null when it was dismissed. */
    answerQuestion: (requestId: string, answers: string[][] | null): Promise<void> => ipcRenderer.invoke('chat:answer-question', requestId, answers),
    title: (request: { providerId: string; modelId: string; message: string; reply: string }): Promise<string | null> =>
      ipcRenderer.invoke('chat:title', request),
    onEvent: (handler: (event: StreamEvent) => void): (() => void) => {
      const listener = (_e: unknown, payload: StreamEvent): void => handler(payload)
      ipcRenderer.on('chat:event', listener)
      return () => ipcRenderer.removeListener('chat:event', listener)
    },
    /** A reply's after checkpoint is written: its changes can be undone now. */
    onCheckpoint: (handler: (messageId: string) => void): (() => void) => on('chat:checkpoint', (payload: { messageId: string }) => handler(payload.messageId))
  },
  plugins: {
    /** Empty token disconnects. Returns the refreshed server statuses. */
    connect: (pluginId: string, token: string): Promise<McpServerStatus[]> =>
      ipcRenderer.invoke('plugins:connect', pluginId, token),
    /** Ids of catalog plugins that hold a token — never the tokens. */
    connected: (): Promise<string[]> => ipcRenderer.invoke('plugins:connected')
  },
  app: {
    openExternal: (url: string): Promise<void> => ipcRenderer.invoke('app:open-external', url),
    /** macOS: System Settings at Privacy & Security → Files and Folders. */
    openFolderPrivacy: (): Promise<void> => ipcRenderer.invoke('app:open-folder-privacy'),
    /** Shows the file or folder in Finder/Explorer; false when it doesn't exist. */
    showItem: (path: string): Promise<boolean> => ipcRenderer.invoke('app:show-item', path),
    /** The person's first name from their account (macOS, Linux), for greetings; null when there isn't one. */
    firstName: (): Promise<string | null> => ipcRenderer.invoke('app:first-name'),
    /** Brings this window to the front, e.g. when its notification is clicked. */
    focusWindow: (): Promise<void> => ipcRenderer.invoke('app:focus-window'),
    /** Settings → Keyboard shortcuts is waiting for a key: the menu stops taking its own keys until it is done. */
    shortcutsRecording: (on: boolean): Promise<void> => ipcRenderer.invoke('app:shortcuts-recording', on),
    version: (): Promise<string> => ipcRenderer.invoke('app:version'),
    /** This version's GitHub release page when it has one, else the list of releases. */
    openReleaseNotes: (): Promise<void> => ipcRenderer.invoke('app:open-release-notes'),
    /** Records a renderer error in crashes.log (main/crashGuard.ts). */
    reportError: (report: { message: string; stack?: string; source?: string }): void => ipcRenderer.send('app:report-error', report),
    /** Background mode for scheduled tasks; see main/background.ts. */
    background: (): Promise<{ supported: boolean; enabled: boolean }> => ipcRenderer.invoke('background:get'),
    setBackground: (enabled: boolean): Promise<{ supported: boolean; enabled: boolean }> =>
      ipcRenderer.invoke('background:set', enabled),
    openFiles: (options: { properties?: string[] }): Promise<string[]> =>
      ipcRenderer.invoke('dialog:open-files', options),
    /** Absolute path of a file dropped onto the window (File.path was removed in Electron 32). */
    pathForFile: (file: File): string => webUtils.getPathForFile(file),
    /** Saves an image pasted from the clipboard (it has no file of its own) and returns its path, to attach. */
    savePastedImage: (data: Uint8Array, type: string): Promise<string> => ipcRenderer.invoke('library:save-pasted', data, type),
    /** A long paste, saved as a .txt to attach instead of typing it into the box. */
    savePastedText: (text: string): Promise<string> => ipcRenderer.invoke('library:save-pasted-text', text),
    /**
     * App-menu commands. Listened for from the start and held until the app
     * subscribes, so a command that opened this window (New Chat with every
     * window closed) isn't sent before anything is listening.
     */
    onMenu: (handler: (command: string) => void): (() => void) => {
      menuHandler = handler
      for (const command of menuQueue.splice(0)) handler(command)
      return () => {
        if (menuHandler === handler) menuHandler = null
      }
    }
  },
  updater: {
    status: (): Promise<UpdateStatus> => ipcRenderer.invoke('updater:status'),
    check: (): Promise<void> => ipcRenderer.invoke('updater:check'),
    /** A beta build only: download the latest stable release and install it on restart. */
    switchToStable: (): Promise<void> => ipcRenderer.invoke('updater:switch-to-stable'),
    install: (): Promise<void> => ipcRenderer.invoke('updater:install'),
    onStatus: (handler: (status: UpdateStatus) => void): (() => void) => {
      const listener = (_e: unknown, payload: UpdateStatus): void => handler(payload)
      ipcRenderer.on('updater:status', listener)
      return () => ipcRenderer.removeListener('updater:status', listener)
    },
    /** Beta updates: a track of their own, separate from the stable one above. */
    betaStatus: (): Promise<UpdateStatus> => ipcRenderer.invoke('updater:beta-status'),
    checkBeta: (): Promise<void> => ipcRenderer.invoke('updater:check-beta'),
    downloadBeta: (): Promise<void> => ipcRenderer.invoke('updater:download-beta'),
    /** The "beta updates" setting was changed: look now, or forget what was found. */
    betaChanged: (): Promise<void> => ipcRenderer.invoke('updater:beta-changed'),
    onBetaStatus: (handler: (status: UpdateStatus) => void): (() => void) => {
      const listener = (_e: unknown, payload: UpdateStatus): void => handler(payload)
      ipcRenderer.on('updater:beta-status', listener)
      return () => ipcRenderer.removeListener('updater:beta-status', listener)
    }
  },
  models: {
    search: (query: string, sort: 'downloads' | 'newest'): Promise<ModelSearchResult[]> =>
      ipcRenderer.invoke('models:search', query, sort),
    detail: (repoId: string): Promise<ModelDetail> => ipcRenderer.invoke('models:detail', repoId),
    downloaded: (): Promise<DownloadedModel[]> => ipcRenderer.invoke('models:downloaded'),
    download: (repoId: string, filename: string): Promise<DownloadedModel> =>
      ipcRenderer.invoke('models:download', repoId, filename),
    delete: (repoId: string, filename: string): Promise<void> => ipcRenderer.invoke('models:delete', repoId, filename),
    onDownloadProgress: (handler: (progress: ModelDownloadProgress) => void): (() => void) => {
      const listener = (_e: unknown, payload: ModelDownloadProgress): void => handler(payload)
      ipcRenderer.on('models:download-progress', listener)
      return () => ipcRenderer.removeListener('models:download-progress', listener)
    }
  }
}

/**
 * Each feature's bridge lives in its own file under ./features, so features
 * can grow their IPC surface without every one of them editing this object.
 */
const fullApi = {
  ...api,
  providerAuth: providerAuthApi,
  pluginAuth: pluginsApi,
  scheduler: schedulerApi,
  computerUse: computerUseApi,
  simulator: simulatorApi,
  appControl: appControlApi,
  browserControl: browserControlApi,
  inAppBrowser: inAppBrowserApi,
  eaonCode: eaonCodeApi,
  discord: discordApi,
  modelLibrary: modelLibraryApi,
  library: libraryApi,
  workspaceFiles: workspaceFilesApi,
  chatCode: chatCodeApi,
  wallpaper: wallpaperApi,
  terminals: terminalsApi,
  ade: adeApi,
  environments: environmentsApi,
  adeTools: adeToolsApi,
  workers: workersApi,
  channels: channelsApi,
  agentBrowser: agentBrowserApi,
  email: emailApi,
  trading: tradingApi,
  voice: voiceApi,
  call: voiceCallApi,
  providerUsage: providerUsageApi,
  agentProviders: agentProvidersApi,
  gateway: gatewayApi,
  connectApps: connectAppsApi,
  linkAccounts: linkAccountsApi,
  importApps: importAppsApi,
  agentApps: agentAppsApi,
  providerLogos: providerLogosApi,
  projectAvatars: projectAvatarsApi,
  usage: usageApi,
  personalize: personalizeApi,
  chatExport: chatExportApi,
  prompts: savedPromptsApi,
  toknCli: toknCliApi,
  payments: paymentsApi,
  engines: enginesApi,
  storage: storageApi,
  remote: remoteApi,
  workerHost: workerHostApi,
  vms: vmsApi,
  rc: rcApi,
  awake: awakeApi,
  control: controlApi,
  star: starApi,
  githubAccount: githubAccountApi,
  freeCredits: freeCreditsApi,
  cliAccounts: cliAccountsApi,
  enterprise: enterpriseApi,
  gitAssist: gitAssistApi,
  searchReplace: searchReplaceApi,
  gitHistory: gitHistoryApi,
  chatContext: chatContextApi,
  sideQuestion: sideQuestionApi,
  predict: predictApi,
  mcpTools: mcpToolsApi
}

contextBridge.exposeInMainWorld('api', fullApi)

export type Api = typeof fullApi
