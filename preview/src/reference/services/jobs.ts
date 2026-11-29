// Pages の共通の基盤：取り込み、ジョブ、申込の模擬のサービス（プレビュー専用。Registry には含めない）。
// ファイルの解析（CSV）は行わない。画面が解析と列の対応付けを終えた行（項目の ID と値）を受け取る。
//
// 取り込みの規則
// - 検証（validate）と実行（start）は別の要求である。実行の時点で、サーバーが行ごとにもう一度検証する（検証の後のデータの変更を反映する）。
// - 処理の対象の行は、実行の要求で固定する（後から対象を広げない）。
// - 会社名が同じ既存の顧客がある行は、既定では登録しない（skip）。上書き（overwrite）を選んだ場合だけ、値のある項目で更新する。
//   空欄の項目は、既存の値を保つ。
// - partial：行ごとに独立して登録する（一部の失敗で、ほかの行を止めない）。atomic：1 行でも失敗する場合は、どの行も登録しない。
// - 再試行できる行（retryable が true）：確定した失敗のうち、入力を変えずに処理し直せる行だけ。値がない行は、再試行できない。
//   atomic で、再試行で解決しない理由（検証のエラー、上書きできない行、始めた利用者の権限がない）がある場合は、どの行も再試行できない（一部の行だけを登録させない）。
//   atomic で、すべての行が一時的な理由（ほかの処理との重なり）だけで止まった場合は、すべての行を再試行できる（同じ方式で、全体を処理し直す）。
// - 結果の照会（imports.get）は、取り込みの方式（mode）を返す。
// - 進捗は、実際に処理した行の件数である。ジョブは模擬の時計で進む（JOB_STEP_MS ごとに、数行ずつ処理する）。
// - キャンセルの要求（cancel-requested）は、停止の確認（cancelled）ではない。処理済みの行は取り消されない。
// - 取り込みで登録するのは顧客だけである（契約は登録しない。MRR は変わらない）。
// - 終了したら、業務イベントと、開始した利用者への処理の完了の通知を作る。
// - 行の処理は、取り込みを始めた利用者の、処理の時点の権限で行う。開始には imports.run と customers.create、
//   上書きには customers.edit が必要である。開始の後に権限を失った場合、残りの行は処理しない。
// - 始めた利用者が閲覧できない顧客（閲覧を限った顧客）は、上書きしない。その顧客の ID を、行の結果に含めない。

import type { ImportField } from "@/patterns/import-mapping"
import type { JobState } from "@/patterns/system-status"

import { Reject, type Authorized, type Core, type MutationOptions, type RequestOptions, type RequestScope } from "../core"
import { countJobsByState } from "../metrics"
import {
  regionLabels,
  regions,
  type Application,
  type ApplicationId,
  type ApplicationStatus,
  type Customer,
  type CustomerId,
  type ImportFieldId,
  type ImportOptions,
  type ImportRowInput,
  type ImportRowRecord,
  type Job,
  type JobId,
  type JobKind,
  type Region,
  type UserId,
} from "../model"
import type { MutationResult } from "../results"

export const JOB_STEP_MS = 2_000
const IMPORT_ROWS_PER_STEP = 5
const UNITS_PER_STEP: Record<JobKind, number> = { import: IMPORT_ROWS_PER_STEP, "billing-run": 40, report: 1 }

/** 取り込みの登録先の項目（Registry の ImportField）。見出しの別名は、自動の対応付けに使う */
export const importFields: (ImportField & { id: ImportFieldId })[] = [
  { id: "name", label: "会社名", required: true, aliases: ["会社", "企業名", "顧客名", "company", "name"] },
  { id: "region", label: "地域", aliases: ["エリア", "region", "area"] },
  { id: "contactName", label: "連絡先の氏名", aliases: ["担当者名", "氏名", "contact"] },
  { id: "email", label: "メールアドレス", aliases: ["メール", "email", "e-mail", "mail"] },
  { id: "phone", label: "電話番号", aliases: ["電話", "tel", "phone"] },
  { id: "ownerEmail", label: "担当者（メールアドレス）", aliases: ["担当", "owner"] },
  { id: "note", label: "メモ", aliases: ["備考", "note", "memo"] },
]

