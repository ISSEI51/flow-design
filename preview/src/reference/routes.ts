// Pages の共通の基盤：画面の移動の契約（プレビュー専用。Registry には含めない）。
// 20 種類の Reference Pages の移動先（destination）を、安定した ID と型付きの条件で定義する。
// Registry の Page は、特定のルーターと、この定義に依存しない（移動は、製品が渡すコールバックで行う）。
// プレビュー（個別のプレビューと Reference Application）が、コールバックを destination に対応させ、ルーターで移動する。
//
// - route の ID は変えない（個別のプレビュー、Reference Application、通知、検品が参照する）。
// - 条件（params）は、route ごとの型で渡す。URL には、定義した項目だけを書き出す（parseHref は、定義にない項目と、
//   形式が正しくない値を捨てる）。利用者が入力した秘密（パスワード、確認コード）は、条件にしない（URL に含めない）。
// - 個人情報を含みうる値も、条件にしない。検索語は、氏名、メールアドレス、電話番号に一致しうるため、URL に入れない
//   （docs/web/patterns/data-browsing.md、search-and-filter.md）。履歴の項目ごとの記録（router.records）に持つ。
// - 一覧の位置（スクロール、フォーカス、選択）は URL に入れない。履歴の項目ごとの記録として、製品が保持する
//   （docs/web/patterns/list-and-detail.md の「一覧への復帰」）。
// - 認証の前の画面（public）と、認証の後の画面（session、workspace）を分ける。復帰先（returnTo）は、
//   この定義で解釈できる、認証の後の移動先だけを受け付ける（外部の URL を受け付けない）。

import type { DateString } from "@/lib/date"
import { comparisonBasisLabels, comparisonLabels, granularityOrder, relativePeriods, type ComparisonBasis, type ComparisonMode, type Granularity, type RelativePeriodId } from "@/patterns/analysis-period"

import { isDateString } from "./dates"
import { metricIds, type MetricDimension, type MetricId } from "./metrics"
import {
  contractTerms,
  regions,
  type ContractStanding,
  type ContractTerm,
  type CustomerId,
  type FeatureId,
  type JobId,
  type MemberId,
  type PermissionId,
  type PlanId,
  type Region,
  type RoleId,
  type TargetRef,
  type UserId,
} from "./model"

// ---------------------------------------------------------------- route の ID
export type ReferenceRouteId =
  | "dashboard.strategic"
  | "dashboard.operational"
  | "data.list"
  | "data.detail"
  | "data.create"
  | "data.edit"
  | "analytics.overview"
  | "analytics.comparison"
  | "analytics.drill-down"
  | "workflow.contract-registration"
  | "workflow.import"
  | "settings.profile"
  | "settings.organization"
  | "settings.notifications"
  | "auth.sign-in"
  | "auth.sign-up"
  | "auth.recovery"
  | "auth.initial-setup"
  | "admin.members"
  | "admin.roles"

export type PageGroup = "dashboard" | "data-management" | "analytics" | "workflows" | "settings" | "authentication" | "administration"

export const pageGroupLabels: Record<PageGroup, string> = {
  dashboard: "Dashboard",
  "data-management": "Data Management",
  analytics: "Analytics",
  workflows: "Workflows",
  settings: "Settings",
  authentication: "Authentication & Onboarding",
  administration: "Administration",
}

// ---------------------------------------------------------------- route ごとの条件
/**
 * 模擬の集計が提供する集計の単位。顧客と契約の記録は日付の単位のため、時間別（Registry の Granularity の "hour"）は
 * 提供していない。画面は、集計の単位の選択肢をこの一覧に限る（Registry の availableGranularities の結果から "hour" を除く）。
 * 1 日の期間は、日別の 1 つの区間として表示する
 */
export type ReferenceGranularity = Exclude<Granularity, "hour">
export const referenceGranularities = granularityOrder.filter((g): g is ReferenceGranularity => g !== "hour")
/**
 * Registry の関数（defaultGranularity、reconcileGranularity）が返した集計の単位を、提供している単位にする（時間別は日別）。
 * Registry の useAnalysisQuery を使う場合は、allowedGranularities に referenceGranularities を渡す（この関数は要らない）
 */
export const toReferenceGranularity = (granularity: Granularity): ReferenceGranularity => (granularity === "hour" ? "day" : granularity)

