import { useMemo, useState } from "react"

import { destination } from "../.."
import { ReferencePreview, type ReferenceRouteRenderers } from "../../adapter"
import { administrationRoutes } from "../administration/admin-screens"
import { createAnalyticsRoutes } from "../analytics/analytics-preview"
import { AccountRecoveryScreen } from "../authentication/account-recovery-preview"
import { createHandoff, type AuthHandoff } from "../authentication/auth-shared"
import { InitialSetupScreen } from "../authentication/initial-setup-preview"
import { ReauthenticationScreen, SignInScreen } from "../authentication/sign-in-preview"
import { SignUpScreen } from "../authentication/sign-up-preview"
import { OperationalScreen } from "../dashboard/operational-preview"
import { StrategicScreen } from "../dashboard/strategic-preview"
import { createDataManagementRoutes } from "../data-management/screens"
import { createSettingsRoutes } from "../settings/settings-preview"
import { ContractRegistrationScreen } from "../workflows/contract-registration-preview"
import { ImportScreen } from "../workflows/import-preview"
import { ReferenceAppLayout } from "./app-shell"

// Reference Application（仮の名前 Flow Business。#/reference-app）。プレビュー専用で、製品の画面ではない。
// 20 種類の Registry の Page を、個別のプレビューと同じ接続（各グループの route の描画）のまま、1 つの枠（ReferencePreview）と
// 1 つの模擬のバックエンドに接続する。Page の実装と、Page をバックエンドに接続するコードを、ここで複製しない。
// - ログインしていない状態から始める。ログインの後は、個人の設定の「ログインの後に開く画面」（既定はホーム）へ移る。
// - App Shell、Sidebar、アカウントメニュー、組織の切り替え、通知センター、System Banner、Getting Started は app-shell.tsx。
// - セッションを失った場合は、再認証の画面を表示する（同じ利用者がログインし直すと、元の画面を作り直す）。
// - 模擬の時計は、実時間に合わせて進める（取り込みのジョブの進行を画面で確かめるため）。
// - 検証用の操作（利用者、組織、時計、接続、サービスの状態、初期化）は、枠が製品の UI の外に置く。

function authenticationRoutes(handoff: AuthHandoff): ReferenceRouteRenderers {
  return {
    "auth.sign-in": (context) => <SignInScreen {...context} handoff={handoff} />,
    "auth.sign-up": (context) => <SignUpScreen {...context} handoff={handoff} />,
    "auth.recovery": (context) => <AccountRecoveryScreen {...context} handoff={handoff} />,
    "auth.initial-setup": (context) => <InitialSetupScreen {...context} handoff={handoff} />,
  }
}

const workspaceRoutes: ReferenceRouteRenderers = {
  "dashboard.strategic": (context) => context.scope && <StrategicScreen {...context} scope={context.scope} />,
  "dashboard.operational": (context) => context.scope && <OperationalScreen {...context} scope={context.scope} />,
  ...administrationRoutes,
}

export function ReferenceApplication({ locale = "ja" }: { locale?: "ja" | "en" }) {
  // 認証の画面の間で受け渡す値（入力していたメールアドレス、確認の途中の登録、初回のセットアップの入力）。メモリだけに持つ
  const [handoff] = useState(createHandoff)
  const routes = useMemo<ReferenceRouteRenderers>(() => ({
    ...authenticationRoutes(handoff), ...workspaceRoutes,
    ...createDataManagementRoutes(locale),
    ...createAnalyticsRoutes(locale),
    "workflow.contract-registration": (context) => context.scope && <ContractRegistrationScreen {...context} scope={context.scope} locale={locale} />,
    "workflow.import": (context) => context.scope && <ImportScreen {...context} scope={context.scope} locale={locale} />,
    ...createSettingsRoutes(locale),
    "dashboard.strategic": (context) => context.scope && <StrategicScreen {...context} scope={context.scope} locale={locale} />,
    "dashboard.operational": (context) => context.scope && <OperationalScreen key={locale} {...context} scope={context.scope} locale={locale} />,
  }), [handoff, locale])
  return (
    <ReferencePreview
      base="reference-app"
      locale={locale}
      initial={destination("auth.sign-in")}
      signedInAs={null}
      followRealTime
      main={false}
      routes={routes}
      layout={(context) => ReferenceAppLayout(context, locale)}
      sessionLost={(context) => <ReauthenticationScreen {...context} handoff={handoff} />}
    />
  )
}
