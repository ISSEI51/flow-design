"use client"

import * as React from "react"

// Flow Design の面（surface）の選択
// 部品の面を、標準の不透明の面と、ガラスの面のどちらで表示するかを決める。ガラスの見た目は Registry の項目 glass が持つ。
// このファイルは、色もライブラリも持たない。
// - GlassProvider（項目 glass）がない場合、部品は標準の面のまま。DOM にも属性を加えない。
// - GlassProvider がある場合、選んだグループの部品に data-surface="glass" が付く。
// - 部品の surface で、その部品だけを変えられる。surface="glass" は GlassProvider の中だけで効く。
// 定義は docs/web/glass.md を参照。

/** 面の種類で分けた部品のグループ */
type SurfaceGroup = "sidebar" | "header" | "menu" | "control"

/** 部品の面。glass はガラス、solid は標準の不透明の面 */
type Surface = "glass" | "solid"

type SurfaceProps = {
  /** この部品だけの面。省略すると GlassProvider の設定に従う */
  surface?: Surface
}

/** ガラスで表示するグループ。GlassProvider がない場合は null */
const SurfaceContext = React.createContext<ReadonlySet<SurfaceGroup> | null>(null)

/** 面を持つ要素の data-surface の値。標準の面では undefined（属性を付けない） */
function useSurface(group: SurfaceGroup, surface?: Surface): "glass" | undefined {
  const groups = React.useContext(SurfaceContext)
  if (!groups) return undefined
  return (surface ?? (groups.has(group) ? "glass" : "solid")) === "glass" ? "glass" : undefined
}

/**
 * as の部品に data-surface を付けて描画する。フックを使えない部品（"use client" のない Button、Input など）で使う。
 * "use client" のある部品は useSurface を使う。
 */
function SurfaceElement<T extends React.ElementType>({
  as,
  group,
  surface,
  ...props
}: SurfaceProps & { as: T; group: SurfaceGroup } & Omit<React.ComponentPropsWithRef<T>, "as" | "group" | "surface">) {
  const Component = as as React.ElementType
  return <Component data-surface={useSurface(group, surface)} {...props} />
}

export { SurfaceContext, SurfaceElement, useSurface }
export type { Surface, SurfaceGroup, SurfaceProps }