/**
 * 分析の条件。実際に集計に使った期間と条件を渡す（要求した条件ではなく、応答の meta の値）。
 * period は Registry の相対期間の ID（"this-month" など）。from と to は、解決した期間（両端を含む）。
 * 両方を渡した場合、受け取った画面は period を優先し、from と to を「移動の元で実際に使った期間」として扱う。
 */
export type AnalysisParams = {
  period?: RelativePeriodId
  from?: DateString
  to?: DateString
  /** 比較の対象（Registry の ComparisonMode）と、custom の場合の比較期間 */
  comparison?: ComparisonMode
  compareFrom?: DateString
  compareTo?: DateString
  /** 比較の方式（Registry の ComparisonBasis。同じ経過日数、暦の全体、同じ時点など）。実際に使った方式を渡す */
  basis?: ComparisonBasis
  /** 目標との比較を示すか */
  target?: boolean
  /** 集計の単位。時間別（hour）は提供していない（referenceGranularities） */
  granularity?: ReferenceGranularity
  /** 内訳の区分（グループ化）と、表示の方式（グラフ、表）。期間、集計の単位、比較、指標とは別の条件 */
  dimension?: MetricDimension
  view?: "chart" | "table"
  regions?: Region[]
  plans?: PlanId[]
  terms?: ContractTerm[]
  ownerIds?: UserId[]
}

export type ReferenceRouteParams = {
  "dashboard.strategic": AnalysisParams & { metric?: MetricId }
  /** jobId：そのジョブの状況を示す */
  "dashboard.operational": { jobId?: JobId }
  /** 検索語は、条件にしない（氏名、メールアドレスに一致しうる。URL に入れず、router.records に持つ） */
  "data.list": {
    status?: "active" | "archived" | "all"
    standing?: ContractStanding[]
    regions?: Region[]
    ownerIds?: string[]
    plans?: PlanId[]
    sort?: "name" | "standing" | "mrr" | "region" | "owner" | "createdAt" | "updatedAt"
    desc?: boolean
    page?: number
    size?: number
    /** 簡易の詳細（Sheet）を開いている顧客 */
    open?: CustomerId
  }
  "data.detail": { customerId: CustomerId; tab?: "overview" | "contracts" | "activity" }
  "data.create": Record<never, never>
  "data.edit": { customerId: CustomerId }
  "analytics.overview": AnalysisParams & { metric?: MetricId }
  "analytics.comparison": AnalysisParams & { metric?: MetricId }
  /**
   * 明細。集計に使った指標、期間、条件を必ず渡す。dimension と members は、選んだ内訳の区分（「その他」は、実際の区分の集合）。
   * source は、移動の元の画面（戻る先）。sort、desc、page、size は、明細の表の並び順とページ。open は、簡易の詳細を開いている顧客。
   * 明細の検索語は、条件にしない（data.list と同じ）
   */
  "analytics.drill-down": {
    metric: MetricId
    from: DateString
    to: DateString
    regions?: Region[]
    plans?: PlanId[]
    terms?: ContractTerm[]
    ownerIds?: UserId[]
    dimension?: MetricDimension
    members?: string[]
    source?: "dashboard.strategic" | "analytics.overview" | "analytics.comparison"
    sort?: "customerName" | "amount" | "date"
    desc?: boolean
    page?: number
    size?: number
    open?: CustomerId
  }
  /** customerId：契約を登録する顧客（詳細から開いた場合） */
  "workflow.contract-registration": { customerId?: CustomerId }
  /** jobId：その取り込みの結果を示す（通知、Operational Dashboard から開いた場合） */
  "workflow.import": { jobId?: JobId }
  /** item：直接示す設定の項目（設定の検索、通知から開いた場合）。値は、各画面が定める項目の ID */
  "settings.profile": { item?: string }
  "settings.organization": { item?: string }
  "settings.notifications": { item?: string }
  /** returnTo：ログインの後に戻る移動先（serializeDestination の値）。reason：ログインの画面を開いた理由 */
  "auth.sign-in": { returnTo?: string; reason?: "expired" | "signed-out" | "reset" }
  /** invitation：模擬の招待のリンクの値 */
  "auth.sign-up": { invitation?: string }
  "auth.recovery": Record<never, never>
  "auth.initial-setup": Record<never, never>
  /** open：簡易の詳細を開いているメンバー。検索語は、条件にしない（氏名、メールアドレスに一致しうる） */
  "admin.members": {
    roleIds?: RoleId[]
    statuses?: ("active" | "deactivated" | "invited" | "expired")[]
    sort?: "name" | "role" | "status" | "joinedAt"
    desc?: boolean
    page?: number
    size?: number
    open?: MemberId
  }
  "admin.roles": { roleId?: RoleId; mode?: "view" | "edit" | "new" }
}

