import type { PagesCatalogEntry } from "../catalog-types"
import { FoundationPage } from "./foundation-page"
import { FoundationHarness } from "./harness-page"
import { FoundationShellHarness } from "./shell-harness-page"

// Pages の共通の基盤の検証画面（担当：00-common-foundation）。
export const foundationPages: PagesCatalogEntry[] = [
  { id: "pages-foundation", name: "共通の基盤の検証画面", page: FoundationPage, fullscreen: true },
  // 個別のプレビューの枠とルーターの検品用の画面（route を接続した最小の例）
  { id: "pages-foundation-harness", name: "共通の基盤の検品", page: FoundationHarness, fullscreen: true, hidden: true },
  // 枠に、Registry の App Shell を layout として接続した検品用の画面（Reference Application と同じ構成）
  { id: "pages-foundation-shell", name: "共通の基盤の検品（App Shell）", page: FoundationShellHarness, fullscreen: true, hidden: true },
]
