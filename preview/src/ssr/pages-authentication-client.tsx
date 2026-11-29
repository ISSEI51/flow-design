import { StrictMode } from "react"
import { hydrateRoot } from "react-dom/client"

import { Hydrated } from "./hydrated"
import { authSsrPages, PagesAuthenticationSsrFixture, type AuthSsrPage } from "./pages-authentication-fixture"

// サーバーで描画した Authentication & Onboarding の Page の HTML を Hydration する。描画する Page は、URL の ?page= で選ぶ
// （サーバーで描画したときと同じ値）。不一致などの回復可能なエラーを window.__ssrErrors に記録する（型は client.tsx で宣言している）。
const requested = new URLSearchParams(location.search).get("page") as AuthSsrPage | null
const page: AuthSsrPage = requested && authSsrPages.includes(requested) ? requested : "sign-in"
window.__ssrErrors = []
hydrateRoot(
  document.getElementById("root")!,
  <StrictMode>
    <Hydrated>
      <PagesAuthenticationSsrFixture page={page} />
    </Hydrated>
  </StrictMode>,
  {
    onRecoverableError: (error) => window.__ssrErrors.push(String(error)),
    onCaughtError: (error) => window.__ssrErrors.push(String(error)),
    onUncaughtError: (error) => window.__ssrErrors.push(String(error)),
  }
)
