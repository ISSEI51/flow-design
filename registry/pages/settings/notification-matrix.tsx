"use client"

import * as React from "react"
import { CircleAlert, LoaderCircle, TriangleAlert } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import type { SettingSaveState } from "@/patterns/setting-save"
import { cn } from "@/lib/utils"

// Flow Design Pages / Settings：通知の種類 × 配信のチャネルの表（Notification Settings と Organization Settings が使う）。
// - 広い領域（36rem 以上）：種類の行と、チャネルの列。列の見出しは、支援技術からは隠す（各 Switch の名前に、種類とチャネルを含める）。
// - 狭い領域：種類ごとに、チャネルの名前と Switch を縦に並べる（名前とチャネルの対応を保つ）。
// - 固定された項目（必須の通知、組織のポリシー）は、操作を readOnly にし、理由を行の中に示して、操作の説明にする。
// - 保存の状態は、失敗、権限不足、競合、結果の不明、確認中だけを、項目の名前を付けて、その種類の行の下に示す
//   （保存中と保存しましたは、ページの読み上げの領域で伝える）。結果の不明と競合は「保存されたかを確認」で確かめる。
// 定義は docs/web/pages/notification-settings.md を参照。

export type NotificationTypeItem = { id: string; label: string; description?: string }
export type NotificationChannelItem = { id: string; label: string }

export type NotificationCell = {
  /** 表示する値（実際に適用される値） */
  checked: boolean
  /** 固定されている理由（必須の通知、組織のポリシー）。固定されていなければ null */
  lockReason: string | null
  /** 保存の結果を確認するまで変更できない */
  readOnly?: boolean
}

/** 保存の状態のうち、行の下に示すもの */
const shownStates = new Set<SettingSaveState["state"]>(["failed", "invalid", "forbidden", "conflict", "unknown", "verifying"])

export const notificationKey = (type: string, channel: string) => `${type}.${channel}`

/** 名前と値を区切る記号（日本語は全角のコロン、英語は半角のコロンと空白） */
const separatorOf = (locale: "ja" | "en") => (locale === "en" ? ": " : "：")

/** 項目の名前（「業務：メール」「Business: Email」）。保存の結果の文に使う */
export function notificationItemLabel(types: readonly NotificationTypeItem[], channels: readonly NotificationChannelItem[], key: string, locale: "ja" | "en" = "ja") {
  const [type, channel] = key.split(".")
  return `${types.find((t) => t.id === type)?.label ?? type}${separatorOf(locale)}${channels.find((c) => c.id === channel)?.label ?? channel}`
}

