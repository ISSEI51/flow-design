import { StrictMode } from "react"
import { hydrateRoot } from "react-dom/client"

import { Hydrated } from "./hydrated"
import { PagesDataManagementSsrFixture } from "./pages-data-management-fixture"

// サーバーで描画した Data Management の Pagesの HTML を Hydration する。
// 不一致などの回復可能なエラーを window.__ssrErrors に記録する（型は client.tsx で宣言している）。
window.__ssrErrors = []
hydrateRoot(
  document.getElementById("root")!,
  <StrictMode>
    <Hydrated>
      <PagesDataManagementSsrFixture />
    </Hydrated>
  </StrictMode>,
  {
    onRecoverableError: (error) => window.__ssrErrors.push(String(error)),
    onCaughtError: (error) => window.__ssrErrors.push(String(error)),
    onUncaughtError: (error) => window.__ssrErrors.push(String(error)),
  }
)