/** 型付きの移動先。route と、その route の条件 */
export type ReferenceDestination = { [K in ReferenceRouteId]: { route: K; params: ReferenceRouteParams[K] } }[ReferenceRouteId]

/** route を指定して移動先を作る（条件の型を、route から決める） */
export function destination<K extends ReferenceRouteId>(route: K, ...params: Record<never, never> extends ReferenceRouteParams[K] ? [params?: ReferenceRouteParams[K]] : [params: ReferenceRouteParams[K]]): ReferenceDestination {
  return { route, params: params[0] ?? {} } as ReferenceDestination
}

// ---------------------------------------------------------------- route の定義
/**
 * 利用の条件。public：ログインの前に開く（ログイン済みの利用者が開いた場合の移動は、認証の画面と Reference Application が決める）。
 * session：ログインが必要。組織への所属は不要（初回のセットアップ）。workspace：ログインと、組織への有効な所属が必要
 */
export type RouteAccess = "public" | "session" | "workspace"

export type ReferenceRoute = {
  id: ReferenceRouteId
  /** Reference Page の名前（docs/web/pages/overview.md の表の名前） */
  page: string
  group: PageGroup
  /** 画面の見出しの例（日本語の文言は、各ページの担当が確定する） */
  title: string
  access: RouteAccess
  /** app：App Shell（Sidebar）の中に表示する。minimal：認証の画面などの、最小の Shell */
  shell: "app" | "minimal"
  /** 画面を開くために必要な権限（すべて必要）。操作ごとの権限は、各ページが decideAccess で判断する */
  permissions: PermissionId[]
  /** 画面を開くために必要な、契約プランの機能 */
  feature?: FeatureId
  /** Registry の実装のファイル（registry/pages/ からの相対パス。各担当が作る） */
  registry: string
}

const route = (id: ReferenceRouteId, page: string, group: PageGroup, title: string, registry: string, permissions: PermissionId[] = [], extra: Partial<Pick<ReferenceRoute, "access" | "shell" | "feature">> = {}): ReferenceRoute => ({
  id,
  page,
  group,
  title,
  access: extra.access ?? "workspace",
  shell: extra.shell ?? "app",
  permissions,
  ...(extra.feature ? { feature: extra.feature } : {}),
  registry,
})

