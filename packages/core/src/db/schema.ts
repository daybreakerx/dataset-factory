import { index, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'

export const endpoints = sqliteTable('endpoints', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  baseUrl: text('base_url').notNull(),
  model: text('model').notNull(),
  isDefault: integer('is_default', { mode: 'boolean' }).notNull().default(false),
  concurrency: integer('concurrency').notNull().default(4),
  timeoutSec: integer('timeout_sec').notNull().default(60),
  maxTokens: integer('max_tokens'),
  temperature: real('temperature'),
  enableThinking: integer('enable_thinking', { mode: 'boolean' }),
  extraBodyJson: text('extra_body_json'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
})

export const workspaces = sqliteTable('workspaces', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  rootPath: text('root_path').notNull().unique(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
})

export const batches = sqliteTable(
  'batches',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    tag: text('tag').notNull(),
    strategyId: text('strategy_id').notNull(),
    status: text('status', { enum: ['idle', 'running', 'paused', 'completed'] })
      .notNull()
      .default('idle'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [index('idx_batches_workspace').on(t.workspaceId)],
)

export const batchItems = sqliteTable(
  'batch_items',
  {
    id: text('id').primaryKey(),
    batchId: text('batch_id')
      .notNull()
      .references(() => batches.id, { onDelete: 'cascade' }),
    relPath: text('rel_path').notNull(),
    status: text('status', { enum: ['queued', 'running', 'done', 'failed', 'missing'] })
      .notNull()
      .default('queued'),
    caption: text('caption').notNull().default(''),
    reasoning: text('reasoning'),
    reasoningMs: integer('reasoning_ms'),
    error: text('error').notNull().default(''),
    durationMs: integer('duration_ms'),
    promptTokens: integer('prompt_tokens'),
    completionTokens: integer('completion_tokens'),
    modelUsed: text('model_used'),
    strategyName: text('strategy_name'),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('uq_batch_items_batch_rel').on(t.batchId, t.relPath),
    index('idx_batch_items_status').on(t.batchId, t.status),
  ],
)

export const sessions = sqliteTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    strategyId: text('strategy_id').notNull(),
    title: text('title').notNull().default(''),
    overrideEndpointId: text('override_endpoint_id'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [index('idx_sessions_strategy').on(t.strategyId)],
)

export const sessionMessages = sqliteTable(
  'session_messages',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    role: text('role', { enum: ['user', 'assistant'] }).notNull(),
    content: text('content').notNull(),
    reasoning: text('reasoning'),
    reasoningMs: integer('reasoning_ms'),
    imageRelPath: text('image_rel_path'),
    modelUsed: text('model_used'),
    durationMs: integer('duration_ms'),
    suggestedRule: text('suggested_rule'),
    ruleApplied: integer('rule_applied', { mode: 'boolean' }).notNull().default(false),
    createdAt: text('created_at').notNull(),
  },
  (t) => [index('idx_session_messages_session').on(t.sessionId)],
)

export const evalConfigs = sqliteTable('eval_configs', {
  workspaceId: text('workspace_id')
    .primaryKey()
    .references(() => workspaces.id, { onDelete: 'cascade' }),
  endpointId: text('endpoint_id'),
  dimensionsJson: text('dimensions_json').notNull(),
  batchIdsJson: text('batch_ids_json').notNull().default('[]'),
  lowScoreThreshold: real('low_score_threshold').notNull().default(2.0),
  flagAnyOnePoint: integer('flag_any_one_point', { mode: 'boolean' }).notNull().default(true),
  updatedAt: text('updated_at').notNull(),
})

export const evalScores = sqliteTable(
  'eval_scores',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    batchId: text('batch_id')
      .notNull()
      .references(() => batches.id, { onDelete: 'cascade' }),
    relPath: text('rel_path').notNull(),
    weightedScore: real('weighted_score').notNull(),
    dimScoresJson: text('dim_scores_json').notNull(),
    hasOnePoint: integer('has_one_point', { mode: 'boolean' }).notNull().default(false),
    comment: text('comment').notNull().default(''),
    modelUsed: text('model_used').notNull().default(''),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('uq_eval_scores_ws_batch_rel').on(t.workspaceId, t.batchId, t.relPath),
    index('idx_eval_scores_ws').on(t.workspaceId),
  ],
)

export const evalReviews = sqliteTable(
  'eval_reviews',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    relPath: text('rel_path').notNull(),
    reviewed: integer('reviewed', { mode: 'boolean' }).notNull().default(false),
    adoptedBatchId: text('adopted_batch_id').references(() => batches.id, {
      onDelete: 'set null',
    }),
    note: text('note').notNull().default(''),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [uniqueIndex('uq_eval_reviews_ws_rel').on(t.workspaceId, t.relPath)],
)

export type EndpointRow = typeof endpoints.$inferSelect
export type WorkspaceRow = typeof workspaces.$inferSelect
export type BatchRow = typeof batches.$inferSelect
export type BatchItemRow = typeof batchItems.$inferSelect
export type SessionRow = typeof sessions.$inferSelect
export type SessionMessageRow = typeof sessionMessages.$inferSelect
export type EvalConfigRow = typeof evalConfigs.$inferSelect
export type EvalScoreRow = typeof evalScores.$inferSelect
export type EvalReviewRow = typeof evalReviews.$inferSelect
