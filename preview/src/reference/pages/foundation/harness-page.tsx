import { useRef, useState, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { useUnsavedChanges } from "@/patterns/unsaved-changes"

import { createOperationId, destination, referenceScopeKey, signInDestination, WORKSPACE_HQ, WORKSPACE_KYUSHU, type RequestScope } from "../.."
import { ReferencePreview, type ReferencePageContext, type ReferenceRouter, type SessionLostContext } from "../../adapter"

// Pages の共通の基盤の、検品用の画面（#/pages-foundation-harness）。製品の画面ではない。
// 個別のプレビューの枠（ReferencePreview）とルーターの分岐を、route を接続した最小の例で確かめる。
// - data.list：一覧の代わりの画面。検索語（入力欄の値）を、履歴の項目の記録（router.records）に、スコープと組で保存する。
//   戻る・進むで来たとき（arrival が pop）だけ、記録を復元する。検索語は、URL の条件にしない。
//   画面は、履歴の項目ごとに作り直される（data-instance が変わる）。同じ履歴の項目のままの条件の変更（router.replaceParams）
//   では、作り直されず、新しい params を受け取る
// - admin.roles：未保存の変更がある画面での、条件の変更（確認を通さない）
// - layout：移動しても作り直されない外側の画面（App Shell の代わり）
// - data.detail：戻る操作（router.back）
// - data.edit：未保存の変更の単位（useUnsavedChanges）。移動、戻る・進む、組織の切り替えの確認
// - セッションを失ったときの画面（sessionLost）
// - auth.sign-in、auth.initial-setup：利用者と組織が変わっても作り直されない画面。枠が、要求された移動先の代わりに
//   表示している場合（replacedFrom）は、完了の後に、枠が元の移動先を表示する

export function FoundationHarness() {
  return (
    <ReferencePreview
      base="pages-foundation-harness"
      initial={destination("data.list")}
      routes={{
        "data.list": (context) => context.scope && <ListScreen {...context} scope={context.scope} />,
        "data.detail": (context) => context.scope && <DetailScreen {...context} />,
        "data.edit": (context) => context.scope && <EditScreen {...context} />,
        "admin.roles": (context) => context.scope && <RoleScreen {...context} />,
        "auth.sign-in": (context) => <SignInScreen {...context} />,
        "auth.initial-setup": (context) => <SetupScreen {...context} />,
      }}
      sessionLost={(context) => <Reauthentication {...context} />}
      layout={({ children, destination: shown, router }) => (
        <Layout route={shown?.route ?? null} router={router}>
          {children}
        </Layout>
      )}
    />
  )
}

const page = "mx-auto flex w-full max-w-[640px] flex-col items-start gap-4 px-4 py-8 md:px-6"
const field = "h-10 w-full max-w-80 rounded-md border border-border bg-background px-3 outline-none focus-visible:focus-ring"
// リンクの押せる範囲の高さを、40px 以上にする
const link = "inline-flex min-h-10 items-center rounded-sm underline underline-offset-4 outline-none focus-visible:focus-ring"

// 作り直した回数（検品用）
let layouts = 0
let instances = 0

/** 移動しても保たれる外側の画面（App Shell の代わり）。画面の内容（children）だけが、履歴の項目ごとに作り直される */
function Layout({ route, router, children }: { route: string | null; router: ReferenceRouter; children: ReactNode }) {
  const [instance] = useState(() => ++layouts)
  return (
    <div className="flex min-w-0 flex-1 flex-col" data-testid="harness-layout" data-instance={instance} data-route={route ?? ""}>
      {/* 移動の後も開いたままになる Overlay（通知センターの Popover など）の代わり。中のリンクで移動しても、閉じない */}
      <div className="mx-auto w-full max-w-[640px] px-4 pt-4 md:px-6">
        <Popover>
          <PopoverTrigger render={<Button variant="outline" size="sm" data-testid="harness-menu" />}>メニュー</PopoverTrigger>
          <PopoverContent align="start">
            <a {...router.linkProps(destination("data.list", { status: "archived" }))} className={link} data-testid="harness-menu-list">
              アーカイブ済みの一覧
            </a>
          </PopoverContent>
        </Popover>
      </div>
      {children}
    </div>
  )
}

function ListScreen({ router, scope, params }: ReferencePageContext<"data.list"> & { scope: RequestScope }) {
  const [instance] = useState(() => ++instances)
  // 条件と位置の記録のスコープは、利用者と組織（認可の版を含めない。権限の変更だけで、検索語と位置の記録を失わないため）。
  // 取得したデータ（一覧の行）を記録する場合だけ、認可の版を含むキー（referenceDataScopeKey）で照合する
  const recordScope = referenceScopeKey(scope)
  // 検索語は、URL の条件にしない（個人情報を含みうる）。履歴の項目の記録にだけ持ち、戻ったときに復元する
  const restored = router.entry.arrival === "pop" ? router.records.read<{ search: string }>("list", recordScope) : null
  const [search, setSearch] = useState(restored?.search ?? "")
  // 離れる直前に、条件を記録する
  const remember = () => router.records.write("list", recordScope, { search })
  const open = (customerId: string) => {
    remember()
    router.navigate(destination("data.detail", { customerId }))
  }
  const newList = router.linkProps(destination("data.list", { status: "archived" }))
  return (
    <div
      className={page}
      data-testid="harness-list"
      data-arrival={router.entry.arrival}
      data-restored={restored ? "yes" : "no"}
      data-entry={router.entry.index}
      data-instance={instance}
      data-param-status={params.status ?? ""}
    >
      <h1 className="text-section">検品用の一覧</h1>
      <label className="flex w-full flex-col gap-2 text-ui">
        検索
        <input className={field} value={search} onChange={(e) => setSearch(e.target.value)} data-testid="harness-search" />
      </label>
      {/* 条件（記録の状態）は、同じ履歴の項目の URL に反映する。画面は作り直されない */}
      <Button variant="outline" onClick={() => router.replaceParams(destination("data.list", { status: "all" }))} data-testid="harness-sync-url">
        アーカイブ済みを含める
      </Button>
      <Button variant="outline" onClick={() => open("cus_0002")} data-testid="harness-open-detail">
        詳細を開く
      </Button>
      <a
        href={newList.href}
        onClick={(event) => {
          remember()
          newList.onClick(event)
        }}
        className={link}
        data-testid="harness-open-list"
      >
        アーカイブ済みの一覧を新しく開く
      </a>
      <a {...router.linkProps(destination("data.edit", { customerId: "cus_0002" }))} className={link} data-testid="harness-open-edit">
        編集を開く
      </a>
      <a {...router.linkProps(destination("admin.roles", { roleId: "rol_hq_member" }))} className={link} data-testid="harness-open-role">
        ロールを開く
      </a>
      {/* 移動の後のスクロールの検品用：画面の下の端のリンク */}
      <div className="h-[120vh]" aria-hidden="true" />
      <a {...router.linkProps(destination("data.edit", { customerId: "cus_0002" }))} className={link} data-testid="harness-open-edit-bottom">
        下の端から、編集を開く
      </a>
    </div>
  )
}

function DetailScreen({ router, params }: ReferencePageContext<"data.detail">) {
  const [instance] = useState(() => ++instances)
  return (
    <div className={page} data-testid="harness-detail" data-customer={params.customerId} data-instance={instance} data-param-tab={params.tab ?? ""}>
      <h1 className="text-section">検品用の詳細</h1>
      {/* 表示の状態（tab）の変更：同じ画面のまま。対象（customerId）の変更：別の画面（枠が作り直す） */}
      <Button variant="outline" onClick={() => router.replaceParams(destination("data.detail", { customerId: params.customerId, tab: "contracts" }))} data-testid="harness-detail-tab">
        契約のタブにする
      </Button>
      <Button variant="outline" onClick={() => router.replaceParams(destination("data.detail", { customerId: "cus_0003" }))} data-testid="harness-detail-other">
        別の顧客に替える
      </Button>
      <Button variant="outline" onClick={() => router.back(destination("data.list"))} data-testid="harness-back">
        一覧に戻る
      </Button>
    </div>
  )
}

function EditScreen({ router, setWorkspace, scope, backend }: ReferencePageContext<"data.edit">) {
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
      {/* 利用者の操作によるログアウト：未保存の変更を確かめてから、ログインの画面へ移動し、ログアウトする */}
      <Button variant="outline" onClick={() => router.navigate(signInDestination(null, "signed-out"), { onNavigated: () => void backend.api.auth.signOut() })} data-testid="harness-sign-out">
        ログアウト
      </Button>
    </div>
  )
}

