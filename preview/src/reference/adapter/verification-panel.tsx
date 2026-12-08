import { useState, type ReactNode } from "react"

import type { ComponentHealth, ServiceComponent } from "../core"
import { REFERENCE_TIME_ZONE } from "../fixture"
import type { WorkspaceId } from "../model"
import { serviceComponentLabels, serviceComponents } from "../services/workspace"
import { useMockNow, useReferenceBackend, useReferenceEvents, type ReferenceSessionState } from "./reference-context"

// Pages の共通の基盤：検証用の操作（プレビュー専用）。製品の画面ではない。
// 個別のプレビューと Reference Application の、製品の UI の外に置く。模擬のデータであることを見出しに明記する。
// 手動の検品で、利用者、組織、時刻、接続、サービスの状態、セッションを切り替え、データを初期の状態に戻す。
// 自動の検品は、window.__fdReference.control から同じ操作を行う（応答の保留と解放、失敗の指定は、検品から行う）。

function Group({ legend, children }: { legend: string; children: ReactNode }) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-1">
      <legend className="mb-1 font-medium">{legend}</legend>
      <div className="flex min-w-0 flex-wrap items-center gap-x-6 gap-y-1">{children}</div>
    </fieldset>
  )
}

function Action({ onClick, children, testId }: { onClick: () => void; children: ReactNode; testId?: string }) {
  return (
    <button type="button" onClick={onClick} className="min-h-10 rounded-md text-left underline underline-offset-4 outline-none focus-visible:focus-ring" data-testid={testId}>
      {children}
    </button>
  )
}

// 高さは h-10 で指定する（WebKit は、select の min-height を適用しない）。幅は、狭い画面で親の幅に収める
const selectClass = "h-10 w-full min-w-0 rounded-md border border-border bg-background px-3 outline-none focus-visible:focus-ring sm:w-auto sm:max-w-full"
const fieldClass = "flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto"