export const referenceRoutes: Record<ReferenceRouteId, ReferenceRoute> = {
  "dashboard.strategic": route("dashboard.strategic", "Strategic Dashboard", "dashboard", "事業の状況", "dashboard/strategic-dashboard.tsx", ["analytics.view"], { feature: "analytics" }),
  "dashboard.operational": route("dashboard.operational", "Operational Dashboard", "dashboard", "業務の状況", "dashboard/operational-dashboard.tsx", ["analytics.view", "applications.view"], { feature: "analytics" }),
  "data.list": route("data.list", "Data List", "data-management", "顧客", "data-management/data-list.tsx", ["customers.view"]),
  "data.detail": route("data.detail", "Record Detail", "data-management", "顧客の詳細", "data-management/record-detail.tsx", ["customers.view"]),
  "data.create": route("data.create", "Record Create", "data-management", "顧客の登録", "data-management/record-create.tsx", ["customers.create"]),
  "data.edit": route("data.edit", "Record Edit", "data-management", "顧客の編集", "data-management/record-edit.tsx", ["customers.edit"]),
  "analytics.overview": route("analytics.overview", "Analysis Overview", "analytics", "分析", "analytics/analysis-overview.tsx", ["analytics.view"], { feature: "analytics" }),
  "analytics.comparison": route("analytics.comparison", "Comparison Report", "analytics", "期間の比較", "analytics/comparison-report.tsx", ["analytics.view"], { feature: "analytics" }),
  "analytics.drill-down": route("analytics.drill-down", "Drill-down Detail", "analytics", "明細", "analytics/drill-down-detail.tsx", ["analytics.view", "customers.view"], { feature: "analytics" }),
  "workflow.contract-registration": route("workflow.contract-registration", "Multi-step Registration", "workflows", "契約の登録", "workflows/multi-step-registration.tsx", ["contracts.manage"]),
  "workflow.import": route("workflow.import", "Import", "workflows", "顧客の取り込み", "workflows/import.tsx", ["imports.run"], { feature: "import" }),
  "settings.profile": route("settings.profile", "Profile Settings", "settings", "プロフィール", "settings/profile-settings.tsx"),
  "settings.organization": route("settings.organization", "Organization Settings", "settings", "組織の設定", "settings/organization-settings.tsx", ["settings.org.view"]),
  "settings.notifications": route("settings.notifications", "Notification Settings", "settings", "通知の設定", "settings/notification-settings.tsx"),
  "auth.sign-in": route("auth.sign-in", "Sign In", "authentication", "ログイン", "authentication/sign-in.tsx", [], { access: "public", shell: "minimal" }),
  "auth.sign-up": route("auth.sign-up", "Sign Up", "authentication", "アカウントの登録", "authentication/sign-up.tsx", [], { access: "public", shell: "minimal" }),
  "auth.recovery": route("auth.recovery", "Account Recovery", "authentication", "パスワードの再設定", "authentication/account-recovery.tsx", [], { access: "public", shell: "minimal" }),
  "auth.initial-setup": route("auth.initial-setup", "Initial Setup", "authentication", "組織の作成", "authentication/initial-setup.tsx", [], { access: "session", shell: "minimal" }),
  "admin.members": route("admin.members", "Member Management", "administration", "メンバー", "administration/member-management.tsx", ["members.view"]),
  "admin.roles": route("admin.roles", "Role Management", "administration", "ロール", "administration/role-management.tsx", ["roles.view"]),
}

export const referenceRouteIds = Object.keys(referenceRoutes) as ReferenceRouteId[]

// ---------------------------------------------------------------- 条件の形式（URL との変換）
type ParamSpec =
  | { kind: "string"; max?: number }
  | { kind: "enum"; values: readonly string[] }
  | { kind: "list"; values?: readonly string[] }
  | { kind: "int"; min: number; max: number }
  | { kind: "bool" }
  | { kind: "date" }

/** 条件の値の長さの上限。復帰先（returnTo）は、移動先の全体を値に持つため、別の上限にする */
const MAX_VALUE_LENGTH = 400
export const RETURN_TO_MAX_LENGTH = 1200

const str: ParamSpec = { kind: "string" }
const date: ParamSpec = { kind: "date" }
/** 表のページ（0 始まり）と、1 ページの件数 */
const pageIndex: ParamSpec = { kind: "int", min: 0, max: 100_000 }
const pageSize: ParamSpec = { kind: "int", min: 1, max: 200 }
const list: ParamSpec = { kind: "list" }
const one = (...values: string[]): ParamSpec => ({ kind: "enum", values })
const many = (values: readonly string[]): ParamSpec => ({ kind: "list", values })
const planIds: PlanId[] = ["light", "standard", "enterprise"]

// 期間、比較、比較の方式、集計の単位の値は、Registry の定義から作る（手で写さない。Registry に値が増えたら、ここにも反映される）
const analysisSpec: Record<keyof AnalysisParams, ParamSpec> = {
  period: one(...Object.keys(relativePeriods)),
  from: date,
  to: date,
  comparison: one(...Object.keys(comparisonLabels)),
  compareFrom: date,
  compareTo: date,
  basis: one(...Object.keys(comparisonBasisLabels)),
  target: { kind: "bool" },
  granularity: one(...referenceGranularities),
  dimension: one("plan", "region", "term", "owner"),
  view: one("chart", "table"),
  regions: many(regions),
  plans: many(planIds),
  terms: many(contractTerms),
  ownerIds: list,
}
const metricSpec = one(...metricIds)

