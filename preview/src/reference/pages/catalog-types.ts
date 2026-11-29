import type { ComponentType } from "react"

/**
 * Pages のプレビューの一覧の 1 件。id は "pages-" で始める（プレビューの URL は "#/<id>"）。
 * Reference Application だけは、"reference-app" を使える。
 * 個別のプレビューは fullscreen にする（ReferencePreview が、画面の全体と検証用の操作を配置する）。
 * hidden：検品用の画面（プレビューの上部の一覧に表示しない）
 */
export type PagesCatalogEntry = { id: `pages-${string}` | "reference-app"; name: string; page: ComponentType; fullscreen?: boolean; hidden?: boolean }
