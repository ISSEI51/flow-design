// Pages の共通の基盤：設定の模擬のサービス（プレビュー専用。Registry には含めない）。
// 保存の単位を分ける。画面は、1 つの保存の単位を 1 つの hook のインスタンスだけで管理する。
//
// | 設定 | 単位 | 保存の方式 | 版 |
// | --- | --- | --- | --- |
// | プロフィール（氏名） | 利用者 | 明示的な保存（useSettingsForm） | User.version |
// | 個人の表示の設定（言語、密度、最初の画面） | 利用者 | 項目ごとの即時保存（useInstantSettings） | 項目ごと |
// | 組織の基本の情報（名前、タイムゾーン、週の始まり、会計年度、業務時間） | 組織 | 明示的な保存 | Workspace.version |
// | 組織のポリシー（標準の言語、多要素認証の必須、セキュリティのメールの必須） | 組織 | 項目ごとの即時保存 | 項目ごと |
// | 通知の配信（種類 × チャネル） | 利用者 × 組織 | 項目ごとの即時保存 | 項目ごと |
// | 通知のまとめと通知を控える時間 | 利用者 × 組織 | 明示的な保存 | "schedule" |
//
// 即時保存の要求は、ifMatch（最後に確認できた版）を照合する。版が一致しない要求は、競合として拒否する（後から届いた古い要求で、
// 新しい値を上書きしない）。クライアントが古い応答を捨てるだけでは、サーバーでの保存の順序は保証されない。
// 値の継承：実際に適用される通知の配信は、必須（製品）→ 組織の強制 → 個人 → 組織の標準 → 製品の既定 の順で決まる。
// 個人の値（保存した値）と、実際に適用される値（effective）を分けて返す。
// 模擬の配信の設定である。実際のメール、プッシュ通知、OS やブラウザの通知の許可は扱わない。

import { Reject, type Authorized, type Core, type MutationOptions, type RequestOptions, type RequestScope } from "../core"
import { isValidTimeZone } from "@/patterns/analysis-time"
import {
  mandatoryNotifications,
  notificationChannels,
  notificationTypes,
  productNotificationDefaults,
  type Language,
  type NotificationPreferences,
  type NotificationSettingKey,
  type OrganizationPolicies,
  type ReferenceData,
  type UserId,
  type UserPreferences,
  type WeekStartsOn,
  type Workspace,
} from "../model"
import type { BatchResult, ItemResult, MutationResult } from "../results"

export type Profile = { userId: UserId; name: string; email: string; version: number }
export type PreferenceState = { values: UserPreferences; versions: Record<keyof UserPreferences, number> }
export type Saved<K extends string, V> = { key: K; value: V; version: number }

export type OrganizationBasics = { name: string; timeZone: string; weekStartsOn: WeekStartsOn; fiscalYearStartMonth: number; businessHours: { start: string; end: string } }
export type OrganizationSettings = {
  workspaceId: string
  basics: OrganizationBasics
  /** 基本の情報の版（明示的な保存の expectedVersion に使う） */
  version: number
  policies: { values: OrganizationPolicies; versions: Record<keyof OrganizationPolicies, number> }
  /** 組織の標準の通知の設定（個人の設定がない場合に使う）と、項目ごとの版（保存していない項目は、版がない。ifMatch には 0 を渡す） */
  notificationDefaults: Partial<Record<NotificationSettingKey, boolean>>
  notificationDefaultVersions: Partial<Record<NotificationSettingKey, number>>
}

export type NotificationChannelState = {
  key: NotificationSettingKey
  /** 製品の既定 */
  productDefault: boolean
  /** 組織の標準（設定がなければ undefined） */
  organizationDefault: boolean | undefined
  /** 個人が保存した値（保存していなければ undefined。組織の標準か製品の既定を使う） */
  user: boolean | undefined
  /** 強制されている値（無効にできない通知、組織のポリシー）。強制されていなければ undefined */
  enforced: boolean | undefined
  /** 強制の理由（利用者に示す文）と、強制の出所 */
  enforcedReason: string | null
  enforcedBy: "product" | "organization" | null
  /** 実際に適用される値 */
  effective: boolean
  /** 個人の値の版（保存していなければ 0） */
  version: number
}

