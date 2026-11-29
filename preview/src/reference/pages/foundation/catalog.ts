import type { PagesCatalogEntry } from "../catalog-types"
import { FoundationPage } from "./foundation-page"

// Pages の共通の基盤の検証画面（担当：00-common-foundation）。
export const foundationPages: PagesCatalogEntry[] = [{ id: "pages-foundation", name: "共通の基盤の検証画面", page: FoundationPage, fullscreen: true }]
