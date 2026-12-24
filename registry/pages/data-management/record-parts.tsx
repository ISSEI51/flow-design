"use client"

import * as React from "react"

import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb"
import { DataRegionError } from "@/patterns/data-states"
import { cn } from "@/lib/utils"

import type { AccessInput } from "./customer-data"
import { usePageText } from "./locale"

// Flow Design Pages / Data Management：4 つの Page が共有する、表示だけの小さな部品。

/**
 * 項目の一覧。名前を上、値を下に置く（閲覧の画面を、無効の入力欄の並びにしない）。
 * 置かれた領域が広い場合は 2 列にし、項目どうしを比べやすくする
 */
export function Facts({ items, testId, className }: { items: { label: string; value: React.ReactNode; muted?: boolean; numeric?: boolean; wide?: boolean }[]; testId?: string; className?: string }) {
  return (
    <dl className={cn("grid grid-cols-1 gap-x-8 gap-y-5 @md:grid-cols-2", className)} data-testid={testId}>
      {items.map((item) => (
        <div key={item.label} className={cn("flex min-w-0 flex-col gap-1", item.wide && "@md:col-span-2")}>
          <dt className="text-ui text-muted-foreground">{item.label}</dt>
          <dd className={cn("text-body [overflow-wrap:anywhere] whitespace-pre-line", item.muted && "text-muted-foreground", item.numeric && "tabular-nums")}>{item.value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** 移動の階層。link は、製品のルーターのリンクの属性（href と onClick） */
export type TrailLink = { label: string; href: string; onClick?: (event: React.MouseEvent<HTMLAnchorElement>) => void }

export function RecordBreadcrumb({ items, current, testId }: { items: TrailLink[]; current: string; testId?: string }) {
  return (
    <Breadcrumb data-testid={testId}>
      <BreadcrumbList>
        {items.map((it) => (
          <React.Fragment key={it.label}>
            <BreadcrumbItem>
              <BreadcrumbLink href={it.href} onClick={it.onClick}>
                {it.label}
              </BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
          </React.Fragment>
        ))}
        <BreadcrumbItem>
          <BreadcrumbPage>{current}</BreadcrumbPage>
        </BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumb>
  )
}

/** 最新の権限を確認できていない（確認中と失敗）。useAccess は、失敗の後に自分では取得し直さないため、画面から再確認できるようにする */
export const accessFailed = (status: AccessInput["access"]["status"]) => status === "stale" || status === "error"

/** 権限の確認中と、確認できなかった間に、内容の代わりに示す。確認できなかった場合は、「権限を再確認」を置く。inputKept：見えない入力が残っていることを示す */
export function AccessPending({ access, subject, testId, inputKept = false }: { access: AccessInput["access"]; subject: "list" | "record"; testId: string; inputKept?: boolean }) {
  const t = usePageText()
  const list = subject === "list"
  return (
    <div data-testid={`${testId}-access-pending`}>
      {accessFailed(access.status) ? (
        <DataRegionError
          title={access.status === "stale" ? t("最新の権限を確認できませんでした") : t("権限を確認できませんでした")}
          description={inputKept ? t("入力した内容は残っています。") : undefined}
          onRetry={access.reload}
          retryLabel={t("権限を再確認")}
          data-testid={`${testId}-access-error`}
        />
      ) : (
        <p role="status" className="text-ui text-muted-foreground">
          {list ? t("最新の権限を確かめています。確かめられるまで、顧客の一覧は表示しません。") : t("最新の権限を確かめています。確かめられるまで、顧客の情報は表示しません。")}
        </p>
      )}
    </div>
  )
}
