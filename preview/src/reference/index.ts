// Pages の共通の基盤の公開の入口（プレビュー専用。Registry からは import しない）。
// 後続の担当（Dashboard、Data Management、Analytics、Workflows、Settings、Authentication & Onboarding、Administration、
// Integration Review）は、このファイルと ./adapter だけから import する（個別のファイルを直接 import しない）。
// 契約の資料：docs/web/pages/reference-contract.md
//
// - このファイル：React を使わない部分（型、fixture、模擬のバックエンド、集計、route、結果の変換）。
// - ./adapter：React の接続（Provider、セッション、ルーター、個別のプレビューの枠、検証用の操作）。

export { createMockClock, REFERENCE_INITIAL_TIME, type MockClock } from "./clock"
export { parseCsv } from "./csv"
export { addDays, startOfMonthAfter, dateStringIn, dayNumber, dayString, diffDays, endOfMonth, isDateString, minutesOfDayIn, monthKey, startOfMonth } from "./dates"
export * from "./model"
export { invitationToken } from "./fixture"
export { createReferenceFixture, DEMO_PASSWORD, DEMO_VERIFICATION_CODE, demoAccounts, planName, quoteFee, referencePlans, REFERENCE_SEED, REFERENCE_TIME_ZONE, WORKSPACE_HQ, WORKSPACE_KYUSHU, yen, type FixtureOptions } from "./fixture"
export {
  buildDailySeries,
  countJobsByState,
  DAILY_RATE,
  defaultMetricFilters,
  metricBase,
  metricCatalog,
  metricDetails,
  metricIds,
  metricValue,
  mrrBridge,
  segmentOn,
  summarizeContractsByCustomer,
  summarizeOperations,
  UNASSIGNED_OWNER,
  type DayRangeInput,
  type MetricDefinition,
  type MetricDetailRow,
  type MetricDimension,
  type MetricFilters,
  type MetricId,
  type MetricKind,
  type MrrBridge,
  type OperationsSummary,
} from "./metrics"
export {
  classifyReferenceError,
  createOperationId,
  isDefiniteFailure,
  isRejected,
  ReferenceNetworkError,
  ReferenceRequestError,
  rejectionError,
  summarizeItems,
  unwrap,
  type BatchResult,
  type BatchSummary,
  type ErrorClass,
  type ItemResult,
  type MutationResult,
  type Rejection,
  type RejectionReason,
  type RequestErrorCode,
  type Succeeded,
} from "./results"
export { type FailureMode, type HeldFilter, type HeldRequest, type HoldStage, type RequestRecord } from "./transport"
export { RECENT_AUTH_WINDOW_MS, SESSION_TTL_MS, type ComponentHealth, type DataEntity, type MockMessage, type MutationOptions, type OperationRecord, type ReferenceEvent, type RequestOptions, type RequestScope, type ServiceComponent, type Session } from "./core"
export { createReferenceBackend, type ReferenceApi, type ReferenceBackend, type ReferenceBackendOptions, type ReferenceControl } from "./backend"
export {
  invitationStatus,
  passwordPolicy,
  type AccessGrant,
  type CodeResult,
  type InvitationInfo,
  type MfaResult,
  type ReauthResult,
  type RecoveryCodeResult,
  type ResendResult,
  type ResetPasswordResult,
  type SessionInfo,
  type SessionMembership,
  type SignInResult,
  type SignUpInput,
  type SignUpResult,
} from "./services/auth"
export {
  defaultCustomerListFilters,
  defaultCustomerListQuery,
  type ActivityPage,
  type ContractInput,
  type ContractView,
  type CustomerBulkAction,
  type CustomerDeletionImpact,
  type CustomerDetail,
  type CustomerListFilters,
  type CustomerListPage,
  type CustomerListQuery,
  type CustomerRow,
  type CustomerSortKey,
  type CustomerValues,
} from "./services/customers"
export { type AnalysisContext, type AnalysisMeta, type MetricBreakdown, type MetricDetailPage, type MetricDetailQuery, type MetricSeries, type MetricValues, type OperationsOverview } from "./services/analytics"
export { importFields, JOB_STEP_MS, type ImportJobDetail, type ImportRowCheck, type ImportRowIssue, type ImportValidation, type JobList, type JobView } from "./services/jobs"
export { defaultMemberListQuery, type MemberImpact, type MemberListPage, type MemberListQuery, type MemberListStatus, type MemberRow, type RoleImpact, type RoleValues, type RoleView } from "./services/admin"
export { type NotificationChannelState, type NotificationSettings, type OrganizationBasics, type OrganizationSettings, type PreferenceState, type Profile, type Saved } from "./services/settings"
export { serviceComponentLabels, serviceComponents, type ChecklistState, type OnboardingTaskId, type OperationStatus, type ReadUpdate } from "./services/workspace"
export {
  decideRoute,
  destination,
  destinationForTarget,
  destinationIdentity,
  pageGroupLabels,
  parseDestination,
  parseHref,
  parseReturnTo,
  referenceRouteIds,
  referenceRoutes,
  referenceGranularities,
  RETURN_TO_MAX_LENGTH,
  routeParamNames,
  sameDestination,
  serializeDestination,
  signInDestination,
  startDestination,
  toHref,
  toReferenceGranularity,
  type AnalysisParams,
  type PageGroup,
  type ReferenceDestination,
  type ReferenceGranularity,
  type ReferenceRoute,
  type ReferenceRouteId,
  type ReferenceRouteParams,
  type RouteAccess,
  type RouteDecision,
  type RouteGrant,
} from "./routes"
export { toBulkItemResults, toFormSaveResult, toJobSnapshot, toPeriodContext, unwrapBatch, type ReferenceGrants } from "./pattern-adapters"
export { sampleImportCsv, sampleImportFileName } from "./samples"