export type ImportRowIssue = { field: ImportFieldId; level: "error" | "warning"; code: string; message: string }
export type ImportRowCheck = {
  row: number
  /** valid：登録できる。review：確認が必要（重複など。既定では登録しない）。error：登録できない */
  state: "valid" | "review" | "error"
  issues: ImportRowIssue[]
  /** 会社名が同じ既存の顧客（重複）。閲覧できない顧客の場合は ID を返さない */
  duplicateOf: CustomerId | null
}
export type ImportValidation = { rows: ImportRowCheck[]; counts: { valid: number; review: number; error: number }; checkedAt: number }

export type JobView = Omit<Job, "rows"> & { startedByName: string | null }

/** 取り込みの結果。integrity の模擬（control.responseMode）で、件数や行ごとの結果を欠落させられる */
export type ImportJobDetail = {
  job: JobView
  /** 結果の件数。処理が終わっていない間は null */
  result: { created?: number; updated?: number; skipped?: number; failed?: number; unknown?: number; total: number } | null
  /** 行ごとの結果（処理した行だけ） */
  rows: ImportRowRecord[] | null
  /** 再試行できる失敗の行の件数（確定した失敗のうち、retryable が true のもの） */
  retryableRows: number
  /** 取り込みの方式（partial、atomic）。入力が残っていない取り込みは null */
  mode: ImportOptions["mode"] | null
}

export type JobList = { jobs: JobView[]; counts: Record<JobState, number>; fetchedAt: number }

const normalizeName = (name: string) => name.normalize("NFKC").replace(/\s+/g, "").toLowerCase()
const validEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
const regionByLabel = new Map<string, Region>([...regions.map((r) => [regionLabels[r], r] as const), ...regions.map((r) => [r, r] as const)])

type Pending = { inputs: ImportRowInput[]; options: ImportOptions; cursor: number }