/** 未保存の変更がある画面で、表示の状態（mode）を URL に反映する。確認を通さず、画面を作り直さない */
function RoleScreen({ router, params }: ReferencePageContext<"admin.roles">) {
  const [instance] = useState(() => ++instances)
  const [value, setValue] = useState("")
  useUnsavedChanges({ dirty: value !== "", label: "検品用のロール", onDiscard: () => setValue("") })
  return (
    <div className={page} data-testid="harness-role" data-instance={instance} data-param-mode={params.mode ?? ""}>
      <h1 className="text-section">検品用のロール</h1>
      <label className="flex w-full flex-col gap-2 text-ui">
        ロールの名前
        <input className={field} value={value} onChange={(e) => setValue(e.target.value)} data-testid="harness-role-input" />
      </label>
      <Button variant="outline" onClick={() => router.replaceParams(destination("admin.roles", { ...params, mode: "edit" }))} data-testid="harness-role-edit">
        編集の表示にする
      </Button>
    </div>
  )
}

/** 認証の前の画面（public）。ログインが成功しても、同じ画面のまま、後の処理を続けられる */
function SignInScreen({ backend, session, replacedFrom, params }: ReferencePageContext<"auth.sign-in">) {
  const [instance] = useState(() => ++instances)
  return (
    <div
      className={page}
      data-testid="harness-sign-in"
      data-instance={instance}
      data-signed-in={session ? "yes" : "no"}
      data-replaced-from={replacedFrom?.route ?? ""}
      data-reason={params.reason ?? ""}
      data-return-to={params.returnTo ?? ""}
    >
      <h1 className="text-section">検品用のログイン</h1>
      <Button variant="outline" onClick={() => backend.control.signInAs("usr_sato")} data-testid="harness-sign-in-submit">
        佐藤 花子でログインする
      </Button>
    </div>
  )
}

