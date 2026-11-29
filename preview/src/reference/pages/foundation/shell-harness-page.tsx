import { useState } from "react"

import { AppShell, AppShellBody, AppShellHeader, AppShellMain, MinimalShell } from "@/patterns/app-shell"
import { useUnsavedChanges } from "@/patterns/unsaved-changes"

import { destination, referenceRoutes } from "../.."
import { ReferencePreview, type ReferencePageContext } from "../../adapter"

// Pages の共通の基盤の、検品用の画面（#/pages-foundation-shell）。製品の画面ではない。
// 個別のプレビューの枠（ReferencePreview）に、Registry の App Shell を layout として接続した最小の例。
// Reference Application（08）と同じ構成で、枠と App Shell の、移動の後のフォーカスとスクロールの分担を確かめる。
// - 組織への所属が必要な画面：layout が AppShell と AppShellMain（pageKey）で囲む。main は AppShellMain が持つ（main は false）。
//   移動の後のフォーカス（見出し）とスクロールは、AppShellMain が行う。枠は行わない
// - 認証の画面（shell が minimal の route）：layout は囲まない。画面が MinimalShell（自分の main）を使う。
//   移動の後のフォーカスは、枠が、内容の中の main へ移す

export function FoundationShellHarness() {
  return (
    <ReferencePreview
      base="pages-foundation-shell"
      initial={destination("data.list")}
      main={false}
      routes={{
        "data.list": (context) => context.scope && <ListScreen {...context} />,
        "data.detail": (context) => context.scope && <DetailScreen {...context} />,
        "data.edit": (context) => context.scope && <EditScreen {...context} />,
        "auth.sign-in": (context) => <SignInScreen {...context} />,
      }}
      layout={({ children, pageKey, destination: shown, session }) => {
        // layout が受け取った、利用者と移動先の組（検品用）。前の利用者の移動先を、別の利用者と一緒に受け取らないことを確かめる
        received.push({ user: session?.userId ?? null, route: shown?.route ?? null })
        return shown && referenceRoutes[shown.route].shell === "minimal" ? (
          children
        ) : (
          <AppShell>
            <AppShellBody>
              <AppShellHeader>
                <span className="text-ui font-semibold">検品用の App Shell</span>
              </AppShellHeader>
              <AppShellMain pageKey={pageKey} data-testid="shell-main">
                {children}
              </AppShellMain>
            </AppShellBody>
          </AppShell>
        )
      }}
    />
  )
}

/** layout が受け取った、利用者と移動先の組の記録（検品用） */
const received: { user: string | null; route: string | null }[] = []
declare global {
  interface Window {
    __fdShellLayout?: typeof received
  }
}
if (typeof window !== "undefined") window.__fdShellLayout = received

const page = "mx-auto flex w-full max-w-[640px] flex-col items-start gap-4 px-4 py-8 md:px-6"
const field = "h-10 w-full max-w-80 rounded-md border border-border bg-background px-3 outline-none focus-visible:focus-ring"
const link = "inline-flex min-h-10 items-center rounded-sm underline underline-offset-4 outline-none focus-visible:focus-ring"

function ListScreen({ router }: ReferencePageContext<"data.list">) {
  return (
    <div className={page} data-testid="shell-list">
      <h1 className="text-section">検品用の一覧（App Shell）</h1>
      <a {...router.linkProps(destination("data.detail", { customerId: "cus_0002" }))} className={link} data-testid="shell-open-detail">
        詳細を開く
      </a>
      <a {...router.linkProps(destination("data.edit", { customerId: "cus_0002" }))} className={link} data-testid="shell-open-edit">
        編集を開く
      </a>
      <a {...router.linkProps(destination("auth.sign-in"))} className={link} data-testid="shell-open-sign-in">
        ログインの画面を開く
      </a>
    </div>
  )
}

function DetailScreen({ params }: ReferencePageContext<"data.detail">) {
  return (
    <div className={page} data-testid="shell-detail" data-customer={params.customerId}>
      <h1 className="text-section">検品用の詳細（App Shell）</h1>
    </div>
  )
}

function EditScreen({ router }: ReferencePageContext<"data.edit">) {
  const [value, setValue] = useState("")
  useUnsavedChanges({ dirty: value !== "", label: "検品用の入力", onDiscard: () => setValue("") })
  return (
    <div className={page} data-testid="shell-edit">
      <h1 className="text-section">検品用の編集（App Shell）</h1>
      <label className="flex w-full flex-col gap-2 text-ui">
        メモ
        <input className={field} value={value} onChange={(e) => setValue(e.target.value)} data-testid="shell-input" />
      </label>
      <a {...router.linkProps(destination("data.list"))} className={link} data-testid="shell-to-list">
        一覧へ
      </a>
    </div>
  )
}

function SignInScreen({ router }: ReferencePageContext<"auth.sign-in">) {
  return (
    <MinimalShell header={<span className="text-ui font-semibold">検品用の Minimal Shell</span>}>
      <div className={page} data-testid="shell-sign-in">
        <h1 className="text-section">検品用のログイン（Minimal Shell）</h1>
        <a {...router.linkProps(destination("data.list"))} className={link} data-testid="shell-sign-in-to-list">
          一覧へ
        </a>
      </div>
    </MinimalShell>
  )
}
