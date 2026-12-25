import { useEffect, useLayoutEffect, useRef, useState, type Ref } from "react"
import { ListChecks } from "lucide-react"

import { Alert, AlertAction, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"
import { useAccess, type AccessResult } from "@/patterns/access"
import { useBrowseData } from "@/patterns/browse-data"
import { DataRegionError } from "@/patterns/data-states"
import { GettingStartedChecklist } from "@/patterns/getting-started"
import { deriveChecklist, type ChecklistVisibility, type OnboardingTaskDefinition } from "@/patterns/onboarding"
import { FormSaveError } from "@/patterns/form-state"
import { useInstantSave } from "@/patterns/save-modes"

import {
  createOperationId,
  destination,
  isDefiniteFailure,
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
// - 表示の状態の保存は Registry の useInstantSave（設定以外の単一値の即時保存）。失敗したら、保存されている状態に戻して知らせる。
// - 認可の取得に失敗した場合も、取得の失敗として示す（Checklist を黙って消さない）。

/**
 * 作業の移動先と、ボタンの名前（押した結果がわかる名前）。
 * 説明は、作業の名前とボタンの名前からわからないこと（操作の場所と、その結果）がある作業だけに置く（README 原則 04）
 */
const taskTargets: Record<OnboardingTaskId, { to: ReferenceDestination; label: string; description?: string }> = {
  "first-customer": { to: destination("data.create"), label: "顧客を登録" },
  "import-customers": { to: destination("workflow.import"), label: "取り込みの画面へ" },
  "first-contract": { to: destination("data.list"), label: "顧客の一覧へ", description: "顧客の詳細から契約を登録すると、MRR などの指標に反映されます。" },
  "invite-members": { to: destination("admin.members"), label: "メンバーの画面へ" },
}
const englishTasks: Record<OnboardingTaskId, { title: string; label: string; description?: string }> = {
  "first-customer": { title: "Add your first customer", label: "Add a customer" },
  "import-customers": { title: "Import customers", label: "Open import" },
  "first-contract": { title: "Add your first contract", label: "View customers", description: "Add a contract from a customer detail page to update your metrics." },
  "invite-members": { title: "Invite team members", label: "View members" },
}

type Loaded = { state: ChecklistState }

export type GettingStarted = ReturnType<typeof useGettingStarted>

/**
 * Checklist の状態。layout（再表示の入口）と画面の上部（Checklist）の両方で使うため、hook にしている。
 * scope が null（組織に所属していない）の間は取得しない。
 * shared：置く側（Reference Application の枠）が取得した権限。別に取得すると、応答の順序によって、枠がホームを決める前に Checklist の状態が
 * 決まり、Checklist が後から入って、ページの操作が動く。省略した場合は、ここで取得する
 */
export function useGettingStarted(backend: ReferenceBackend, scope: RequestScope | null, shared?: AccessResult<string, string, ReferenceGrants>) {
  const scopeKey = scope ? referenceScopeKey(scope) : "none"
  const accessSignal = useAccessSignal(scope?.workspaceId ?? null)
  const dataSignal = useDataSignal(scope?.workspaceId ?? null)
  const own = useAccess<string, string, ReferenceGrants>({
    scopeKey,
    revision: accessSignal,
    enabled: scope !== null && !shared,
    fetcher: ({ signal }) => backend.api.access.get(scope!, { signal }),
  })
  const access = shared ?? own
  const dataScope = scope ? referenceDataScopeKey({ ...scope, authzRevision: access.grants?.revision ?? "unverified" }) : "none"
  const data = useBrowseData<number, Loaded>({
    query: dataSignal,
    scopeKey: dataScope,
    enabled: scope !== null && access.status === "ready",
    fetcher: async (_n, { signal }) => ({ state: await backend.api.onboarding.checklist(scope!, { signal }) }),
  })

  const loaded = data.status === "ready" || data.status === "refreshing" ? data.data : undefined
  const state = loaded?.state
  // 表示の状態（展開、折りたたみ、非表示）は、設定以外の単一の値の即時保存（Registry の useInstantSave）が持つ。
  // 保存中は 1 つだけ（続けて押しても、要求を重ねない）。確定した失敗は保存されている値に戻し、結果が不明は確かめるまで変えさせない。
  // スコープ（利用者、組織、認可の版）が変わったら、前のスコープの保存の結果と文を使わない
  const visibility = useInstantSave<ChecklistVisibility>({
    value: state?.visibility ?? "expanded",
    scopeKey: dataScope,
    save: async (next, { signal }) => {
      try {
        const r = await backend.api.onboarding.setChecklistVisibility(scope!, { visibility: next }, { operationId: createOperationId(), signal })
        if (r.outcome === "rejected") throw new FormSaveError(r.message, "failed")
      } catch (error) {
        if (error instanceof FormSaveError || !isDefiniteFailure(error)) throw error
        throw new FormSaveError("表示の状態を保存できませんでした。", "failed")
      }
    },
    verify: async ({ signal }) => (await backend.api.onboarding.checklist(scope!, { signal })).visibility,
  })

  const checklist =
    state && access.grants
      ? deriveChecklist<OnboardingTaskId, string>({
          tasks: state.tasks.map(
            (t): OnboardingTaskDefinition<OnboardingTaskId, string> => ({ id: t.id, title: t.title, description: taskTargets[t.id].description, permission: t.permission, scope: "workspace" })
          ),
          permissions: access.grants.permissions,
          // 組織を作成した所有者は creator（完了した作業も示す）。招待されたメンバーには、組織で完了済みの作業を示さない
          audience: access.grants.isOwner ? "creator" : "invited",
          results: { account: [], workspace: state.tasks.filter((t) => t.done).map((t) => t.id) },
          visibility: visibility.value,
        })
      : null

  const message =
    visibility.status === "failed"
      ? "表示の状態を保存できませんでした。保存されている状態を表示しています。"
      : visibility.status === "unknown"
        ? "表示の状態を保存できたかを確認できませんでした。確認するまで、表示を変えられません。"
        : visibility.status === "checking"
          ? "表示の状態を保存できたかを確認しています。"
          : ""

  // 取得の失敗：認可の取得の失敗（Checklist の取得を始められない）を含む。黙って Checklist を消さない
  const failed = scope !== null && (access.status === "error" || access.status === "stale" || data.status === "error")
  const retry = () => (access.status === "error" || access.status === "stale" ? access.reload() : data.reload())

  // Checklist の状態が、まだ決まっていない（権限か Checklist の取得中）。取得に失敗した場合は failed で示す
  const unresolved = scope !== null && !failed && checklist === null
  // 利用者と組織ごとに、Checklist の状態が一度決まったか。決まった後に権限を確かめ直す（認可の版が進む）間は、
  // Checklist を取得し直すが、ページを読み込み中（pending）に戻さない（操作中のページを押せない状態にしない。フォーカスを奪わない）
  const [knownScope, setKnownScope] = useState<string | null>(null)
  if (checklist !== null && knownScope !== scopeKey) setKnownScope(scopeKey)

  return {
    scopeKey,
    checklist,
    // 最初に Checklist を置くかが決まるまで（利用者と組織ごとに 1 回）
    pending: unresolved && knownScope !== scopeKey,
    // 一度決まった後の、権限を確かめ直す間の取得し直し。GettingStartedPanel は、最後に表示した高さの Skeleton で場所を確保する
    reloading: unresolved && knownScope === scopeKey,
    failed,
    retry,
    setVisibility: (v: ChecklistVisibility) => void visibility.change(v),
    message,
    unknown: visibility.unknown,
    // 保存中と、結果が不明で確認するまでの間は、表示の状態を変えられない（Registry の GettingStartedChecklist の disabled）
    visibilityLocked: visibility.pending || visibility.unknown,
    lockReason:
      visibility.status === "checking"
        ? "表示の状態を保存できたかを確認しています。"
        : visibility.unknown
          ? "保存できたかを確認するまで、表示を変えられません。"
          : visibility.pending
            ? "表示の状態を保存しています。"
            : null,
    checkVisibility: () => void visibility.check(),
  }
}

/** 表示の状態の保存の知らせの ID（再表示の入口の説明として関連付ける） */
const messageId = "getting-started-message-text"

/** 利用画面の上部の Checklist。作業がない（none）、非表示（hidden）の場合は何も描画しない */
export function GettingStartedPanel({
  gettingStarted,
  router,
  checklistRef,
  locale = "ja",
  className = "mx-auto flex w-full max-w-[640px] flex-col gap-3 px-4 pt-6 md:px-6",
}: {
  gettingStarted: GettingStarted
  router: ReferenceRouter
  checklistRef?: Ref<HTMLElement>
  locale?: "ja" | "en"
  /** 外側の配置（幅と余白）。置く画面の Page Layout に合わせる（Reference Application は、ホームの Page Layout の左端にそろえる） */
  className?: string
}) {
  const { checklist, failed, retry, setVisibility, message, unknown, checkVisibility, scopeKey, visibilityLocked, lockReason, reloading } = gettingStarted
  const visible = checklist && checklist.presentation !== "none" && checklist.presentation !== "hidden"
  // 最後に表示した高さ（外側の余白を含む）。権限を確かめ直して取得し直す間は、同じ高さの Skeleton にする（下のページを動かさない）。
  // 前の権限の内容は示さない（取得し直す前の Checklist は、別の認可の版のデータ）
  const box = useRef<HTMLDivElement>(null)
  const [lastHeight, setLastHeight] = useState(0)
  const shown = Boolean(!failed && (visible || message))
  useLayoutEffect(() => {
    if (reloading) return
    const el = box.current
    if (!shown || !el) {
      setLastHeight(0)
      return
    }
    setLastHeight(el.offsetHeight)
    const observer = new ResizeObserver(() => setLastHeight(el.offsetHeight))
    observer.observe(el)
    return () => observer.disconnect()
  }, [reloading, shown])
  // Skeleton から Checklist に置き換える描画では、外側の高さを Skeleton と同じ値のままにし、次の描画で外す。Checklist は container query の
  // コンテナを含む。WebKit は、置き換えの途中の高さ（コンテナの幅が決まる前の高さ）でスクロールの位置を合わせることがあり、下のページを
  // 見ていた利用者の位置が、390px で 52px、1440px で 40px 動いたまま残る場合があった（item 76）
  const [replacing, setReplacing] = useState(false)
  if (reloading && !replacing) setReplacing(true)
  useEffect(() => {
    if (reloading || !replacing) return
    const frame = requestAnimationFrame(() => setReplacing(false))
    return () => cancelAnimationFrame(frame)
  }, [reloading, replacing])
  const displayedChecklist = checklist && locale === "en" ? {
    ...checklist,
    items: checklist.items.map((item) => ({ ...item, title: englishTasks[item.id].title, description: englishTasks[item.id].description })),
  } : checklist
  if (failed) {
    return (
      <div className={className}>
        <DataRegionError title={locale === "en" ? "Could not load getting started" : "利用開始の準備を読み込めませんでした"} description={locale === "en" ? "Check your connection and try again." : "通信の状態を確かめて、もう一度読み込んでください。"} onRetry={retry} data-testid="getting-started-error" />
      </div>
    )
  }
  if (reloading) {
    if (lastHeight === 0) return null
    return (
      <div className={className} style={{ height: lastHeight }} aria-busy="true" data-testid="getting-started-pending">
        <Skeleton className="w-full flex-1 rounded-xl" />
      </div>
    )
  }
  if (!visible && !message) return null
  return (
    <div ref={box} className={className} style={replacing && lastHeight > 0 ? { height: lastHeight } : undefined} data-testid="getting-started">
      {visible && (
        <GettingStartedChecklist
          checklist={displayedChecklist!}
          locale={locale}
          scopeKey={scopeKey}
          onVisibilityChange={setVisibility}
          disabled={visibilityLocked}
          disabledReason={lockReason}
          onOpenTask={(id) => router.navigate(taskTargets[id].to)}
          actionLabel={(item) => locale === "en" ? englishTasks[item.id].label : taskTargets[item.id].label}
          ref={checklistRef}
          tabIndex={-1}
          className="outline-none"
          data-testid="getting-started-checklist"
        />
      )}
      {message && (
        <Alert role="status" data-testid="getting-started-message">
          <AlertDescription id={messageId}>{message}</AlertDescription>
          {unknown && (
            <AlertAction>
              <Button variant="outline" size="sm" onClick={checkVisibility} data-testid="getting-started-check">
                {locale === "en" ? "Check" : "確認する"}
              </Button>
            </AlertAction>
          )}
        </Alert>
      )}
    </div>
  )
}

/**
 * 非表示にした Checklist の再表示の入口（画面の上部。非表示にしても場所が変わらない）。
 * compact：System Banner と並ぶヘッダー（@container/app-header）で使う。文字を示す幅がない場合は、アイコンだけを示し、名前と件数は読み上げに残す
 */
export function GettingStartedReopen({ gettingStarted, buttonRef, compact = false, locale = "ja" }: { gettingStarted: GettingStarted; buttonRef?: Ref<HTMLButtonElement>; compact?: boolean; locale?: "ja" | "en" }) {
  const { checklist, setVisibility, visibilityLocked, message } = gettingStarted
  const label = useRef<HTMLSpanElement>(null)
  const [open, setOpen] = useState(false)
  if (!checklist || checklist.presentation !== "hidden") return null
  const name = locale === "en" ? "Getting started" : "利用開始の準備"
  const button = (
    <Button
      ref={buttonRef}
      variant="ghost"
      size="sm"
      // 保存中と、結果が不明の間は再表示できない。フォーカスできるまま無効にし、理由は画面の上部の知らせ（Alert）を説明として関連付ける
      disabled={visibilityLocked}
      focusableWhenDisabled={visibilityLocked || undefined}
      aria-describedby={visibilityLocked && message ? messageId : undefined}
      onClick={() => setVisibility("expanded")}
      className={compact ? "w-12 px-0 md:@min-[32rem]/app-header:w-auto md:@min-[32rem]/app-header:px-4" : undefined}
      data-testid="getting-started-reopen"
    >
      {compact && <ListChecks aria-hidden="true" className="md:@min-[32rem]/app-header:hidden" />}
      <span ref={label} className={compact ? "sr-only md:@min-[32rem]/app-header:not-sr-only" : undefined}>{name}</span>
      <span className={cn("text-muted-foreground tabular-nums", compact && "sr-only md:@min-[32rem]/app-header:not-sr-only")}>
        {checklist.doneCount}/{checklist.total}
      </span>
    </Button>
  )
  if (!compact) return button
  // アイコンだけを示しているとき（文字が sr-only で、幅が 1px）だけ、名前を Tooltip で示す。文字が見える幅では、同じ文を重ねない
  return (
    <Tooltip open={open} onOpenChange={(next) => setOpen(next && (label.current?.getBoundingClientRect().width ?? 0) <= 1)}>
      <TooltipTrigger render={button} />
      <TooltipContent>{name}</TooltipContent>
    </Tooltip>
  )
}
