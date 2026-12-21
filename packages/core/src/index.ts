import { type CoreDb, type DbHandle, openDatabase } from './db/index.js'
import { EndpointStore } from './endpoints.js'
import { EvalService } from './eval.js'
import { type DataPaths, ensureDataDirs, getDataPaths } from './paths.js'
import { BatchRunner } from './runner.js'
import { SecretsStore } from './secrets.js'
import { SessionStore } from './sessions.js'
import { SkillStore } from './skills.js'
import { StrategyStore } from './strategies.js'
import { WorkspaceStore } from './workspaces.js'

export * from './db/schema.js'
export {
  ensureSchemaMigrations,
  openDatabase,
  recoverInterruptedRuns,
  type CoreDb,
  type DbHandle,
} from './db/index.js'
export {
  EndpointInputSchema,
  EndpointStore,
  type EndpointInput,
  type EndpointPublic,
} from './endpoints.js'
export {
  DEFAULT_EVAL_DIMENSIONS,
  EvalDimensionSchema,
  EvalService,
  computeWeightedScore,
  isItemLowScore,
  type EvalBatchSummary,
  type EvalConfig,
  type EvalConfigPatch,
  type EvalItemRowSummary,
  type EvalItemScoreDetail,
  type EvalSummary,
} from './eval.js'
export {
  exportDataset,
  type ExportDatasetOptions,
  type ExportDatasetResult,
} from './exporter.js'
export {
  LabelImageError,
  buildExtraBody,
  buildSystemPrompt,
  evaluateCaption,
  imageFileToDataUrl,
  labelImage,
  streamTrialChat,
  summarizeRule,
  testEndpointConnection,
  type EvalDimension,
  type EvaluateCaptionResult,
  type LabelImageResult,
  type StreamChatDelta,
  type StreamTrialChatResult,
  type TestConnectionResult,
  type TrialChatTurn,
} from './llm.js'
export { ensureDataDirs, getDataPaths, resolveDataDir, type DataPaths } from './paths.js'
export {
  BatchRunner,
  type ActiveStreamSnapshot,
  type BatchEventListener,
  type BatchRunEvent,
  type BatchRunnerDeps,
} from './runner.js'
export {
  SUPPORTED_IMAGE_EXTENSIONS,
  isSupportedImageFile,
  resolveSafeWorkspaceFile,
  scanImageFiles,
  syncBatchItems,
  type SyncBatchResult,
} from './scanner.js'
export { SecretsStore, redactSecrets } from './secrets.js'
export { SessionStore, type SessionWithMessages } from './sessions.js'
export { SkillStore, type SkillDetail, type SkillSummary } from './skills.js'
export {
  StrategyMetaSchema,
  StrategySchema,
  StrategyStore,
  type SaveStrategyInput,
  type Strategy,
} from './strategies.js'
export { getOrCreateThumbnail } from './thumbs.js'
export {
  WorkspaceStore,
  computeBatchStats,
  type BatchStats,
  type BatchWithStats,
} from './workspaces.js'

export interface CoreContext {
  paths: DataPaths
  db: CoreDb
  secrets: SecretsStore
  endpoints: EndpointStore
  strategies: StrategyStore
  skills: SkillStore
  workspaces: WorkspaceStore
  sessions: SessionStore
  runner: BatchRunner
  evalService: EvalService
  close: () => void
}

export function createCoreContext(dataDir?: string): CoreContext {
  const paths = getDataPaths(dataDir)
  ensureDataDirs(paths)
  const handle: DbHandle = openDatabase(paths)
  const secrets = new SecretsStore(paths)
  const endpoints = new EndpointStore(handle.db, secrets)
  const strategies = new StrategyStore(paths)
  const skills = new SkillStore(paths)
  const workspaces = new WorkspaceStore(handle.db)
  const sessions = new SessionStore(handle.db, paths)

  skills.ensureBuiltins()
  strategies.ensureBuiltins()

  const runner = new BatchRunner({
    db: handle.db,
    endpoints,
    secrets,
    strategies,
    skills,
  })
  const evalService = new EvalService(handle.db, endpoints, secrets)

  return {
    paths,
    db: handle.db,
    secrets,
    endpoints,
    strategies,
    skills,
    workspaces,
    sessions,
    runner,
    evalService,
    close: () => handle.close(),
  }
}
