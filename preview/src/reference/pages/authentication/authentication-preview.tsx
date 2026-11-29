import { useEffect, useRef, useState, type ReactNode } from "react"

import { AppShell, AppShellBody, AppShellHeader, AppShellMain } from "@/patterns/app-shell"

import { destination, referenceRoutes, type ReferenceDestination, type RequestScope } from "../.."
import { ReferencePreview, useReferenceBackend, type ReferenceRouter } from "../../adapter"
import { AccountRecoveryScreen } from "./account-recovery-preview"
import { createHandoff, ProductLogo } from "./auth-shared"
import { GettingStartedPanel, GettingStartedReopen, useGettingStarted } from "./getting-started-panel"
import { InitialSetupScreen } from "./initial-setup-preview"
import { ReauthenticationScreen, SignInScreen } from "./sign-in-preview"
import { SignUpScreen } from "./sign-up-preview"

// Authentication & Onboarding の個別のプレビュー（Sign In、Sign Up、Account Recovery、Initial Setup）。
// 4 つのプレビューは、同じ枠（ReferencePreview）に、このグループの 4 つの route を接続し、最初に開く移動先だけが異なる。
// ほかのグループの画面は接続しない（ログインの後の移動先は、枠の検証用の表示になる）。
// - ログインしていない状態から始める（signedInAs が null）。
// - Page が MinimalShell（自分の main）を持つため、main は false。
// - 組織への所属が必要な画面（ログインの後の移動先）では、layout が Registry の App Shell で囲み、上部に Getting Started の
//   Checklist を置く（Initial Setup の後の表示。Reference Application での配置は 08 が行う）。
// - セッションを失った場合は、再認証の画面（sessionLost）を表示する。
// - 画面の間で受け渡す値（入力していたメールアドレス、確認の途中の登録、初回のセットアップの入力）は、このプレビューの
//   メモリ（handoff）だけに持つ。URL とストレージに書かない。

function AuthenticationPreview({ base, initial }: { base: string; initial: ReferenceDestination }) {
  const [handoff] = useState(createHandoff)
  return (
    <ReferencePreview
      base={base}
      initial={initial}
      signedInAs={null}
      main={false}
      routes={{
        "auth.sign-in": (context) => <SignInScreen {...context} handoff={handoff} />,
        "auth.sign-up": (context) => <SignUpScreen {...context} handoff={handoff} />,
        "auth.recovery": (context) => <AccountRecoveryScreen {...context} handoff={handoff} />,
        "auth.initial-setup": (context) => <InitialSetupScreen {...context} handoff={handoff} />,
      }}
      sessionLost={(context) => <ReauthenticationScreen {...context} handoff={handoff} />}
      layout={({ children, destination: shown, pageKey, scope, router }) =>
        // 認証の画面（Minimal Shell）と、表示する移動先がない間（再認証の画面、切り替えの直後）は、外側を囲まない
        shown && referenceRoutes[shown.route].access === "workspace" && scope ? (
          <ProductShell pageKey={pageKey} scope={scope} router={router}>
            {children}
          </ProductShell>
        ) : (
          children
        )
      }
    />
  )
}

/** ログインの後の利用画面の外側（検証用の App Shell）。上部に Getting Started の Checklist を置く */
function ProductShell({ pageKey, scope, router, children }: { pageKey: string; scope: RequestScope; router: ReferenceRouter; children: ReactNode }) {
  const backend = useReferenceBackend()
  const gettingStarted = useGettingStarted(backend, scope)
  const reopenRef = useRef<HTMLButtonElement>(null)
  const checklistRef = useRef<HTMLElement>(null)
  // 非表示にしたら再表示の入口へ、再表示したら Checklist へフォーカスを移す（押したボタンが消え、body に落ちたフォーカスを戻す）
  const presentation = gettingStarted.checklist?.presentation ?? null
  const previous = useRef(presentation)
  useEffect(() => {
    const before = previous.current
    previous.current = presentation
    if (before === presentation || before === null) return
    const lost = !document.activeElement || document.activeElement === document.body
    if (!lost) return
    if (presentation === "hidden") reopenRef.current?.focus()
    else if (before === "hidden") checklistRef.current?.focus()
  }, [presentation])
  return (
    <AppShell keyboardShortcut={false}>
      <AppShellBody>
        <AppShellHeader>
          <ProductLogo />
          <div className="ms-auto">
            <GettingStartedReopen gettingStarted={gettingStarted} buttonRef={reopenRef} />
          </div>
        </AppShellHeader>
        <AppShellMain pageKey={pageKey}>
          <GettingStartedPanel gettingStarted={gettingStarted} router={router} checklistRef={checklistRef} />
          {children}
        </AppShellMain>
      </AppShellBody>
    </AppShell>
  )
}

export function SignInPreview() {
  return <AuthenticationPreview base="pages-sign-in" initial={destination("auth.sign-in")} />
}
export function SignUpPreview() {
  return <AuthenticationPreview base="pages-sign-up" initial={destination("auth.sign-up")} />
}
export function AccountRecoveryPreview() {
  return <AuthenticationPreview base="pages-account-recovery" initial={destination("auth.recovery")} />
}
export function InitialSetupPreview() {
  return <AuthenticationPreview base="pages-initial-setup" initial={destination("auth.initial-setup")} />
}
