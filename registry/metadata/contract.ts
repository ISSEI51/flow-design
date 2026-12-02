/** Phase 1 metadata boundary. Phase 2 Registry distribution owns the complete inventory. */
export type ItemLayer = "foundation" | "component" | "pattern" | "page"
export type LocalizedItemText = { ja: string; en: string }
export type RegistryItemMetadata = {
  /** Stable shadcn item name, without the @flow-design/ namespace. */
  name: string
  layer: ItemLayer
  /** Existing product source. Never a copy under site/ or preview/. */
  source: readonly `registry/${string}`[]
  /** Existing design document, until routed localized documents replace the source link. */
  document: `docs/web/${string}.md`
  title: LocalizedItemText
  summary: LocalizedItemText
  aliases: { ja: readonly string[]; en: readonly string[] }
  /** Adapter lookup key; implementation is owned by the Preview worker. */
  previewId?: string
  /** Item names without namespace. Distribution prefixes @flow-design/ when serializing. */
  registryDependencies: readonly string[]
  npmDependencies: readonly string[]
  /** Draft entries must not generate install commands or distribution JSON. */
  status: "draft" | "verified"
}

/** Extension example only. The distribution worker verifies dependencies and targets before marking verified. */
export const buttonExample: RegistryItemMetadata = {
  name: "button",
  layer: "component",
  source: ["registry/components/ui/button.tsx"],
  document: "docs/web/components/button.md",
  title: { ja: "Button", en: "Button" },
  summary: { ja: "操作を実行するためのボタン。", en: "A button for carrying out an action." },
  aliases: { ja: ["ボタン"], en: ["action"] },
  previewId: "button",
  registryDependencies: [],
  npmDependencies: [],
  status: "draft",
}
