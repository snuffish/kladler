// MoonVane's core: the Claude Code session itself, without vc or a window (plan phase 0b). Exports grow as vc's
// orchestration moves in. Page-safe shapes are also in `@moonvane/core/protocol`. The profile's JSON-file helpers are
// only in `@moonvane/core/json-file`, so a module the window also imports doesn't pull this whole index into its bundle.

export {
  Agent,
  type AgentConfig,
  type AgentEvents,
  buildOptions,
  isSubagentMessage,
  modelOptions,
  type QueryFn,
  rateLimitReading,
  settingSourcesFor,
  sumModelUsage,
  type UsageUpdate,
  userContent,
} from "./agent.js";
export { Channel, normalizeResult, STOPPED_CODE, toAgentSdk } from "./agui.js";
export { CardBroker, type CardEvents, MAX_ANSWER } from "./cards.js";
export { findTranscript, PROJECTS_ROOT, sessionCwd, transcriptCwd } from "./cwd.js";
export { claudeSources, type DefaultModelSources, defaultModel, modelName } from "./default-model.js";
export {
  blobBase64,
  blobLines,
  branchBase,
  cacheRepo,
  type DiffLine,
  diffSince,
  diffTrees,
  type FileDiff,
  type Hunk,
  hasBlob,
  hunkOf,
  revertHunk,
  snapshot,
  storeBlob,
  treeOf,
} from "./diff.js";
export {
  AuthError,
  assertAccount,
  assertSubscription,
  buildSdkEnv,
  DEFAULT_TOKEN_FILE,
  loadToken,
  promptWithSubscription,
  STRIPPED_CREDENTIALS,
  type SubscriptionPromptOpts,
} from "./env.js";
export type { Feature } from "./feature.js";
export { folderSettings, trustFingerprint } from "./folder-settings.js";
export type {
  AskRequest,
  Handoff,
  HandoffChecks,
  HandoffOutline,
  HandoffRequest,
  OpenPull,
  TestRun,
} from "./handoff.js";
export {
  askAnswerOf,
  askSessionReadRequest,
  HANDOFF_TIMEOUT_MS,
  handoffMarkdown,
  handoffReadRequest,
  outlineOf,
  readHandoff,
} from "./handoff.js";
export {
  findInTranscript,
  historyMessages,
  historyPreview,
  type InfoFn,
  type ListFn,
  listHistory,
  type MessagesFn,
  promptText,
  recentFolders,
  rewindPoint,
  SESSION_ID,
  type SearchOptions,
  searchHistory,
  sessionTitle,
  storedMessages,
  toUIMessages,
} from "./history.js";
export { askHost, type Host, type HostProcess, WATCHDOG_GRACE_MS } from "./host-ask.js";
export { type Plan, type PlanPhase, readPlan } from "./plan.js";
export type {
  AnswerMsg,
  ApprovalAnswer,
  ApprovalCard,
  ApprovalChange,
  BashResult,
  Card,
  CardAnswer,
  EffortLevel,
  FolderSettings,
  HostMsg,
  ImageInput,
  MainMsg,
  ModelOption,
  Question,
  QuestionAnswer,
  QuestionCard,
  QuestionOption,
  RateLimit,
  RecentFolder,
  SessionMatch,
  SlashCommandInfo,
  StoredSession,
  SubagentInfo,
  SubagentStatus,
  SubagentStep,
  SurfaceActionMsg,
  SurfaceOutcome,
  SurfaceReplyMsg,
  TrustAnswer,
  TrustCard,
  UsageInfo,
  WaitingSurface,
} from "./protocol.js";
export {
  BASH_FLAG,
  EFFORT_LEVELS,
  EMPTY_USAGE,
  NOTICE_FLAG,
  SEARCH_MIN,
  STEERED_FLAG,
  surfaceActionMsgOf,
  surfaceReplyMsgOf,
} from "./protocol.js";
export type { ReadOnlyConfig, ReadOnlyReply, ReadOnlyRequest, ReadQuery } from "./read-only.js";
export { readOnlyReplyOf, runReadOnly } from "./read-only.js";
export { connectHostPort, connectTab, rememberedTrustOf } from "./session/host-port.js";
export {
  type AuthState,
  MOONVANE_AUTO_ALLOWED_TOOLS,
  PHASE_DONE_TOOL,
  type SessionAgentLike,
  type SessionContext,
  SessionHub,
  type SessionHubOptions,
  type SessionServerMsg,
} from "./session/hub.js";
export { SubagentTracker } from "./subagents.js";
export {
  isSurfaceChunk,
  SURFACE_EVENT,
  type SurfaceClosePayload,
  type SurfaceCloseStatus,
  type SurfaceCustomChunk,
  type SurfaceOpenPayload,
  type SurfacePatchPayload,
  type SurfaceSnapshotItem,
  type SurfaceSnapshotPayload,
  surfaceCloseChunk,
  surfaceOpenChunk,
  surfacePatchChunk,
  surfaceSnapshotChunk,
  surfaceStateDeltaChunk,
} from "./surfaces/agui-events.js";
export {
  formatLiveAction,
  SurfaceBroker,
  type SurfaceBrokerEvents,
  type SurfaceOpenInput,
  type SurfaceOpenResult,
  type SurfacePatchResult,
} from "./surfaces/broker.js";
export {
  SurfaceController,
  type SurfaceControllerOpts,
  type SurfaceHubMsg,
} from "./surfaces/controller.js";
export type { DecisionDetails, DecisionOption, DecisionRecommendation } from "./surfaces/decision-details.js";
export {
  createSurfaceFeature,
  formatSurfaceDiagnostics,
  SURFACE_MCP_TOOLS,
  SURFACE_SERVER_NAME,
  type SurfaceFeatureOptions,
} from "./surfaces/feature.js";
export {
  appendSurfaceRecord,
  defaultSurfaceHistoryDir,
  readSurfaceRecords,
  type StoredSurfaceDecision,
  type StoredSurfaceScreen,
  type SurfaceHistoryRecord,
  type SurfaceHistorySummary,
  type SurfaceRecordStatus,
  summarizeSurfaceHistory,
} from "./surfaces/history-store.js";
export { CODE_DRAWING_PROMPT, SURFACE_PROMPT } from "./surfaces/prompt.js";
export { type LaunchSpec, type NextSession, nextSession, type SwitchFacts, type SwitchTarget } from "./switch.js";
export { Transcript } from "./transcript.js";
