"use client"

import * as React from "react"
import { CalendarRange, Filter } from "lucide-react"

import { useDelayedFlag, type BrowseDataStatus } from "@/patterns/browse-data"
import { DataRefreshIndicator, DataRegionError, LoadingReveal } from "@/patterns/data-states"
import { Section, SectionActions, SectionDescription, SectionHeader, SectionHeading, SectionTitle } from "@/patterns/section-layout"
import { cn } from "@/lib/utils"

// Flow Design Analysis Region（Patterns / Data Analysis / Dashboard Layout）
// ダッシュボードの 1 つの分析の領域（Chart、Table、指標のまとまり）。定義は docs/web/patterns/dashboard-layout.md を参照。
//
// - Section Layout の Section の上に、領域ごとのデータの状態（読み込み、再取得、取得失敗）と、領域に適用する条件の表示を加える。
//   独立した領域は、個別に読み込み、再取得、エラーの表示ができる（ほかの領域を隠さない）。
// - Card で囲まない。区切りは余白、文字の強弱、必要な場合だけ細い境界線（divider）。
// - 個別の操作（集計単位、表示形式）は actions で見出しの右に置く。ページ全体の条件はここに置かない。
// - 全体条件と異なる条件（例外の期間、個別の絞り込み）は、conditions に AnalysisScopeNote を渡して、見出しの近くで示す。
// - 再取得の間は前の結果を薄くせずに残し、200ms 後から「更新中」と、表示中の結果の条件（staleLabel）を示す。
//   操作の制限など安全性に必要な処理は、製品が status（useBrowseData の canOperate）ですぐに行う。
//   条件の文は省略せずに折り返し、領域の aria-describedby で関連付ける（title 属性だけに頼らない）。

function AnalysisRegion({
  title,
  description,
  actions,
  conditions,
  status = "ready",
  error,
  staleLabel,
  stalePrefix = "表示中：",
  refreshLabel = "更新中",
  retryLabel = "再試行",
  children,
  className,
  ...props
}: Omit<React.ComponentProps<typeof Section>, "title"> & {
  title: React.ReactNode
  description?: React.ReactNode
  /** この領域だけの操作（集計単位、表示形式、Group by） */
  actions?: React.ReactNode
  /** この領域に適用する、全体条件と異なる条件（AnalysisScopeNote） */
  conditions?: React.ReactNode
  /** 領域のデータの状態（useBrowseData の status） */
  status?: BrowseDataStatus
  /**
   * 取得の失敗。variant が warning（前の内容を表示している、再取得の失敗）の場合は内容も表示する。
   * destructive（既定）の場合は、古い条件の内容を表示しない
   */
  error?: { title: React.ReactNode; description?: React.ReactNode; onRetry?: () => void; variant?: "destructive" | "warning" } | null
  /**
   * 再取得の間に表示している前の結果の条件（「2026/10/01〜2026/10/31・関東の結果」）。
   * 前の結果を残す場合に、どの条件の結果かを誤認させないよう、更新中の表示に添える。
   * アカウント、ワークスペース、権限の境界をまたいだ前の結果は表示しない（useBrowseData の scopeKey）
   */
  staleLabel?: React.ReactNode
  /** 再取得中の前の条件の接頭辞。未指定時は従来の日本語を表示する */
  stalePrefix?: string
  /** 再取得中の表示。未指定時は従来の日本語を表示する */
  refreshLabel?: React.ReactNode
  /** エラー領域の再試行ボタン。未指定時は従来の日本語を表示する */
  retryLabel?: string
}) {
  const loading = status === "loading" || status === "idle"
  // 更新中の表示は 200ms 遅らせ、短い再取得（リアルタイムの更新など）でちらつかせない。
  // 数値と文字のコントラストを保つため、内容を薄くしない。更新中であることと、表示中の結果の条件を文字で示す。
  const stale = useDelayedFlag(status === "refreshing", 200)
  const showContent = !error || error.variant === "warning"
  // 表示中の結果の条件を、領域の説明として関連付ける（aria-describedby）。表示している間だけ参照する
  const staleId = `analysis-region-stale-${React.useId().replace(/[^a-zA-Z0-9_-]/g, "")}`
  const staleShown = Boolean(stale && staleLabel)
  const describedBy = [props["aria-describedby"], staleShown ? staleId : null].filter(Boolean).join(" ") || undefined
  return (
    <Section
      data-slot="analysis-region"
      data-status={status}
      aria-busy={loading || status === "refreshing" || undefined}
      className={className}
      {...props}
      aria-describedby={describedBy}
    >
      <SectionHeader>
        <SectionHeading>
          <SectionTitle>{title}</SectionTitle>
          {description && <SectionDescription>{description}</SectionDescription>}
          {conditions}
        </SectionHeading>
        <SectionActions>
          {/* 見出しの右に置き、場所を確保する（更新中の表示の出し入れで、内容の位置を動かさない） */}
          <p
            data-slot="analysis-region-stale"
            data-visible={stale || undefined}
            className={cn("flex min-w-0 max-w-full flex-wrap items-center gap-x-2 text-caption text-muted-foreground", !stale && "invisible")}
          >
            <DataRefreshIndicator active={status === "refreshing"} className="shrink-0 text-caption">{refreshLabel}</DataRefreshIndicator>
            {/*
              条件の文は省略せずに折り返す。狭い画面でも、タッチ、キーボード、支援技術で全文を確かめられる（title だけに頼らない）。
              領域の aria-describedby からも参照する
            */}
            {staleShown && (
              <span id={staleId} className="min-w-0 [overflow-wrap:anywhere] [word-break:auto-phrase]">
                {stalePrefix}{staleLabel}
              </span>
            )}
          </p>
          {actions}
        </SectionActions>
      </SectionHeader>
      {error && <DataRegionError title={error.title} description={error.description} onRetry={error.onRetry} retryLabel={retryLabel} variant={error.variant} />}
      {showContent && (
        <LoadingReveal loading={loading} data-region-content="" data-stale={status === "refreshing" || undefined}>
          {children}
        </LoadingReveal>
      )}
    </Section>
  )
}

/**
 * 領域に適用する条件の表示。
 * - narrowed：全体条件を引き継ぎ、さらに絞り込んでいる（「全体の条件に加えて：プラン スタンダード」）
 * - override：全体条件と異なる条件を使っている（「期間：過去12か月（全体の期間とは別）」）。見落とされないよう、文字の色を強める
 */
function AnalysisScopeNote({
  kind = "narrowed",
  className,
  children,
  ...props
}: React.ComponentProps<"p"> & { kind?: "narrowed" | "override" }) {
  const Icon = kind === "override" ? CalendarRange : Filter
  return (
    <p
      data-slot="analysis-scope-note"
      data-kind={kind}
      className={cn(
        "flex min-w-0 items-start gap-1.5 text-caption [word-break:auto-phrase]",
        kind === "override" ? "font-medium text-foreground" : "text-muted-foreground",
        className
      )}
      {...props}
    >
      <Icon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
      <span className="min-w-0">{children}</span>
    </p>
  )
}

export { AnalysisRegion, AnalysisScopeNote }
