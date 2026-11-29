import { useState } from "react"

import { Button } from "@/components/ui/button"
import { useUnsavedChanges } from "@/patterns/unsaved-changes"

import { destination, referenceDataScopeKey, WORKSPACE_HQ, WORKSPACE_KYUSHU, type RequestScope } from "../.."
import { ReferencePreview, type ReferencePageContext, type SessionLostContext } from "../../adapter"

// Pages の共通の基盤の、検品用の画面（#/pages-foundation-harness）。製品の画面ではない。
// 個別のプレビューの枠（ReferencePreview）とルーターの分岐を、route を接続した最小の例で確かめる。
// - data.list：一覧の代わりの画面。条件（入力欄の値）を、履歴の項目の記録（router.records）に、スコープと組で保存する。
//   戻る・進むで来たとき（arrival が pop）だけ、記録を復元する。
//   画面は、履歴の項目ごとに作り直される（data-instance が変わる）。同じ履歴の項目のままの条件の変更（replace）では、
//   作り直されず、新しい params を受け取る
// - data.detail：戻る操作（router.back）
// - data.edit：未保存の変更の単位（useUnsavedChanges）。移動、戻る・進む、組織の切り替えの確認
// - セッションを失ったときの画面（sessionLost）
// auth.sign-in などは接続していない（接続していない移動先の表示になる）。

export function FoundationHarness() {
  return (
    <ReferencePreview
      base="pages-foundation-harness"
      initial={destination("data.list")}
      routes={{
        "data.list": (context) => context.scope && <ListScreen {...context} scope={context.scope} />,
        "data.detail": (context) => context.scope && <DetailScreen {...context} />,
        "data.edit": (context) => context.scope && <EditScreen {...context} />,
      }}
      sessionLost={(context) => <Reauthentication {...context} />}
    />
  )
}

const page = "mx-auto flex w-full max-w-[640px] flex-col items-start gap-4 px-4 py-8 md:px-6"
const field = "h-10 w-full max-w-80 rounded-md border border-border bg-background px-3 outline-none focus-visible:focus-ring"
const link = "rounded-sm underline underline-offset-4 outline-none focus-visible:focus-ring"

// 画面を作り直した回数（検品用）
let instances = 0

function ListScreen({ router, scope, params }: ReferencePageContext<"data.list"> & { scope: RequestScope }) {
  const [instance] = useState(() => ++instances)
  // 取得したデータのスコープのキー（認可の版を含める）。この画面は認可を取得しないため、版は固定の値にしている
  const recordScope = referenceDataScopeKey({ ...scope, authzRevision: 1 })
  const restored = router.entry.arrival === "pop" ? router.records.read<{ search: string }>("list", recordScope) : null
  const [search, setSearch] = useState(restored?.search ?? params.search ?? "")
  const open = (customerId: string) => {
    // 離れる直前に、条件を記録する
    router.records.write("list", recordScope, { search })
    router.navigate(destination("data.detail", { customerId }))
  }
  return (
    <div
      className={page}
      data-testid="harness-list"
      data-arrival={router.entry.arrival}
      data-restored={restored ? "yes" : "no"}
      data-entry={router.entry.index}
      data-instance={instance}
      data-param-search={params.search ?? ""}
    >
      <h1 className="text-section">検品用の一覧</h1>
      <label className="flex w-full flex-col gap-2 text-ui">
        検索
        <input className={field} value={search} onChange={(e) => setSearch(e.target.value)} data-testid="harness-search" />
      </label>
      <Button variant="outline" onClick={() => router.navigate(destination("data.list", { search }), { replace: true })} data-testid="harness-sync-url">
        条件を URL に反映
      </Button>
      <Button variant="outline" onClick={() => open("cus_0002")} data-testid="harness-open-detail">
        詳細を開く
      </Button>
      <a {...router.linkProps(destination("data.list", { search: "新しく開いた一覧" }))} className={link} data-testid="harness-open-list">
        一覧を新しく開く
      </a>
      <a {...router.linkProps(destination("data.edit", { customerId: "cus_0002" }))} className={link} data-testid="harness-open-edit">
        編集を開く
      </a>
    </div>
  )
}

function DetailScreen({ router, params }: ReferencePageContext<"data.detail">) {
  return (
    <div className={page} data-testid="harness-detail" data-customer={params.customerId}>
      <h1 className="text-section">検品用の詳細</h1>
      <Button variant="outline" onClick={() => router.back(destination("data.list"))} data-testid="harness-back">
        一覧に戻る
      </Button>
    </div>
  )
}

function EditScreen({ router, setWorkspace, scope }: ReferencePageContext<"data.edit">) {
  const [value, setValue] = useState("")
  const [saved, setSaved] = useState("")
  const [switchCancelled, setSwitchCancelled] = useState(false)
  const dirty = value !== saved
  useUnsavedChanges({
    dirty,
    label: "検品用の入力",
    onSave: async () => {
      setSaved(value)
      return true
    },
    onDiscard: () => setValue(saved),
  })
  const other = scope?.workspaceId === WORKSPACE_HQ ? WORKSPACE_KYUSHU : WORKSPACE_HQ
  return (
    <div className={page} data-testid="harness-edit" data-dirty={dirty ? "yes" : "no"} data-switch-cancelled={switchCancelled ? "yes" : "no"}>
      <h1 className="text-section">検品用の編集</h1>
      <label className="flex w-full flex-col gap-2 text-ui">
        メモ
        <input className={field} value={value} onChange={(e) => setValue(e.target.value)} data-testid="harness-input" />
      </label>
      <a {...router.linkProps(destination("data.list"))} className={link} data-testid="harness-to-list">
        一覧へ
      </a>
      <Button variant="outline" onClick={() => setWorkspace(other, { onCancel: () => setSwitchCancelled(true) })} data-testid="harness-switch-workspace">
        別の組織に切り替える
      </Button>
    </div>
  )
}

function Reauthentication({ previous, destination: target, backend }: SessionLostContext) {
  return (
    <div className={page} data-testid="harness-reauth" data-route={target.route}>
      <h1 className="text-section">検品用の再認証</h1>
      <p className="text-body">{previous.name}さんのログインの有効期限が切れました。</p>
      <Button variant="outline" onClick={() => backend.control.signInAs(previous.userId)} data-testid="harness-reauth-submit">
        同じ利用者でログインし直す
      </Button>
    </div>
  )
}
