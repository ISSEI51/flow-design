import { TooltipProvider } from "@/components/ui/tooltip"

import { FoundationPage } from "../reference/pages/foundation/foundation-page"

// Pages の共通の基盤の、SSR と Hydration の検品用の画面。個別のプレビューの枠（ReferencePreview）と、検証画面を描画する。
// サーバーで描画するときは window、document、navigator がない。描画の結果は、サーバーとブラウザで同じでなければならない。
// サーバーでは、セッションとデータを取得しない（効果の中で行う）。最初の描画は、セッションの確認中で、保護された情報を含まない。
//
// 各グループの Pages の SSR の検品は、このファイルと同じ構成で追加する（docs/web/pages/reference-contract.md の「SSR の検品の追加」）。
//   preview/src/ssr/pages-<group>-fixture.tsx   Registry の Page を、固定の props で描画する画面
//   preview/src/ssr/pages-<group>-client.tsx    その画面を Hydration する入口
//   preview/tests/pages-<group>-ssr.spec.ts     検品（test:ssr と test:pages の両方に含まれる名前）

export function PagesFoundationSsrFixture() {
  return (
    <TooltipProvider>
      <FoundationPage />
    </TooltipProvider>
  )
}