export function NotificationMatrix({
  types,
  channels,
  label,
  cell,
  onToggle,
  statusOf,
  onVerify,
  rowNote,
  readOnly = false,
  valueText = (on) => (on ? "受け取る" : "受け取らない"),
  locale = "ja",
  testId,
}: {
  types: readonly NotificationTypeItem[]
  channels: readonly NotificationChannelItem[]
  /** 表の名前（group の名前） */
  label: string
  cell: (type: string, channel: string) => NotificationCell
  onToggle: (key: string, value: boolean, itemLabel: string) => void
  statusOf?: (key: string) => SettingSaveState
  onVerify?: (key: string) => void
  /** 種類の行の補足（個人の設定と標準の違い、固定の理由のほかに示すもの） */
  rowNote?: (type: string) => React.ReactNode
  /** 閲覧だけの表示（値を文字で示す。操作を置かない） */
  readOnly?: boolean
  valueText?: (on: boolean) => string
  locale?: "ja" | "en"
  testId: string
}) {
  const baseId = React.useId()
  return (
    <div className="@container/matrix min-w-0" role="group" aria-label={label} data-testid={testId}>
      {/* 列の見出し。各 Switch の名前に種類とチャネルを含めるため、支援技術からは隠す */}
      <div
        aria-hidden="true"
        className="hidden grid-cols-[minmax(0,1fr)_repeat(var(--matrix-columns),6.5rem)] gap-x-2 pb-2 text-caption text-muted-foreground @xl/matrix:grid"
        style={{ "--matrix-columns": channels.length } as React.CSSProperties}
      >
        <span>{locale === "en" ? "Type" : "種類"}</span>
        {channels.map((c) => (
          <span key={c.id} className="text-center">
            {c.label}
          </span>
        ))}
      </div>
      {types.map((type) => {
        const cells = channels.map((channel) => ({ channel, key: notificationKey(type.id, channel.id), state: cell(type.id, channel.id) }))
        const locks = cells.filter((c) => c.state.lockReason)
        const statuses = statusOf
          ? cells.flatMap((c) => {
              const status = statusOf(c.key)
              return shownStates.has(status.state) ? [{ ...c, status }] : []
            })
          : []
        const note = rowNote?.(type.id)
        return (
          <div
            key={type.id}
            role="group"
            aria-labelledby={`${baseId}-${type.id}`}
            data-testid={`${testId}-type-${type.id}`}
            className="grid gap-x-2 gap-y-1 border-t border-border py-4 @xl/matrix:grid-cols-[minmax(0,1fr)_repeat(var(--matrix-columns),6.5rem)] @xl/matrix:items-center"
            style={{ "--matrix-columns": channels.length } as React.CSSProperties}
          >
            <div className="flex min-w-0 flex-col gap-1">
              <p id={`${baseId}-${type.id}`} className="text-ui font-medium [word-break:auto-phrase]">
                {type.label}
              </p>
              {type.description && <p className="text-caption text-muted-foreground [word-break:auto-phrase]">{type.description}</p>}
              {locks.map((c) => (
                <p key={c.key} id={`${baseId}-${c.key}-lock`} className="text-caption text-muted-foreground [word-break:auto-phrase]" data-testid={`${testId}-lock-${c.key}`}>
                  {c.channel.label}
                  {separatorOf(locale)}
                  {c.state.lockReason}
                </p>
              ))}
              {note && <div className="text-caption text-muted-foreground [word-break:auto-phrase]">{note}</div>}
              {statuses.map((s) => (
                <CellStatus key={s.key} label={locale === "en" ? `${type.label}: ${s.channel.label} setting` : `${type.label}：${s.channel.label}の設定`} status={s.status} onVerify={onVerify ? () => onVerify(s.key) : undefined} testId={`${testId}-status-${s.key}`} locale={locale} />
              ))}
            </div>
            {cells.map(({ channel, key, state }) => {
              const itemLabel = `${type.label}${separatorOf(locale)}${channel.label}`
              return (
                <div key={channel.id} className="flex min-h-12 items-center justify-between gap-3 @xl/matrix:justify-center" data-setting-id={key}>
                  <span aria-hidden={readOnly ? undefined : "true"} className="text-ui text-muted-foreground @xl/matrix:hidden">
                    {channel.label}
                  </span>
                  {readOnly ? (
                    <span className="text-ui" data-testid={`${testId}-value-${key}`} data-checked={state.checked || undefined}>
                      <span className="sr-only">
                        {itemLabel}
                        {separatorOf(locale)}
                      </span>
                      {valueText(state.checked)}
                    </span>
                  ) : (
                    <Switch
                      checked={state.checked}
                      readOnly={Boolean(state.lockReason) || state.readOnly}
                      aria-label={itemLabel}
                      aria-describedby={state.lockReason ? `${baseId}-${key}-lock` : undefined}
                      data-testid={`${testId}-switch-${key}`}
                      // 固定の値（オン）を、オフと同じ灰色に見せない。変えられないことは、カーソルと行の理由の文で示す
                      className="data-readonly:cursor-not-allowed"
                      onCheckedChange={(value) => {
                        if (state.lockReason || state.readOnly) return
                        onToggle(key, value, locale === "en" ? `${itemLabel} setting` : `${itemLabel}の設定`)
                      }}
                    />
                  )}
                </div>
              )
            })}
          </div>
        )
      })}
    </div>
  )
}

/**
 * 項目の保存の状態の文（項目の名前を前に付ける）。処理されなかったことが確かな失敗だけ destructive、権限不足・競合・結果の不明は warning
 */
function CellStatus({ label, status, onVerify, testId, locale = "ja" }: { label: string; status: SettingSaveState; onVerify?: () => void; testId: string; locale?: "ja" | "en" }) {
  const definite = status.state === "failed" || status.state === "invalid"
  const text = status.state === "verifying" ? locale === "en" ? `Checking whether ${label} was saved…` : `${label}は、保存されたかを確認しています…` : "message" in status ? locale === "en" ? `${label}: ${status.message}` : `${label}は、${status.message}` : ""
  // 状態を文字とアイコンで示す（SettingSaveStatus と同じ）
  const Icon = status.state === "verifying" ? LoaderCircle : definite ? CircleAlert : TriangleAlert
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
      <p data-testid={testId} data-state={status.state} className={cn("flex items-start gap-2 text-caption [word-break:auto-phrase]", definite ? "text-destructive" : status.state === "verifying" ? "text-muted-foreground" : "text-warning")}>
        <Icon aria-hidden="true" className={cn("mt-0.5 size-4 shrink-0", status.state === "verifying" && "motion-safe:animate-spin")} />
        <span>{text}</span>
      </p>
      {(status.state === "unknown" || status.state === "conflict") && onVerify && (
        <Button variant="outline" size="sm" onClick={onVerify} aria-label={locale === "en" ? `Verify whether ${label} was saved` : `${label}が保存されたかを確認`} data-testid={`${testId}-verify`}>
          {locale === "en" ? "Verify save" : "保存されたかを確認"}
        </Button>
      )}
    </div>
  )
}
