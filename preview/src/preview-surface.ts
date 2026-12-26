import type { SurfaceGroup } from "@/lib/surface"

const groups: readonly SurfaceGroup[] = ["sidebar", "header", "menu", "control"]

/** URL の ?surface=glass はすべてのグループ、?surface=menu,control は指定したグループ。指定がない場合は undefined（GlassProvider を使わない） */
export function surfaceParts(search: string): SurfaceGroup[] | undefined {
  const value = new URLSearchParams(search).get("surface")
  if (!value) return undefined
  return value === "glass" ? [...groups] : groups.filter((group) => value.split(",").includes(group))
}

declare const __FD_PUBLIC_SITE_PREVIEW__: boolean

/** 業務アプリの例を、ガラスの面で表示するときに、背後に GlassBackground を置くか。公式サイトでは常に置く。プレビューでは URL の ?background=planes で置く */
export const previewBackground = () =>
  (typeof __FD_PUBLIC_SITE_PREVIEW__ !== "undefined" && __FD_PUBLIC_SITE_PREVIEW__) || new URLSearchParams(window.location.search).get("background") === "planes"
