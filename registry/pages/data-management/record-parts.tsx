"use client"

import * as React from "react"

import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb"
import { cn } from "@/lib/utils"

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
