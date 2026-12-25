import type { SurfaceGroup } from "@/lib/surface"

const groups: readonly SurfaceGroup[] = ["sidebar", "header", "menu", "control"]

/** URL の ?surface=glass はすべてのグループ、?surface=menu,control は指定したグループ。指定がない場合は undefined（GlassProvider を使わない） */
export function surfaceParts(search: string): SurfaceGroup[] | undefined {
  const value = new URLSearchParams(search).get("surface")
  if (!value) return undefined
  return value === "glass" ? [...groups] : groups.filter((group) => value.split(",").includes(group))
}

/** URL の ?background=planes で、業務アプリの例の背後に GlassBackground を置く */
export const previewBackground = () => new URLSearchParams(window.location.search).get("background") === "planes"