/** route ごとの条件の項目と形式。required は、必ず必要な項目（欠けた URL は、移動先として解釈しない） */
const paramSpecs: { [K in ReferenceRouteId]: { spec: Record<string, ParamSpec>; required: string[] } } = {
  "dashboard.strategic": { spec: { ...analysisSpec, metric: metricSpec }, required: [] },
  "dashboard.operational": { spec: { jobId: str }, required: [] },
  "data.list": {
    spec: {
      status: one("active", "archived", "all"),
      standing: many(["none", "active", "ended"]),
      regions: many(regions),
      ownerIds: list,
      plans: many(planIds),
      sort: one("name", "standing", "mrr", "region", "owner", "createdAt", "updatedAt"),
      desc: { kind: "bool" },
      page: pageIndex,
      size: pageSize,
      open: str,
    },
    required: [],
  },
  "data.detail": { spec: { customerId: str, tab: one("overview", "contracts", "activity") }, required: ["customerId"] },
  "data.create": { spec: {}, required: [] },
  "data.edit": { spec: { customerId: str }, required: ["customerId"] },
  "analytics.overview": { spec: { ...analysisSpec, metric: metricSpec }, required: [] },
  "analytics.comparison": { spec: { ...analysisSpec, metric: metricSpec }, required: [] },
  "analytics.drill-down": {
    spec: {
      metric: metricSpec,
      from: date,
      to: date,
      regions: many(regions),
      plans: many(planIds),
      terms: many(contractTerms),
      ownerIds: list,
      dimension: one("plan", "region", "term", "owner"),
      members: list,
      source: one("dashboard.strategic", "analytics.overview", "analytics.comparison"),
      sort: one("customerName", "amount", "date"),
      desc: { kind: "bool" },
      page: pageIndex,
      size: pageSize,
      open: str,
    },
    required: ["metric", "from", "to"],
  },
  "workflow.contract-registration": { spec: { customerId: str }, required: [] },
  "workflow.import": { spec: { jobId: str }, required: [] },
  "settings.profile": { spec: { item: str }, required: [] },
  "settings.organization": { spec: { item: str }, required: [] },
  "settings.notifications": { spec: { item: str }, required: [] },
  "auth.sign-in": { spec: { returnTo: { kind: "string", max: RETURN_TO_MAX_LENGTH }, reason: one("expired", "signed-out", "reset") }, required: [] },
  "auth.sign-up": { spec: { invitation: str }, required: [] },
  "auth.recovery": { spec: {}, required: [] },
  "auth.initial-setup": { spec: {}, required: [] },
  "admin.members": {
    spec: { roleIds: list, statuses: many(["active", "deactivated", "invited", "expired"]), sort: one("name", "role", "status", "joinedAt"), desc: { kind: "bool" }, page: pageIndex, size: pageSize, open: str },
    required: [],
  },
  "admin.roles": { spec: { roleId: str, mode: one("view", "edit", "new") }, required: [] },
}

/** route の条件の項目の名前（資料と検品が参照する） */
export const routeParamNames = (id: ReferenceRouteId): string[] => Object.keys(paramSpecs[id].spec)

/**
 * 移動先が表す対象（必須の項目の値。data.detail と data.edit の customerId、analytics.drill-down の metric、from、to）。
 * 対象が異なる移動先は、同じ route でも別の画面である（枠は画面を作り直し、ルーターは条件の変更として扱わない）
 */
export const destinationIdentity = (dest: ReferenceDestination): string =>
  paramSpecs[dest.route].required.map((name) => `${name}=${String((dest.params as Record<string, unknown>)[name] ?? "")}`).join("&")

const LIST_SEPARATOR = ","
// 制御文字を含む値は受け付けない（URL と履歴に、表示できない文字を残さない）
const hasControl = (v: string) => [...v].some((ch) => ch.charCodeAt(0) < 0x20 || ch.charCodeAt(0) === 0x7f)

