import { useRef, useState, type Ref } from "react"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { useAccess } from "@/patterns/access"
import { useBrowseData } from "@/patterns/browse-data"
import { DataRegionError } from "@/patterns/data-states"
import { GettingStartedChecklist } from "@/patterns/getting-started"
import { deriveChecklist, type ChecklistVisibility, type OnboardingTaskDefinition } from "@/patterns/onboarding"
import { useScopeGuard } from "@/patterns/scope-guard"

import {
  classifyReferenceError,
  createOperationId,
  destination,
  referenceDataScopeKey,
  referenceScopeKey,
  type ChecklistState,
  type OnboardingTaskId,
  type ReferenceBackend,
  type ReferenceDestination,
  type ReferenceGrants,
  type RequestScope,
} from "../.."
import { useAccessSignal, useDataSignal, type ReferenceRouter } from "../../adapter"

// Getting Started の Checklist の接続（プレビュー）。Registry の deriveChecklist と GettingStartedChecklist に、
// 模擬のバックエンドの onboarding.checklist（作業の完了は、実際のデータから求める）を接続する。
// Initial Setup の後の利用画面の上部に置く（個別のプレビューは layout に、Reference Application は最初の画面の上部に置く。08 が配置する）。
//
// - 進捗（作業の完了）と表示の状態（展開、折りたたみ、非表示）を分ける。非表示は完了ではない。
// - 権限のない作業は表示しない（サーバーの available）。役割が変わったら（認可の版）、取得し直して導き直す。
// - 取得したデータのスコープに、利用者、組織、認可の版を含める（前の組織、前の権限の Checklist を表示しない）。
// - 業務データが変わったら（顧客の登録、取り込み、招待）、取得し直す。作業のボタンは、作業の画面へ移るだけで、完了にしない。
// - 表示の状態の保存は、開始したスコープの最新の要求の結果だけを反映する。失敗したら、保存されている状態に戻して知らせる。

/** 作業の移動先と、ボタンの名前（押した結果がわかる名前） */
const taskTargets: Record<OnboardingTaskId, { to: ReferenceDestination; label: string; description: string }> = {
  "first-customer": { to: destination("data.create"), label: "顧客を登録", description: "取引先の企業を 1 件登録すると、一覧と詳細で確かめられます。" },
  "import-customers": { to: destination("workflow.import"), label: "取り込みの画面へ", description: "CSV ファイルから、既存の顧客をまとめて登録します。" },
  "first-contract": { to: destination("data.list"), label: "顧客の一覧へ", description: "顧客の詳細から契約を登録すると、MRR などの指標に反映されます。" },
  "invite-members": { to: destination("admin.members"), label: "メンバーの画面へ", description: "一緒に使うメンバーを招待します。" },
}

type Loaded = { state: ChecklistState }

export type GettingStarted = ReturnType<typeof useGettingStarted>

/**
 * Checklist の状態。layout（再表示の入口）と画面の上部（Checklist）の両方で使うため、hook にしている。
 * scope が null（組織に所属していない）の間は取得しない
 */