export type NotificationSettings = {
  channels: NotificationChannelState[]
  digest: NotificationPreferences["digest"]
  quietHours: NotificationPreferences["quietHours"]
  /** 通知を控える時間の判定に使うタイムゾーン（組織のタイムゾーン） */
  timeZone: string
  /** まとめと通知を控える時間の版 */
  scheduleVersion: number
}

const validTime = (v: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v)
const languages: Language[] = ["ja", "en"]

export function createSettingsService(core: Core) {
  const data = () => core.state.data
  /** 検証用：項目ごとに起こす、次の保存の結果（1 回だけ） */
  const keyOutcomes = new Map<string, "failed" | "forbidden" | "conflict" | "unknown">()

  function forced(key: string) {
    const outcome = keyOutcomes.get(key)
    if (!outcome) return null
    keyOutcomes.delete(key)
    return outcome
  }
  /** 検証用の結果を、単独の保存の拒否にする（unknown は、複数の項目の保存だけで使う） */
  function rejectForced(key: string) {
    const outcome = forced(key)
    if (outcome === "failed") throw new Reject("failed", "サーバーで問題が起きたため、保存できませんでした。", { code: "server-rejected" })
    if (outcome === "forbidden") throw new Reject("forbidden", "変更する権限がありません。", { code: "missing-permission" })
    if (outcome === "conflict") throw new Reject("conflict", "ほかの場所で変更されていたため、保存しませんでした。", { code: "version-mismatch" })
  }

  function checkIfMatch(current: number, ifMatch: number | undefined, value: unknown) {
    if (ifMatch !== undefined && ifMatch !== current) {
      throw new Reject("conflict", "ほかの場所で変更されていたため、保存しませんでした。", { code: "version-mismatch", current: { value, version: current } })
    }
  }

  const prefsOf = (userId: UserId) => data().preferences[userId]

  function checkPreference<K extends keyof UserPreferences>(key: K, value: UserPreferences[K]) {
    const ok =
      key === "language"
        ? languages.includes(value as Language)
        : key === "density"
          ? value === "standard" || value === "compact"
          : key === "startPage"
            ? value === "dashboard.strategic" || value === "dashboard.operational" || value === "data.list"
            : false
    if (!ok) throw new Reject("invalid", "この値は設定できません。", { code: "validation" })
  }

  function checkPolicy<K extends keyof OrganizationPolicies>(key: K, value: OrganizationPolicies[K]) {
    const ok = key === "defaultLanguage" ? languages.includes(value as Language) : key === "requireMfa" || key === "enforceSecurityEmail" ? typeof value === "boolean" : false
    if (!ok) throw new Reject("invalid", "この値は設定できません。", { code: "validation" })
  }

  const basicsOf = (w: Workspace): OrganizationBasics => ({ name: w.name, timeZone: w.timeZone, weekStartsOn: w.weekStartsOn, fiscalYearStartMonth: w.fiscalYearStartMonth, businessHours: { ...w.businessHours } })

  const notificationKey = (auth: Authorized) => `${auth.user.id}@${auth.workspace.id}`
  const emptyPrefs = (): ReferenceData["notificationPreferences"][string] => ({ values: { channels: {}, digest: "off", quietHours: { enabled: false, start: "22:00", end: "07:00" } }, versions: {} })
  /** 保存の直前に呼ぶ（検証と版の照合が終わった後）。拒否する要求では、記録を作らない */
  function notificationPrefsForWrite(auth: Authorized) {
    return (data().notificationPreferences[notificationKey(auth)] ??= emptyPrefs())
  }

  function enforcement(auth: Authorized, key: NotificationSettingKey): { value: boolean; reason: string; by: "product" | "organization" } | null {
    const mandatory = mandatoryNotifications.find((m) => m.key === key)
    if (mandatory) return { value: true, reason: mandatory.reason, by: "product" }
    if (key === "security.email" && data().policies[auth.workspace.id]?.values.enforceSecurityEmail) {
      return { value: true, reason: "組織のポリシーで、セキュリティの通知はメールで必ず届きます", by: "organization" }
    }
    return null
  }

  function channelState(auth: Authorized, key: NotificationSettingKey): NotificationChannelState {
    const prefs = data().notificationPreferences[notificationKey(auth)]
    const e = enforcement(auth, key)
    return {
      key,
      productDefault: productNotificationDefaults[key],
      organizationDefault: data().notificationDefaults[auth.workspace.id]?.[key],
      user: prefs?.values.channels[key],
      enforced: e?.value,
      enforcedReason: e?.reason ?? null,
      enforcedBy: e?.by ?? null,
      effective: core.effectiveChannel(auth.user.id, auth.workspace.id, key),
      version: prefs?.versions[key] ?? 0,
    }
  }

  const allKeys = notificationTypes.flatMap((t) => notificationChannels.map((c) => `${t}.${c}` as NotificationSettingKey))
  const isKey = (key: string): key is NotificationSettingKey => (allKeys as string[]).includes(key)

  /** 個人の通知の配信の 1 項目を保存する。null は、個人の値を消して、組織の標準か製品の既定に戻す */
  function setChannel(auth: Authorized, key: NotificationSettingKey, value: boolean | null, ifMatch: number | undefined): NotificationChannelState {
    if (!isKey(key) || (value !== null && typeof value !== "boolean")) throw new Reject("invalid", "この値は設定できません。", { code: "validation" })
    const e = enforcement(auth, key)
    if (e) throw new Reject("precondition", e.reason, { code: e.by === "product" ? "mandatory-notification" : "enforced-by-organization" })
    const current = data().notificationPreferences[notificationKey(auth)]
    checkIfMatch(current?.versions[key] ?? 0, ifMatch, current?.values.channels[key])
    const prefs = notificationPrefsForWrite(auth)
    if (value === null) delete prefs.values.channels[key]
    else prefs.values.channels[key] = value
    prefs.versions[key] = (prefs.versions[key] ?? 0) + 1
    return channelState(auth, key)
  }

  return {
    // ------------------------------------------------------------ プロフィールと個人の表示の設定（利用者の単位）
    getProfile(input: { userId: UserId }, options?: RequestOptions): Promise<Profile> {
      return core.publicQuery({ kind: "settings.profile.get", component: "settings", key: input.userId, signal: options?.signal }, () => {
        const { user } = core.requireSession(input.userId)
        return { userId: user.id, name: user.name, email: user.email, version: user.version }
      })
    },

    updateProfile(input: { userId: UserId; expectedVersion: number; values: { name: string } }, options: MutationOptions): Promise<MutationResult<Profile>> {
      return core.publicMutate({ kind: "settings.profile.update", component: "settings", key: input.userId, operationId: options.operationId, payload: input, signal: options.signal, userId: input.userId }, () => {
        const { user } = core.requireSession(input.userId)
        core.checkVersion(user, input.expectedVersion, { userId: user.id, name: user.name, email: user.email, version: user.version })
        const name = input.values.name.trim()
        if (!name) throw new Reject("invalid", "氏名を入力してください。", { code: "validation", fieldErrors: { name: "氏名を入力してください" } })
        if (name.length > 50) throw new Reject("invalid", "氏名は 50 文字以内で入力してください。", { code: "validation", fieldErrors: { name: "氏名は 50 文字以内で入力してください" } })
        rejectForced("profile")
        if (user.name !== name) {
          user.name = name
          user.version += 1
          for (const m of data().members.filter((x) => x.userId === user.id)) core.bumpData(m.workspaceId, "profile", [user.id])
        }
        return { userId: user.id, name: user.name, email: user.email, version: user.version }
      })
    },

    getPreferences(input: { userId: UserId }, options?: RequestOptions): Promise<PreferenceState> {
      return core.publicQuery({ kind: "settings.preferences.get", component: "settings", key: input.userId, signal: options?.signal }, () => {
        core.requireSession(input.userId)
        return prefsOf(input.userId)
      })
    },

    /** 個人の表示の設定の 1 項目を保存する（即時保存）。ifMatch に、最後に確認できた版を渡す */
    setPreference<K extends keyof UserPreferences>(input: { userId: UserId; key: K; value: UserPreferences[K]; ifMatch?: number }, options: MutationOptions): Promise<MutationResult<Saved<K, UserPreferences[K]>>> {
      return core.publicMutate({ kind: "settings.preferences.set", component: "settings", key: `${input.userId}:${input.key}`, operationId: options.operationId, payload: input, signal: options.signal, userId: input.userId }, () => {
        core.requireSession(input.userId)
        const prefs = prefsOf(input.userId)
        checkPreference(input.key, input.value)
        checkIfMatch(prefs.versions[input.key], input.ifMatch, prefs.values[input.key])
        rejectForced(input.key)
        prefs.values[input.key] = input.value
        prefs.versions[input.key] += 1
        return { key: input.key, value: input.value, version: prefs.versions[input.key] }
      })
    },

    // ------------------------------------------------------------ 組織の設定
    getOrganization(scope: RequestScope, options?: RequestOptions): Promise<OrganizationSettings> {
      return core.query({ kind: "settings.organization.get", component: "settings", key: scope.workspaceId, signal: options?.signal }, scope, { permissions: ["settings.org.view"] }, (auth) => ({
        workspaceId: auth.workspace.id,
        basics: basicsOf(auth.workspace),
        version: auth.workspace.version,
        policies: data().policies[auth.workspace.id],
        notificationDefaults: data().notificationDefaults[auth.workspace.id] ?? {},
        notificationDefaultVersions: data().notificationDefaultVersions[auth.workspace.id] ?? {},
      }))
    },

    /** 組織の基本の情報の保存（明示的な保存）。タイムゾーン、週の始まり、会計年度の変更は、集計の文脈を変える */
    updateOrganization(scope: RequestScope, input: { expectedVersion: number; values: OrganizationBasics }, options: MutationOptions): Promise<MutationResult<OrganizationSettings>> {
      return core.mutate({ kind: "settings.organization.update", component: "settings", key: scope.workspaceId, operationId: options.operationId, payload: input, signal: options.signal }, scope, { permissions: ["settings.org.edit"] }, (auth) => {
        const w = auth.workspace
        core.checkVersion(w, input.expectedVersion, { basics: basicsOf(w), version: w.version })
        const v = input.values
        const errors: Record<string, string> = {}
        if (!v.name.trim()) errors.name = "組織の名前を入力してください"
        else if (v.name.trim().length > 60) errors.name = "組織の名前は 60 文字以内で入力してください"
        if (!isValidTimeZone(v.timeZone)) errors.timeZone = "タイムゾーンを選んでください"
        if (!Number.isInteger(v.weekStartsOn) || v.weekStartsOn < 0 || v.weekStartsOn > 6) errors.weekStartsOn = "週の始まりを選んでください"
        if (!Number.isInteger(v.fiscalYearStartMonth) || v.fiscalYearStartMonth < 1 || v.fiscalYearStartMonth > 12) errors.fiscalYearStartMonth = "会計年度の開始月を選んでください"
        if (!validTime(v.businessHours.start) || !validTime(v.businessHours.end) || v.businessHours.start >= v.businessHours.end) errors.businessHours = "業務時間は、開始を終了より前の時刻にしてください"
        if (Object.keys(errors).length > 0) throw new Reject("invalid", "入力した内容を保存できませんでした。", { code: "validation", fieldErrors: errors })
        rejectForced("organization")
        const before = basicsOf(w)
        const changes = (Object.keys(before) as (keyof OrganizationBasics)[]).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(v[k]))
        if (changes.length > 0) {
          w.name = v.name.trim()
          w.timeZone = v.timeZone
          w.weekStartsOn = v.weekStartsOn
          w.fiscalYearStartMonth = v.fiscalYearStartMonth
          w.businessHours = { ...v.businessHours }
          w.version += 1
          const labels: Record<keyof OrganizationBasics, string> = { name: "組織の名前", timeZone: "タイムゾーン", weekStartsOn: "週の始まり", fiscalYearStartMonth: "会計年度の開始月", businessHours: "業務時間" }
          core.recordEvent({
            workspaceId: w.id,
            type: "settings.organization.updated",
            actorId: auth.user.id,
            target: { kind: "settings", id: "organization", label: "組織の設定" },
            summary: `${changes.map((k) => labels[k]).join("、")}を変更`,
            changes: changes.map((k) => ({ field: k, label: labels[k], before: typeof before[k] === "object" ? JSON.stringify(before[k]) : String(before[k]), after: typeof v[k] === "object" ? JSON.stringify(v[k]) : String(v[k]) })),
            operationId: options.operationId,
          })
          core.bumpData(w.id, "workspace", [w.id])
        }
        return { workspaceId: w.id, basics: basicsOf(w), version: w.version, policies: data().policies[w.id], notificationDefaults: data().notificationDefaults[w.id] ?? {}, notificationDefaultVersions: data().notificationDefaultVersions[w.id] ?? {} }
      })
    },

    /** 組織のポリシーの 1 項目を保存する（即時保存） */
    setPolicy<K extends keyof OrganizationPolicies>(scope: RequestScope, input: { key: K; value: OrganizationPolicies[K]; ifMatch?: number }, options: MutationOptions): Promise<MutationResult<Saved<K, OrganizationPolicies[K]>>> {
      return core.mutate({ kind: "settings.policy.set", component: "settings", key: input.key, operationId: options.operationId, payload: input, signal: options.signal }, scope, { permissions: ["settings.org.edit"] }, (auth) => {
        const policies = data().policies[auth.workspace.id]
        checkPolicy(input.key, input.value)
        checkIfMatch(policies.versions[input.key], input.ifMatch, policies.values[input.key])
        rejectForced(input.key)
        if (policies.values[input.key] !== input.value) {
          const before = policies.values[input.key]
          policies.values[input.key] = input.value
          const labels: Record<keyof OrganizationPolicies, string> = { defaultLanguage: "標準の表示言語", requireMfa: "多要素認証の必須", enforceSecurityEmail: "セキュリティのメールの必須" }
          core.recordEvent({ workspaceId: auth.workspace.id, type: "settings.organization.updated", actorId: auth.user.id, target: { kind: "settings", id: "organization", label: "組織の設定" }, summary: `${labels[input.key]}を変更`, changes: [{ field: input.key, label: labels[input.key], before: String(before), after: String(input.value) }], operationId: options.operationId })
          core.bumpData(auth.workspace.id, "settings", [input.key])
        }
        policies.versions[input.key] += 1
        return { key: input.key, value: input.value, version: policies.versions[input.key] }
      })
    },

    /**
     * 組織の標準の通知の設定の 1 項目を保存する（即時保存）。null は、設定を消して製品の既定に戻す。
     * ifMatch に、最後に確認できた版を渡す（保存していない項目は 0）。版が一致しない要求は、競合として拒否する
     */
    setNotificationDefault(scope: RequestScope, input: { key: NotificationSettingKey; value: boolean | null; ifMatch?: number }, options: MutationOptions): Promise<MutationResult<Saved<NotificationSettingKey, boolean | null>>> {
      return core.mutate({ kind: "settings.notification-default.set", component: "settings", key: input.key, operationId: options.operationId, payload: input, signal: options.signal }, scope, { permissions: ["settings.org.edit"] }, (auth) => {
        if (!isKey(input.key) || (input.value !== null && typeof input.value !== "boolean")) throw new Reject("invalid", "この値は設定できません。", { code: "validation" })
        const before = data().notificationDefaults[auth.workspace.id]?.[input.key]
        const version = data().notificationDefaultVersions[auth.workspace.id]?.[input.key] ?? 0
        checkIfMatch(version, input.ifMatch, before ?? null)
        rejectForced(input.key)
        const defaults = (data().notificationDefaults[auth.workspace.id] ??= {})
        const versions = (data().notificationDefaultVersions[auth.workspace.id] ??= {})
        if (input.value === null) delete defaults[input.key]
        else defaults[input.key] = input.value
        versions[input.key] = version + 1
        if ((before ?? null) !== input.value) {
          const text = (v: boolean | null | undefined) => (v === true ? "送る" : v === false ? "送らない" : "製品の既定")
          core.recordEvent({ workspaceId: auth.workspace.id, type: "settings.organization.updated", actorId: auth.user.id, target: { kind: "settings", id: "organization", label: "組織の設定" }, summary: "標準の通知の設定を変更", changes: [{ field: input.key, label: input.key, before: text(before), after: text(input.value) }], operationId: options.operationId })
          core.bumpData(auth.workspace.id, "settings", [input.key])
        }
        return { key: input.key, value: input.value, version: version + 1 }
      })
    },

    // ------------------------------------------------------------ 通知の配信の設定（利用者 × 組織）
    getNotifications(scope: RequestScope, options?: RequestOptions): Promise<NotificationSettings> {
      return core.query({ kind: "settings.notifications.get", component: "settings", key: `${scope.userId}@${scope.workspaceId}`, signal: options?.signal }, scope, {}, (auth) => {
        const prefs = data().notificationPreferences[notificationKey(auth)]
        return {
          channels: allKeys.map((k) => channelState(auth, k)),
          digest: prefs?.values.digest ?? "off",
          quietHours: prefs?.values.quietHours ?? { enabled: false, start: "22:00", end: "07:00" },
          timeZone: auth.workspace.timeZone,
          scheduleVersion: prefs?.versions.schedule ?? 0,
        }
      })
    },

    setNotificationChannel(scope: RequestScope, input: { key: NotificationSettingKey; value: boolean | null; ifMatch?: number }, options: MutationOptions): Promise<MutationResult<NotificationChannelState>> {
      return core.mutate({ kind: "settings.notifications.set", component: "settings", key: input.key, operationId: options.operationId, payload: input, signal: options.signal }, scope, {}, (auth) => {
        rejectForced(input.key)
        return setChannel(auth, input.key, input.value, input.ifMatch)
      })
    },

    /** 複数の項目をまとめて保存する。項目ごとの結果を返す（一部だけ保存される場合がある） */
    setNotificationChannels(scope: RequestScope, input: { changes: { key: NotificationSettingKey; value: boolean | null; ifMatch?: number }[] }, options: MutationOptions): Promise<BatchResult> {
      return core.mutateBatch({ kind: "settings.notifications.set-many", component: "settings", key: input.changes.map((c) => c.key).join(","), operationId: options.operationId, payload: input, signal: options.signal }, scope, {}, (auth) =>
        input.changes.map((change): ItemResult => {
          const outcome = forced(change.key)
          if (outcome === "unknown") return { id: change.key, outcome: "unknown", message: "保存できたかを確認できませんでした" }
          if (outcome) return { id: change.key, outcome: "failed", reason: outcome, message: outcome === "conflict" ? "ほかの場所で変更されていました" : outcome === "forbidden" ? "変更する権限がありません" : "保存できませんでした", retryable: outcome === "failed" }
          try {
            setChannel(auth, change.key, change.value, change.ifMatch)
            return { id: change.key, outcome: "succeeded" }
          } catch (e) {
            if (!(e instanceof Reject)) throw e
            return { id: change.key, outcome: "failed", reason: e.reason, code: e.extra.code, message: e.message, retryable: false }
          }
        })
      )
    },

    /** 通知のまとめと、通知を控える時間の保存（明示的な保存）。時刻は、組織のタイムゾーンで判定する */
    updateNotificationSchedule(scope: RequestScope, input: { expectedVersion: number; values: Pick<NotificationPreferences, "digest" | "quietHours"> }, options: MutationOptions): Promise<MutationResult<Pick<NotificationSettings, "digest" | "quietHours" | "scheduleVersion">>> {
      return core.mutate({ kind: "settings.notifications.schedule", component: "settings", key: `${scope.userId}@${scope.workspaceId}`, operationId: options.operationId, payload: input, signal: options.signal }, scope, {}, (auth) => {
        const saved = data().notificationPreferences[notificationKey(auth)] ?? emptyPrefs()
        const current = saved.versions.schedule ?? 0
        if (current !== input.expectedVersion) {
          throw new Reject("conflict", "ほかの場所で変更されていたため、保存しませんでした。", { code: "version-mismatch", current: { digest: saved.values.digest, quietHours: saved.values.quietHours, scheduleVersion: current } })
        }
        const { digest, quietHours } = input.values
        if ((digest !== "off" && digest !== "daily") || typeof quietHours.enabled !== "boolean" || !validTime(quietHours.start) || !validTime(quietHours.end)) {
          throw new Reject("invalid", "入力した内容を保存できませんでした。", { code: "validation", fieldErrors: { quietHours: "時刻は HH:MM の形式で入力してください" } })
        }
        rejectForced("schedule")
        const prefs = notificationPrefsForWrite(auth)
        prefs.values.digest = digest
        prefs.values.quietHours = { ...quietHours }
        prefs.versions.schedule = current + 1
        return { digest, quietHours: { ...quietHours }, scheduleVersion: current + 1 }
      })
    },

    control: {
      /** その項目の次の保存の結果を決める（1 回だけ）。項目：設定のキー、"profile"、"organization"、"schedule" */
      setKeyOutcome(key: string, outcome: "failed" | "forbidden" | "conflict" | "unknown" | null) {
        if (outcome === null) keyOutcomes.delete(key)
        else keyOutcomes.set(key, outcome)
      },
      reset() {
        keyOutcomes.clear()
      },
    },
  }
}
