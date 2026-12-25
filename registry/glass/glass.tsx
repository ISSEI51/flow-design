"use client"

import * as React from "react"

import { SurfaceContext, type SurfaceGroup } from "@/lib/surface"

import "./glass.css"

// Flow Design Glass
// 囲んだ範囲の部品を、ガラスの面で表示する。見た目は glass.css が持つ。この項目を使わない製品には、色も CSS も加わらない。
// 透明を減らす設定、コントラストを上げる設定、強制カラーモードと、backdrop-filter のないブラウザーでは、標準の面で表示する。
// 部品の位置と大きさは、どちらの面でも同じ。ただし、ガラスの面の中の position: fixed の要素は、画面ではなく、その面が基準になる
// （backdrop-filter の仕様）。画面を基準にする要素は、Portal で面の外に置く。
// 定義は docs/web/glass.md を参照。

const ALL: readonly SurfaceGroup[] = ["sidebar", "header", "menu", "control"]

// 標準の面で表示する設定。透明を減らす設定は、CSS の条件では、この設定を知らないブラウザー（Safari）を区別できないため、ここで調べる
const SOLID_QUERIES = ["(prefers-reduced-transparency: reduce)", "(prefers-contrast: more)", "(prefers-contrast: custom)", "(forced-colors: active)"]

function subscribe(onChange: () => void) {
  const queries = SOLID_QUERIES.map((query) => window.matchMedia(query))
  for (const query of queries) query.addEventListener("change", onChange)
  return () => {
    for (const query of queries) query.removeEventListener("change", onChange)
  }
}

function canShowGlass() {
  const supported = CSS.supports("backdrop-filter", "blur(1px)") || CSS.supports("-webkit-backdrop-filter", "blur(1px)")
  return supported && !SOLID_QUERIES.some((query) => window.matchMedia(query).matches)
}

type GlassProviderProps = {
  children?: React.ReactNode
  /** ガラスで表示するグループ。省略するとすべて。ページを開いたまま変えられる */
  parts?: readonly SurfaceGroup[]
}

function GlassProvider({ children, parts = ALL }: GlassProviderProps) {
  const available = React.useSyncExternalStore(subscribe, canShowGlass, () => true)
  const key = ALL.filter((group) => parts.includes(group)).join(" ")
  const groups = React.useMemo(
    () => (available ? new Set(key.split(" ").filter(Boolean) as SurfaceGroup[]) : null),
    [available, key]
  )
  return <SurfaceContext.Provider value={groups}>{children}</SurfaceContext.Provider>
}

export { GlassProvider }
export type { GlassProviderProps }
