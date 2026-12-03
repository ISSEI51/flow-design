/** Phase 1 metadata boundary. Phase 2 Registry distribution owns the complete inventory. */
export type ItemLayer = "foundation" | "component" | "pattern" | "page"
export type LocalizedItemText = { ja: string; en: string }
export type ShadcnItemType = "registry:base" | "registry:block" | "registry:component" | "registry:font" | "registry:lib" | "registry:hook" | "registry:ui" | "registry:page" | "registry:file" | "registry:style" | "registry:theme" | "registry:item"
export type ShadcnFileType = "registry:component" | "registry:hook" | "registry:lib" | "registry:ui" | "registry:page" | "registry:file" | "registry:style" | "registry:theme"
/** shadcn's documented alias placeholders or a project-root-relative route/config path. */
export type RegistryTarget = `@components/${string}` | `@ui/${string}` | `@lib/${string}` | `@hooks/${string}` | `~/${string}` | `app/${string}` | `src/${string}`
export type RegistryFile =
  | { path: `registry/${string}`; type: "registry:page" | "registry:file"; target: RegistryTarget }
  | { path: `registry/${string}`; type: Exclude<ShadcnFileType, "registry:page" | "registry:file">; target?: RegistryTarget }
export type RegistryItemMetadata = {
  /** Stable shadcn item name, without the @flow-design/ namespace. */
  name: string
  layer: ItemLayer
  /** The one source for public files and their shadcn install targets. Never a site/ or preview/ copy. */
  files: readonly RegistryFile[]
  itemType: ShadcnItemType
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
  files: [{ path: "registry/components/ui/button.tsx", type: "registry:ui", target: "@ui/button.tsx" }],
  itemType: "registry:ui",
  document: "docs/web/components/button.md",
  title: { ja: "Button", en: "Button" },
  summary: { ja: "操作を実行するためのボタン。", en: "A button for carrying out an action." },
  aliases: { ja: ["ボタン"], en: ["action"] },
  previewId: "button",
  registryDependencies: [],
  npmDependencies: [],
  status: "draft",
}
