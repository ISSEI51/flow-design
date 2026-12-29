import { StrictMode, useEffect, useRef, useState } from "react"
import { createRoot } from "react-dom/client"

import "../app.css"
import { Button } from "@/components/ui/button"
import { TooltipProvider } from "@/components/ui/tooltip"
import { OrganizationSettings, type OrganizationRecord } from "@/pages/settings/organization-settings"
import { useListPositionRestore, type ListPosition } from "@/patterns/list-detail"
import { NotificationList } from "@/patterns/notification-list"
import { UnsavedChangesProvider } from "@/patterns/unsaved-changes"

// 画面が自分で移すフォーカスの検品用の画面。画面には置かない。preview/ssr.html の client のスクリプトを、このファイルに置き換えて開く。
// StrictMode で描画する。参照の製品とプレビューでは作れない状態（製品が足した操作が最初の操作になる行、確認の間に操作がなくなる設定）を、
// props を直接変えて作る。URL の hash で画面を選ぶ：#notifications、#cards、#organization。
// 要求の応答の時間は、window.__focusPlacesSeed から作る 0〜200ms の乱数にする。

type Item = { id: string; title: string; createdAt: number; read: boolean }
type CardRow = { id: string; open?: "marked" | "link" }

declare global {
  interface Window {
    __focusPlacesSeed?: number
    __focusPlaces: {
      runs: string[]
      /** お知らせ：利用者の操作によらず、一覧から外す */
      leave?: (id: string) => void
      /** カード：一覧へ戻ったときの復元を行う */
      restore?: (rows: CardRow[], position: ListPosition) => void
      /** 組織の設定：権限の確認、取得、ポリシーの値の版 */
      organization?: (next: Partial<{ checking: boolean; loading: boolean; version: number }>) => void
    }
  }
}

let state = window.__focusPlacesSeed ?? 1
const delay = () => new Promise<void>((resolve) => setTimeout(resolve, ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32) * 200))
const runs: string[] = []
window.__focusPlaces = { runs }

/** 未読だけを示す一覧。a だけを開ける（openable=all では、すべて開ける）。すべての行に、製品の「削除」がある（actions=none では、ない） */
function Notifications() {
  const query = new URLSearchParams(location.search)
  const all = query.get("openable") === "all"
  const [items, setItems] = useState<Item[]>(() => ["a", "b", "c"].map((id) => ({ id, title: `お知らせ ${id}`, createdAt: 1000, read: false })))
  const heading = useRef<HTMLHeadingElement>(null)
  window.__focusPlaces.leave = (id) => setItems((list) => list.filter((n) => n.id !== id))
  const later = (run: string, change: () => void) => {
    runs.push(run)
    void delay().then(change)
  }
  return (
    <main className="p-6">
      <h1 ref={heading} tabIndex={-1}>
        未読のお知らせ
      </h1>
      <NotificationList
        label="未読のお知らせ"
        now={2000}
        timeZone="Asia/Tokyo"
        entries={items.filter((n) => !n.read).map((item) => ({ kind: "item", key: item.id, item }))}
        onOpen={(n) => runs.push(`open ${n.id}`)}
        hasTarget={(n) => all || n.id === "a"}
        onReadChange={(ids) => later(`read ${ids.join()}`, () => setItems((list) => list.map((n) => (ids.includes(n.id) ? { ...n, read: true } : n))))}
        fallbackFocus={() => heading.current}
        renderActions={
          query.get("actions") === "none"
            ? undefined
            : (n) => (
                <Button size="sm" variant="ghost" onClick={() => later(`delete ${n.id}`, () => window.__focusPlaces.leave!(n.id))}>
                  削除
                </Button>
              )
        }
      />
    </main>
  )
}

