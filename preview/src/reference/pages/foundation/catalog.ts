import type { PagesCatalogEntry } from "../catalog-types"
import { FoundationPage } from "./foundation-page"
import { FoundationHarness } from "./harness-page"
import { RecheckReturnDialogHarness, RecheckReturnFieldsHarness, RecheckReturnHarness, RecheckReturnRowsHarness, RecheckReturnTableHarness } from "./recheck-return-harness-page"
import { FoundationShellHarness } from "./shell-harness-page"

// Pages の共通の基盤の検証画面（担当：00-common-foundation）。
export const foundationPages: PagesCatalogEntry[] = [
  { id: "pages-foundation", name: "共通の基盤の検証画面", page: FoundationPage, fullscreen: true },
  // 個別のプレビューの枠とルーターの検品用の画面（route を接続した最小の例）
  { id: "pages-foundation-harness", name: "共通の基盤の検品", page: FoundationHarness, fullscreen: true, hidden: true },
  // 枠に、Registry の App Shell を layout として接続した検品用の画面（Reference Application と同じ構成）
  { id: "pages-foundation-shell", name: "共通の基盤の検品（App Shell）", page: FoundationShellHarness, fullscreen: true, hidden: true },
  // 権限の再確認の間の位置とフォーカス（RecheckReturn）を、h1 のない Sheet の中で確かめる検品用の画面
  { id: "pages-foundation-recheck-return", name: "共通の基盤の検品（RecheckReturn）", page: RecheckReturnHarness, fullscreen: true, hidden: true },
  // 同じく、再確認の操作だけが Dialog の中にあり、h1 がその外にある画面で確かめる検品用の画面
  { id: "pages-foundation-recheck-return-dialog", name: "共通の基盤の検品（RecheckReturn、Dialog の中の再確認）", page: RecheckReturnDialogHarness, fullscreen: true, hidden: true },
  // 同じく、どの行にも同じ名前の操作がある一覧で、フォーカスを別の行へ移さないことを確かめる検品用の画面
  { id: "pages-foundation-recheck-return-rows", name: "共通の基盤の検品（RecheckReturn、同じ名前の操作がある行）", page: RecheckReturnRowsHarness, fullscreen: true, hidden: true },
  // 同じく、確認の間に外す入力欄（Field）へ、フォーカスを戻すことを確かめる検品用の画面
  { id: "pages-foundation-recheck-return-fields", name: "共通の基盤の検品（RecheckReturn、入力欄）", page: RecheckReturnFieldsHarness, fullscreen: true, hidden: true },
  // 同じく、横にスクロールする表の、横の位置を確かめる検品用の画面
  { id: "pages-foundation-recheck-return-table", name: "共通の基盤の検品（RecheckReturn、横にスクロールする表）", page: RecheckReturnTableHarness, fullscreen: true, hidden: true },
]