function encodeValue(spec: ParamSpec, value: unknown): string | null {
  if (value === undefined || value === null) return null
  switch (spec.kind) {
    case "list": {
      if (!Array.isArray(value) || value.length === 0) return null
      // 解釈するときと同じ形にする（重複を除く。区切りの文字を含む値と、定義にない値は書き出さない）
      const items = [...new Set(value.map(String).filter((v) => v !== "" && !v.includes(LIST_SEPARATOR) && !hasControl(v) && (!spec.values || spec.values.includes(v))))]
      const text = items.join(LIST_SEPARATOR)
      return items.length && text.length <= MAX_VALUE_LENGTH ? text : null
    }
    case "bool":
      return value === true ? "1" : null
    case "int":
      return Number.isInteger(value) && (value as number) >= spec.min && (value as number) <= spec.max ? String(value) : null
    case "enum":
      return spec.values.includes(String(value)) ? String(value) : null
    case "date":
      return isDateString(value) ? value : null
    default: {
      // 解釈するときに捨てる値（空、長すぎる値、制御文字）は、書き出さない
      const text = String(value)
      return text === "" || text.length > (spec.max ?? MAX_VALUE_LENGTH) || hasControl(text) ? null : text
    }
  }
}

function decodeValue(spec: ParamSpec, raw: string): unknown {
  if (raw.length > (spec.kind === "string" ? (spec.max ?? MAX_VALUE_LENGTH) : MAX_VALUE_LENGTH) || hasControl(raw)) return undefined
  switch (spec.kind) {
    case "string":
      return raw === "" ? undefined : raw
    case "enum":
      return spec.values.includes(raw) ? raw : undefined
    case "list": {
      const items = raw.split(LIST_SEPARATOR).filter((v) => v !== "" && (!spec.values || spec.values.includes(v)))
      return items.length ? [...new Set(items)] : undefined
    }
    case "int": {
      const n = Number(raw)
      return /^\d+$/.test(raw) && n >= spec.min && n <= spec.max ? n : undefined
    }
    case "bool":
      return raw === "1" ? true : undefined
    case "date":
      return isDateString(raw) ? raw : undefined
  }
}

/** 移動先を、URL の検索の部分（"route=data.detail&customerId=cus_0001"）にする。定義にない項目は書き出さない */
export function serializeDestination(dest: ReferenceDestination): string {
  const { spec } = paramSpecs[dest.route]
  const out = new URLSearchParams({ route: dest.route })
  for (const [name, s] of Object.entries(spec)) {
    const v = encodeValue(s, (dest.params as Record<string, unknown>)[name])
    if (v !== null) out.set(name, v)
  }
  return out.toString()
}

/** URL の検索の部分を、移動先にする。不明な route、必須の項目の不足は null。形式が正しくない値は捨てる */
export function parseDestination(search: string | URLSearchParams): ReferenceDestination | null {
  const input = typeof search === "string" ? new URLSearchParams(search.replace(/^\?/, "")) : search
  const id = input.get("route")
  if (!id || !Object.prototype.hasOwnProperty.call(paramSpecs, id)) return null
  const { spec, required } = paramSpecs[id as ReferenceRouteId]
  const params: Record<string, unknown> = {}
  for (const [name, s] of Object.entries(spec)) {
    const raw = input.get(name)
    if (raw === null) continue
    const v = decodeValue(s, raw)
    if (v !== undefined) params[name] = v
  }
  if (required.some((name) => params[name] === undefined)) return null
  return { route: id, params } as ReferenceDestination
}

/** プレビューのページ（catalog の ID）の中の URL。既存の規約（"#/<catalog の ID>?..."）に従う */
export const toHref = (base: string, dest: ReferenceDestination) => `#/${base}?${serializeDestination(dest)}`