/** 最初の操作が「承認」のカードの一覧。open は、開く操作（data-row-focus を付けたボタンか、リンク）。ない行もある */
function Cards() {
  const root = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const scroller = useRef<HTMLElement>(null)
  const [view, setView] = useState<{ rows: CardRow[]; position: ListPosition } | null>(null)
  useEffect(() => {
    window.__focusPlaces.restore = (rows, position) => setView({ rows, position })
  }, [])
  useListPositionRestore({ position: view?.position ?? null, ready: view !== null, root, scrollElement: scroller, fallbackFocus: () => search.current })
  return (
    <main ref={scroller} className="p-6">
      <h1>申込</h1>
      <input ref={search} aria-label="検索" />
      <div ref={root}>
        {view?.rows.map((r) => (
          <article key={r.id} data-row-id={r.id} className="flex gap-2 p-2">
            <h2>{`申込 ${r.id}`}</h2>
            <Button onClick={() => runs.push(`approve ${r.id}`)}>承認</Button>
            {r.open === "marked" && (
              <Button data-row-focus="" onClick={() => runs.push(`open ${r.id}`)}>
                詳細
              </Button>
            )}
            {r.open === "link" && (
              <a href="#cards" onClick={() => runs.push(`open ${r.id}`)}>
                詳細
              </a>
            )}
          </article>
        ))}
      </div>
    </main>
  )
}

const never = () => new Promise<never>(() => {})
const rejected = async (run: string) => {
  runs.push(run)
  await delay()
  throw Object.assign(new Error("rejected"), { code: "invalid" })
}
const types = [{ id: "business", label: "業務" }]
const channels = [
  { id: "in-app", label: "アプリ内" },
  { id: "email", label: "メール" },
]

/** ポリシーと通知の標準の保存は、理由のある拒否になる。行に、理由の全文を開くボタンが現れる。取得した値の版が進むと、そのボタンはなくなる */
function Organization() {
  const [s, setS] = useState({ checking: false, loading: false, version: 1 })
  window.__focusPlaces.organization = (next) => setS((prev) => ({ ...prev, ...next }))
  const access = { status: "ready" as const, verified: !s.checking, grants: { scope: "s", permissions: ["org.view", "org.edit"], features: [] }, error: null }
  const latest = useRef(access)
  latest.current = access
  const value: OrganizationRecord = {
    basics: { name: "検品の組織", timeZone: "Asia/Tokyo", weekStartsOn: 1, fiscalYearStartMonth: 4, businessHours: { start: "09:00", end: "18:00" } },
    version: 1,
    standards: { values: { language: "ja" }, versions: { language: 1 } },
    policies: { values: { strict: true, session: false }, versions: { strict: s.version, session: s.version } },
    notificationDefaults: { values: { "business.in-app": true, "business.email": true }, versions: { "business.in-app": s.version, "business.email": s.version } },
    productNotificationDefaults: { "business.in-app": true, "business.email": true },
  }
  return (
    <OrganizationSettings
      navigation={{ groups: [{ id: "organization", label: "組織の設定", items: [{ id: "organization", label: "組織", href: "#organization" }] }], onNavigate: () => undefined, listHref: "#settings" }}
      scopeKey="s"
      access={{ ...access, latest: () => latest.current }}
      viewPermissions={["org.view"]}
      editPermissions={["org.edit"]}
      organization={s.loading ? { status: "loading" } : { status: "ready", value }}
      timeZoneOptions={[{ value: "Asia/Tokyo", label: "日本（東京）" }]}
      standardItems={[{ key: "language", label: "標準の表示言語", options: [{ value: "ja", label: "日本語" }] }]}
      policyItems={[
        { key: "strict", label: "2 段階認証を必須にする" },
        { key: "session", label: "操作がない場合にログアウトする", enableConfirm: { title: "オンにしますか？", description: "全員に適用されます。", confirmLabel: "オンにする" } },
      ]}
      notificationTypes={types}
      notificationChannels={channels}
      mandatoryNotifications={{}}
      policyNotificationLocks={[]}
      saveBasics={never}
      verifyBasics={never}
      saveStandard={never}
      verifyStandard={never}
      savePolicy={(key, next) => rejected(`policy ${key} ${next}`)}
      verifyPolicy={never}
      saveNotificationDefault={(key, next) => rejected(`default ${key} ${next}`)}
      verifyNotificationDefault={never}
      describeError={() => "契約のプランで、この値は使えません。値を変えるには、契約の管理者に、プランの変更を依頼してください。"}
    />
  )
}

const screens: Record<string, () => React.ReactNode> = { "#notifications": Notifications, "#cards": Cards, "#organization": Organization }
const Screen = screens[location.hash]

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <TooltipProvider>
      <UnsavedChangesProvider>
        <Screen />
      </UnsavedChangesProvider>
    </TooltipProvider>
  </StrictMode>
)