export function useGettingStarted(backend: ReferenceBackend, scope: RequestScope | null) {
  const scopeKey = scope ? referenceScopeKey(scope) : "none"
  const accessSignal = useAccessSignal(scope?.workspaceId ?? null)
  const dataSignal = useDataSignal(scope?.workspaceId ?? null)
  const access = useAccess<string, string, ReferenceGrants>({
    scopeKey,
    revision: accessSignal,
    enabled: scope !== null,
    fetcher: ({ signal }) => backend.api.access.get(scope!, { signal }),
  })
  const dataScope = scope ? referenceDataScopeKey({ ...scope, authzRevision: access.grants?.revision ?? "unverified" }) : "none"
  const data = useBrowseData<number, Loaded>({
    query: dataSignal,
    scopeKey: dataScope,
    enabled: scope !== null && access.status === "ready",
    fetcher: async (_n, { signal }) => ({ state: await backend.api.onboarding.checklist(scope!, { signal }) }),
  })
  const guard = useScopeGuard(dataScope)
  // 保存中の表示の状態（開始した要求と組で持つ。前のスコープの要求の値を使わない）
  const [saving, setSaving] = useState<{ seq: number; scope: string; value: ChecklistVisibility } | null>(null)
  const [message, setMessage] = useState("")
  const seq = useRef(0)

  const loaded = data.status === "ready" || data.status === "refreshing" ? data.data : undefined
  const state = loaded?.state
  const visibility: ChecklistVisibility | null = saving && saving.scope === dataScope ? saving.value : (state?.visibility ?? null)
  const checklist =
    state && visibility && access.grants
      ? deriveChecklist<OnboardingTaskId, string>({
          tasks: state.tasks.map(
            (t): OnboardingTaskDefinition<OnboardingTaskId, string> => ({ id: t.id, title: t.title, description: taskTargets[t.id].description, permission: t.permission, scope: "workspace" })
          ),
          permissions: access.grants.permissions,
          // 組織を作成した所有者は creator（完了した作業も示す）。招待されたメンバーには、組織で完了済みの作業を示さない
          audience: access.grants.isOwner ? "creator" : "invited",
          results: { account: [], workspace: state.tasks.filter((t) => t.done).map((t) => t.id) },
          visibility,
        })
      : null

  const setVisibility = (value: ChecklistVisibility) => {
    if (!scope || !state) return
    const ticket = guard.begin("visibility")
    const n = ++seq.current
    setSaving({ seq: n, scope: dataScope, value })
    setMessage("")
    const finish = (text: string) => {
      if (!guard.isLatest(ticket)) return
      guard.release(ticket)
      setSaving((s) => (s?.seq === n ? null : s))
      setMessage(text)
      data.reload()
    }
    backend.api.onboarding.setChecklistVisibility(scope, { visibility: value }, { operationId: createOperationId(), signal: ticket.signal }).then(
      (r) => finish(r.outcome === "succeeded" ? "" : "表示の状態を保存できませんでした。保存されている状態を表示しています。"),
      (error) => {
        if (classifyReferenceError(error) === "aborted") return
        finish("表示の状態を保存できたかを確認できませんでした。保存されている状態を表示しています。")
      }
    )
  }

  return { scopeKey, checklist, status: data.status, error: data.error, reload: data.reload, accessStatus: access.status, setVisibility, message }
}

/** 利用画面の上部の Checklist。作業がない（none）、非表示（hidden）の場合は何も描画しない */
export function GettingStartedPanel({ gettingStarted, router, checklistRef }: { gettingStarted: GettingStarted; router: ReferenceRouter; checklistRef?: Ref<HTMLElement> }) {
  const { checklist, status, reload, setVisibility, message, scopeKey } = gettingStarted
  if (status === "error" && !checklist) {
    return <DataRegionError title="利用開始の準備を読み込めませんでした" description="通信の状態を確かめて、もう一度読み込んでください。" onRetry={reload} data-testid="getting-started-error" />
  }
  const visible = checklist && checklist.presentation !== "none" && checklist.presentation !== "hidden"
  if (!visible && !message) return null
  return (
    <div className="mx-auto flex w-full max-w-[640px] flex-col gap-3 px-4 pt-6 md:px-6" data-testid="getting-started">
      {visible && (
        <GettingStartedChecklist
          checklist={checklist}
          scopeKey={scopeKey}
          onVisibilityChange={setVisibility}
          onOpenTask={(id) => router.navigate(taskTargets[id].to)}
          actionLabel={(item) => taskTargets[item.id].label}
          ref={checklistRef}
          tabIndex={-1}
          className="outline-none"
          data-testid="getting-started-checklist"
        />
      )}
      {message && (
        <Alert role="status" data-testid="getting-started-message">
          <AlertDescription>{message}</AlertDescription>
        </Alert>
      )}
    </div>
  )
}

/** 非表示にした Checklist の再表示の入口（画面の上部。非表示にしても場所が変わらない） */
export function GettingStartedReopen({ gettingStarted, buttonRef }: { gettingStarted: GettingStarted; buttonRef?: Ref<HTMLButtonElement> }) {
  const { checklist, setVisibility } = gettingStarted
  if (!checklist || checklist.presentation !== "hidden") return null
  return (
    <Button ref={buttonRef} variant="ghost" size="sm" onClick={() => setVisibility("expanded")} data-testid="getting-started-reopen">
      利用開始の準備
      <span className="text-muted-foreground tabular-nums">
        {checklist.doneCount}/{checklist.total}
      </span>
    </Button>
  )
}