export function createJobService(core: Core) {
  const data = () => core.state.data
  const pending = new Map<JobId, Pending>()
  const timers = new Map<JobId, () => void>()
  const control = {
    /** 取り込みで、その行番号の次の処理の結果を決める（1 回だけ） */
    rowOutcomes: new Map<number, "failed" | "unknown">(),
    /** 結果が不明の行を、サーバーで実際に処理したか */
    unknownApplied: true,
    /** 結果の応答の完全性。counts-only：行ごとの結果を返さない。incomplete：登録の件数だけを返す */
    responseMode: "full" as "full" | "counts-only" | "incomplete",
  }

  const toView = (j: Job): JobView => {
    const { rows: _rows, ...rest } = j
    return { ...rest, startedByName: core.userOf(j.startedBy)?.name ?? null }
  }
  const touch = (j: Job, state?: JobState) => {
    if (state) j.state = state
    j.revision += 1
    j.updatedAt = core.now()
    core.emit({ type: "job", workspaceId: j.workspaceId })
  }
  const findJob = (auth: Authorized, id: JobId) => data().jobs.find((j) => j.id === id && j.workspaceId === auth.workspace.id)

  /** 取り込みを始めた利用者の、現在の権限（処理の時点）。所属を失った、利用を停止された場合は、どの権限もない */
  function starterOf(job: Job) {
    const member = job.startedBy ? core.memberOf(job.startedBy, job.workspaceId) : undefined
    const role = member && member.status === "active" ? core.roleOf(member) : undefined
    const has = (p: Parameters<Core["can"]>[1]) => !!role && role.permissions.includes(p)
    return { userId: job.startedBy, has, canSee: (c: Customer) => !!job.startedBy && core.canViewCustomer(job.startedBy, job.workspaceId, c) }
  }

  // ------------------------------------------------------------ 行の検証
  function checkRow(workspaceId: string, input: ImportRowInput, seen: Map<string, number>, canSeeRestricted: boolean): ImportRowCheck & { ownerId: UserId | null; region: Region | null; existing: Customer | null } {
    const v = input.values
    const issues: ImportRowIssue[] = []
    const name = (v.name ?? "").trim()
    if (!name) issues.push({ field: "name", level: "error", code: "required", message: "会社名がありません" })
    else if (name.length > 80) issues.push({ field: "name", level: "error", code: "too-long", message: "会社名は 80 文字以内にしてください" })
    let region: Region | null = null
    if ((v.region ?? "").trim()) {
      region = regionByLabel.get(v.region!.trim()) ?? null
      if (!region) issues.push({ field: "region", level: "error", code: "unknown-value", message: `地域「${v.region!.trim()}」は登録できません` })
    }
    if ((v.email ?? "").trim() && !validEmail(v.email!.trim())) issues.push({ field: "email", level: "error", code: "format", message: "メールアドレスの形式が正しくありません" })
    let ownerId: UserId | null = null
    if ((v.ownerEmail ?? "").trim()) {
      const user = data().users.find((u) => u.email === v.ownerEmail!.trim().toLowerCase())
      const member = user ? core.memberOf(user.id, workspaceId) : undefined
      if (!user || !member || member.status !== "active") issues.push({ field: "ownerEmail", level: "error", code: "unknown-reference", message: "担当者が、この組織の有効なメンバーではありません" })
      // 顧客を閲覧できないメンバーは、担当者にしない（顧客の登録と編集と同じ規則。取り込みで登録する顧客は、閲覧を限らない）
      else if (!core.canViewCustomer(user.id, workspaceId, { workspaceId, restricted: false })) issues.push({ field: "ownerEmail", level: "error", code: "unknown-reference", message: "顧客を閲覧できないメンバーは、担当者にできません" })
      else ownerId = user.id
    }
    let existing: Customer | null = null
    if (name) {
      const key = normalizeName(name)
      const first = seen.get(key)
      if (first !== undefined) issues.push({ field: "name", level: "error", code: "duplicate-in-file", message: `${first} 行目と同じ会社名です` })
      else seen.set(key, input.row)
      existing = data().customers.find((c) => c.workspaceId === workspaceId && normalizeName(c.name) === key) ?? null
      if (existing) issues.push({ field: "name", level: "warning", code: "duplicate-name", message: "同じ会社名の顧客が登録されています" })
    }
    const state = issues.some((i) => i.level === "error") ? "error" : issues.length > 0 ? "review" : "valid"
    return { row: input.row, state, issues, duplicateOf: existing && (!existing.restricted || canSeeRestricted) ? existing.id : null, ownerId, region, existing }
  }

  // ------------------------------------------------------------ ジョブの進行
  function schedule(jobId: JobId) {
    timers.get(jobId)?.()
    timers.set(
      jobId,
      core.clock.schedule(() => {
        timers.delete(jobId)
        step(jobId)
      }, JOB_STEP_MS)
    )
  }

  function finishImport(job: Job, state: JobState) {
    job.finishedAt = core.now()
    touch(job, state)
    pending.delete(job.id)
    const unknown = (job.rows ?? []).filter((r) => r.outcome === "unknown").length
    const summary =
      state === "cancelled"
        ? `顧客の取り込みをキャンセル（処理済み ${job.done} 件）`
        : state === "succeeded"
          ? `顧客の取り込みが完了（${job.succeeded} 件）`
          : state === "unknown"
            ? `顧客の取り込みの一部の結果を確認できません（確認できない行 ${unknown} 件）`
            : state === "failed"
              ? `顧客の取り込みが失敗（失敗 ${job.failed} 件）`
              : `顧客の取り込みが一部失敗（成功 ${job.succeeded} 件、失敗 ${job.failed} 件）`
    const target = { kind: "job" as const, id: job.id, label: job.title, jobKind: job.kind }
    const event = core.recordEvent({ workspaceId: job.workspaceId, type: "import.completed", actorId: null, target, summary, operationId: job.operationId })
    if (job.startedBy) {
      const title =
        state === "cancelled"
          ? `顧客の取り込みをキャンセルしました（処理済み ${job.done} 件）`
          : state === "succeeded"
            ? `顧客の取り込みが完了しました（${job.succeeded} 件）`
            : state === "unknown"
              ? "顧客の取り込みの一部の結果を確認できません"
              : state === "failed"
                ? `顧客の取り込みが失敗しました（失敗 ${job.failed} 件）`
                : `顧客の取り込みが一部失敗しました（成功 ${job.succeeded} 件、失敗 ${job.failed} 件）`
      core.notify({ eventId: event.id, workspaceId: job.workspaceId, userId: job.startedBy, type: "job", title, target })
    }
  }

  /** 上書きで、既存の顧客を更新できない理由（できる場合は null）。partial の行の処理と、atomic の事前の判定で同じ規則を使う */
  function overwriteBlock(job: Job, p: Pending, check: ReturnType<typeof checkRow>, starter: ReturnType<typeof starterOf>): string | null {
    const c = check.existing
    if (!c || p.options.duplicates !== "overwrite") return null
    // 始めた利用者が閲覧でき、編集の権限がある顧客だけを更新する
    if (!starter.canSee(c)) return "同じ会社名の顧客が登録されているため、登録できませんでした"
    if (!starter.has("customers.edit")) return "顧客を編集する権限がないため、更新しませんでした"
    if (check.ownerId && !core.canViewCustomer(check.ownerId, job.workspaceId, c)) return "この顧客を閲覧できないメンバーは、担当者にできません"
    return null
  }

  /** 1 行を処理する。changed は、サーバーで実際に登録・更新した顧客（結果が不明として応答する行を含む） */
  function applyRow(job: Job, p: Pending, input: ImportRowInput, seen: Map<string, number>): { record: ImportRowRecord; changed: CustomerId | null } {
    const starter = starterOf(job)
    const failed = (reason: string, retryable: boolean): { record: ImportRowRecord; changed: null } => ({ record: { row: input.row, outcome: "failed", reason, retryable }, changed: null })
    // 開始の後に権限を失った場合は、処理しない
    if (!starter.has("imports.run") || !starter.has("customers.create")) return failed("取り込む権限がなくなったため、登録しませんでした", false)
    const check = checkRow(job.workspaceId, input, seen, starter.has("customers.view-restricted"))
    if (check.state === "error") return failed(check.issues.find((i) => i.level === "error")!.message, false)
    const forced = control.rowOutcomes.get(input.row)
    if (forced) control.rowOutcomes.delete(input.row)
    if (forced === "failed") return failed("ほかの処理と重なったため、登録できませんでした", true)
    const unknown: ImportRowRecord = { row: input.row, outcome: "unknown", reason: "結果を確認できませんでした" }
    if (forced === "unknown" && !control.unknownApplied) return { record: unknown, changed: null }
    const v = input.values
    const t = core.now()
    let record: ImportRowRecord
    if (check.existing) {
      const c = check.existing
      // 始めた利用者が閲覧できない顧客の ID は、結果に含めない
      const visible = starter.canSee(c)
      if (p.options.duplicates === "skip") {
        return { record: forced === "unknown" ? unknown : { row: input.row, outcome: "skipped", reason: "同じ会社名の顧客が登録されています", ...(visible ? { customerId: c.id } : {}) }, changed: null }
      }
      // 上書き：始めた利用者が閲覧でき、編集の権限がある顧客だけを更新する
      const blocked = overwriteBlock(job, p, check, starter)
      if (blocked) return failed(blocked, false)
      // 値のある項目だけを更新する（空欄は既存の値を保つ）
      if (check.region) c.region = check.region
      if ((v.contactName ?? "").trim()) c.contactName = v.contactName!.trim()
      if ((v.email ?? "").trim()) c.email = v.email!.trim()
      if ((v.phone ?? "").trim()) c.phone = v.phone!.trim()
      if (check.ownerId) c.ownerId = check.ownerId
      if ((v.note ?? "").trim()) c.note = v.note!.trim()
      c.version += 1
      c.updatedAt = t
      core.recordEvent({ workspaceId: c.workspaceId, type: "customer.updated", actorId: job.startedBy, target: { kind: "customer", id: c.id, label: c.name }, summary: "取り込みで更新", operationId: job.operationId })
      record = { row: input.row, outcome: "updated", customerId: c.id }
    } else {
      const c: Customer = {
        id: core.nextId("customer", "cus"),
        workspaceId: job.workspaceId,
        name: v.name!.trim(),
        region: check.region ?? (data().customers.find((x) => x.workspaceId === job.workspaceId)?.region ?? "kanto"),
        ownerId: check.ownerId,
        status: "active",
        contactName: (v.contactName ?? "").trim(),
        email: (v.email ?? "").trim(),
        phone: (v.phone ?? "").trim(),
        note: (v.note ?? "").trim(),
        restricted: false,
        source: "import",
        createdAt: t,
        updatedAt: t,
        version: 1,
      }
      data().customers.push(c)
      record = { row: input.row, outcome: "created", customerId: c.id }
    }
    return { record: forced === "unknown" ? unknown : record, changed: record.customerId ?? null }
  }

  function stepImport(job: Job, p: Pending) {
    const seen = new Map<string, number>()
    // 処理済みの行の会社名を、同じファイルの中の重複の判定に含める
    for (const done of p.inputs.slice(0, p.cursor)) if ((done.values.name ?? "").trim()) seen.set(normalizeName(done.values.name!.trim()), done.row)
    const batch = p.options.mode === "atomic" ? p.inputs : p.inputs.slice(p.cursor, p.cursor + IMPORT_ROWS_PER_STEP)
    const changed: CustomerId[] = []
    if (p.options.mode === "atomic") {
      // 1 行でも登録できない場合は、どの行も登録しない
      const starter = starterOf(job)
      const checks = batch.map((input) => checkRow(job.workspaceId, input, seen, starter.has("customers.view-restricted")))
      // 行ごとの、再試行で解決しない理由（検証のエラー、上書きできない行、始めた利用者の権限がない）。partial の行の処理と同じ規則と文
      const permission = !starter.has("imports.run") || !starter.has("customers.create") ? "取り込む権限がなくなったため、登録しませんでした" : null
      const fatalReasons = checks.map((c) => permission ?? (c.state === "error" ? c.issues.find((x) => x.level === "error")!.message : overwriteBlock(job, p, c, starter)))
      // 一時的な理由（ほかの処理との重なり。検証用の control.rowOutcomes）だけなら、全体を再試行できる
      const transient = batch.map((input) => control.rowOutcomes.has(input.row))
      const fatal = fatalReasons.some((x) => x !== null)
      if (fatal || transient.some(Boolean)) {
        job.rows = batch.map((input, i) => ({
          row: input.row,
          outcome: "failed",
          reason: fatalReasons[i] ?? (transient[i] ? "ほかの処理と重なったため、登録できませんでした" : "ほかの行を登録できなかったため、この行も登録しませんでした"),
          // atomic：一部の行だけを再試行させない。再試行で解決しない理由がある場合は、どの行も再試行できない
          retryable: !fatal,
        }))
        control.rowOutcomes.clear()
        job.done = batch.length
        job.failed = batch.length
        p.cursor = p.inputs.length
        finishImport(job, "failed")
        return
      }
      seen.clear()
    }
    for (const input of batch) {
      const { record, changed: id } = applyRow(job, p, input, seen)
      job.rows = [...(job.rows ?? []), record]
      job.done += 1
      if (record.outcome === "failed") job.failed += 1
      else if (record.outcome !== "unknown") job.succeeded += 1
      // 結果が不明として応答する行も、サーバーで処理した場合は一覧に反映される
      if (id) changed.push(id)
    }
    p.cursor += batch.length
    if (changed.length > 0) core.bumpData(job.workspaceId, "customer", changed, "job")
    if (p.cursor >= p.inputs.length) {
      const unknown = (job.rows ?? []).some((r) => r.outcome === "unknown")
      finishImport(job, unknown ? "unknown" : job.failed === 0 ? "succeeded" : job.succeeded > 0 ? "partial" : "failed")
    } else {
      touch(job)
      schedule(job.id)
    }
  }

  function step(jobId: JobId) {
    const job = data().jobs.find((j) => j.id === jobId)
    if (!job || job.finishedAt !== null) return
    if (job.state === "cancel-requested") {
      // キャンセルの要求を受けて、ここで停止する。処理済みの行は取り消さない
      if (job.kind === "import") finishImport(job, "cancelled")
      else {
        job.finishedAt = core.now()
        touch(job, "cancelled")
      }
      return
    }
    if (job.state !== "queued" && job.state !== "running") return
    if (job.state === "queued") job.state = "running"
    if (job.kind === "import") {
      // 行の入力は、サーバーが保持している（importInputs）。処理の途中の位置は、処理した件数から決める
      let p = pending.get(jobId)
      const retained = data().importInputs[jobId]
      if (!p && retained) {
        p = { inputs: structuredClone(retained.rows), options: { ...retained.options }, cursor: job.done }
        pending.set(jobId, p)
      }
      if (p) {
        stepImport(job, p)
        return
      }
      // 入力がない取り込みは、処理できない。成功として終わらせない
      finishImport(job, "unknown")
      return
    }
    // 取り込みのほかのジョブ（請求データの作成、レポート）は、件数だけが進む
    job.done = Math.min(job.total, job.done + UNITS_PER_STEP[job.kind])
    job.succeeded = job.done
    if (job.done >= job.total) {
      job.finishedAt = core.now()
      touch(job, "succeeded")
    } else {
      touch(job)
      schedule(jobId)
    }
  }

  /** 処理中と待機中のジョブを、模擬の時計で進める（時計に登録した処理だけを作り直す。処理の途中の入力は消さない） */
  function resume() {
    for (const cancel of timers.values()) cancel()
    timers.clear()
    for (const j of data().jobs) if ((j.state === "queued" || j.state === "running" || j.state === "cancel-requested") && j.finishedAt === null) schedule(j.id)
  }

  /** 取り込みの結果。行の結果の顧客の ID は、要求した利用者が閲覧できる顧客だけに付ける */
  function importDetail(job: Job, auth: Authorized): ImportJobDetail {
    const visible = (id: CustomerId) => {
      const c = data().customers.find((x) => x.id === id)
      return !!c && core.canViewCustomer(auth.user.id, auth.workspace.id, c)
    }
    const rows = (job.rows ?? []).map(({ customerId, ...r }) => (customerId && visible(customerId) ? { ...r, customerId } : r))
    const finished = job.finishedAt !== null
    const count = (o: ImportRowRecord["outcome"]) => rows.filter((r) => r.outcome === o).length
    const full = { created: count("created"), updated: count("updated"), skipped: count("skipped"), failed: count("failed"), unknown: count("unknown"), total: job.total }
    return {
      job: toView(job),
      result: !finished ? null : control.responseMode === "incomplete" ? { created: full.created, total: job.total } : full,
      rows: control.responseMode === "full" ? structuredClone(rows) : null,
      retryableRows: rows.filter((r) => r.outcome === "failed" && r.retryable === true).length,
      mode: data().importInputs[job.id]?.options.mode ?? null,
    }
  }

  const imports = {
    /** 行の検証（必須、形式、参照、重複）。登録はしない */
    validate(scope: RequestScope, input: { rows: ImportRowInput[] }, options?: RequestOptions): Promise<ImportValidation> {
      return core.query({ kind: "imports.validate", component: "imports", key: `rows:${input.rows.length}`, payload: { rows: input.rows.length }, signal: options?.signal }, scope, { permissions: ["imports.run"], feature: "import" }, (auth) => {
        if (input.rows.length > 1000) throw new Reject("invalid", "1 回に取り込める行は 1,000 行までです。", { code: "too-many-rows" })
        const seen = new Map<string, number>()
        const rows = input.rows.map((r) => {
          const { ownerId: _ownerId, region: _region, existing: _existing, ...check } = checkRow(auth.workspace.id, r, seen, core.can(auth, "customers.view-restricted"))
          return check
        })
        const counts = { valid: 0, review: 0, error: 0 }
        for (const r of rows) counts[r.state] += 1
        return { rows, counts, checkedAt: core.now() }
      })
    },

    /** 取り込みの開始。処理の対象の行を固定し、ジョブを作る。応答はジョブの受け付けであり、登録の完了ではない */
    start(scope: RequestScope, input: { rows: ImportRowInput[]; options: ImportOptions }, options: MutationOptions): Promise<MutationResult<JobView>> {
      // 要求の内容の指紋に、行の値を含める（同じ operationId で、値だけを変えた取り込みを、再送信として扱わない）
      const permissions: ("imports.run" | "customers.create" | "customers.edit")[] = input.options.duplicates === "overwrite" ? ["imports.run", "customers.create", "customers.edit"] : ["imports.run", "customers.create"]
      return core.mutate({ kind: "imports.start", component: "imports", key: input.options.fileName, operationId: options.operationId, payload: input, signal: options.signal }, scope, { permissions, feature: "import" }, (auth) => {
        if (input.rows.length === 0) throw new Reject("invalid", "取り込む行がありません。", { code: "no-rows" })
        if (input.rows.length > 1000) throw new Reject("invalid", "1 回に取り込める行は 1,000 行までです。", { code: "too-many-rows" })
        if (new Set(input.rows.map((r) => r.row)).size !== input.rows.length) throw new Reject("invalid", "同じ行番号の行が含まれています。", { code: "duplicate-rows" })
        const t = core.now()
        const job: Job = {
          id: core.nextId("job", "job"),
          workspaceId: auth.workspace.id,
          kind: "import",
          title: `顧客の取り込み（${input.options.fileName}）`,
          state: "queued",
          revision: 1,
          total: input.rows.length,
          done: 0,
          succeeded: 0,
          failed: 0,
          startedBy: auth.user.id,
          operationId: options.operationId,
          createdAt: t,
          updatedAt: t,
          finishedAt: null,
          rows: [],
        }
        data().jobs.push(job)
        // 行の入力は、失敗した行の再試行のために、サーバーが保持する（画面は、再試行で行を送り直さない）
        data().importInputs[job.id] = { rows: structuredClone(input.rows), options: { ...input.options } }
        pending.set(job.id, { inputs: structuredClone(input.rows), options: { ...input.options }, cursor: 0 })
        schedule(job.id)
        core.emit({ type: "job", workspaceId: job.workspaceId })
        return toView(job)
      })
    },

    /** 取り込みの状態と結果の照会。現在の認可で応答する。ほかの組織のジョブと、存在しないジョブは null */
    get(scope: RequestScope, jobId: JobId, options?: RequestOptions): Promise<ImportJobDetail | null> {
      return core.query({ kind: "imports.get", component: "imports", key: jobId, signal: options?.signal }, scope, { permissions: ["imports.run"] }, (auth) => {
        const job = findJob(auth, jobId)
        return job && job.kind === "import" ? importDetail(job, auth) : null
      })
    },

    /**
     * 確定した失敗のうち、再試行できる行だけを、新しいジョブで処理し直す。成功した行と、結果が不明の行は処理しない。
     * 対象の行は、サーバーが保持している元の入力から決める（画面は行を送り直さない。対象を広げられない）
     */
    retryFailed(scope: RequestScope, input: { jobId: JobId }, options: MutationOptions): Promise<MutationResult<JobView>> {
      return core.mutate({ kind: "imports.retry", component: "imports", key: input.jobId, operationId: options.operationId, payload: input, signal: options.signal }, scope, { permissions: ["imports.run", "customers.create"], feature: "import" }, (auth) => {
        const source = findJob(auth, input.jobId)
        if (!source || source.kind !== "import") throw new Reject("not-found", "取り込みが見つかりません。", { code: "job-not-found" })
        if (source.finishedAt === null) throw new Reject("precondition", "処理が終わるまで、再試行できません。", { code: "job-active" })
        const retained = data().importInputs[source.id]
        if (retained?.options.duplicates === "overwrite" && !core.can(auth, "customers.edit")) throw new Reject("forbidden", "この操作の権限がありません。", { code: "missing-permission" })
        const failedRows = (source.rows ?? []).filter((r) => r.outcome === "failed")
        const retryable = new Set(failedRows.filter((r) => r.retryable === true).map((r) => r.row))
        const rows = (retained?.rows ?? []).filter((r) => retryable.has(r.row))
        if (!retained || rows.length === 0) throw new Reject("precondition", "再試行できる行がありません。", { code: "not-retryable" })
        // atomic：再試行できない失敗がある場合は、一部の行だけを登録しない（サーバーで拒否する。画面の表示に頼らない）
        if (retained.options.mode === "atomic" && failedRows.some((r) => r.retryable !== true)) {
          throw new Reject("precondition", "すべての行が正常な場合だけ取り込む方式のため、一部の行だけを再処理できません。", { code: "atomic-partial-retry" })
        }
        const t = core.now()
        const job: Job = { id: core.nextId("job", "job"), workspaceId: auth.workspace.id, kind: "import", title: `${source.title}の再処理`, state: "queued", revision: 1, total: rows.length, done: 0, succeeded: 0, failed: 0, startedBy: auth.user.id, operationId: options.operationId, createdAt: t, updatedAt: t, finishedAt: null, rows: [] }
        data().jobs.push(job)
        // 再試行した行を、元のジョブからもう一度再試行できないようにする（同じ行の二重の登録を防ぐ）
        for (const r of source.rows ?? []) if (retryable.has(r.row)) r.retryable = false
        data().importInputs[job.id] = { rows: structuredClone(rows), options: { ...retained.options } }
        pending.set(job.id, { inputs: structuredClone(rows), options: { ...retained.options }, cursor: 0 })
        schedule(job.id)
        core.emit({ type: "job", workspaceId: job.workspaceId })
        return toView(job)
      })
    },
  }

  const jobs = {
    list(scope: RequestScope, input: { kinds?: JobKind[]; states?: JobState[]; limit?: number } = {}, options?: RequestOptions): Promise<JobList> {
      return core.query({ kind: "jobs.list", component: "imports", key: JSON.stringify(input), payload: input, signal: options?.signal }, scope, { permissions: ["analytics.view"] }, (auth) => {
        const all = data().jobs.filter((j) => j.workspaceId === auth.workspace.id)
        const rows = all
          .filter((j) => (!input.kinds?.length || input.kinds.includes(j.kind)) && (!input.states?.length || input.states.includes(j.state)))
          .sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id))
          .slice(0, input.limit ?? 50)
        return { jobs: rows.map(toView), counts: countJobsByState(all), fetchedAt: core.now() }
      })
    },

    /** ジョブの状態の照会（結果が不明のジョブを、再実行せずに確かめる） */
    get(scope: RequestScope, jobId: JobId, options?: RequestOptions): Promise<JobView | null> {
      return core.query({ kind: "jobs.get", component: "imports", key: jobId, signal: options?.signal }, scope, { permissions: ["analytics.view"] }, (auth) => {
        const job = findJob(auth, jobId)
        return job ? toView(job) : null
      })
    },

    /** キャンセルの要求。応答は要求の受け付けであり、停止の確認ではない。処理済みの分は取り消されない */
    cancel(scope: RequestScope, input: { jobId: JobId }, options: MutationOptions): Promise<MutationResult<JobView>> {
      return core.mutate({ kind: "jobs.cancel", component: "imports", key: input.jobId, operationId: options.operationId, payload: input, signal: options.signal }, scope, { permissions: ["imports.run"] }, (auth) => {
        const job = findJob(auth, input.jobId)
        if (!job) throw new Reject("not-found", "処理が見つかりません。", { code: "job-not-found" })
        // キャンセルできるのは、利用者が始めた取り込みだけ。始めた本人か、所有者が要求できる
        if (job.kind !== "import" || job.startedBy === null) throw new Reject("precondition", "この処理はキャンセルできません。", { code: "job-not-cancellable" })
        if (job.startedBy !== auth.user.id && !auth.role.isOwner) throw new Reject("forbidden", "ほかの人が始めた処理は、キャンセルできません。", { code: "not-job-owner" })
        if (job.state !== "queued" && job.state !== "running") throw new Reject("precondition", "この処理はキャンセルできません。", { code: "job-not-active" })
        touch(job, "cancel-requested")
        return toView(job)
      })
    },
  }

  const applications = {
    list(scope: RequestScope, input: { statuses?: ApplicationStatus[]; limit?: number } = {}, options?: RequestOptions): Promise<{ rows: (Application & { assigneeName: string | null })[]; total: number; fetchedAt: number }> {
      return core.query({ kind: "applications.list", component: "applications", key: JSON.stringify(input), payload: input, signal: options?.signal }, scope, { permissions: ["applications.view"] }, (auth) => {
        const all = data()
          .applications.filter((a) => a.workspaceId === auth.workspace.id && (!input.statuses?.length || input.statuses.includes(a.status)))
          .sort((a, b) => a.receivedAt - b.receivedAt || a.id.localeCompare(b.id))
        return { rows: all.slice(0, input.limit ?? 50).map((a) => ({ ...a, assigneeName: core.userOf(a.assigneeId)?.name ?? null })), total: all.length, fetchedAt: core.now() }
      })
    },

    /** 申込の処理（承認、却下）。業務の実績（処理した件数）は、この記録から数える */
    decide(scope: RequestScope, input: { id: ApplicationId; expectedVersion: number; decision: "approved" | "rejected" }, options: MutationOptions): Promise<MutationResult<Application>> {
      return core.mutate({ kind: "applications.decide", component: "applications", key: input.id, operationId: options.operationId, payload: input, signal: options.signal }, scope, { permissions: ["applications.process"] }, (auth) => {
        const a = data().applications.find((x) => x.id === input.id && x.workspaceId === auth.workspace.id)
        if (!a) throw new Reject("not-found", "申込が見つかりません。", { code: "application-not-found" })
        core.checkVersion(a, input.expectedVersion, a)
        if (a.status === "approved" || a.status === "rejected") throw new Reject("precondition", "この申込は、すでに処理されています。", { code: "already-processed" })
        a.status = input.decision
        a.assigneeId = auth.user.id
        a.processedAt = core.now()
        a.version += 1
        core.recordEvent({ workspaceId: a.workspaceId, type: "application.processed", actorId: auth.user.id, target: { kind: "application", id: a.id, label: a.companyName }, summary: `${a.companyName}の申込を${input.decision === "approved" ? "承認" : "却下"}`, operationId: options.operationId })
        core.bumpData(a.workspaceId, "application", [a.id])
        return a
      })
    },
  }

  const reset = () => {
    pending.clear()
    control.rowOutcomes.clear()
    control.unknownApplied = true
    control.responseMode = "full"
    resume()
  }

  return { imports, jobs, applications, control, resume, reset }
}