/** ハッシュ（"#/<base>?route=..."）を移動先にする。base が異なる、または解釈できない場合は null */
export function parseHref(base: string, hash: string): ReferenceDestination | null {
  const [path, search = ""] = hash.replace(/^#\/?/, "").split("?")
  return path === base ? parseDestination(search) : null
}

/** 2 つの移動先が同じか（条件の項目の順序によらない） */
export const sameDestination = (a: ReferenceDestination | null, b: ReferenceDestination | null) => (a === null || b === null ? a === b : serializeDestination(a) === serializeDestination(b))

// ---------------------------------------------------------------- 利用の可否と、認証の前後
export type RouteGrant = { permissions: readonly string[]; features: readonly string[] }

export type RouteDecision =
  | { allowed: true }
  /** unauthenticated：ログインが必要。no-workspace：組織への所属が必要。forbidden：権限がない。entitlement：契約プランにない */
  | { allowed: false; reason: "unauthenticated" | "no-workspace" | "forbidden" | "entitlement"; missing: PermissionId[] }

/**
 * route を開けるか。session はログインしているか、grant は現在の組織での認可（access.get の応答。未確定は null）。
 * 画面の表示の判断であり、認可の代わりにならない（模擬のサービスが、要求ごとに確かめる）。
 * grant が null の間は、workspace の route を forbidden にしない（確認中として扱うのは、呼び出す側の責務。useAccess の状態で決める）
 */
export function decideRoute(id: ReferenceRouteId, state: { signedIn: boolean; hasWorkspace: boolean; grant: RouteGrant | null }): RouteDecision {
  const r = referenceRoutes[id]
  if (r.access === "public") return { allowed: true }
  if (!state.signedIn) return { allowed: false, reason: "unauthenticated", missing: [] }
  if (r.access === "session") return { allowed: true }
  if (!state.hasWorkspace) return { allowed: false, reason: "no-workspace", missing: [] }
  if (!state.grant) return { allowed: true }
  if (r.feature && !state.grant.features.includes(r.feature)) return { allowed: false, reason: "entitlement", missing: [] }
  const missing = r.permissions.filter((p) => !state.grant!.permissions.includes(p))
  return missing.length ? { allowed: false, reason: "forbidden", missing } : { allowed: true }
}

/**
 * ログインの後の復帰先。returnTo（serializeDestination の値）を、認証の後の移動先としてだけ解釈する。
 * 解釈できない値、認証の前の画面、外部の URL は null（製品は、既定の画面へ移る）。
 * 復帰先の認可（decideRoute）は、ログインの後に、現在の権限で確かめる。
 */
export function parseReturnTo(raw: string | null | undefined): ReferenceDestination | null {
  if (!raw || raw.length > RETURN_TO_MAX_LENGTH) return null
  const dest = parseDestination(raw)
  if (!dest || referenceRoutes[dest.route].access === "public" || dest.route === "auth.initial-setup") return null
  return dest
}

/**
 * ログインの画面への移動先。from は、ログインの後に戻る画面（認証の前の画面は、復帰先にしない）。
 * 復帰先の値が、URL に書き出せる長さ（RETURN_TO_MAX_LENGTH）を超える場合は、復帰先を付けない（ログインの後は、既定の画面へ移る）。
 * 付けた復帰先は、URL を経由しても失われない（toHref と parseHref の往復で同じ値になる）
 */
export function signInDestination(from: ReferenceDestination | null, reason?: "expired" | "signed-out" | "reset"): ReferenceDestination {
  const serialized = from && referenceRoutes[from.route].access === "workspace" ? serializeDestination(from) : undefined
  const returnTo = serialized !== undefined && serialized.length <= RETURN_TO_MAX_LENGTH ? serialized : undefined
  return { route: "auth.sign-in", params: { ...(returnTo ? { returnTo } : {}), ...(reason ? { reason } : {}) } }
}

/** 通知や業務イベントの対象から、移動先を決める。対象が削除されている場合も、移動先は同じ（移動先の画面が「見つかりません」を示す） */
export function destinationForTarget(target: TargetRef): ReferenceDestination {
  switch (target.kind) {
    case "customer":
      return { route: "data.detail", params: { customerId: target.id } }
    case "contract":
      return { route: "data.detail", params: { customerId: target.customerId, tab: "contracts" } }
    case "job":
      // 取り込みのジョブは、取り込みの結果の画面。ほかのジョブは、業務の状況の画面で、そのジョブを示す
      return target.jobKind === "import" ? { route: "workflow.import", params: { jobId: target.id } } : { route: "dashboard.operational", params: { jobId: target.id } }
    case "member":
      return { route: "admin.members", params: { open: target.id } }
    case "role":
      return { route: "admin.roles", params: { roleId: target.id } }
    case "application":
      return { route: "dashboard.operational", params: {} }
    case "settings":
      return { route: target.id === "organization" ? "settings.organization" : target.id === "notifications" ? "settings.notifications" : "settings.profile", params: {} }
  }
}

/** 個人の設定の「最初に開く画面」から、ログインの後の既定の移動先を決める */
export function startDestination(startPage: "dashboard.strategic" | "dashboard.operational" | "data.list" = "dashboard.strategic"): ReferenceDestination {
  return { route: startPage, params: {} }
}
