import { useEffect, useRef, useState, type ReactNode } from "react"

import { GlassBackground } from "@/glass/glass-background"
import { AppShell, AppShellBody, AppShellHeader, AppShellMain } from "@/patterns/app-shell"

import { destination, referenceRoutes, type ReferenceDestination, type RequestScope } from "../.."
import { ReferencePreview, useReferenceBackend, type ReferenceRouter, type ReferenceRouteRenderers } from "../../adapter"
import { useGlassShell } from "../app/glass-shell"
import { AccountRecoveryScreen } from "./account-recovery-preview"
import { createHandoff, ProductLogo } from "./auth-shared"
import { GettingStartedPanel, GettingStartedReopen, useGettingStarted } from "./getting-started-panel"
import { InitialSetupScreen } from "./initial-setup-preview"
import { ReauthenticationScreen, SignInScreen } from "./sign-in-preview"
import { SignUpScreen } from "./sign-up-preview"
import { previewLocale } from "./preview-locale"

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

export function createAuthenticationRoutes(handoff: ReturnType<typeof createHandoff>, locale: "ja" | "en" = "ja"): ReferenceRouteRenderers {
  return {
    "auth.sign-in": (context) => <SignInScreen {...context} handoff={handoff} locale={locale} />,
    "auth.sign-up": (context) => <SignUpScreen {...context} handoff={handoff} locale={locale} />,
    "auth.recovery": (context) => <AccountRecoveryScreen {...context} handoff={handoff} locale={locale} />,
    "auth.initial-setup": (context) => <InitialSetupScreen {...context} handoff={handoff} locale={locale} />,
  }
}

function AuthenticationPreview({ base, initial, locale: requestedLocale }: { base: string; initial: ReferenceDestination; locale?: "ja" | "en" }) {
  const locale = previewLocale(requestedLocale)
  const [handoff] = useState(createHandoff)
  return (
    <ReferencePreview
      base={base}
      locale={locale}
      initial={initial}
      signedInAs={null}
      main={false}
      routes={createAuthenticationRoutes(handoff, locale)}
      sessionLost={(context) => <ReauthenticationScreen {...context} handoff={handoff} locale={locale} />}
      layout={({ children, destination: shown, pageKey, scope, router }) =>
        // 認証の画面（Minimal Shell）と、表示する移動先がない間（再認証の画面、切り替えの直後）は、外側を囲まない
        shown && referenceRoutes[shown.route].access === "workspace" && scope ? (
          <ProductShell pageKey={pageKey} scope={scope} router={router} locale={locale}>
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
function ProductShell({ pageKey, scope, router, children, locale }: { pageKey: string; scope: RequestScope; router: ReferenceRouter; children: ReactNode; locale: "ja" | "en" }) {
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
  const { glass, background, shellClassName, bodyClassName } = useGlassShell()
  return (
    <AppShell overlay={glass} className={shellClassName} keyboardShortcut={false}>
      {background && <GlassBackground />}
      <AppShellBody className={bodyClassName}>
        {/* ロゴ（文字）を置くため、ガラスの面では、どの幅でも 1 つのパネルにする */}
        <AppShellHeader variant="bar">
          <ProductLogo />
          <div className="ms-auto">
            <GettingStartedReopen gettingStarted={gettingStarted} buttonRef={reopenRef} locale={locale} />
          </div>
        </AppShellHeader>
        <AppShellMain pageKey={pageKey}>
          <GettingStartedPanel gettingStarted={gettingStarted} router={router} checklistRef={checklistRef} locale={locale} />
          {children}
        </AppShellMain>
      </AppShellBody>
    </AppShell>
  )
}

export function SignInPreview({ locale }: { locale?: "ja" | "en" }) {
  return <AuthenticationPreview base="pages-sign-in" initial={destination("auth.sign-in")} locale={locale} />
}
export function SignUpPreview({ locale }: { locale?: "ja" | "en" }) {
  return <AuthenticationPreview base="pages-sign-up" initial={destination("auth.sign-up")} locale={locale} />
}
export function AccountRecoveryPreview({ locale }: { locale?: "ja" | "en" }) {
  return <AuthenticationPreview base="pages-account-recovery" initial={destination("auth.recovery")} locale={locale} />
}
export function InitialSetupPreview({ locale }: { locale?: "ja" | "en" }) {
  return <AuthenticationPreview base="pages-initial-setup" initial={destination("auth.initial-setup")} locale={locale} />
}