/** 初回のセットアップ（session）。組織を作成しても、同じ画面のまま、後の工程を続けられる */
function SetupScreen({ backend, router, session, scope, replacedFrom }: ReferencePageContext<"auth.initial-setup">) {
  const [instance] = useState(() => ++instances)
  const heading = useRef<HTMLHeadingElement>(null)
  const create = () => {
    if (session) void backend.api.onboarding.createWorkspace({ userId: session.userId, name: "検品用の組織" }, { operationId: createOperationId() })
  }
  return (
    <div className={page} data-testid="harness-setup" data-instance={instance} data-workspace={scope?.workspaceId ?? ""} data-replaced-from={replacedFrom?.route ?? ""}>
      <h1 ref={heading} tabIndex={-1} className="text-section outline-none">
        検品用の初回のセットアップ
      </h1>
      {/* 枠が置き換えて表示している場合に、組織の作成の後の工程を続けるには、先に、初回のセットアップの移動先へ移る。
          押したボタンはなくなるため（画面は作り直されない）、画面が、続ける工程の見出しへフォーカスを移す */}
      {replacedFrom && (
        <Button
          variant="outline"
          onClick={() => router.navigate(destination("auth.initial-setup"), { replace: true, onNavigated: () => heading.current?.focus() })}
          data-testid="harness-setup-stay"
        >
          セットアップを続ける
        </Button>
      )}
      <Button variant="outline" onClick={create} data-testid="harness-setup-create">
        組織を作成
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
