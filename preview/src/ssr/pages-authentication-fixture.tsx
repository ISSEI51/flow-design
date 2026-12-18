import { TooltipProvider } from "@/components/ui/tooltip"
import { UnsavedChangesProvider } from "@/patterns/unsaved-changes"
import { AccountRecoveryPage } from "@/pages/authentication/account-recovery"
import { InitialSetupPage } from "@/pages/authentication/initial-setup"
import { SignInPage } from "@/pages/authentication/sign-in"
import { SignUpPage } from "@/pages/authentication/sign-up"

import { passwordPolicy, REFERENCE_INITIAL_TIME } from "../reference"

// Authentication & Onboarding の SSR と Hydration の検品用の画面。Registry の Page を、固定の props で描画する。
// サーバーでは、セッションとデータを取得しない。要求のコールバックは、検品では呼ばれない（呼ばれた場合は、応答を返さない）。
// 時刻は固定の値（now）を渡す（描画の結果が、実行した日時に依存しない）。
// 1 つの文書に Minimal Shell を 1 つだけ置くため、描画する Page を引数で選ぶ（サーバーとブラウザで同じ値を使う）。

// initial-setup-restored-empty（-en）：再開した値（initialValues）で、選択の項目（タイムゾーン、会計年度の開始月）が空の場合。
// 選択の項目の必須の文（requiredMessage）を確かめる。プレビューの再開は選んだ値だけを保存するため、この状態は props でだけ起きる
export type AuthSsrPage = "sign-in" | "sign-up" | "sign-up-invited" | "account-recovery" | "initial-setup" | "initial-setup-restored-empty" | "initial-setup-restored-empty-en"
export const authSsrPages: AuthSsrPage[] = ["sign-in", "sign-up", "sign-up-invited", "account-recovery", "initial-setup", "initial-setup-restored-empty", "initial-setup-restored-empty-en"]

const never = <T,>(): Promise<T> => new Promise<T>(() => undefined)
const logo = <span className="text-ui font-semibold">Reference Application</span>
const now = REFERENCE_INITIAL_TIME

export function PagesAuthenticationSsrFixture({ page }: { page: AuthSsrPage }) {
  return (
    <TooltipProvider>
      <UnsavedChangesProvider>
        {page === "sign-in" && (
          <SignInPage logo={logo} now={now} status="ログアウトしました。" onSignIn={never} onVerifyMfa={never} onResendMfa={never} onAuthenticated={() => undefined} onForgotPassword={() => undefined} onSignUp={() => undefined} />
        )}
        {(page === "sign-up" || page === "sign-up-invited") && (
          <SignUpPage
            logo={logo}
            now={now}
            passwordRequirements={passwordPolicy}
            termsLabel="利用規約に同意する"
            marketingLabel="お知らせを受け取る（任意）"
            invitation={page === "sign-up-invited" ? { status: "valid", email: "invited@example.com", workspaceName: "検品の組織", roleName: "メンバー" } : null}
            onSignUp={never}
            onVerifyEmail={never}
            onResendVerification={never}
            onAuthenticated={() => undefined}
            onSignIn={() => undefined}
          />
        )}
        {page === "account-recovery" && (
          <AccountRecoveryPage logo={logo} now={now} passwordRequirements={passwordPolicy} onRequest={never} onVerifyCode={never} onResetPassword={never} onCompleted={() => undefined} onBackToSignIn={() => undefined} />
        )}
        {page === "initial-setup" && (
          <InitialSetupPage
            logo={logo}
            account={{ name: "検品 太郎", email: "setup@example.com" }}
            onSignOut={() => undefined}
            defaults={{ timeZone: "Asia/Tokyo", fiscalYearStartMonth: 4 }}
            timeZones={[{ value: "Asia/Tokyo", label: "日本時間（東京）" }]}
            onCreate={never}
            onConfirm={never}
            onCreated={() => undefined}
          />
        )}
        {(page === "initial-setup-restored-empty" || page === "initial-setup-restored-empty-en") && (
          <InitialSetupPage
            locale={page === "initial-setup-restored-empty-en" ? "en" : "ja"}
            logo={logo}
            account={{ name: "検品 太郎", email: "setup@example.com" }}
            onSignOut={() => undefined}
            defaults={{ timeZone: "Asia/Tokyo", fiscalYearStartMonth: 4 }}
            timeZones={[{ value: "Asia/Tokyo", label: "日本時間（東京）" }]}
            initialValues={{ name: "検品の組織", timeZone: "", fiscalYearStartMonth: "" }}
            initialStep="region"
            onCreate={never}
            onConfirm={never}
            onCreated={() => undefined}
          />
        )}
      </UnsavedChangesProvider>
    </TooltipProvider>
  )
}