const formatNow = (now: number, locale: "ja" | "en") =>
  new Intl.DateTimeFormat(locale === "en" ? "en-US" : "ja-JP", { timeZone: REFERENCE_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(new Date(now))

const MINUTE = 60_000
const englishAccountNotes: Record<string, string> = {
  usr_sato: "HQ Sales owner; Kyushu branch viewer", usr_suzuki: "HQ Sales administrator; MFA enabled",
  usr_takahashi: "HQ Sales member", usr_tanaka: "HQ Sales viewer",
  usr_ito: "HQ Sales sales lead; Kyushu branch member", usr_watanabe: "Kyushu branch owner",
  usr_nakamura: "No workspace membership; initial setup required",
}
const englishRoleNames: Record<string, string> = { "所有者": "Owner", "管理者": "Administrator", "メンバー": "Member", "閲覧者": "Viewer", "営業リーダー": "Sales lead" }

export function VerificationPanel({
  session,
  workspaceId,
  onWorkspaceChange,
  onReset,
  locale = "ja",
}: {
  session: ReferenceSessionState
  workspaceId: WorkspaceId | null
  onWorkspaceChange: (workspaceId: WorkspaceId) => void
  /** データを初期の状態に戻した後に呼ぶ（一覧の記録の破棄など） */
  onReset?: () => void
  locale?: "ja" | "en"
}) {
  const en = locale === "en"
  const backend = useReferenceBackend()
  const now = useMockNow()
  const [, refresh] = useState(0)
  const [component, setComponent] = useState<ServiceComponent>("analytics")
  // サービスの状態と接続は、検品（window.__fdReference）から変えた場合も、表示に反映する
  useReferenceEvents((event) => {
    if (event.type === "system" || event.type === "reset") refresh((n) => n + 1)
  })
  const { control } = backend
  const health = control.health(component)
  const user = session.status === "signed-in" ? session.session : null
  const memberships = user?.memberships.filter((m) => m.status === "active") ?? []

  return (
    <details className="mx-4 my-8 rounded-xl border border-border p-4 text-ui md:mx-6" data-testid="reference-verify">
      <summary className="min-h-10 cursor-pointer content-center rounded-md font-medium outline-none focus-visible:focus-ring">{en ? "Verification controls (demo data; outside the product UI)" : "検証用の操作（模擬のデータ。製品の画面ではありません）"}</summary>
      <div className="mt-4 flex flex-col gap-4">
        <Group legend={en ? "User and workspace" : "利用者と組織"}>
          <label className={fieldClass}>
            {en ? "User" : "利用者"}
            <select className={selectClass} value={user?.userId ?? ""} onChange={(e) => e.target.value && control.signInAs(e.target.value)} data-testid="reference-verify-user">
              {!user && <option value="">{en ? "Signed out" : "ログインしていません"}</option>}
              {backend.demo.accounts.map((a) => (
                <option key={a.userId} value={a.userId} title={en ? englishAccountNotes[a.userId] ?? a.note : a.note}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
          {user && (
            <span className="w-full text-muted-foreground" data-testid="reference-verify-user-note">
              {en ? "Initial membership: " : "初期の所属："}{en ? englishAccountNotes[user.userId] : backend.demo.accounts.find((a) => a.userId === user.userId)?.note}
            </span>
          )}
          {memberships.length > 0 && (
            <label className={fieldClass}>
              {en ? "Workspace" : "組織"}
              <select className={selectClass} value={workspaceId ?? ""} onChange={(e) => e.target.value && onWorkspaceChange(e.target.value)} data-testid="reference-verify-workspace">
                {/* 組織を選んでいない状態（選んでいた組織を利用できなくなった）を、ほかの組織を選んでいるように表示しない */}
                {workspaceId === null && <option value="">{en ? "Not selected" : "選んでいません"}</option>}
                {memberships.map((m) => (
                  <option key={m.workspaceId} value={m.workspaceId}>
                    {en ? `${m.workspaceName} (${englishRoleNames[m.roleName] ?? m.roleName})` : `${m.workspaceName}（${m.roleName}）`}
                  </option>
                ))}
              </select>
            </label>
          )}
          <Action onClick={() => control.expireSession()} testId="reference-verify-expire">
            {en ? "Expire session" : "セッションの有効期限を切る"}
          </Action>
          {memberships.length > 0 && (
            <span className="w-full text-muted-foreground">{en ? "Changing the user or workspace simulates a change from another tab. Unsaved changes are not checked." : "利用者と組織の切り替えは、ほかの場所（別のタブ）での切り替えを再現します。未保存の変更は確かめません。"}</span>
          )}
        </Group>
        <Group legend={en ? "Demo clock" : "模擬の時計"}>
          <span className="tabular-nums" data-testid="reference-verify-now">
            {formatNow(now, locale)}{en ? " (Japan time)" : "（日本時間）"}
          </span>
          <Action onClick={() => backend.clock.advance(MINUTE)} testId="reference-verify-minute">
            {en ? "Advance 1 minute" : "1 分進める"}
          </Action>
          <Action onClick={() => backend.clock.advance(60 * MINUTE)}>{en ? "Advance 1 hour" : "1 時間進める"}</Action>
          <Action onClick={() => backend.clock.advance(24 * 60 * MINUTE)}>{en ? "Advance 1 day" : "1 日進める"}</Action>
        </Group>
        <Group legend={en ? "Connection and service status" : "接続とサービスの状態"}>
          <label className="flex min-h-10 cursor-pointer items-center gap-2">
            <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={control.isOffline()} onChange={(e) => control.setConnection(!e.target.checked)} data-testid="reference-verify-offline" />
            {en ? "Go offline" : "オフラインにする"}
          </label>
          <label className={fieldClass}>
            {en ? "Service" : "機能"}
            <select className={selectClass} value={component} onChange={(e) => setComponent(e.target.value as ServiceComponent)} data-testid="reference-verify-component">
              {serviceComponents.map((c) => (
                <option key={c} value={c}>
                  {en ? c : serviceComponentLabels[c]}
                </option>
              ))}
            </select>
          </label>
          <label className={fieldClass}>
            {en ? "Status" : "状態"}
            <select className={selectClass} value={health} onChange={(e) => control.setServiceHealth(component, e.target.value as ComponentHealth)} data-testid="reference-verify-health">
              <option value="operational">{en ? "Operational" : "正常"}</option>
              <option value="degraded">{en ? "Degraded" : "動作が遅い"}</option>
              <option value="outage">{en ? "Outage (requests unavailable)" : "停止中（要求に応答しない）"}</option>
              <option value="maintenance">{en ? "Maintenance (requests unavailable)" : "メンテナンス中（要求に応答しない）"}</option>
              <option value="recovering">{en ? "Recovering" : "復旧を確認中"}</option>
            </select>
          </label>
        </Group>
        <Group legend={en ? "Data" : "データ"}>
          <Action
            onClick={() => {
              control.reset()
              onReset?.()
            }}
            testId="reference-verify-reset"
          >
            {en ? "Reset to initial state" : "初期の状態に戻す"}
          </Action>
        </Group>
      </div>
    </details>
  )
}
